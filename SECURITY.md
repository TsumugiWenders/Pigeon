# 安全说明

此 fork 的 Cloudflare 版本由本仓库独立维护。报告问题时请优先使用本仓库 Security 页面中可用的私密报告渠道。若未开放私密报告，请先通过不含敏感信息的 Issue 联系维护者。请勿公开真实用户数据、密钥、发布 Token 或会话 Cookie。

部署前请检查 D1 绑定和站点的注册策略。仅使用 Wrangler Secrets 或本地 `.dev.vars` 保存机密。初始化完成后请删除 `SETUP_TOKEN`。数据库导出文件包含私密消息和账号数据，请妥善保管。

登录会话使用 HttpOnly Cookie，HTTPS 环境启用 Secure。会话有效期为 14 天。密码通过 Web Crypto PBKDF2-SHA256 加盐派生，会话凭据和发布 Token 仅保存摘要。生产站点可按流量配置 Cloudflare 限速和 Turnstile。
