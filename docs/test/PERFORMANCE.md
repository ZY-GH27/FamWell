# 阶段 7 · 性能实测

2026-12-01 18:05（Asia/Shanghai），Windows 本机 Docker Desktop。流量经过回环 Nginx、真实 FastAPI、PostgreSQL、Redis 和 MinIO。OCR 使用本地 PaddleOCR CPU 与缓存的官方移动模型。总控任务使用本地规则与 Celery。测试运行串行，使用一个本人会话和持久 HTTP 连接，三项只读接口各有两次预热。上传样本的图像相同，PNG 元数据逐次变化，确保走真实上传和 OCR。

| 指标 | 计时范围 | 成功 / 样本 | P50 (ms) | P95 (ms) |
|---|---|---:|---:|---:|
| 首页聚合 | `GET /families/{family_id}/dashboard` | 20 / 20 | 44.35 | 49.78 |
| 上传 | `POST /reports/upload` 到 HTTP 202 | 20 / 20 | 33.97 | 38.88 |
| OCR | 收到上传 202 后至报告进入 `need_confirmation` | 20 / 20 | 1762.26 | 1980.19 |
| Agent 提交 | `POST /agent/tasks` 到 HTTP 202 | 20 / 20 | 21.30 | 26.13 |
| Agent 完成 | 提交到 `metric_to_visit_prep` 进入 `completed` | 20 / 20 | 247.27 | 254.81 |
| 趋势图接口 | `GET /metrics/trends`，静息心率 | 20 / 20 | 11.63 | 16.06 |
| 周报 | `GET /reports/weekly`，当前上海自然周 | 20 / 20 | 22.72 | 28.66 |

百分位采用 nearest-rank，仅对成功样本计算，失败单独计数。异步测量包含排队、处理、序列化和 200 ms 轮询等待。运行时已有模型缓存和启动后的热身历史。线上 AgentArts 的单独测量见下文。冷启动及并发负载待测。网页首屏记录了生产包大小，浏览器渲染和用户网络延迟待测。构建日志记录两个超过 500 kB 的 chunk，已排期 FE-07。

```powershell
# Set STAGE07_DEMO_PASSWORD in the environment first. Use the HTTPX/Pillow project environment.
python scripts/measure-stage07.py --samples 20 --out docs/acceptance/evidence/STAGE-07/performance.json
```

[逐样本数据](../acceptance/evidence/STAGE-07/performance.json) · [生产构建日志](../acceptance/evidence/STAGE-07/build.txt)

## 在线报告 AgentArts · 2026-12-02

在同一台 Windows 主机的阶段 7 部署重置演示数据后，按单栏 PNG、双栏 PDF、拍照 JPG 串行执行。从发送 `POST /reports/{report_id}/confirm` 到经 Nginx 每 400 ms 轮询看见 `completed`。耗时包含确认写入、Celery 排队、云端调用、结果校验、落库和轮询。三个样本均通过来源、追踪 ID 和关联复查断言。

| 指标 | 成功 / 样本 | P50 (ms) | P95 (ms) |
|---|---:|---:|---:|
| 报告确认到在线解读完成 | 3 / 3 | 14346.70 | 15204.92 |

三版式各测一次，nearest-rank 下 P95 等于本轮最大值。样本量不足以推断生产尾延迟。更早使用 Studio 示例地址的一次失败单独记录为 `70001`，未计入发布网关样本。

```powershell
python scripts/check-stage07-reports.py --agent-mode live --out docs/acceptance/evidence/STAGE-07/reports-live-2026-12-02.json
```

[逐样本在线结果](../acceptance/evidence/STAGE-07/reports-live-2026-12-02.json)

## 生产 Nginx 复测 · 2026-12-08

后端更新和 Nginx DNS 修复后，经相同 Nginx 入口复测。每项串行取 20 个样本。异步任务使用 200 ms 轮询和 nearest-rank。

| 指标 | 成功 / 样本 | P50 (ms) | P95 (ms) |
|---|---:|---:|---:|
| 首页聚合 | 20 / 20 | 40.33 | 50.29 |
| 上传 | 20 / 20 | 35.45 | 41.67 |
| OCR | 20 / 20 | 1558.30 | 1989.72 |
| Agent 提交 | 20 / 20 | 22.07 | 36.11 |
| 本地 Agent 完成 | 20 / 20 | 248.68 | 271.61 |
| 趋势图接口 | 20 / 20 | 11.39 | 13.93 |
| 周报 | 20 / 20 | 23.33 | 27.44 |

同日较早在线报告三版式成功轮 P50 为 16531.00 ms，P95 为 19500.00 ms（3/3）。独立失败轮出现 `70001`，不计入该轮成功延迟。合成发布网关探测与完整业务任务耗时分别归档。样本较少，在线结果仅用于本轮验收。

[本地逐样本结果](../acceptance/evidence/STAGE-07/performance-2026-12-08.json) · [在线报告逐样本结果](../acceptance/evidence/STAGE-07/reports-live-2026-12-08.json)

最终修复后的在线报告用相同口径复测 3/3，P50 为 9625.00 ms，P95 为 14141.00 ms。三个样本为 9625.00、8891.00 和 14141.00 ms。[逐样本](../acceptance/evidence/STAGE-07/reports-live-bounded-retry-2026-12-08.json)

## 生产候选复测 · 2026-12-10

重置合成数据后，在候选 `2f3032f` 的生产 Nginx 入口运行，采用和 12 月 8 日相同的串行样本及百分位口径。OCR 为真实 PaddleOCR，统一 Agent 性能为 Celery 本地模式。

| 指标 | 成功 / 样本 | P50 (ms) | P95 (ms) |
|---|---:|---:|---:|
| 首页聚合 | 20 / 20 | 45.71 | 61.81 |
| 上传 | 20 / 20 | 37.15 | 46.19 |
| OCR | 20 / 20 | 1806.04 | 2045.36 |
| Agent 提交 | 20 / 20 | 23.51 | 38.44 |
| 本地 Agent 完成 | 20 / 20 | 250.71 | 279.69 |
| 趋势图接口 | 20 / 20 | 12.41 | 18.35 |
| 周报 | 20 / 20 | 24.47 | 35.90 |

三版式在线报告另行实测 3/3。单栏、双栏 PDF、拍照 JPG 从确认到完成分别为 31500.00、9266.00、7921.00 ms，小样本 P50 为 9266.00 ms，P95 为 31500.00 ms。[本地逐样本](../acceptance/evidence/STAGE-07/performance-candidate-2026-12-10.json) · [在线逐样本](../acceptance/evidence/STAGE-07/reports-candidate-live-2026-12-10.json)
