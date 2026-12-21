export const $ = (id) => document.getElementById(id);
export function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
export function link(text, fn) {
  const node = el("a", text);
  node.href = "#";
  node.onclick = async (event) => {
    event.preventDefault();
    try {
      await fn();
    } catch (e) {
      notify(e.message, true);
    }
  };
  return node;
}

export function notify(text, error = false) {
  const box = $("alert_" + (error ? "danger" : "success"));
  if (
    !box ||
    box.closest("[hidden]") ||
    $("messagebg")?.style.display === "block"
  )
    return alert(text);
  const close = el("button", "×", "close");
  close.onclick = () => (box.style.display = "none");
  const msg = el(
    "div",
    null,
    "alert alert-dismissable alert-" + (error ? "danger" : "success"),
  );
  msg.append(close, text);
  box.replaceChildren(msg);
  box.style.display = "block";
  clearTimeout(box.timer);
  box.timer = setTimeout(() => (box.style.display = "none"), 4500);
}

export async function api(path, method = "GET", data = {}) {
  const options =
    method === "GET"
      ? {}
      : {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        };
  const res = await fetch("/api/" + path, options);
  const value = await res.json();
  if (!res.ok) throw new Error(value.error || "请求失败");
  return value;
}
export const avatar = (hash, size) =>
  hash
    ? "https://secure.gravatar.com/avatar/" + hash + "?d=mp&s=" + size
    : "/avatar.svg";
