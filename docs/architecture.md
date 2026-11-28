# 架构

> 状态：v0.2 开发中。本文描述**现在已有的**和**已定的规划**，规划部分标注「规划」。

## 一句话

Chipmunk（花栗鼠知识库）是企业私有部署的 Agent 知识库（定位见 [ADR 0006](decisions/0006-positioning.md)）。管理员把资料放进来，系统整理成可检索、带双链的笔记；人用网页看和管，Agent 装上 Skill 后通过 CLI 查询和提交。

## 组件

```
                 ┌──────────────────────── 局域网 / 自托管 ────────────────────────┐
                 │                                                                  │
  浏览器 ───────►│  apps/web (React)  ──同源──►  apps/server (Bun + Hono)           │
  (管理员/成员)  │   登录、知识库、搜索、图谱、       │                             │
                 │   API Key、CLI 授权页             ├── SQLite（账号、权限、文档、FTS5）│
                 │                                    ├── data/files（原文件与图片）    │
  Agent ──Skill──► packages/cli (chipmunk) ──API Key──┤                                 │
  (Claude Code,  │   login / search / doc …          └── 入库任务（pi Agent，规划）    │
   Codex, pi …)  │                                                                  │
                 └──────────────────────────────────────────────────────────────────┘
```

| 目录 | 作用 |
| --- | --- |
| `apps/server` | HTTP API、鉴权、存储；生产时同时托管 `apps/web` 的构建产物，一个进程就够 |
| `apps/web` | 管理与浏览界面 |
| `packages/sdk` | 前后端和 CLI 共用的类型、API 客户端 |
| `packages/cli` | `chipmunk` 命令行，编译成单个可执行文件 |
| `skills/chipmunk` | 给 Agent 的 Skill：什么时候查、怎么查、怎么提交 |

## 数据模型（v0.1）

```
users ─┬─< sessions          浏览器会话，只存 cookie 的 SHA-256
       ├─< api_keys          sk-chipmunk-…，只存 SHA-256，可吊销，read / write 两种范围
       ├─< kb_members >─┐    某人对某个知识库的角色：reader / editor / manager
       ├─< group_members >─ groups ─< kb_group_grants >─┤   用户组（部门）对知识库的角色
       │                                                │
knowledge_bases ────────────────────────────────────────┘
       └─ kb_access（视图）   每人在每个库上的实际角色 = 个人与所在组的最高者
api_keys ─< api_key_kbs      限定了知识库的 key 能访问哪些库；key 可设 expires_at
       └─< documents ── documents_fts（FTS5 trigram 全文索引，触发器维护）
             │  kind: note / image；parent_id：图片取自哪篇文档（随它删除）
             └─> files           原文件和图片，按 SHA-256 存在 data/files/ab/<sha>，同一份只存一次
auth_codes / device_codes    CLI 登录过程中的一次性凭证
```

权限规则：

- `admin` 可以读写所有知识库、管理账号、用户组和成员；`member` 只能看到自己或所在用户组被授权的知识库：`reader` 只读，`editor` 可增删改文档，`manager` 还能管这个库的成员和设置。
- 权限过滤**写在检索 SQL 里面**（`readableKbFilter`，基于 `kb_access` 视图，限定了知识库的 key 再叠加 `api_key_kbs`），不是查完再筛；看不到的知识库，在搜索、图谱、文档接口里都等同于不存在（返回 404 而不是 403，不泄露存在性）。
- API Key 的权限 = 所属用户的权限，再叠加 key 的范围：`read` 只能读，`write` 才能增改文档。账号、成员、Key 的管理只能在网页会话里做。

## 检索（v0.1）

- SQLite FTS5，`trigram` 分词：任何 ≥3 个字符的子串都能命中，中文不需要分词器。
- 少于 3 个字符的查询（中文常见，如「光伏」）退回 `LIKE` 子串扫描，标题命中排前。
- 排序用 `bm25`，标题权重 5、正文 1。

## 知识图谱（v0.1）

仿 Obsidian：每篇文档一个节点，文档里的 `[[双链]]`（支持 `[[标题|别名]]`、`[[标题#小节]]`）是边；指向不存在笔记的链接画成淡色的「幽灵节点」。链接先在同一知识库内按标题解析，再到用户可读的其他库。

导入产生的图片也是节点（`kind: "image"`），和来源文档之间靠 `[文字](/doc/<id>)` 链接连边。网页上的图谱默认隐藏图片节点，打开「显示图片」后画成小方块。

## 导入（v0.2，见 [ADR 0008](decisions/0008-file-import.md)）

```
上传文件 / 给一个网址
→ 按扩展名选提取器（规则，不花 token）
    .md .txt        原样
    .docx           mammoth → HTML → Turndown → Markdown
    .pptx           读 OOXML：每页一节（标题、要点、表格、图片、备注）
    .pdf            unpdf：逐页文字 + 该页图片（像素编码成 PNG），标出页码
    .html / 网址    Readability 取正文 → Turndown；网页图片按同样的地址检查下载
    图片            直接成为一个图片节点
→ 原文件按 SHA-256 存一份；同一知识库已有同一份文件 → 返回已有文档
→ 一个事务里写入：正文笔记 + 每张图片一个图片节点
    正文里图片的位置 → [图 N：说明](/doc/<图片节点>)
    图片节点 → ![说明](/api/docs/<id>/file) + 出自 [正文](/doc/<正文>)
```

代码在 `apps/server/src/ingest/`：每种格式一个提取器，都返回「带图片占位符的 Markdown + 图片列表」，`importer.ts` 负责落库和换链接。以后接 OCR、多模态描述、MinerU，只是多一个提取器或在 importer 前多一步。

## 入库流水线（规划）

思路：大模型只做**抽取**（输出短 JSON），笔记和双链由程序生成，省 token 也更可复现。参考 Karpathy 的「LLM Wiki」做法、Anthropic 的 [Contextual Retrieval](https://www.anthropic.com/news/contextual-retrieval)、[HippoRAG](https://arxiv.org/abs/2405.14831)。

```
上传文件 → 提取（规则，不花 token）
  PDF/docx → 文本 + 图片；图片 → 多模态模型描述；视频 → 音频转写 + 关键帧
→ 结构切分（按标题、段落、时间段），每段一个稳定 ID（不花 token）
→ 复杂文档按需用 Agent 分组、补全检索上下文；保留原文、来源与回退
→ pi Agent（pi-agent-core）每篇只输出短 JSON：摘要、概念、关系、出处段落
→ 事实表（概念、提及、关系）+ 段落向量（本地 embedding 模型）
→ 程序生成「概念笔记」与 [[双链]] → 图谱里多出概念节点
```

- Agent 只拿到受控工具（读这份文档、提交拆分方案），不给 shell 和文件系统。
- 任务的持久化与重试由服务端自己的任务表负责（`pi-durable` 仍是实验性的）。
- 嵌入模型目标为 WeMM-Embedding 4B，存储目标为 LanceDB；向量记录模型和版本，换模型 / 预处理 / 维度时重建。现有服务仍使用 SQLite，迁移和真实模型接入未完成；实验组件与约束见 [ADR 0009](decisions/0009-multimodal-retrieval.md)。

## 部署形态

一个 Bun 进程（API + 静态网页）+ 一个数据目录（`CHIPMUNK_DATA_DIR`，含 SQLite 和 `files/`）。备份见 [operations.md](operations.md)；有 Docker 镜像，见 [deploy.md](deploy.md)。
