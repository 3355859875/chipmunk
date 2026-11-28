# 路线图

进度以 GitHub Issues / Milestones 为准，这里只写方向。定位见 [ADR 0006](decisions/0006-positioning.md)。

## v0.1 demo（已完成）

- [x] 首次初始化、账号、网页会话、API Key
- [x] CLI 登录：浏览器回环 + PKCE、设备码
- [x] 知识库、成员权限（reader / editor）
- [x] Markdown / 文本文档上传，全文检索（中文可用）
- [x] Obsidian 式文档双链图谱
- [x] 网页 + 花栗鼠加载动画
- [x] `chipmunk` CLI + Agent Skill

## M1 企业底座（v0.2，已完成）

- [x] 部门 / 用户组；知识库角色三档（管理者 / 编辑 / 只读），可按用户组授权
- [x] API Key 限定到指定知识库、可设过期时间
- [x] 审计日志：登录、账号与权限变更、Key 的发放与吊销、文档增删、Agent 查询
- [x] 错误码表（`docs/errors.md`），前端按错误码显示中英文提示
- [x] 运维：`/api/health` 带版本与数据库状态、JSON 结构化日志、数据目录备份 / 恢复命令
- [x] Docker 镜像（amd64 + arm64）、公开的 `docker-compose.yml`、可审计的一行安装脚本
- [x] OpenAPI 文档自动生成（`/api/openapi.json`，网页「API 文档」）
- [x] 网页改为 Ant Design 企业后台（[ADR 0007](decisions/0007-admin-console.md)）：左侧栏 + 顶栏、概览页、成员与部门、审计日志、系统设置
- [x] 端到端测试（Playwright）进 CI

## M2 入库（v0.3）

- [x] 原始文件存储、去重（内容哈希），可下载原文件（[ADR 0008](decisions/0008-file-import.md)）
- [x] Word / PowerPoint / PDF / HTML / 图片导入：提取文字转 Markdown，图片单独成为图片节点，原位置换成链接；图谱默认隐藏图片
- [x] 单个网页 URL 导入（正文 + 图片，默认拒绝内网地址）
- [ ] 图片交给 OCR / 多模态模型描述；扫描版 PDF 识别文字；视频转写 + 关键帧
- [ ] 入库任务表：排队、重试、进度在网页上可见（目前在请求里同步完成）
- [ ] 按结构生成可溯源迷你块，按需用 Agent 分组 / 精修并保留原文；Markdown 迷你块、校验和按单元回退已有实验组件，尚未接入入库（[ADR 0009](decisions/0009-multimodal-retrieval.md)）
- [ ] 导入的内容和已有知识做关联：pi Agent 结构切分后抽取摘要、概念、关系、出处
- [ ] Sitemap 批量导入、robots.txt、限速

## M3 Agent 接入（v0.4）

- [ ] MCP Server（Streamable HTTP，API Key 鉴权）
- [ ] 检索结果带段落级出处；Skill 要求 Agent 引用
- [ ] WeMM-Embedding 4B 图文向量、LanceDB 关键词 + 向量混合检索、重排序；模型服务与向量检索链路已有实验接入，生产检索尚未接入（[试运行](wemm.md)）
- [ ] 从 SQLite 向 LanceDB 迁移业务存储：先验证唯一性、事务、并发、权限、中文检索、审计及恢复，再在副本上演练迁移和回滚
- [ ] Agent 查询统计与「知识缺口」（查不到结果的问题）

## M4 通知推送（v0.5）

- [ ] 通知模块：事件 → 渠道，发送记录与失败重试
- [ ] 渠道：邮箱（SMTP）、飞书群机器人、钉钉群机器人（Webhook + 签名）
- [ ] 事件：入库完成 / 失败、知识缺口周报、安全事件（新管理员、权限变更、Key 即将过期、登录被锁定）
- [ ] 后台「通知」页：配置渠道、勾选事件、发送测试消息

## 以后

- 投稿与审核：成员和 Agent 提交的内容进待审队列，有新稿件时通知
- 飞书 / 钉钉 / 语雀 / Confluence 文档导入
- 概念节点与局部图、导出为 Obsidian vault
- 签名发布
- 网页端给人用的 AI 问答

## 不做

对外门户站与主题、SEO、版本分档、默认遥测、企业单点登录（LDAP、OIDC、飞书 / 钉钉 / 企业微信扫码）。理由见 ADR 0006。
