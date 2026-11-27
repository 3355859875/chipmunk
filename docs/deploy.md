# 部署

推荐用 Docker。镜像里是服务端加构建好的网页，一个容器就够；数据在 `/data` 卷里。

## 系统要求

- Linux（x86_64 或 arm64）或 macOS，Docker 20.10+，Docker Compose v2（`docker compose` 命令）
- 1 核 1 GB 内存起步；磁盘按资料量估，数据库和原始文件都在数据卷里
- 一个端口（默认 4517）。对外提供服务时建议放在 HTTPS 反向代理后面，并设置 `CHIPMUNK_PUBLIC_URL`

## 一行安装

```sh
curl -fsSL https://raw.githubusercontent.com/3355859875/chipmunk/main/scripts/install.sh | sh
```

脚本[公开在仓库里](../scripts/install.sh)，建议先读一遍。它只做三件事：检查 Docker 和 Compose（**不会**替你安装）；在 `~/chipmunk` 写入 `docker-compose.yml` 和 `.env`；启动容器并打印首次初始化码。下载全程校验 TLS 证书。再运行一次就是升级。

可用环境变量调整：`CHIPMUNK_DIR`（安装目录）、`CHIPMUNK_VERSION`（镜像版本，默认 latest）、`CHIPMUNK_IMAGE`（镜像地址，用镜像站时改它）、`CHIPMUNK_PORT`。

## 手动用 Compose

```sh
mkdir chipmunk && cd chipmunk
curl -fsSLO https://raw.githubusercontent.com/3355859875/chipmunk/main/docker-compose.yml
docker compose up -d
docker compose logs chipmunk | grep setupCode     # 首次初始化码
```

打开 `http://<主机>:4517/setup`，输入初始化码，创建管理员。其他设置写在同目录的 `.env` 里，变量见 [operations.md](operations.md)。

## 国内网络

镜像发布在 GitHub Container Registry（`ghcr.io`），国内拉取可能很慢。可以：

- 用 Docker 镜像加速或公司内部的镜像仓库：把镜像推到自己的仓库（如阿里云容器镜像服务），`.env` 里设置 `CHIPMUNK_IMAGE=<你的仓库>/chipmunk`；
- 或者从源码构建：

  ```sh
  git clone https://github.com/3355859875/chipmunk && cd chipmunk
  docker build -t chipmunk:local .
  # 部署目录的 .env 里：
  # CHIPMUNK_IMAGE=chipmunk
  # CHIPMUNK_VERSION=local
  ```

## 升级

```sh
cd ~/chipmunk
docker compose exec chipmunk bun apps/server/src/admin.ts backup   # 先备份，备份在数据卷的 /data/backups
docker compose pull && docker compose up -d
```

数据库结构在启动时自动迁移。固定版本：`.env` 里设置 `CHIPMUNK_VERSION=0.2.0`。

## 备份与恢复（Docker）

```sh
# 备份，并拷到宿主机
docker compose exec chipmunk bun apps/server/src/admin.ts backup
docker compose cp chipmunk:/data/backups ./backups

# 恢复：停服务，用一个临时容器把备份放回去
docker compose stop chipmunk
docker compose run --rm -v "$PWD/backups:/restore" chipmunk \
  bun apps/server/src/admin.ts restore /restore/chipmunk-20261128-020000.db
docker compose start chipmunk
```

备份和恢复的细节见 [operations.md](operations.md#备份与恢复)。

## 发布镜像（维护者）

推一个 `v0.2.0` 这样的 tag，GitHub Actions 会构建 amd64 和 arm64 两种架构，推到 `ghcr.io/3355859875/chipmunk:0.2.0`、`:0.2`、`:latest`。第一次发布后在 GitHub 的 Packages 设置里确认镜像是公开的。每个 PR 都会构建一次镜像，并启动它检查健康接口。
