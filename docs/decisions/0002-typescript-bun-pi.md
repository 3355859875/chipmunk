# 0002 TypeScript + Bun + pi

- 日期：20261127
- 状态：采纳

## 决定

- 服务端、网页、CLI 全部用 TypeScript，一套类型（`packages/sdk`）前后端和 CLI 共用。
- 运行时与包管理用 Bun：内置 SQLite、密码哈希（argon2id）、测试、`bun build --compile` 出单文件 CLI，少装很多依赖。
- 入库时的 Agent（切分、抽取）用 pi（`@earendil-works/pi-ai`、`pi-agent-core`）。

## 风险与对策

- pi 官方只承诺 Node 22.19+。接入 pi 之前先做最小验证：在 Bun 上跑通「Agent + 一次工具调用 + 流式输出」。不通就让入库 worker 单独跑在 Node 上，其余不变。
- pi 迭代快、`pi-durable` 是实验性的：版本锁定，并包在自己的接口（如 `Extractor`）后面；任务持久化用自己的表。
- pi-ai 没有 embeddings 接口：embedding 走本地模型，单独封装。
- 复杂 PDF、扫描件是 TS 生态的弱项：提取器做成接口，以后可以挂一个 Python 服务（如 MinerU）。
