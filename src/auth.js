import { check, json } from "./http.js";

const encoder = new TextEncoder();
const hex = (bytes) =>
  Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const digest = async (value) =>
  hex(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
const lifetime = 14 * 86400;

async function same(a, b) {
  const key = await crypto.subtle.importKey(
    "raw",
    crypto.getRandomValues(new Uint8Array(32)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
  const tag = await crypto.subtle.sign("HMAC", key, encoder.encode(a));
  return crypto.subtle.verify("HMAC", key, tag, encoder.encode(b));
}

export async function passwordHash(password, salt = random()) {
  check(
    typeof password === "string" &&
      password.length >= 10 &&
      password.length <= 128,
    400,
    "密码需为 10 至 128 个字符",
  );
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const hash = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: encoder.encode(salt),
      iterations: 100000,
    },
    key,
    256,
  );
  return `pbkdf2-sha256:100000:${salt}:${hex(hash)}`;
}

export async function publisher(request, db) {
  const token = request.headers
    .get("Authorization")
    ?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  check(token, 401, "请提供有效的发布 Token");
  const user = await db
    .prepare("SELECT id FROM users WHERE api_digest=? AND disabled=0")
    .bind(await digest(token))
    .first();
  check(user, 401, "发布 Token 无效");
  return user;
}

export async function session(request, db) {
  const token = request.headers
    .get("Cookie")
    ?.match(/(?:^|;\s*)pigeon=([a-f0-9]{64})(?:;|$)/)?.[1];
  if (!token) return {};
  const key = await digest(token);
  const user = await db
    .prepare(
      `SELECT id,username,role,avatar FROM users JOIN sessions ON users.id=sessions.user_id
    WHERE digest=? AND expires>unixepoch() AND disabled=0`,
    )
    .bind(key)
    .first();
  return { user, key };
}

function cookie(url, value, ttl) {
  return {
    "Set-Cookie": `pigeon=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${ttl}${url.protocol === "https:" ? "; Secure" : ""}`,
  };
}

async function throttle(db, value, max, seconds) {
  const bucket = await digest(value);
  const row = await db
    .prepare(
      `INSERT INTO limits(bucket,hits,expires) VALUES (?,1,unixepoch()+?)
    ON CONFLICT(bucket) DO UPDATE SET
    hits=CASE WHEN expires<=unixepoch() THEN 1 ELSE hits+1 END,
    expires=CASE WHEN expires<=unixepoch() THEN excluded.expires ELSE expires END
    RETURNING hits`,
    )
    .bind(bucket, seconds)
    .first();
  check(row.hits <= max, 429, "操作过于频繁，请稍后再试");
}

async function challenge(env, token) {
  if (!env.TURNSTILE_SITE_KEY && !env.TURNSTILE_SECRET) return;
  check(
    env.TURNSTILE_SECRET && env.TURNSTILE_SITE_KEY,
    503,
    "请检查 Turnstile 配置",
  );
  check(
    typeof token === "string" && token && token.length <= 2048,
    400,
    "请完成人机验证",
  );
  const response = await fetch(
    "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    {
      method: "POST",
      body: new URLSearchParams({
        secret: env.TURNSTILE_SECRET,
        response: token,
      }),
    },
  );
  check(
    response.ok && (await response.json()).success,
    403,
    "人机验证失败，请重试",
  );
}

async function sendCode(env, email) {
  check(env.MAIL_FROM && env.RESEND_API_KEY, 503, "请检查邮件服务配置");
  await throttle(env.DB, "mail:" + email, 1, 60);
  const code = random().slice(0, 12);
  await env.DB.prepare(
    `INSERT OR REPLACE INTO verifications VALUES (?,?,unixepoch()+600)`,
  )
    .bind(email, await digest(code))
    .run();
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + env.RESEND_API_KEY,
    },
    body: JSON.stringify({
      from: env.MAIL_FROM,
      to: [email],
      subject: "Pigeon 注册验证",
      text: `验证码为 ${code}，10 分钟内有效。如非本人操作，请忽略此邮件。`,
    }),
  });
  check(response.ok, 502, "邮件发送失败，请检查发件域和密钥");
  return json({ ok: true });
}

