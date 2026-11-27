# 0001 一个仓库

- 日期：20261127
- 状态：采纳

## 背景

最初设想三个仓库：服务端、Skill、文档。

## 决定

放在一个 monorepo：`apps/server`、`apps/web`、`packages/cli`、`packages/sdk`、`skills/chipmunk`、`docs/`，用 Bun workspaces。

## 理由

- 早期 API 变化快，服务端、CLI、Skill、文档必须同一个提交里一起改，分仓库会天天对版本。
- Skill 里写的是「怎么调用 CLI」，两者版本必须一致。
- magpie 也是这样：文档在主仓库 `docs/`，官网在 `site/`；只有社区插件单独成仓库。

## 以后什么时候拆

Skill 需要社区单独贡献、或要被 `skills add` 之类的工具直接按仓库安装时，再把 `skills/` 镜像到独立仓库。
