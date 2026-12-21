import { check, json, positive } from "./http.js";

export async function posts(id, { env, user, url, request, body }) {
  const db = env.DB;
  const viewer = user?.id || 0;
  const method = request.method;
  const query = url.searchParams;
  if (method === "GET") {
    const filters = ["(visibility=0 OR (visibility=1 AND ?>0) OR author_id=?)"];
    const args = [viewer, viewer];
    function filter(sql, ...values) {
      filters.push(sql);
      args.push(...values);
    }
    if (id) filter("p.id=?", id);
    else {
      for (const [name, clause] of [
        ["cursor", "p.id<?"],
        ["before", "p.created<=?"],
      ]) {
        if (query.has(name)) filter(clause, positive(query.get(name)));
      }
      if (query.get("author")) filter("username=?", query.get("author"));
      const q = query.get("q")?.trim();
      if (q) {
        check(q.length <= 100, 400, "关键词最多 100 个字符");
        filter(
          "(instr(lower(content),lower(?)) OR instr(lower(username),lower(?)))",
          q,
          q,
        );
      }
    }
    const avatar = env.GRAVATAR === "true" ? "u.avatar," : "";
    const { results } = await db
      .prepare(
        `SELECT ${avatar}p.id,username AS author,author_id,content,visibility,p.created,updated
      FROM posts p JOIN users u ON u.id=p.author_id WHERE ${filters.join(" AND ")}
      ORDER BY p.id DESC LIMIT 11`,
      )
      .bind(...args)
      .all();
    if (id) {
      check(results.length, 404, "消息不存在或不可见");
      return json(results[0]);
    }
    return json({
      posts: results.slice(0, 10),
      next: results.length > 10 ? results[9].id : null,
    });
  }

  check(user, 401, "请先登录");
  if (method === "DELETE" && id) {
    const result = await db
      .prepare(
        `DELETE FROM posts WHERE id=? AND
      (author_id=? OR (visibility<>2 AND EXISTS (SELECT 1 FROM users WHERE id=? AND role IN ('admin','root') AND disabled=0)))`,
      )
      .bind(id, viewer, viewer)
      .run();
    check(result.meta.changes, 404, "消息不存在或无权删除");
    return json({ ok: true });
  }
  check(
    (method === "POST" && !id) || (method === "PATCH" && id),
    405,
    "操作不支持",
  );
  const { content, visibility } = body;
  check(
    typeof content === "string" &&
      content.trim() &&
      content.length <= 20000 &&
      !content.includes("\0"),
    400,
    "正文需为 1 至 20000 个字符",
  );
  check([0, 1, 2].includes(visibility), 400, "请指定可见范围");
  if (!id) {
    const post = await db
      .prepare(
        "INSERT INTO posts(author_id,content,visibility) VALUES (?,?,?) RETURNING id",
      )
      .bind(viewer, content, visibility)
      .first();
    return json(post, 201);
  }
  const result = await db
    .prepare(
      "UPDATE posts SET content=?,visibility=?,updated=unixepoch() WHERE id=? AND author_id=?",
    )
    .bind(content, visibility, id, viewer)
    .run();
  check(result.meta.changes, 404, "消息不存在或无权编辑");
  return json({ id });
}
