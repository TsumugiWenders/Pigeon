import "bootstrap/dist/css/bootstrap.min.css";
import "font-awesome/css/font-awesome.min.css";
import "@fontsource/raleway/latin-400.css";
import "@fontsource/raleway/latin-500.css";
import "@fontsource/raleway/latin-700.css";
import { marked } from "marked";
import DOMPurify from "dompurify";
import hljs from "highlight.js/lib/common";
import { $, api, el, link, notify, avatar } from "./shared";
import { sidebar, showForm, showAdmin } from "./account";

const params = new URLSearchParams(location.search);
const action = params.get("s");
const detail =
  location.pathname.match(/^\/msg\/(\d+)\/?$/)?.[1] ||
  (action === "msg" ? params.get("id") : null);
const main = $("main");
let site,
  loading = false,
  paged = false;

function markdown(node, text) {
  node.innerHTML = DOMPurify.sanitize(marked.parse(text), {
    ALLOWED_TAGS:
      "p br hr h1 h2 h3 h4 h5 h6 b i em strong a del img blockquote ul ol li pre code table thead tbody tr th td".split(
        " ",
      ),
    ALLOWED_ATTR: ["href", "src", "alt", "title", "class", "start"],
    ALLOW_DATA_ATTR: false,
  });
  for (const child of [...node.childNodes])
    if (child.nodeType === Node.TEXT_NODE && !child.textContent.trim())
      child.remove();
  for (const elem of node.querySelectorAll("[class]")) {
    if (
      !elem.matches("pre > code") ||
      !/^language-[\w+-]+$/.test(elem.className)
    )
      elem.removeAttribute("class");
  }
  for (const code of node.querySelectorAll("pre > code")) {
    const lang = code.className.slice(9);
    if (hljs.getLanguage(lang)) hljs.highlightElement(code);
  }
  node
    .querySelectorAll("a")
    .forEach((a) => (a.rel = "noopener noreferrer nofollow"));
  for (const img of node.querySelectorAll("img")) {
    img.loading = "lazy";
    img.onclick = () => {
      $("imgsrc").src = img.src;
      $("imgscan").style.display = "block";
    };
  }
}

function age(seconds) {
  const diff = Date.now() / 1000 - seconds;
  if (diff <= 10) return "几秒前";
  for (const [limit, unit, label] of [
    [60, 1, "秒"],
    [3600, 60, "分钟"],
    [86400, 3600, "小时"],
    [604800, 86400, "天"],
  ]) {
    if (diff <= limit)
      return " " + Math.round(diff / unit) + " " + label + "前";
  }
  return " " + new Date(seconds * 1000).toLocaleString("sv-SE");
}
async function save(post, visibility, content = post.content) {
  await api("posts/" + post.id, "PATCH", { content, visibility });
  $("close").click();
  notify("消息内容保存成功！");
  await refresh();
}
function edit(post) {
  const box = $("msgcontent");
  box.innerHTML = `<p>请输入内容</p><p><textarea class="form-control newpost editpost" placeholder="在想些什么？" id="editpost" maxlength="20000"></textarea></p><table style="width: 100%;margin-bottom: 12px;"><tr><td style="width: 40%;"><select class="form-control" id="edit_ispublic"></select></td><td><button class="btn btn-primary pull-right" id="save"><i class="fa fa-twitter"></i>&nbsp;&nbsp;保存修改</button></td></tr></table>`;
  $("editpost").value = post.content;
  $("edit_ispublic").innerHTML = $("ispublic").innerHTML;
  $("edit_ispublic").value = post.visibility;
  $("save").onclick = () =>
    save(post, Number($("edit_ispublic").value), $("editpost").value).catch(
      (e) => notify(e.message, true),
    );
  $("messagebg").style.display = "block";
  $("editpost").focus();
}
function addPost(table, post) {
  const row = table.insertRow();
  const head = row.insertCell();
  head.className = "headimg";
  const img = el("img");
  img.src = avatar(post.avatar, 64);
  img.alt = post.author;
  head.append(img);
  const thread = row.insertCell();
  thread.className = "thread";
  const p = el("p");
  const meta = el("small", post.author + " 发表于" + age(post.created));
  p.append(meta);
  if (!detail) {
    const a = el("a");
    a.href = "/msg/" + post.id;
    a.target = "_blank";
    a.rel = "noopener";
    a.title = "查看单条消息";
    a.append(el("i", null, "fa fa-external-link"));
    meta.append("  ", a);
  }
  if (post.visibility === 2) meta.append("  ", el("code", "仅自己可见"));
  const own = site.user?.id === post.author_id;
  if (own || ["root", "admin"].includes(site.user?.role)) {
    const ops = el("span", null, "hoverdisplay");
    if (own)
      ops.append(
        "  |  ",
        link("编辑", () => edit(post)),
      );
    ops.append(
      "  |  ",
      link("删除", async () => {
        if (!confirm("确定删除这条消息？")) return;
        await api("posts/" + post.id, "DELETE");
        if (detail) location.href = "/";
        else await refresh();
      }),
    );
    if (own)
      ops.append(
        "  |  设置状态 <",
        link("公开", () => save(post, 0)),
        " | ",
        link("登录可见", () => save(post, 1)),
        " | ",
        link("仅作者可见", () => save(post, 2)),
        ">",
      );
    meta.append(ops);
  }
  const msg = el("div", null, "message");
  markdown(msg, post.content);
  thread.append(p, msg);
}

