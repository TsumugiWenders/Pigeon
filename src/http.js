export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export function check(condition, status, message) {
  if (!condition) throw new HttpError(status, message);
}

export function json(data, status = 200, headers = {}) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });
}

export async function bodyOf(request, url) {
  if (request.method === "GET") return {};
  const origin = request.headers.get("Origin");
  check(!origin || origin === url.origin, 403, "请从本站提交");
  check(
    request.headers.get("Content-Type")?.split(";")[0].trim() ===
      "application/json",
    415,
    "请提交 JSON",
  );
  const reader = request.body?.getReader();
  check(reader, 400, "请求体为空");
  const decoder = new TextDecoder();
  let text = "",
    size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    check(size <= 131072, 413, "请求过大");
    text += decoder.decode(value, { stream: true });
  }
  let result;
  try {
    result = JSON.parse(text + decoder.decode());
  } catch {}
  check(
    result && typeof result === "object" && !Array.isArray(result),
    400,
    "JSON 格式错误",
  );
  return result;
}

export function positive(value) {
  const n = Number(value);
  check(Number.isSafeInteger(n) && n > 0, 400, "无效的编号或时间");
  return n;
}
