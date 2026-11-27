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
```

开发时打开 http://localhost:5173 。第一次启动看服务端日志里的初始化码。

## 目录

```
apps/server/src
  index.ts          入口：读配置、开数据库、起 HTTP
  app.ts            组装：安全头、错误处理、/api 路由、静态网页
  auth.ts           识别调用者（Key 优先于 cookie）、CSRF、权限守卫
  db.ts             SQLite 与按版本迁移（PRAGMA user_version）
  store/            所有 SQL：users、sessions、keys、cliauth、kbs、docs
  routes/           HTTP 路由，只做校验和调用 store
apps/server/test    bun test，直接对 app.request() 发请求，不起端口
apps/web/src        React 页面、组件、加载动画
packages/sdk        共享类型 + API 客户端
packages/cli        chipmunk 命令行
skills/chipmunk     Agent Skill
```

## 约定

- 数据库结构只追加迁移（`db.ts` 的 `MIGRATIONS`），不改已发布的步骤。
- 改了 API 行为：同一个提交里改 `docs/api.md`、`packages/sdk`、相关测试。
- 新的架构取舍写一篇 `docs/decisions/` ADR。
- 提交信息用 [Conventional Commits](https://www.conventionalcommits.org/)：`feat(server): …`、`fix(cli): …`、`docs: …`。
- 代码注释用英文；文档目前用中文，README 有中英两版。