async function refresh(cursor, quiet = false) {
  if (loading && quiet) return;
  const job = (loading = {});
  const query = new URLSearchParams();
  if (params.get("user")) query.set("author", params.get("user"));
  if (params.get("search")) query.set("q", params.get("search"));
  const before = Date.parse(params.get("time") || "");
  if (Number.isFinite(before))
    query.set("before", Math.floor(before / 1000) + 59);
  if (cursor) query.set("cursor", cursor);
  try {
    const data = detail
      ? { posts: [await api("posts/" + detail)] }
      : await api("posts?" + query);
    if (loading !== job) return;
    if (!cursor) {
      main.innerHTML =
        '<div id="pagecontent"><table style="width:100%"></table><center id="more"></center></div>';
      paged = false;
    } else paged = true;
    const table = main.querySelector("table");
    for (const post of data.posts) addPost(table, post);
    if (!table.rows.length)
      $("pagecontent").append(
        el("p", "这是一只寂寞的鸽子，暂时没有人咕咕咕！"),
      );
    else if (!detail) {
      const more = el("p", data.next ? "加载更多" : "已经到底啦~");
      if (data.next) {
        more.style.cursor = "pointer";
        more.onclick = () => refresh(data.next);
      }
      $("more").replaceChildren(more);
    }
  } catch (e) {
    if (!quiet) main.textContent = e.message;
  } finally {
    if (loading === job) loading = false;
  }
}

function bindTimeline() {
  $("publisher").hidden = !site.user;
  $("close").onclick = () => ($("messagebg").style.display = "none");
  $("imgscan").onclick = () => ($("imgscan").style.display = "none");
  $("insert").onclick = () => {
    const address = prompt("请输入 HTTPS 图片地址");
    if (!address) return;
    try {
      const url = new URL(address);
      if (url.protocol !== "https:") throw new Error();
      const target = $("newpost");
      target.setRangeText(
        "![](<" + url.href + ">)",
        target.selectionStart,
        target.selectionEnd,
        "end",
      );
      target.focus();
    } catch {
      notify("图片地址无效", true);
    }
  };
  $("publish").onclick = async () => {
    const btn = $("publish");
    btn.disabled = true;
    try {
      const result = await api("posts", "POST", {
        content: $("newpost").value,
        visibility: Number($("ispublic").value),
      });
      $("newpost").value = "";
      if (params.size || detail) {
        location.href = "/msg/" + result.id;
        return;
      }
      notify("消息发布成功！");
      await refresh();
    } catch (e) {
      notify(e.message, true);
    } finally {
      btn.disabled = false;
    }
  };
  if (!detail)
    setInterval(() => {
      if (
        !paged &&
        !document.hidden &&
        $("messagebg").style.display !== "block" &&
        $("imgscan").style.display !== "block" &&
        scrollY < 50 &&
        !window.getSelection().toString()
      )
        refresh(null, true);
    }, 10000);
}

async function init() {
  site = await api("site");
  document.title = site.name;
  if (
    (location.pathname === "/admin.php" || action === "admin") &&
    site.user &&
    site.user.role !== "user"
  ) {
    await showAdmin(site);
  } else {
    if (site.template === "pigeon_dark") {
      await import("highlight.js/styles/monokai.css");
      await import("./pigeon_dark.css");
    } else {
      await import("highlight.js/styles/github.css");
      await import("./pigeon.css");
    }
    sidebar(site);
    $("description").textContent = site.description;
    $("search").value = params.get("search") || "";
    $("time").value = params.get("time") || "";
    const filter = () => {
      const q = new URLSearchParams();
      if (params.get("user")) q.set("user", params.get("user"));
      for (const name of ["search", "time"])
        if ($(name).value.trim()) q.set(name, $(name).value.trim());
      location.href = "/?" + q;
    };
    $("find").onclick = $("setTime").onclick = filter;
    $("search").onkeydown = (e) => {
      if (e.key === "Enter") filter();
    };
    if (site.setup) showForm(site, "setup");
    else if (
      !site.user &&
      (action === "login" ||
        action === "register" ||
        location.pathname === "/admin.php")
    )
      showForm(
        site,
        action === "register" && site.register ? "register" : "login",
      );
    else if (site.user && action === "password") showForm(site, "password");
    else {
      bindTimeline();
      await refresh();
    }
  }
  document
    .querySelectorAll(".site")
    .forEach((n) => (n.textContent = site.name));
  document
    .querySelectorAll(".year")
    .forEach((n) => (n.textContent = new Date().getFullYear()));
}
init()
  .catch((e) => {
    document.body.textContent = e.message;
  })
  .finally(() => (document.body.hidden = false));
