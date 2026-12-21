import { auth, session, publisher } from "./auth.js";
import { posts } from "./posts.js";
import { check, json, HttpError, bodyOf, positive } from "./http.js";

async function admin(id, { request, env, body, user, url }) {
  check(user && user.role !== "user", 403, "需要管理员权限");
  const db = env.DB;
  if (!id && request.method === "GET") {
    const first = positive(url.searchParams.get("from") || 1);
    const { results } = await db
      .prepare(
        "SELECT id,username,email,role,disabled,created FROM users WHERE id>=? ORDER BY id LIMIT 51",
      )
      .bind(first)
      .all();
    return json({ users: results.slice(0, 50), next: results[50]?.id || null });
  }
  check(id && request.method === "PATCH", 405, "操作不支持");
  const target = await db
    .prepare("SELECT role,disabled FROM users WHERE id=?")
    .bind(id)
    .first();
  check(target, 404, "用户不存在");
  check(
    target.role !== "root" && (user.role === "root" || target.role === "user"),
    403,
    "无权管理此账号",
  );
  const { role = target.role, disabled = target.disabled } = body;
  check(
    ["user", "admin"].includes(role) && [0, 1].includes(disabled),
    400,
    "用户状态无效",
  );
  check(user.role === "root" || role === "user", 403, "仅站长可任免管理员");
  const [update] = await db.batch([
    db
      .prepare(
        `UPDATE users SET api_digest=NULL,role=?,disabled=? WHERE id=? AND role=? AND disabled=?
      AND EXISTS (SELECT 1 FROM users WHERE id=? AND role=? AND disabled=0)`,
      )
      .bind(
        role,
        disabled,
        id,
        target.role,
        target.disabled,
        user.id,
        user.role,
      ),
    db.prepare("DELETE FROM sessions WHERE user_id=? AND changes()>0").bind(id),
  ]);
  check(update.meta.changes, 409, "状态已更改，请刷新页面");
  return json({ ok: true });
}

async function route(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const body = await bodyOf(request, url);
  if (request.headers.has("Authorization")) {
    check(
      path === "/api/posts" && request.method === "POST",
      403,
      "Token 仅可用于发布",
    );
    return posts(null, {
      request,
      url,
      env,
      body,
      user: await publisher(request, env.DB),
    });
  }
  const ctx = { request, url, env, body, ...(await session(request, env.DB)) };
  if (ctx.user && env.GRAVATAR !== "true") delete ctx.user.avatar;
  if (request.method === "GET" && path === "/api/site") {
    const setup = !(await env.DB.prepare(
      "SELECT id FROM users WHERE role='root'",
    ).first());
    return json({
      template: env.TEMPLATE || "pigeon",
      name: env.SITE_NAME || "Pigeon",
      description: env.DESCRIPTION || "",
      setup,
      register: !setup && env.ALLOW_REGISTER === "true",
      turnstile: env.TURNSTILE_SITE_KEY || "",
      verifyEmail: Boolean(env.MAIL_FROM || env.RESEND_API_KEY),
      user: ctx.user || null,
    });
  }
  const action = path.match(
    /^\/api\/(login|logout|password|token|setup|register|code)$/,
  );
  if (action && request.method === "POST") return auth(action[1], ctx);
  const resource = path.match(/^\/api\/(posts|users)(?:\/(\d+))?$/);
  if (resource) {
    const handler = resource[1] === "posts" ? posts : admin;
    return handler(resource[2] ? positive(resource[2]) : null, ctx);
  }
  throw new HttpError(404, "接口不存在");
}

export default {
  async fetch(request, env) {
    try {
      return await route(request, env);
    } catch (error) {
      if (error instanceof HttpError)
        return json({ error: error.message }, error.status);
      console.error(error.name, error.message?.split("\n")[0]);
      return json({ error: "服务异常，请检查 D1 迁移和 Worker 日志" }, 500);
    }
  },
};
