import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

const token = "only-for-isolated-miniflare-tests";
const credentials = (username) => ({
  username,
  password: "example-password",
  email: username + "@example.org",
});
async function fixture(t, vars = {}) {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: ["index", "auth", "http", "posts"].map((name) => ({
        type: "ESModule",
        path: "src/" + name + ".js",
      })),
      compatibilityDate: "2026-03-01",
      d1Databases: ["DB"],
      bindings: { ALLOW_REGISTER: "true", SETUP_TOKEN: token, ...vars },
    }),
  );
  t.after(() => mf.dispose());
  const db = await mf.getD1Database("DB");
  const schema = ["0001_initial", "0002_api"]
    .map((name) => readFileSync("migrations/" + name + ".sql", "utf8"))
    .join("\n");
  await db.batch(
    schema
      .split(";")
      .filter((sql) => sql.trim())
      .map((sql) => db.prepare(sql)),
  );
  async function call(
    path,
    method = "GET",
    data,
    cookie = "",
    status = 200,
    origin = "https://site.test",
  ) {
    const res = await mf.dispatchFetch("https://site.test/api/" + path, {
      method,
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify(data),
    });
    const value = await res.json();
    assert.equal(
      res.status,
      status,
      method + " " + path + ": " + JSON.stringify(value),
    );
    assert.match(res.headers.get("cache-control"), /no-store/);
    return { value, cookie: res.headers.get("set-cookie")?.split(";")[0] };
  }
  const setup = () => call("setup", "POST", { ...credentials("owner"), token });
  return { call, setup, db, mf };
}

test("only the setup secret can create a single root, registration is configurable", async (t) => {
  const { call, setup } = await fixture(t, { ALLOW_REGISTER: "false" });
  assert.equal((await call("site")).value.setup, true);
  await call("setup", "POST", credentials("owner"), "", 403);
  const { cookie } = await setup();
  assert.equal(
    (await call("site", "GET", undefined, cookie)).value.user.role,
    "root",
  );
  await call("setup", "POST", { ...credentials("other"), token }, "", 409);
  await call("register", "POST", credentials("alice"), "", 403);
  await call("posts", "POST", {}, cookie, 403, "https://other.test");
  await call("posts", "POST", { content: "x", visibility: 3 }, cookie, 400);
  await call("posts", "POST", { content: "x", visibility: 0 }, "", 401);
});

test("visibility holds for list, search, author, detail and moderation", async (t) => {
  const { call, setup } = await fixture(t);
  const root = (await setup()).cookie;
  const alice = (await call("register", "POST", credentials("alice"))).cookie;
  const bob = (await call("register", "POST", credentials("bob"))).cookie;
  for (const visibility of [0, 1, 2]) {
    await call(
      "posts",
      "POST",
      { content: "hello " + visibility, visibility },
      alice,
      201,
    );
  }
  for (const [viewer, count] of [
    ["", 1],
    [bob, 2],
    [root, 2],
    [alice, 3],
  ]) {
    const result = await call(
      "posts?q=hello&author=alice",
      "GET",
      undefined,
      viewer,
    );
    assert.equal(result.value.posts.length, count);
    await call(
      "posts/3",
      "GET",
      undefined,
      viewer,
      viewer === alice ? 200 : 404,
    );
  }
  await call("posts/2", "GET", undefined, "", 404);
  await call("posts/3", "DELETE", {}, root, 404);
  const edit = { content: "updated", visibility: 0 };
  await call("posts/3", "PATCH", edit, bob, 404);
  await call("posts/3", "PATCH", edit, alice);
  assert.equal((await call("posts/3")).value.content, "updated");
  await call("posts/1", "DELETE", {}, bob, 404);
  await call("posts/1", "DELETE", {}, root);
  await call("posts/1", "GET", undefined, "", 404);
});

test("role changes, disable, password rotation and logout invalidate sessions", async (t) => {
  const { call, setup } = await fixture(t);
  const root = (await setup()).cookie;
  const { cookie } = await call("register", "POST", credentials("alice"));
  await call("users", "GET", undefined, cookie, 403);
  await call("users/2", "PATCH", { role: "admin" }, root);
  assert.equal((await call("site", "GET", undefined, cookie)).value.user, null);
  const admin = (await call("login", "POST", credentials("alice"))).cookie;
  await call("users", "GET", undefined, admin);
  await call("users/1", "PATCH", { disabled: 1 }, admin, 403);
  await call("users/2", "PATCH", { disabled: 1 }, root);
  await call("users", "GET", undefined, admin, 403);
  await call("login", "POST", credentials("alice"), "", 401);
  await call("users/2", "PATCH", { disabled: 0 }, root);
  await call("users", "GET", undefined, admin, 403);
  await call(
    "password",
    "POST",
    { current: credentials("owner").password, password: "new-password" },
    root,
  );
  await call("users", "GET", undefined, root, 403);
  const fresh = (
    await call("login", "POST", { username: "owner", password: "new-password" })
  ).cookie;
  await call("logout", "POST", {}, fresh);
  await call("users", "GET", undefined, fresh, 403);
});

test("a publishing token cannot read data and can be revoked", async (t) => {
  const { setup, call, mf } = await fixture(t);
  const { cookie } = await setup();
  const { value } = await call("token", "POST", {}, cookie);
  const headers = {
    "Content-Type": "application/json",
    Authorization: "Bearer " + value.token,
  };
  const publish = () =>
    mf.dispatchFetch("https://site.test/api/posts", {
      method: "POST",
      headers,
      body: JSON.stringify({ content: "from API", visibility: 1 }),
    });
  assert.equal((await publish()).status, 201);
  assert.equal(
    (await mf.dispatchFetch("https://site.test/api/users", { headers })).status,
    403,
  );
  await call("token", "POST", { revoke: true }, cookie);
  assert.equal((await publish()).status, 401);
});

test("cursor pagination and timestamp boundaries", async (t) => {
  const { call, setup, db } = await fixture(t);
  await setup();
  await db.batch(
    Array.from({ length: 12 }, (_, i) =>
      db
        .prepare(
          "INSERT INTO posts(author_id,visibility,content,created) VALUES (1,0,'test',?)",
        )
        .bind(i + 1),
    ),
  );
  const { value } = await call("posts");
  assert.equal(value.posts.length, 10);
  assert.equal(
    (await call("posts?cursor=" + value.next)).value.posts.length,
    2,
  );
  assert.equal((await call("posts?before=5")).value.posts.length, 5);
  await call("posts?before=bad", "GET", undefined, "", 400);
});

test("verification fails closed for partial provider configuration", async (t) => {
  const { call, setup } = await fixture(t, { MAIL_FROM: "sender@example.org" });
  await setup();
  await call("register", "POST", credentials("alice"), "", 503);
  await call("code", "POST", credentials("alice"), "", 503);
});
