# 运维

## 配置

全部是环境变量，示例见 [`.env.example`](../.env.example)。

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `CHIPMUNK_PORT` | `4517` | 监听端口 |
| `CHIPMUNK_HOST` | `0.0.0.0` | 监听地址 |
| `CHIPMUNK_DATA_DIR` | `./data` | 数据目录：数据库在 `chipmunk.db`，导入的原文件和图片在 `files/`，备份默认放 `backups/` |
| `CHIPMUNK_PUBLIC_URL` | 无 | 浏览器和 CLI 访问本服务的地址；放在反向代理后面时要设 |
| `CHIPMUNK_AUDIT_RETENTION_DAYS` | `365` | 审计日志保留天数，`0` 为永久保留 |
| `CHIPMUNK_LOG_FORMAT` | 终端里 `text`，否则 `json` | `json` / `text` / `off` |
| `CHIPMUNK_MAX_UPLOAD_MB` | `50` | 单个上传文件的上限（Markdown / 文本另限 2 MB）；前面有反向代理的，代理的上限也要调 |
| `CHIPMUNK_IMPORT_PRIVATE_URLS` | `false` | 导入网页时是否允许访问内网、本机地址（如内网 wiki）。默认拒绝，防止借导入功能探测内网 |
| `CHIPMUNK_WEMM_URL` | 无 | 实验性 WeMM 服务地址；不设置时嵌入 API 关闭。须指向受信任服务，见 [wemm.md](wemm.md) |
| `CHIPMUNK_WEMM_TIMEOUT_MS` | `120000` | 单次 WeMM 服务调用超时，单位毫秒，必须大于 0 |

网页导入默认只连接检查过的公网地址：域名解析结果若包含内网或保留地址则拒绝，实际连接固定使用本次检查过的地址；跳转和网页图片会重新检查。HTTPS 仍使用原域名校验证书。为避免隧道绕过，默认也拒绝 IPv4 映射 IPv6、6to4 和 NAT64 等地址，使用这些地址的网站需要由管理员评估后开启 `CHIPMUNK_IMPORT_PRIVATE_URLS`。

开启该选项后，**所有有导入权限的编辑和写入 Key** 都可以让服务器访问内网、本机和保留地址，包括网页重定向和图片地址。只在确有需要且信任这些用户时开启；应按部署环境配置出站网络规则。页面和图片有大小及超时限制，压缩响应按解压后的大小计；内嵌图片与下载图片共用图片总量上限。

## 健康检查

`GET /api/health`，不需要登录：

```json
{ "name": "chipmunk", "version": "0.1.0", "status": "ok", "database": "ok", "schema": 5, "startedAt": "…", "uptimeS": 120 }
```

数据库能查询时返回 200，否则 503（`status: "degraded"`）。容器编排、负载均衡的健康检查用它。

## 日志

- 每个 API 请求一行：请求 ID、方法、路径、状态码、耗时、用户、方式（会话 / Key）。
- 每个响应都带 `X-Request-Id` 头；请求里带了合法的 `X-Request-Id`（如反向代理生成的）会沿用，方便对日志。500 错误的提示里也有请求 ID。
- JSON 格式（容器里默认）一行一个对象，可直接送进日志系统：

  ```json
  {"t":"2026-11-28T08:00:00.000Z","level":"info","msg":"request","id":"R5pCTtehfzaW","method":"GET","path":"/api/kbs","status":200,"ms":3,"user":"amy","via":"key"}
  ```

- 首次启动时的初始化码也写在日志里（JSON 格式下是 `setupCode` 字段）。

## 备份与恢复

数据都在数据目录里。备份可以在服务运行时做：

```sh
bun run backup                 # 备份到 $CHIPMUNK_DATA_DIR/backups/chipmunk-<时间>.db，文件到 backups/files/
bun run backup -- /mnt/nas     # 备份到指定目录
```

当前 SQLite 版本的备份用 `VACUUM INTO` 获取数据库快照，导入的原文件和图片增量复制到备份目录下的 `files/`（多次备份共用）。发布备份前会检查数据库完整性，以及快照中每个被引用文件的大小和 SHA-256；若在线备份期间文件被删除或文件损坏导致备份不完整，命令会失败，需重新备份。文件较多时校验会增加耗时。同步备份目录时必须把 `files/` 一起带上。建议每天定时备份一次，并把备份目录同步到另一台机器。

恢复要先停服务：

```sh
bun run restore -- /mnt/nas/chipmunk-20261128-020000.db
```

- 恢复前检查备份数据库、引用文件和目标目录已有文件的完整性；文件缺失或损坏会拒绝恢复。数据库先在临时文件中升级、核验，再原子替换；当前数据库另存为 `chipmunk.db.before-restore-<时间>`。
- 旧版本的备份恢复后会自动升级到当前的数据库结构。
- 检测到服务还在运行（预写日志在用）会拒绝；确认没在运行时可加 `--force`。

## 升级

1. 备份（见上）。
2. 换新版本，重启服务。数据库结构在启动时自动迁移（`/api/health` 里的 `schema` 是当前结构版本）。
3. 迁移只向前；要回退版本，用升级前的备份恢复。
