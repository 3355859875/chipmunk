# WeMM-Embedding 4B 接入与试运行

当前接入包括一个独立的 Python 推理服务、Bun 客户端和一个连接 LanceDB 的实验性检索流程。模型、客户端和索引均固定到腾讯 `tencent/WeMM-Embedding-4B` 的修订 `41a4fafdd26252ddff05c025413af7e61e26f08e`，使用 `transformers==5.2.0`、`qwen-vl-utils==0.0.14` 和图片 patch size 16。完整向量为 2560 维，也可选 64、128、256、512、1024；截断后重新 L2 归一化。

**当前状态：**模型服务与客户端已有实现，Chipmunk 可通过可选的嵌入 API 调用它；图文检索流程仍是实验性的：尚未接入网页 / CLI 的正式入库和搜索；原业务数据仍在 SQLite。LanceDB 实验索引只追加，尚无去重、更新、删除、任务队列及完整的权限生命周期，不应放正式资料。向量表按模型修订、预处理版本及维度隔离；这些变化时要重新生成向量。

20261128 验证：本机 Apple Silicon、16 GB 内存，已离线加载固定修订的真实 4B 权重（约 9.6 GiB），使用 PyTorch 2.15.0、MPS 和 `PYTORCH_ENABLE_MPS_FALLBACK=1`。单条文本和一张测试图像均返回 2560 维、L2 范数约 1 的向量；本次测得耗时分别约 9.2 秒和 4.0 秒，包含当次运行时开销，不作为性能基准。真实模型 + 临时 LanceDB 的冒烟测试通过，含受限知识库过滤；Chipmunk `/api/embeddings` 调用真实服务也返回 200 和 2560 维向量。加载期间系统交换空间曾使用约 6 GiB（含其他进程），实际部署需预留内存。CUDA、Docker 及其他机器仍未实测。

在一个查询的小样例中，“维修逆变器前应该做什么？”对检修文本、测试图片、无关猫文本的余弦距离分别约为 0.194、0.828、0.949（越小越近）；这只是链路冒烟测试，不代表整体检索质量。此前只检查模型专属缓存目录并误称完整权重缺失；权重实际位于 Hugging Face 共享缓存中。

## 准备

需要 Python 3.12 和 `uv`，以及用于模型推理的 GPU / 足够的内存。官方模型仓库约 10.4 GB，首次运行会从 Hugging Face 下载固定修订的权重和模型代码到本机缓存，加载时内存还会额外增加；显存与速度应在目标机器实测。模型使用 `trust_remote_code=True`，执行的是所固定修订的模型代码；不要用未经信任的模型文件替换缓存。

在项目根目录：

```sh
cd services/wemm
uv sync --locked --extra inference
uv run --locked --extra inference uvicorn service:app --host 127.0.0.1 --port 8765
```

默认自动选 CUDA、Apple MPS、CPU；可用 `WEMM_DEVICE=cuda` / `mps` / `cpu` 指定。若模型已缓存且要禁止联网，设置 `WEMM_LOCAL_FILES_ONLY=true`。这是推理依赖，普通 Chipmunk 的 Bun 构建不需要安装 Python 或下载模型。

Apple MPS 本次测试使用了 `PYTORCH_ENABLE_MPS_FALLBACK=1`，允许部分不支持的运算回退到 CPU；实际耗时和内存占用随设备、输入与并发变化。

模型启动完成后 `GET http://127.0.0.1:8765/health` 返回模型、修订、预处理版本和支持的维度。`POST /v1/embeddings` 接收文本或本地图像字节的 base64，批次最多 8 条；返回同一顺序的归一化向量。图片只能传字节，不接受 URL 或服务器文件路径；单图上限 10 MiB、2000 万像素。该服务**没有独立登录鉴权**，默认只监听本机；若部署到另一台机器，必须通过受信任的私有通道和访问控制连接，发送的文本、图片会到达该服务。

## 从 Chipmunk 调用

模型服务启动后，在另一个终端从项目根目录配置并启动 Chipmunk：

```sh
CHIPMUNK_WEMM_URL=http://127.0.0.1:8765 bun run start
```

已有登录会话或 API Key 的用户可调用 `POST /api/embeddings`；不配置地址时返回 `embedding_unavailable`。例如下面的请求把文本编码为 64 维向量，API Key 通过环境变量提供：

```sh
curl -sS http://127.0.0.1:4517/api/embeddings \
  -H "Authorization: Bearer $CHIPMUNK_API_KEY" -H 'Content-Type: application/json' \
  -d '{"input":{"type":"text","text":"检修设备前先断电"},"dimension":64}'
```

图片输入为 `{ "type": "image", "base64": "<图片字节的 base64>" }`。不指定 `dimension` 时使用 2560 维。SDK 可调用 `client.embed(input, dimension)`。接口不存储输入或创建索引；审计只记调用者、输入类型和维度，不记文本或图片。每个 Chipmunk 进程最多一个请求运行中，忙时返回 `embedding_busy`，服务不可用时返回 `embedding_unavailable`。

## 临时图文检索验证

模型服务保持运行，另开终端在项目根目录执行：

```sh
bun scripts/wemm-smoke.ts
# 可选：指定另一张本地 PNG / JPEG / GIF / WebP 图像
bun scripts/wemm-smoke.ts 路径/图片.png
```

脚本把两条固定示例文本和一张图片交给服务编码，写入系统临时目录的新 LanceDB，再用固定文本查询，打印结果和耗时；不会访问或修改现有知识库。可用 `WEMM_URL`、`WEMM_DIMENSION`、`WEMM_TIMEOUT_MS` 指定服务地址、维度和超时。输出的相似度只是该样例读数，不是检索质量评估。

## 自动测试

```sh
# 项目根目录：真实本地 LanceDB + 模拟模型 HTTP 服务
bun test apps/server/test/wemm.test.ts

# 模型服务：模拟推理引擎，覆盖协议、图像、错误和模型身份
cd services/wemm
uv sync --locked --group test
uv run --locked python -m pytest -q
```

自动测试不加载 WeMM 权重，不能当作真实推理验证；真实运行要另执行上面的试运行。服务与客户端协议故意不是通用 OpenAI embedding 协议；不要把它直接指向只支持文本的其他服务。

服务用真实权重启动后，可以在项目根目录运行额外的真实模型测试：

```sh
WEMM_REAL_URL=http://127.0.0.1:8765 bun test apps/server/test/wemm-real.test.ts
```

该测试实际编码文本和图片，使用临时 LanceDB 验证返回向量与权限过滤，并打印小样例的余弦距离；它不替代有标注数据集的检索评估。默认测试不设置 `WEMM_REAL_URL`，不会自动下载或启动模型。
