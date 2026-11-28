# 鉴权

## 账号

- **首次启动**：数据库里没有用户时，服务端在日志里打印一个 8 位「初始化码」。打开 `/setup`，输入初始化码、用户名、密码，创建第一个管理员。初始化码只在内存里，用过即失效，避免局域网里别人抢先注册管理员。
- 之后的账号由管理员在「管理 → 用户」里创建；暂不开放注册。
- 密码用 argon2id（`Bun.password`）哈希；至少 8 位。
- 登录失败按「IP + 用户名」计数，15 分钟内 10 次失败后暂时拒绝（429）。用户名不存在时也会做一次哈希校验，响应时间不泄露用户名是否存在。
- 改密码后，该用户的其他会话全部失效；管理员停用账号后，其会话和 API Key 立即失效。系统始终保留至少一个可用管理员。

## 网页会话

- 登录成功后写 `chipmunk_session` cookie：`HttpOnly`、`SameSite=Lax`、HTTPS 下加 `Secure`，30 天。
- 数据库只存 cookie 值的 SHA-256。
- 防 CSRF：带 cookie 的写请求，若 `Origin` 不是本站或 `Sec-Fetch-Site` 为跨站，直接 403。用 API Key 的请求不带环境凭据，不受此限制。

## API Key

- 格式 `sk-chipmunk-` + 40 位 base62（约 238 bit 随机）。独有前缀方便泄露扫描识别。
- 只在创建时显示一次；数据库存 SHA-256（key 本身熵足够高，不需要慢哈希）和前 16 位预览。
- 每把 key 有名字（默认「主机名 (cli)」）、范围（`read` / `write`）、最近使用时间，可在网页「API Key」页吊销；`chipmunk logout` 会让 key 吊销自己。
- **限定知识库**：创建时可以只给几个知识库（`chipmunk login --kb pv,ops`）。key 能看到的 = 用户自己能看到的 ∩ 这个列表；用户之后失去某个库的权限，key 也随之失去。列表里填了自己读不到的库，直接拒绝（`invalid_kb`），不会悄悄忽略。
- **过期时间**：可选，1–3650 天（`--expires 90`）。过期后请求返回 401 `key_expired`，CLI 提示重新登录。
- 请求头：`Authorization: Bearer sk-chipmunk-…`。带了无效 key 一律 401，不会回退到 cookie。
- key 不能管理账号、成员和其他 key（这些只能在网页里做）。

## CLI 登录：浏览器回环 + PKCE（默认）

参照 RFC 8252（原生应用用回环地址接回调）和 RFC 7636（PKCE），与 `gh auth login --web` 同类。

```
CLI                                  浏览器                              服务端
 │ 生成 verifier、challenge=S256(verifier)、state
 │ 在 127.0.0.1:<随机端口> 起临时监听
 │ 打开 /cli/authorize?port&state&challenge&name&scope ─►│
 │                                    │ 未登录则先登录
 │                                    │ 显示「授权 <设备名> 以 <范围> 访问？」
 │                                    │ 点「授权」── POST /api/cli/authorize ──►│ 生成一次性 code（120 秒）
 │                                    │◄── { redirect: http://127.0.0.1:<port>/callback?code&state }
 │◄── 浏览器跳转到回调 ────────────────┘
 │ 校验 state
 │ POST /api/cli/token { code, verifier } ───────────────────────────────►│ S256(verifier)==challenge？
 │◄──────────────────────────────────────────── { key, info, user } ──────│ 发 key（code 作废）
 │ 存到 ~/.config/chipmunk/config.json（权限 0600）
```

要点：

- **key 不经过浏览器**：回调 URL 里只有一次性 code，进浏览器历史也没用——没有 verifier 换不出 key。
- 回调地址由服务端拼成 `http://127.0.0.1:<port>/callback`，不接受任意 URL，杜绝开放重定向；端口限 1024–65535。
- code 只能用一次，校验 verifier 之前就作废，猜错一次也会烧掉。
- state 防止别的页面把伪造的 code 塞给 CLI。

## CLI 登录：设备码（`--device`）

给 SSH 远程机、容器这类打不开浏览器、也收不到本机回调的环境，流程同 RFC 8628：

```
CLI: POST /api/cli/device {name, scope} → { deviceCode, userCode: "BCDF-GHJK", verificationUri, interval: 3, expiresIn: 600 }
CLI: 显示「在任意设备打开 <verificationUri>，输入 BCDF-GHJK」，然后每 3 秒轮询
     POST /api/cli/device/token {deviceCode} → authorization_pending / slow_down / access_denied / expired_token
用户: 在网页 /cli/device 登录、输入代码、确认 → 下一次轮询拿到 key（只发一次）
```

- `userCode` 只用 20 个不易看错的辅音字母，大小写、空格、横线都不敏感。
- `verificationUri` 优先用 `CHIPMUNK_PUBLIC_URL`，服务端在反向代理后面时要设置它。

## 审计日志

所有改变账号、权限、内容的操作，以及 Agent 用 API Key 做的查询和读取，都追加到 `audit_log`：

| 动作 | 什么时候记 |
| --- | --- |
| `auth.setup` / `auth.login` / `auth.logout` / `auth.password_changed` | 初始化、登录、退出、改密码 |
| `auth.login_failed` / `auth.login_blocked` | 用户名或密码错；失败太多被暂时拒绝（记尝试的用户名） |
| `user.created` / `user.updated` | 管理员建号；改角色、停用、改显示名、重置密码 |
| `group.created` / `updated` / `deleted` / `member_added` / `member_removed` | 用户组变化 |
| `kb.created` / `updated` / `deleted` / `member_set` / `group_set` | 知识库与成员、用户组授权 |
| `key.issued` / `key.revoked` | 发 key（网页或 CLI，含范围、限定的知识库、过期时间）、吊销 |
| `doc.created` / `doc.updated` / `doc.deleted` | 文档增删改 |
| `agent.search` / `agent.read` | 用 API Key 搜索（查询词、命中数）和读文档；网页上浏览不记 |
| `embedding.created` | 成功生成向量，记调用者、输入类型和维度，不记输入内容 |

- 每条记：时间、操作人、方式（会话 / Key / 匿名）、Key id、知识库、对象、细节、IP。
- **只追加**：数据库触发器拒绝修改；只有保留期清理会删除旧条目（`CHIPMUNK_AUDIT_RETENTION_DAYS`，默认 365 天，0 = 永久保留）。
- 不设外键：用户、Key、知识库删掉以后，记录仍在。
- 只有管理员能看和导出；导出的 CSV 把以 `=`、`+`、`-`、`@` 开头的单元格前面加 `'`，防止在表格软件里被当成公式。

## 威胁与对策一览

| 风险 | 对策 |
| --- | --- |
| 局域网里有人抢先初始化 | 初始化码只打印在服务端日志 |
| 撞库 / 暴力破解 | argon2id + 失败计数限流 |
| 数据库泄露 | 会话、key、一次性 code 都只存哈希 |
| CSRF | SameSite=Lax + Origin / Sec-Fetch-Site 校验 |
| XSS 窃取会话 | HttpOnly cookie；CSP `default-src 'self'`；Markdown 渲染经 DOMPurify |
| 授权码被截获 | PKCE；code 一次性、120 秒过期 |
| 开放重定向 | 回调只能是 127.0.0.1 回环地址 |
| key 泄露 | 网页可随时吊销；read/write 分范围；独有前缀便于扫描 |
| 明文 HTTP | 局域网 demo 默认 HTTP；生产建议放在 HTTPS 反向代理后面（会自动加 Secure） |