export async function auth(action, { request, url, env, body, key, user }) {
  const db = env.DB;
  if (action === "logout") {
    if (key)
      await db.prepare("DELETE FROM sessions WHERE digest=?").bind(key).run();
    return json({ ok: true }, 200, cookie(url, "", 0));
  }
  if (action === "token") {
    check(user, 401, "请先登录");
    const token = body.revoke ? null : random();
    await db
      .prepare("UPDATE users SET api_digest=? WHERE id=? AND disabled=0")
      .bind(token ? await digest(token) : null, user.id)
      .run();
    return json({ token });
  }
  const ip = request.headers.get("CF-Connecting-IP") || "local";
  await throttle(db, "auth:" + ip, 20, 600);
  if (action === "password") {
    check(user, 401, "请先登录");
    const { password } = await db
      .prepare("SELECT password FROM users WHERE id=?")
      .bind(user.id)
      .first();
    check(
      await same(
        password,
        await passwordHash(body.current, password.split(":")[2]),
      ),
      403,
      "原密码错误",
    );
    await db.batch([
      db
        .prepare("UPDATE users SET api_digest=NULL,password=? WHERE id=?")
        .bind(await passwordHash(body.password), user.id),
      db.prepare("DELETE FROM sessions WHERE user_id=?").bind(user.id),
    ]);
    return json({ ok: true }, 200, cookie(url, "", 0));
  }
  const setup = action === "setup";
  if (setup) {
    check(
      env.SETUP_TOKEN?.length >= 24 &&
        env.SETUP_TOKEN !== "replace-with-a-long-random-value" &&
        typeof body.token === "string" &&
        (await same(env.SETUP_TOKEN, body.token)),
      403,
      "初始化密钥未设置、过短或不正确",
    );
  } else {
    if (action !== "login")
      check(
        env.ALLOW_REGISTER === "true" &&
          (await db.prepare("SELECT id FROM users WHERE role='root'").first()),
        403,
        "暂未开放注册",
      );
    await challenge(env, body.challenge);
  }

  const email =
    typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (action !== "login")
    check(
      email.length <= 254 && /^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email),
      400,
      "邮箱格式不正确",
    );
  if (action === "code") return sendCode(env, email);
  const name = typeof body.username === "string" ? body.username.trim() : "";
  check(
    /^[A-Za-z0-9_-]{3,32}$/.test(name),
    400,
    "用户名需为 3 至 32 位字母、数字、下划线或短横线",
  );
  let account;
  if (action === "login") {
    account = await db
      .prepare("SELECT * FROM users WHERE username=?")
      .bind(name)
      .first();
    const actual = await passwordHash(
      body.password,
      account?.password.split(":")[2],
    );
    check(
      account && (await same(account.password, actual)) && !account.disabled,
      401,
      "用户名、密码错误或账号已停用",
    );
  } else {
    if (!setup && (env.MAIL_FROM || env.RESEND_API_KEY)) {
      check(env.MAIL_FROM && env.RESEND_API_KEY, 503, "请检查邮件服务配置");
      const valid = await db
        .prepare(
          "DELETE FROM verifications WHERE email=? AND digest=? AND expires>unixepoch() RETURNING email",
        )
        .bind(email, await digest(String(body.code).trim().toLowerCase()))
        .first();
      check(valid, 400, "邮箱验证码错误或已过期");
    }
    account = await db
      .prepare(
        `INSERT INTO users(username,email,password,role,avatar)
      VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING id,username,role,password`,
      )
      .bind(
        name,
        email,
        await passwordHash(body.password),
        setup ? "root" : "user",
        await digest(email),
      )
      .first();
    check(account, 409, "已初始化，或用户名、邮箱已被使用");
  }

  const token = random();
  const [created] = await db.batch([
    db
      .prepare(
        `INSERT INTO sessions SELECT ?,id,unixepoch()+? FROM users WHERE id=? AND disabled=0 AND password=?`,
      )
      .bind(await digest(token), lifetime, account.id, account.password),
    ...["sessions", "limits", "verifications"].map((table) =>
      db.prepare(`DELETE FROM ${table} WHERE expires<=unixepoch()`),
    ),
  ]);
  check(created.meta.changes, 401, "账号状态已更改，请重新登录");
  return json(
    { id: account.id, username: account.username, role: account.role },
    200,
    cookie(url, token, lifetime),
  );
}
