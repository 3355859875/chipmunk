# HTTP API

所有接口在 `/api` 下，请求和响应都是 JSON。出错时返回 `{ "error": "<代码>", "message": "<说明>" }`。

鉴权方式（见 [auth.md](auth.md)）：**会话** = 网页 cookie；**Key** = `Authorization: Bearer sk-chipmunk-…`。

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| GET | `/health` | 无 | `{ name: "chipmunk", version }`，CLI 用它确认地址对不对 |
| GET | `/setup` | 无 | `{ needsSetup }` |
| POST | `/setup` | 初始化码 | `{ token, username, password, displayName? }` 创建首个管理员并登录 |
| POST | `/auth/login` | 无 | `{ username, password }` |
| POST | `/auth/logout` | 会话 | |
| GET | `/me` | 会话 / Key | `{ user, via, scope }` |
| POST | `/me/password` | 会话 | `{ current, next }` |
| GET | `/keys` | 会话 | 自己的 key 列表（不含密钥本身） |
| POST | `/keys` | 会话 | `{ name, scope }` → `{ key, info, user }`，key 只出现这一次 |
| DELETE | `/keys/:id` | 会话 | 吊销 |
| POST | `/keys/self/revoke` | Key | 吊销当前这把 key（`chipmunk logout`） |
| POST | `/cli/authorize` | 会话 | `{ port, state, challenge, name, scope }` → `{ redirect }` |
| POST | `/cli/token` | 无 | `{ code, verifier }` → `{ key, info, user }` |
| POST | `/cli/device` | 无 | `{ name, scope }` → 设备码 |
| POST | `/cli/device/token` | 无 | `{ deviceCode }` → key 或 `{ error: authorization_pending … }` |
| GET | `/cli/device/:userCode` | 会话 | 待确认的设备登录 |
| POST | `/cli/device/:userCode` | 会话 | `{ approve: true / false }` |
| GET | `/users` | 管理员 | |
| POST | `/users` | 管理员 | `{ username, password, displayName?, role? }` |
| PATCH | `/users/:id` | 管理员 | `{ displayName?, role?, disabled?, password? }` |
| GET | `/kbs` | 会话 / Key | 我能读的知识库（含 `access`、`docCount`） |
| POST | `/kbs` | 管理员 | `{ slug, name, description? }` |
| GET / PATCH / DELETE | `/kbs/:ref` | 读 / 管理员 / 管理员 | `:ref` 可以是 id 或 slug |
| GET / PUT | `/kbs/:ref/members` | 管理员 | PUT `{ userId, role: "reader" \| "editor" \| null }` |
| GET | `/kbs/:ref/docs` | 读 | 文档列表 |
| POST | `/kbs/:ref/docs` | 编辑 + write | JSON `{ content, title?, filename? }`，或 multipart `file`（.md/.markdown/.txt，≤2 MB） |
| GET / PUT / DELETE | `/docs/:id` | 读 / 编辑 / 编辑 | |
| GET | `/search?q&kb&limit` | 读 | `{ hits: [{ docId, kbSlug, title, snippet, score }] }`，命中部分用 «» 包住 |
| GET | `/graph?kb` | 读 | `{ nodes, links }`，见 architecture.md「知识图谱」 |

「读」= 管理员，或该知识库的 reader / editor；「编辑」= 管理员或 editor。看不到的知识库和文档一律 404。
