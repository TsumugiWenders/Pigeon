import { $, api, el, link, notify, avatar } from "./shared";
import login from "./login.html?raw";
import register from "./register.html?raw";
import admin from "./admin.html?raw";

export function sidebar(site) {
  const user = site.user;
  $("visitor").hidden = !!user || site.setup;
  $("member").hidden = !user;
  $("signup").hidden = !site.register;
  if (!user) return;
  $("username").textContent = user.username;
  $("avatar").src = avatar(user.avatar, 256);
  $("mine").href = "/?user=" + encodeURIComponent(user.username);
  $("logout").onclick = async (e) => {
    e.preventDefault();
    try {
      await api("logout", "POST");
      location.href = "/";
    } catch (e) {
      notify(e.message, true);
    }
  };
  const change = el("a", "[修改密码]");
  change.href = "/?s=password";
  $("logout").after(" ", change);
  if (user.role !== "user") {
    const manage = el("a", "[管理]");
    manage.href = "/admin.php";
    change.after(" ", manage);
  }
  const box = $("apiToken").parentElement;
  box.replaceChildren(
    link("[生成 Token]", async () => {
      if (!confirm("生成后旧 Token 将失效。新 Token 只显示一次，请妥善保存。"))
        return;
      const { token } = await api("token", "POST");
      box.textContent = token;
    }),
    " ",
    link("[撤销]", async () => {
      if (!confirm("确定撤销当前发布 Token？")) return;
      await api("token", "POST", { revoke: true });
      notify("已撤销");
    }),
  );
}

export function showForm(site, action) {
  const main = $("main");
  const signup = ["setup", "register"].includes(action);
  main.innerHTML = signup ? register : login;
  const form = main.querySelector("form");
  const submit = form.querySelector("button");
  const error = el("div", null, "alert alert-danger");
  error.hidden = true;
  form.before(error);
  const input = (name, type, placeholder) => {
    const field = el("input", null, "form-control");
    Object.assign(field, { name, type, placeholder, required: true });
    return field;
  };
  const password = form.elements.password;
  password.minLength = 10;
  password.maxLength = 128;
  password.placeholder = "密码（至少 10 个字符）";
  password.autocomplete =
    action === "login" ? "current-password" : "new-password";
  if (action === "setup" || action === "password") {
    const setup = action === "setup";
    main.querySelector("h3").textContent = submit.textContent = setup
      ? "创建站长账号"
      : "修改密码";
    main.querySelector("p").textContent = setup
      ? "请输入部署时设置的初始化密钥"
      : "修改后需要重新登录，发布 Token 也将失效。";
    form.lastElementChild.remove();
    if (setup) form.prepend(input("token", "password", "SETUP_TOKEN"));
    else {
      form.elements.username.replaceWith(
        input("current", "password", "原密码"),
      );
      password.placeholder = "新密码（至少 10 个字符）";
    }
  }
  if (action === "login" && !site.register) form.lastElementChild.remove();
  let widget;
  const challenge = () =>
    widget == null ? "" : window.turnstile.getResponse(widget);
  const reset = () => {
    if (widget != null) window.turnstile.reset(widget);
  };
  function feedback(msg, ok = false) {
    error.className = ok ? "alert alert-success" : "alert alert-danger";
    error.textContent = msg;
    error.hidden = false;
  }
  if (site.turnstile && ["login", "register"].includes(action)) {
    const tag = el("script");
    tag.src =
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    tag.onload = () =>
      window.turnstile.ready(() => {
        widget = window.turnstile.render("#captcha", {
          sitekey: site.turnstile,
          size: "flexible",
        });
      });
    tag.onerror = () => feedback("无法加载人机验证");
    document.head.append(tag);
  }
  if (site.verifyEmail && action === "register") {
    const btn = el("button", "发送验证码", "btn btn-default");
    btn.type = "button";
    const group = el("div", null, "input-group");
    const span = el("span", null, "input-group-btn");
    span.append(btn);
    group.append(input("code", "text", "邮箱验证码"), span);
    $("captcha").before(group, el("br"));
    btn.onclick = async () => {
      if (!form.elements.email.reportValidity()) return;
      try {
        btn.disabled = true;
        await api("code", "POST", {
          email: form.elements.email.value,
          challenge: challenge(),
        });
        feedback("验证码已发送，10 分钟内有效。", true);
      } catch (e) {
        feedback(e.message);
      } finally {
        btn.disabled = false;
        reset();
      }
    };
  }
  form.onsubmit = async (event) => {
    event.preventDefault();
    submit.disabled = true;
    try {
      await api(action, "POST", {
        ...Object.fromEntries(new FormData(form)),
        challenge: challenge(),
      });
      location.href = action === "password" ? "/?s=login" : "/";
    } catch (e) {
      feedback(e.message);
      reset();
      submit.disabled = false;
    }
  };
}

export async function showAdmin(site) {
  await import("./admin.css");
  document.body.innerHTML = admin;
  const params = new URLSearchParams(location.search);
  const { users, next } = await api(
    "users?from=" + (Number(params.get("from")) || 1),
  );
  const table = $("userlist_table");
  const head = table.insertRow();
  for (const name of ["ID", "用户名", "邮箱", "权限", "账号状态", "操作"])
    head.append(el("th", name));
  for (const member of users) {
    const tr = table.insertRow();
    for (const value of [
      member.id,
      member.username,
      member.email,
      member.role,
      member.disabled ? "禁止登录" : "正常",
    ])
      tr.insertCell().textContent = value;
    tr.insertCell().append(
      link("[选择]", () => {
        $("username").value = member.username;
        $("email").value = member.email;
        $("permission").value = member.role;
        $("status").value = member.disabled ? "403" : "200";
        $("registe_time").textContent = new Date(
          member.created * 1000,
        ).toLocaleString();
        const root = site.user.role === "root";
        $("permission").disabled = !root || member.role === "root";
        $("permission").querySelector("[value=root]").disabled = true;
        $("status").disabled = $("saveUser").disabled =
          member.role === "root" || (!root && member.role !== "user");
        $("saveUser").onclick = async () => {
          try {
            await api("users/" + member.id, "PATCH", {
              role: $("permission").value,
              disabled: Number($("status").value === "403"),
            });
            location.reload();
          } catch (e) {
            notify(e.message, true);
          }
        };
      }),
    );
  }
  if (next) {
    const a = el("a", "下一页");
    a.href = "/admin.php?from=" + next;
    table.after(a);
  }
}
