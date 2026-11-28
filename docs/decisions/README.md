# 架构决策记录（ADR）

一个决定一篇，编号递增。已发布的不改；推翻时写新的一篇，并在旧篇开头注明「已被 000N 取代」。

| 编号 | 决定 | 状态 |
| --- | --- | --- |
| [0001](0001-monorepo.md) | 服务端、网页、CLI、Skill、文档放在一个仓库 | 采纳 |
| [0002](0002-typescript-bun-pi.md) | 全部用 TypeScript；运行时 Bun；Agent 用 pi | 采纳 |
| [0003](0003-sqlite-first.md) | v0.1 存储用 SQLite（含 FTS5） | 现有实现，目标由 0009 更新 |
| [0004](0004-cli-auth.md) | CLI 用浏览器回环 + PKCE 换 API Key，设备码兜底 | 采纳 |
| [0005](0005-web-look-and-loader.md) | 网页借鉴 magpie 的设计语言和加载动画机制，换成自己的花栗鼠 | 部分被 0007 取代 |
| [0006](0006-positioning.md) | 定位为企业私有部署的 Agent 知识库：国内优先、不分版本、不做单点登录、做群机器人推送 | 采纳 |
| [0007](0007-admin-console.md) | 网页改为 Ant Design 企业后台：左侧栏 + 顶栏，花栗鼠动画默认关闭 | 采纳 |
| [0008](0008-file-import.md) | 文件与网页导入：规则提取成 Markdown，图片单独成节点（图谱默认隐藏），原文件按内容去重存储 | 采纳 |
| [0009](0009-multimodal-retrieval.md) | WeMM-Embedding 4B、LanceDB 与可追溯的 Agent 辅助分块 | 方向已定，实验中 |
