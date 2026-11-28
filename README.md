<div align="center">

<img src="apps/web/public/chipmunk-forager.svg" width="96" alt="chipmunk">

# 花栗鼠知识库 Chipmunk

### 企业私有部署的 Agent 知识库。

企业把内部资料收进来，按权限分给员工和员工的 AI Agent 使用。
Claude Code、Codex 等 Agent 通过命令行和 Skill 查询、添加，每把 Key 权限独立、可吊销，Skill 要求 Agent 回答时注明出处。

**简体中文** · [English](README.en.md)

<img src="docs/images/home.png" width="860" alt="概览">

</div>

> **状态：M1 企业底座已完成。** 账号、用户组与三档权限、限定范围的 API Key、审计日志、Docker 部署、企业后台界面、OpenAPI 文档已经可用。
> **M2 入库进行中：** Word、PowerPoint、PDF、网页、图片已经能导入。OCR、入库任务队列、和已有知识的自动关联、MCP、语义检索、邮件和飞书 / 钉钉推送在[路线图](docs/roadmap.md)上。
> **检索方向：**采用 WeMM-Embedding 4B 和 LanceDB，结合可追溯的 Agent 分块与上下文精修。模型推理服务和图文检索已有[实验接入](docs/wemm.md)，尚未接入现有入库 / 搜索；当前业务数据仍在 SQLite，数据库迁移尚未完成。详见 [ADR 0009](docs/decisions/0009-multimodal-retrieval.md)。

## 能做什么

**给 Agent 用**
- **像 `gh auth login` 一样登录**：`chipmunk login` 打开浏览器，你点授权，命令行拿到自己的 API Key（回环回调 + PKCE；没有浏览器的机器用设备码）。
- **最小权限的 Key**：分只读和读写，可以只给某几个知识库、设过期时间，随时吊销。Key 的权限永远不超过它的主人。
- **OpenAPI**：`/api/openapi.json` 由路由代码生成，后台有只读的「API 文档」页；自己写脚本或集成也方便。
- **Skill**：`chipmunk skill install` 把 `SKILL.md` 装进 Claude Code、Codex 和 `~/.agents/skills`，让 Agent 先查再答、注明出处。

**给企业管**
- **组织与权限**：账号由管理员创建；按部门建用户组；知识库有读者、编辑、管理者三档角色，可以授给个人或整个用户组。搜索、图谱、API 都只看得到有权读的内容。
- **审计日志**：登录、账号与权限变更、Key 的发放和吊销、文档增删改，以及 Agent 的每次搜索和读取，全部只追加记录，可筛选、可导出。
- **企业后台**：Ant Design 界面，左侧菜单按角色显示；默认中文，可切英文；浅色 / 深色。

**知识本身**
- **从现有资料导入**：Word（.docx）、PowerPoint（.pptx）、PDF、网页（给网址或 .html）、Markdown、文本和图片。文字转成 Markdown（标题、列表、表格、PPT 每页一节、PDF 标页码）；文件里的每张图片单独成为一个图片节点，原来的位置换成指向它的链接。原文件按内容去重保存、可下载。
- **会互相链接的笔记**：Markdown 加 `[[双链]]`、相关笔记、仿 Obsidian 的关系图（图片节点默认隐藏，一键显示）。
- **中英文都能搜**：SQLite FTS5 trigram 索引，不需要中文分词器。

**部署和运维**
- **一个容器、一个数据卷**：Docker 镜像（amd64 / arm64）、公开的 Compose 文件和可审计的安装脚本；在线备份、健康检查、JSON 日志。

<table>
<tr>
<td width="50%"><img src="docs/images/kb.png" alt="知识库"></td>
<td width="50%"><img src="docs/images/access.png" alt="成员与权限"></td>
</tr>
<tr>
<td align="center"><sub>知识库</sub></td>
<td align="center"><sub>成员与权限：按用户组授权</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/images/agents.png" alt="Agent 接入"></td>
<td width="50%"><img src="docs/images/audit.png" alt="审计日志"></td>
</tr>
<tr>
<td align="center"><sub>Agent 接入：限定范围、会过期的 Key</sub></td>
<td align="center"><sub>审计日志</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/images/import.png" alt="导入的 Word 文档"></td>
<td width="50%"><img src="docs/images/graph-images.png" alt="显示图片节点的图谱"></td>
</tr>
<tr>
<td align="center"><sub>导入的 Word：图片成为节点，原位置是链接</sub></td>
<td align="center"><sub>图谱：打开「显示图片」后的图片节点</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/images/doc.png" alt="笔记"></td>
<td width="50%"><img src="docs/images/graph.png" alt="图谱"></td>
</tr>
<tr>
<td align="center"><sub>笔记与双链</sub></td>
<td align="center"><sub>笔记图谱</sub></td>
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
