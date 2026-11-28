# 错误码

出错时 API 返回 HTTP 状态码和 `{ "error": "<错误码>", "message": "<英文说明>" }`。程序（网页、CLI、Agent）应该**按错误码判断**，`message` 只给人看、可能会改。网页把错误码翻译成中英文提示，没翻译的回退到 `message`。

错误码只增不改：已发布的码不改名、不改含义。新增的码要加进这张表，`apps/server/test/errors.test.ts` 会检查代码里用到的每个码都在表里、表里没有已经不用的码。

## 通用

| 错误码 | HTTP | 含义 | 怎么办 |
| --- | --- | --- | --- |
| `invalid_body` | 400 / 415 | 请求体不是 JSON 对象（400），或这个接口不收这种 `content-type`（415） | 检查 `content-type` 和请求体 |
| `invalid_field` | 400 | 某个字段缺失、类型或格式不对；`message` 写明是哪个字段 | 按 `message` 修正 |
| `unauthorized` | 401 | 没登录、会话过期，或 API Key 无效 / 已吊销 | 重新登录；CLI 运行 `chipmunk login` |
| `forbidden` | 403 | 登录了但没有权限（如读者想写、Key 想管理账号、跨站请求） | 找管理员或知识库管理者授权 |
| `not_found` | 404 | 对象不存在，**或者你没有权限看到它**（不泄露是否存在） | 检查 id / slug 和自己的权限 |
| `internal` | 500 | 服务端内部错误 | 看服务端日志 |
| `embedding_unavailable` | 503 | WeMM 服务未配置、不可用或返回的模型版本 / 向量不符合要求 | 检查服务配置和日志 |
| `embedding_busy` | 429 | 当前已有嵌入请求正在处理 | 等待后重试 |

## 账号与登录

| 错误码 | HTTP | 含义 | 怎么办 |
| --- | --- | --- | --- |
| `already_set_up` | 409 / 400 | 已经有管理员了，不能再初始化 | 直接登录 |
| `too_many_attempts` | 429 | 同一 IP 加用户名 15 分钟内失败太多次 | 等几分钟再试 |
| `username_taken` | 409 | 用户名已被占用（不区分大小写） | 换一个 |
| `last_admin` | 409 | 这样改会让系统没有可用的管理员 | 先把别人设为管理员 |
| `self_disable` | 409 | 不能停用自己 | 让另一位管理员操作 |
| `group_name_taken` | 409 | 用户组重名（不区分大小写） | 换一个名字 |

## API Key 与 CLI 登录

| 错误码 | HTTP | 含义 | 怎么办 |
| --- | --- | --- | --- |
| `key_expired` | 401 | API Key 已过期 | 重新 `chipmunk login`，或在网页上新建 |
| `invalid_kb` | 400 | 想把 Key 限定到一个你读不到的知识库 | 检查知识库 slug 和自己的权限 |
| `not_a_key` | 400 | 这个接口要用 API Key 调用（如 `/keys/self/revoke`） | 用 Key 调用 |
| `invalid_grant` | 400 | CLI 登录的授权码或设备码错误、已用过或已过期；或用户已被停用 | 重新运行 `chipmunk login` |
| `authorization_pending` | 400 | 设备码登录：还没有人在网页上确认 | 按 `interval` 继续轮询 |
| `slow_down` | 400 | 设备码登录：轮询太快 | 把间隔加 2 秒 |
| `access_denied` | 400 | 设备码登录：网页上点了拒绝 | 结束 |
| `expired_token` | 400 | 设备码登录：设备码过期 | 重新开始 |

## 知识库与文档

| 错误码 | HTTP | 含义 | 怎么办 |
| --- | --- | --- | --- |
| `slug_taken` | 409 | 知识库 slug 已被占用 | 换一个 |
| `unsupported_type` | 400 | 不支持的文件类型。收：.md .markdown .txt .docx .pptx .pdf .html .htm .png .jpg .jpeg .gif .webp；旧版 .doc / .ppt、表格（.xlsx / .csv）、SVG 不收 | 按 `message` 转换后再传 |
| `too_large` | 413 | Markdown / 文本超过 2 MB，其他文件超过上传上限（`CHIPMUNK_MAX_UPLOAD_MB`，默认 50），或从文件里提取出的文字超过 10 MB | 拆分后再传 |
| `extract_failed` | 422 | 文件读不出来：损坏、加密，或者内容和扩展名不符；网址给的不是网页，或网页上没有正文 | 用 Office / PDF 阅读器打开确认，另存一份再传 |
| `url_not_allowed` | 400 | 网址不能导入：不是 http(s)，带用户名密码，或指向内网 / 本机地址（服务端没开 `CHIPMUNK_IMPORT_PRIVATE_URLS`） | 换公网地址；导入内网页面请管理员开启该配置 |
| `fetch_failed` | 502 | 抓取网页失败：域名解析不了、连不上、超时、对方返回错误或页面太大 | 确认网址能在服务器上打开 |
