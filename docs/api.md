# HTTP API

所有接口在 `/api` 下，请求和响应都是 JSON。出错时返回 `{ "error": "<错误码>", "message": "<说明>" }`，错误码见 [errors.md](errors.md)。

**机器可读的完整描述**：服务端在 `GET /api/openapi.json` 提供 OpenAPI 3.1 文档（无需登录），由路由代码生成，请求校验用的是同一份 schema；仓库里的副本是 [openapi.json](openapi.json)。网页左侧菜单「API 文档」（`/docs/api`）是它的只读浏览页，不加载任何外部资源。下表是速查。

鉴权方式（见 [auth.md](auth.md)）：**会话** = 网页 cookie；**Key** = `Authorization: Bearer sk-chipmunk-…`。

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| GET | `/health` | 无 | `{ name: "chipmunk", version, status, database, schema, … }`，CLI 用它确认地址对不对 |
| GET | `/openapi.json` | 无 | OpenAPI 3.1 文档 |
| GET | `/setup` | 无 | `{ needsSetup }` |
| POST | `/setup` | 初始化码 | `{ token, username, password, displayName? }` 创建首个管理员并登录 |
| POST | `/auth/login` | 无 | `{ username, password }` |
| POST | `/auth/logout` | 会话 | |
| GET | `/me` | 会话 / Key | `{ user, via, scope }` |
| POST | `/me/password` | 会话 | `{ current, next }` |
| GET | `/keys` | 会话 | 自己的 key 列表（不含密钥本身） |
| POST | `/keys` | 会话 | `{ name, scope, kbs?, ttlDays? }` → `{ key, info, user }`，key 只出现这一次。`kbs` 是知识库 id 或 slug 的列表，限定这把 key 只能访问它们；`ttlDays` 是有效天数（1–3650） |
| DELETE | `/keys/:id` | 会话 | 吊销 |
| POST | `/keys/self/revoke` | Key | 吊销当前这把 key（`chipmunk logout`） |
| POST | `/cli/authorize` | 会话 | `{ port, state, challenge, name, scope, kbs?, ttlDays? }` → `{ redirect }` |
| POST | `/cli/token` | 无 | `{ code, verifier }` → `{ key, info, user }` |
| POST | `/cli/device` | 无 | `{ name, scope, kbs?, ttlDays? }` → 设备码 |
| POST | `/cli/device/token` | 无 | `{ deviceCode }` → key 或 `{ error: authorization_pending … }` |
| GET | `/cli/device/:userCode` | 会话 | 待确认的设备登录 |
| POST | `/cli/device/:userCode` | 会话 | `{ approve: true / false }` |
| GET | `/users` | 管理员 | |
| POST | `/users` | 管理员 | `{ username, password, displayName?, role? }` |
| PATCH | `/users/:id` | 管理员 | `{ displayName?, role?, disabled?, password? }` |
| GET | `/overview` | 会话 | 概览页：能看到的知识库数、文档数、自己的有效 Key 数、近 7 天 Agent 搜索数（管理员看全部，其他人看自己的 Key）、最近更新的文档；管理员另有账号数、用户组数、最近动态 |
| GET | `/directory` | 会话 | 在用的账号和用户组的名字，给添加成员时选人用 |
| GET / POST | `/groups` | 管理员 | 用户组（部门）列表；POST `{ name, description? }` |
| PATCH / DELETE | `/groups/:id` | 管理员 | 改名、改说明；删除时它在各知识库上的授权一并删除 |
| GET | `/groups/:id/members` | 管理员 | |
| PUT / DELETE | `/groups/:id/members/:userId` | 管理员 | 加入 / 移出 |
| GET | `/kbs` | 会话 / Key | 我能读的知识库（含 `access`、`docCount`） |
| POST | `/kbs` | 管理员 | `{ slug, name, description? }` |
| GET / PATCH / DELETE | `/kbs/:ref` | 读 / 管理者 / 管理员 | `:ref` 可以是 id 或 slug |
| GET | `/kbs/:ref/members` | 管理者 | `{ members, groups }`：个人和用户组的角色 |
| PUT | `/kbs/:ref/members` | 管理者 | `{ userId, role: "reader" \| "editor" \| "manager" \| null }` |
| PUT | `/kbs/:ref/groups` | 管理者 | `{ groupId, role: … \| null }` |
| GET | `/kbs/:ref/docs` | 读 | 文档列表 |
| POST | `/kbs/:ref/docs` | 编辑 + write | 写笔记：JSON `{ content, title?, filename? }`；导入文件：multipart `file`（+ 可选 `title`），收 .md .markdown .txt（≤2 MB）和 .docx .pptx .pdf .html .htm .png .jpg .jpeg .gif .webp（≤`CHIPMUNK_MAX_UPLOAD_MB`，默认 50）。返回 `{ doc, images, duplicate }`：新建 201；同一知识库已有同一份文件时 200、`duplicate: true`、`doc` 是已有的那篇 |
| POST | `/kbs/:ref/docs/from-url` | 编辑 + write | `{ url, title? }` 导入一个网页（正文 + 图片，记下网址），返回同上。默认拒绝内网、本机和保留地址（`url_not_allowed`）；每次跳转和图片下载都检查并固定连接地址 |
| POST | `/embeddings` | 登录 / Key | 实验性 WeMM 4B 向量：`{ input: { type: "text", text } 或 { type: "image", base64 }, dimension? }`，返回 `{ model, revision, preprocessing, dimension, vector }`。需要配置 `CHIPMUNK_WEMM_URL`；每个服务进程同时只处理一个请求，输入不会自动入库或索引。详见 [wemm.md](wemm.md) |
| GET / PUT / DELETE | `/docs/:id` | 读 / 编辑 / 编辑 | 删除时，从它提取的图片节点一并删除 |
| GET | `/docs/:id/file` | 读 | 文档背后存的文件：导入的原文件（下载），或图片节点的图片（内联显示）。带 `sandbox` CSP，不会被当成本站页面执行 |
| GET | `/search?q&kb&limit` | 读 | `{ hits: [{ docId, kbSlug, title, snippet, score }] }`，命中部分用 «» 包住 |
| GET | `/graph?kb` | 读 | `{ nodes, links }`，见 architecture.md「知识图谱」 |
| GET | `/audit?actor&action&kb&from&to&before&limit` | 管理员 | `{ entries, next }`，新的在前；`action` 以 `.` 结尾时按前缀筛（如 `agent.`）；翻页把 `next` 作为 `before` 传回 |
| GET | `/audit/export.csv` | 管理员 | 同样的筛选条件，导出 CSV（UTF-8 带 BOM，Excel 直接打开），最多 10 万行 |

**导入的结果**（见 [ADR 0008](decisions/0008-file-import.md)）：文件转成一篇 Markdown 笔记（`kind: "note"`，`sourceType` 是 `docx` / `pptx` / `pdf` / `html` / `web` / `markdown` / `text`）；里面的每张图片成为一个图片文档（`kind: "image"`，`parentId` 指向那篇笔记），笔记里图片原来的位置换成 `[图 N：说明](/doc/<图片 id>)`。`docCount` 和搜索只算笔记。

知识库角色有三档：reader（读者）只读；editor（编辑）还能增删改文档；manager（管理者）还能管成员和设置。一个人的角色取个人角色和所在用户组角色中**最高**的那个；管理员在所有知识库上都是 manager。「读」= 任一角色；「编辑」= editor 或 manager；「管理者」= manager，且只能在网页会话里操作，API Key 不行。看不到的知识库和文档一律 404。

限定了知识库的 key，在上述权限之外再收窄到它的知识库列表；过期的 key 返回 401 `key_expired`。
