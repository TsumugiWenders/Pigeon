# Pigeon · Cloudflare Workers + D1

咕咕咕，咕咕咕咕咕？

可以当留言板、个人笔记或小型博客使用。一个 Worker 同时提供页面、静态资源和 JSON API，D1 保存用户、消息、会话和验证记录。无需 PHP 或 MySQL。

## 来源

本仓库由 **[kasuganosoras/Pigeon](https://github.com/kasuganosoras/Pigeon)** 的 [TsumugiWenders/Pigeon PHP 分支历史](https://github.com/TsumugiWenders/Pigeon/tree/3dbf55e7c66098a9f952f790efb753702d7227c6) 重构而来。原作者 Akkariin Meiko，沿用 [MIT 许可证](LICENSE)。[上游归档版本](https://github.com/kasuganosoras/Pigeon/tree/3a5e0ca124e824d435ab6022d56789714a894972) 可供对照。本 Cloudflare 版本由此 fork 独立维护。

首页、登录注册页、消息弹窗和管理页沿用原模板，保留 `pigeon` 和 `pigeon_dark` 的背景与样式。Bootstrap 3.3.7 仅引入 CSS，Font Awesome 4.7 和 Raleway 字体随站点构建。前端交互和后端接口已重写。

| 资源 | 名称 |
| --- | --- |
| Cloudflare Worker | `pigeon` |
| D1 数据库 | `Pigeon` |
| Worker 内的 D1 绑定 | `DB` |

## 第一次部署

准备 Cloudflare 账号、Git、Node.js 22.19 以上（推荐 Node.js 24 LTS）和 npm。以下命令都在项目目录内执行。使用仓库锁定的 Wrangler 版本。

### 1. 下载项目并登录

```sh
git clone https://github.com/TsumugiWenders/Pigeon.git
cd Pigeon
npm ci
npx wrangler login
npx wrangler whoami
```

确认选择了正确的 Cloudflare 账号。同名 Worker 已存在时，部署会更新它，请先确认它属于此站点。

### 2. 创建并绑定数据库

```sh
npx wrangler d1 create Pigeon --no-update-config
```

把命令返回的数据库 UUID 填入 [wrangler.jsonc](wrangler.jsonc)，替换 `database_id` 的全零占位符。文件中已经存在 `DB` 绑定，保留一个即可。若已创建本项目的 `Pigeon`，用 `npx wrangler d1 info Pigeon` 查询 UUID，跳过创建。请勿将旧版 MySQL 的表结构直接导入。

### 3. 初始化 D1 并部署

```sh
npm run db:remote
npm run deploy
```

第一条命令将 [migrations](migrations) 下的 SQL 按顺序应用到远端。第二条先构建前端到 `dist/`，再部署 Worker 和静态文件。保存输出中的访问地址，通常形如 `https://pigeon.<你的子域>.workers.dev`。

### 4. 创建站长

先在本机生成一串随机值，然后用 Wrangler 将它保存为机密。不要将该值提交到仓库。

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
npx wrangler secret put SETUP_TOKEN
```

在提示处粘贴第一条命令生成的随机值。访问 Worker 首页，填写同一串初始化密钥、用户名、邮箱和密码。用户名可用 3 至 32 个英文字母、数字、下划线或短横线。密码长度为 10 至 128 个字符。创建成功后自动登录，站点只允许一个 `root`。随后移除初始化密钥。

```sh
npx wrangler secret delete SETUP_TOKEN
```

默认关闭公开注册。站长账号可单独使用本站。如需自定义域名，在 Cloudflare 控制台选择 Workers & Pages → pigeon → Settings → Domains & Routes，添加 Custom Domain。

## 日常使用

- **发消息**　在“在想些什么？”里写 Markdown，选可见范围后点击“立即发布”。支持代码块高亮，每条最多 20,000 个字符。“插入图片”接受 HTTPS 图片链接，点击正文图片可放大。站点不代管图片。
- **看时间线**　“公共时间线”显示当前账号有权限看到的消息，“我的时间线”只看自己的。首页在可见且靠近顶部时每 10 秒检查更新，点“加载更多”查看更早的消息。右侧可按作者或正文关键词搜索，也能选择本地时间筛选。
- **编辑和分享**　鼠标移到发布时间旁的操作区即可编辑、删除或修改自己的可见范围。时间旁的图标打开 `/msg/编号`，也兼容 `/?s=msg&id=编号`。分享链接不会改变权限。
- **可见范围**　所有人可见为 `0`，登录后可见为 `1`，仅自己可见为 `2`。站内管理员也无法通过应用查看他人的私密消息。拥有 D1 访问权的数据库管理员仍能读取数据库内容。
- **管理**　侧栏“管理”或 `/admin.php` 进入用户列表。管理员可停用或启用普通用户，站长可任免管理员。权限和状态变更会撤销该用户的会话和发布 Token。用户自行修改密码后需要重新登录。

## 配置与可选服务

编辑 `wrangler.jsonc` 的 `vars` 后重新执行 `npm run deploy`。开关使用字符串 `"true"` 或 `"false"`。

| 变量 | 默认值与用途 |
| --- | --- |
| `SITE_NAME` / `DESCRIPTION` | 站点标题和介绍 |
| `TEMPLATE` | 默认 `pigeon`，深色设为 `pigeon_dark` |
| `ALLOW_REGISTER` | 默认 `"false"`。设为 `"true"` 可开放注册 |
| `GRAVATAR` | 默认 `"false"`，使用本地占位头像。开启后访问者浏览器会向 Gravatar 发送邮箱的 SHA-256 摘要和请求信息 |
| `TURNSTILE_SITE_KEY` | 默认留空。启用 [Turnstile](https://developers.cloudflare.com/turnstile/get-started/) 时填入站点密钥，绑定实际使用的域名 |
| `MAIL_FROM` | 默认留空。开启注册邮箱验证时填写 [Resend](https://resend.com/docs/api-reference/emails/send-email) 已验证域名下的发件地址 |

启用对应服务时再设置服务端密钥。Turnstile 用于登录、注册和发送验证码，Resend 用于注册前发送 10 分钟有效的验证码。任一服务只配置一半时会拒绝相关请求。使用第三方服务前请了解它们处理的数据。

```sh
npx wrangler secret put TURNSTILE_SECRET
npx wrangler secret put RESEND_API_KEY
```

## 通过 API 发布

登录后在右侧点击“生成 Token”，立即复制并保存到自己的密钥管理工具。明文只显示一次。生成新 Token 或点击“撤销”都会使旧值失效。发布令牌仅能创建消息。下例适用于 Bash，先在环境中设置 `PIGEON_TOKEN` 并替换域名。

```sh
curl -X POST 'https://pigeon.example.com/api/posts' \
  -H "Authorization: Bearer $PIGEON_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"content":"来自 API 的第一条消息","visibility":2}'
```

成功时返回 HTTP 201 和消息编号。公开列表为 `GET /api/posts`，支持 `q`、`author`、`before`（Unix 秒）和 `cursor`（上一页返回的 `next`）。单条接口为 `GET /api/posts/编号`。私密内容需要作者的登录会话。

## 本地开发与更新

```sh
npm ci
npm run db:local
npm run dev
```

本地首次运行前，将 [.dev.vars.example](.dev.vars.example) 复制为 `.dev.vars`，将占位符改成独立的随机密钥。打开 Wrangler 输出的本地地址（通常为 `http://localhost:8787`）。本地 D1 存储在 `.wrangler/`，与远端分开。修改前端后重新执行 `npm run build` 或重启开发命令。

- `npm test` 在隔离的 Miniflare D1 中执行接口测试。
- `npm run check` 构建静态资源，执行 Wrangler 模拟部署，不发布。
- 更新前先备份数据库，例如 `npx wrangler d1 export Pigeon --remote --output=backup.sql`。备份含用户数据，请移到私有目录。拉取更新时保留自己的配置，依次运行 `npm ci`、`npm run db:remote`、`npm run deploy`。

## 从 PHP 版迁移时请注意

本仓库面向新建 D1。SQL 迁移只管理 Cloudflare 版的数据表，**不会自动搬运 MySQL 中的账号、密码、消息或 Token**。旧站请先备份，保留原站和数据库，再单独安排数据转换与校验。旧版的安装器、在线更新器、SMTP、reCAPTCHA、图床脚本和 URL Token 接口已替换或移除。使用 Wrangler 更新程序，切勿把 PHP 配置文件上传至公开目录。

相关文档见 [Cloudflare D1 入门](https://developers.cloudflare.com/d1/get-started/)、[D1 迁移](https://developers.cloudflare.com/d1/reference/migrations/)、[Workers 静态资源](https://developers.cloudflare.com/workers/static-assets/binding/) 和 [Workers Secrets](https://developers.cloudflare.com/workers/configuration/secrets/)。
