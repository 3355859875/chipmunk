<div align="center">

<img src="apps/web/public/chipmunk-forager.svg" width="96" alt="chipmunk">

# 花栗鼠知识库 Chipmunk

### 企业私有部署的 Agent 知识库。

企业把内部资料收进来，按权限分给员工和员工的 AI Agent 使用。
Claude Code、Codex 等 Agent 通过命令行和 Skill 查询、添加，每把 Key 权限独立、可吊销，Skill 要求 Agent 回答时注明出处。

**简体中文** · [English](README.en.md)

<img src="docs/images/home.png" width="860" alt="知识库">

</div>

> **状态：v0.1 demo，正在做 M1 企业底座。** 账号与权限、CLI 登录、Markdown 笔记、全文检索、笔记图谱已经可用。
> 文件入库（PDF、图片、视频）、语义检索、投稿审核在[路线图](docs/roadmap.md)上。

## 能做什么

- **带权限的知识库**：管理员建知识库，决定谁能读、谁能改。搜索、图谱、API 都只看得到你有权读的内容。
- **会互相链接的笔记**：Markdown 加 `[[双链]]`、相关笔记列表、仿 Obsidian 的关系图（还没写的笔记显示为淡色的幽灵节点）。
- **中英文都能搜**：SQLite FTS5 trigram 索引，不需要中文分词器。
- **Agent 像 `gh auth login` 一样登录**：`chipmunk login` 打开浏览器，你点授权，命令行拿到自己的 API Key（回环回调 + PKCE；没有浏览器的机器用设备码）。Key 分只读和读写，随时可以吊销。
- **给 Agent 的 Skill**：`chipmunk skill install` 把 `SKILL.md` 装进 Claude Code、Codex 和 `~/.agents/skills`（pi 等），教它们先查再答、注明出处。
- **一个进程、一个数据目录**：Bun + SQLite，备份就是复制目录。

<table>
<tr>
<td width="50%"><img src="docs/images/graph.png" alt="笔记图谱"></td>
<td width="50%"><img src="docs/images/loader.png" alt="加载时花栗鼠在骨架条上跳"></td>
</tr>
<tr>
<td align="center"><sub>笔记图谱</sub></td>
<td align="center"><sub>加载慢时，花栗鼠在骨架条上跳</sub></td>
</tr>
</table>

## 快速开始

用 Docker（推荐，详见 [部署文档](docs/deploy.md)）：

```sh
curl -fsSL https://raw.githubusercontent.com/3355859875/chipmunk/main/scripts/install.sh | sh
```

脚本公开在 [`scripts/install.sh`](scripts/install.sh)，只检查 Docker、写入 `docker-compose.yml`、启动容器并打印初始化码。

从源码运行，需要 [Bun](https://bun.sh) 1.4+：

```sh
git clone <本仓库地址> chipmunk && cd chipmunk
bun install
bun run build      # 构建网页和 chipmunk 命令行
bun run start      # 在 :4517 提供 API 和网页
```

第一次启动会打印**初始化码**。打开 `http://<主机>:4517/setup`，输入初始化码，创建管理员。配置都是环境变量，见 [`.env.example`](.env.example)。

### 接入 Agent

```sh
packages/cli/dist/chipmunk login --server <主机>:4517     # 在浏览器里点授权
packages/cli/dist/chipmunk skill install                  # 装进 Claude Code、Codex、~/.agents
chipmunk search "回滚" --json                             # Agent 会这样查
```

要让它能添加笔记，加 `--scope write`；没有浏览器的机器加 `--device`。详见 [docs/cli.md](docs/cli.md)。

## 文档

[架构](docs/architecture.md) · [鉴权](docs/auth.md) · [API](docs/api.md) · [错误码](docs/errors.md) · [命令行与 Skill](docs/cli.md) · [网页设计](docs/ui.md) · [部署](docs/deploy.md) · [运维](docs/operations.md) · [开发](docs/development.md) · [路线图](docs/roadmap.md) · [决策记录](docs/decisions/)

欢迎提 Issue 和 PR，请先看 [CONTRIBUTING.md](CONTRIBUTING.md)；安全问题请按 [SECURITY.md](SECURITY.md) 私下报告。

## 致谢

- [magpie](https://github.com/yetone/magpie)：网页的外观，以及「加载时小动物在骨架条上跳」的创意（MIT，见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)）。
- [pi](https://github.com/badlogic/pi-mono)：计划用于文档入库的 Agent 工具包。

## 许可证

[MIT](LICENSE)
