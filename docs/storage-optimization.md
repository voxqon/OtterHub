# 上传与下载验证记录

2026 年 12 月 2 日在 Windows 上对修改前后的工作区运行了 `node test/storage-baseline.cjs`。脚本直接调用 Hono 路由，使用内存 KV、R2 和 Cache API 替身。R2 上传和读取使用真实样本字节，Telegram 的 502 由本地替身注入。表内耗时为 Node.js 26.13.1 单次样本，包含本地路由和内存流开销。读写列省略的操作均为零。

| 本地场景                            | 路由请求 | 修改前 → 修改后                               | 耗时前 → 后 |
| ----------------------------------- | -------: | --------------------------------------------- | ----------: |
| 普通上传，128 KiB                   |    1 → 1 | KV 写 1 次，R2 写 1 次                        |  39 → 37 ms |
| 并发发起 3 个普通上传，每个 128 KiB |    3 → 3 | KV 写 3 次，R2 写 3 次                        |    6 → 6 ms |
| 20 MiB + 8 字节上传，两片并发       |    4 → 4 | KV 读 5 次、写 4 次，R2 写 2 次               |  41 → 43 ms |
| 查询已完成会话                      |    1 → 1 | KV 读仍为 1 次，KV 列举 1 → 0                 |    3 → 2 ms |
| 冷读跨片 4 字节 Range               |    1 → 1 | KV 读 1 次，R2 读 2 次，首块读取约 2 ms       |    4 → 4 ms |
| 热缓存公开预览，后缀 4 字节         |    1 → 1 | KV 读仍为 1 次，Cache 查询 0 → 1，R2 读 1 → 0 |    0 → 1 ms |
| Telegram 发送收到无法确认结果的 502 |    1 → 1 | 上游发送 2 → 1，自动重试 1 → 0                | 1014 → 3 ms |

最后一行体现了失败语义的变化。以前会等待并再次发送，样本中的第二次发送成功。现在会及时报告结果未知，并保留分片会话供核对。三文件并发样本直接打到服务端。浏览器队列的两传输上限由回归测试单独验证。测试未测量 Cloudflare CPU、峰值内存、持续吞吐、真实 TTFB 或实际账单。

主要取舍是让成功路径保持原有请求数，额外的进度确认集中在续传和丢失响应后。R2 条件写入只在键已存在时增加一次元数据检查。已知分片长度不符时中止响应，避免把错误的字节当成一个成功的 Range 返回。大文件与私有文件不进入公开预览缓存，避免为整份大文件复制流。公开预览每次按当前 KV 元数据判断访问权限。

`npm test` 在 Node.js 22.23.5 上通过 75 项。设置 `TG_SIM_URL` 可同时运行本地 HTTP 模拟，说明见 [Telegram 模拟记录](../postman/simulations/otterhub-storage.context.md)。lint、前端构建和类型检查均通过。Chromium 使用本地模拟接口验证了手机宽度下的重叠批次、限流等待和离线取消，以及桌面视口下的确认等待和取消后重试入口。现有 `test/test.js` 的 13 项 HTTP 集成测试在 WSL Ubuntu 的 Miniflare 中通过。另验证了 R2 回执丢失时保留首次写入字节、跨分片流的固定长度和本地 Cache API 在源对象移除后仍可返回热缓存的后缀 206。

生产地域 KV 可见性、真实 Telegram、移动 Safari、Cloudflare 热缓存命中率与成本仍需要对应环境的数据。浏览器单次传输的 180 秒上限仍适用，不能在该时限内传完一片的链路可能无法完成上传。Telegram 写入成功但回执丢失时，仍可能产生重复或孤儿消息。KV 会话过期不会删除存储内容。

2026 年 12 月 2 日查阅的官方资料表明，Workers Free 的请求与 CPU 有单独限制，KV 的读写与列举分开计数，R2 的读写分属不同操作类别。KV 写入在其他地点可能需要 60 秒或更久可见。R2 对象写入提供强一致性。Cache API 可从带 `Content-Length` 的完整缓存响应生成 206。Telegram Bot API 的 `getFile` 文档给出 20 MB 下载限制，`retry_after` 是限流后的等待秒数。当前部署的使用量与套餐请以实际环境为准。

- [Cloudflare Workers 限制](https://developers.cloudflare.com/workers/platform/limits/) · [KV 一致性](https://developers.cloudflare.com/kv/concepts/how-kv-works/) · [KV 计费](https://developers.cloudflare.com/kv/platform/pricing/)
- [R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/) · [R2 一致性](https://developers.cloudflare.com/r2/reference/consistency/) · [R2 计费](https://developers.cloudflare.com/r2/platform/pricing/) · [Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/)
- [Telegram Bot API](https://core.telegram.org/bots/api)
