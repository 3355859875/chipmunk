# 0003 先用 SQLite

- 日期：20261127
- 状态：现有实现；目标方向已被 [ADR 0009](0009-multimodal-retrieval.md) 更新，迁移尚未完成

## 背景

讨论时提过 Postgres + pgvector。

## 决定

v0.1 用 SQLite（`bun:sqlite`，WAL 模式），全文检索用 FTS5 trigram。所有 SQL 集中在 `apps/server/src/store/`。

## 理由

- 目标部署是局域网里的一台机器、几个到几十个用户：SQLite 足够，而且零运维——部署 = 一个进程 + 一个数据目录，备份 = 复制目录。
- FTS5 trigram 让中文全文检索开箱即用，不需要分词器。
- 权限过滤写在 SQL 里，换数据库时只改 `store/`。

## 重新评估的时机

做向量检索（v0.3）时，在 sqlite-vec 和 Postgres + pgvector 之间选，那时写新的 ADR。多进程 worker 并发写入出问题时也要重新评估。
