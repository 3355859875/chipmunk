# 开发

## 准备

- [Bun](https://bun.sh) ≥ 1.4
- `bun install`

## 常用命令

```sh
bun run dev          # 同时起服务端（:4517，热重载）和网页（Vite :5173，/api 代理到服务端）
bun test             # 所有测试
bun run typecheck    # 各包类型检查
bun run build        # 构建网页（apps/web/dist）和 CLI（packages/cli/dist/chipmunk）
bun run start        # 生产方式：服务端同时托管 apps/web/dist
bun run openapi      # 重新生成 docs/openapi.json（改了路由后跑；测试会检查它是不是最新的）
bun run e2e          # 端到端测试（先 bun run build；第一次要 bunx playwright install chromium）
SHOTS=1 bun run e2e  # 同时重拍 docs/images 里的截图
```

端到端测试（`e2e/app.e2e.ts`）在临时数据目录上起一个真实服务端（端口 4599），用 Chromium 走一遍：初始化、建知识库、写笔记、上传、搜索、建账号和用户组并授权、成员登录、建限定范围的 Key、批准 CLI 登录、审计日志、深色主题。失败时的截图和 trace 在 `e2e/results/`。

网页抓取测试在本机起临时 HTTP / HTTPS 服务，覆盖 DNS 变更、重定向、IP 地址、大小和超时限制、HTTPS 主机名校验；`apps/server/test/fixtures/fetch-test-*.pem` 是公开的测试专用证书和私钥，不用于部署。测试不访问外部网站，也不使用现有数据库。

`lance.test.ts` 使用本地临时 LanceDB 和合成向量测试实验检索组件；`mini-chunks.test.ts`、`refinement.test.ts` 测试结构切分和精修计划校验。它们不下载或运行 WeMM，也不代表生产搜索已切换到 LanceDB。

开发时打开 http://localhost:5173 。第一次启动看服务端日志里的初始化码。

## 目录

```
apps/server/src
  index.ts          入口：读配置、开数据库、起 HTTP
  app.ts            组装：安全头、错误处理、/api 路由、静态网页
  auth.ts           识别调用者（Key 优先于 cookie）、CSRF、权限守卫
  db.ts             SQLite 与按版本迁移（PRAGMA user_version）
  openapi.ts        路由工具：校验失败转成错误码、/api/openapi.json
  schemas.ts        响应结构的 zod schema，编译期和 packages/sdk 的类型互相核对
  store/            所有 SQL：users、sessions、keys、cliauth、kbs、docs
  routes/           HTTP 路由：用 createRoute() 声明请求和响应，只做校验和调用 store
apps/server/test    bun test，直接对 app.request() 发请求，不起端口
apps/web/src
  App.tsx           路由：登录前的页面用 AuthShell，其余用 AppShell（左侧菜单 + 顶栏）
  theme.tsx         Ant Design 主题（栗色主色、深浅色）
  components/       AppShell、PageHeader / Loading 等通用件、花栗鼠、可选的加载动画
  pages/            各页面；pages/admin/ 是管理员页面
  i18n.ts errors.ts 界面文字的中文、错误码的中英文提示
e2e/                Playwright 端到端测试
packages/sdk        共享类型 + API 客户端
packages/cli        chipmunk 命令行
skills/chipmunk     Agent Skill
```

## 约定

- 数据库结构只追加迁移（`db.ts` 的 `MIGRATIONS`），不改已发布的步骤。
- 新接口一律用 `createRoute()` 声明（请求体、参数、响应、`tags`、`summary`、`security`），请求校验和接口文档用同一份 zod schema，不手写校验。
- 改了 API 行为：同一个提交里改 `docs/api.md`、`packages/sdk`、`apps/server/src/schemas.ts`、相关测试，再跑 `bun run openapi`。SDK 类型和 schema 对不上时 `bun run typecheck` 会报错。
- 新的架构取舍写一篇 `docs/decisions/` ADR。
- 提交信息用 [Conventional Commits](https://www.conventionalcommits.org/)：`feat(server): …`、`fix(cli): …`、`docs: …`。
- 代码注释用英文；文档目前用中文，README 有中英两版。
