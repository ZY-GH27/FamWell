# 本地开发部署

## 阶段 5

部署前备份 PostgreSQL。开发 Compose 的 `migrate` 升至 `0005`。生产回滚优先恢复升级前备份；已有温度或血氧记录时 `0005` 降级会拒绝执行，避免静默丢失数据。就诊资料包的 JSON 快照和 PDF 位于私有 PostgreSQL，请一同备份。后端镜像安装 CJK 字体供 PDF 嵌入，预览和下载都要求 JWT，不应设置公开缓存。

默认 `MONITOR_AGENT_MODE=local`（确定性规则解释），切 `disabled` 验证明示失败。`live` 配独立 `MONITOR_AGENT_RUNTIME_NAME`、`MONITOR_AGENT_API_KEY` 与 AgentArts HTTPS origin，按 [监测工作流验收](../agentarts/MONITOR_WORKFLOW.md) 验证。`MONITOR_AGENT_TIMEOUT_SECONDS` 默认 58 秒，为浏览器处理超时结果保留时间。复查安排创建站内待办并可通知获授权的照护者，不提供短信、外部设备或到期后台主动推送。

阶段 1 使用 `docker-compose.dev.yml`。在仓库根目录准备被 Git 忽略的 `deploy/.env`，从 `.env.example` 复制后为 PostgreSQL 和 MinIO 设置本机专用凭据。

```powershell
Copy-Item deploy/.env.example deploy/.env
# Set the local credentials in deploy/.env before starting Compose.
docker compose --env-file deploy/.env -f deploy/docker-compose.dev.yml config --quiet
docker compose --env-file deploy/.env -f deploy/docker-compose.dev.yml up --build -d --wait
docker compose --env-file deploy/.env -f deploy/docker-compose.dev.yml ps -a
Invoke-RestMethod http://127.0.0.1:8000/api/v1/health/ready
# Optional with SERVE_MOCKS=true: Invoke-RestMethod http://127.0.0.1:8000/api/v1/mock/get_dashboard.json
Invoke-RestMethod http://127.0.0.1:8100/health
```

PostgreSQL 16、Redis 7、MinIO 及两个应用的宿主端口均绑定 `127.0.0.1`。启动时一次性任务先执行 Alembic 迁移，并创建项目专用 MinIO 私有桶。发现已有桶策略时初始化失败，需检查开发环境的策略来源。MinIO 使用官方固定版本的二进制和 SHA-256，仅用于本地开发。若 Docker Hub 在本机不可达，可在忽略文件中使用可信镜像缓存设置 `POSTGRES_IMAGE`、`REDIS_IMAGE` 和 `PYTHON_IMAGE`。

FE-01 真实模式默认使用 Vite 端口 `7100`。开发白名单同时保留 `5173`；已有 `deploy/.env` 若显式设置了旧白名单，须加入实际使用的前端来源并重建后端容器。跨域凭据仅允许显式配置的前端来源，不使用通配符。

开发镜像 `development` 包含合成 Mock，默认构建目标 `production` 不复制 Mock。真实对象存储和 AgentArts 接入随功能阶段实施。关闭本地服务使用 `docker compose --env-file deploy/.env -f deploy/docker-compose.dev.yml down`，数据卷保留。

## 阶段 2 启动与合成数据

在忽略提交的 `deploy/.env` 中添加随机 `JWT_SECRET`，至少 32 字节。需要本地合成账号时设置 `DEMO_ENABLED=true` 和 `DEMO_PASSWORD`，密码见 [演示账号](../docs/DEMO_ACCOUNTS.md)。`SERVE_MOCKS` 默认关闭。环境变量变更后重建后端容器。

```powershell
docker compose --env-file deploy/.env -f deploy/docker-compose.dev.yml up --build -d --wait
./scripts/reset-demo.ps1
```

Linux 或 Git Bash 可运行 `bash scripts/reset-demo.sh`。重置替换内置演示账号创建的合成家庭及健康数据，并使合成账号旧会话失效。演示管理员可通过 `POST /api/v1/demo/reset` 触发。使用宿主 Python 时，先在后端目录执行 `python -m alembic upgrade head`，设置 `DATABASE_URL`、`REDIS_URL`、`JWT_SECRET` 和演示开关，再执行 `./scripts/reset-demo.ps1 -Python <Python 路径>` 或 `bash scripts/reset-demo.sh <Python 路径>`。

`0002` 的降级移除该版本创建的表和用户标记，保留 `0001` 用户记录。需要回退时先备份数据库。运行过种子的库降级后再升级时，原有账号的演示标记已丢失，重置会拒绝覆盖。演示复验可用新的专用数据库。

## 阶段 3 报告流程

开发 Compose 增加 `report-worker` 与 `report-beat`。先迁移数据库到 0003，配置私有桶和共享 `AGENT_TOOLS_TOKEN`，再启用 OCR 服务。使用 `OCR_PROVIDER=huawei_ocr` 时配置服务 endpoint、项目 ID、AK/SK。离线 OCR 配置 `INSTALL_PADDLE=true`、`OCR_PROVIDER=paddle_ocr` 并重新构建 `agent_tools`，可挂载预先下载的 `PP-OCRv5_mobile_det` 和 `PP-OCRv5_mobile_rec` 模型并通过 `PADDLE_OCR_*_DIR` 指向对应目录。见 [工具说明](../agent_tools/README.md)。

`AGENTARTS_MODE=disabled` 时解读失败返回 70001，已确认数据仍可查询和重试。真实 AgentArts 配置见 [工作流说明](../agentarts/REPORT_WORKFLOW.md)。生产环境应只允许内网访问 Redis、数据库和工具 HTTP/MCP，公网流量经 Nginx 到后端。Nginx 允许报告上传批次并透传 SSE。数据库回滚到 0002 会删除阶段 3 明细表和确认记录，备份数据库及对象存储后再执行回滚。

## 阶段 4 用药部署

使用 `alembic upgrade head` 升级到 0004。启动开发 Compose 中的 `report-worker` 和 `report-beat` 后，`medication.tick` 每 30 秒维护滚动计划、漏服、医嘱结束及站内通知。站内通知直接读数据库，短信及推送通道默认关闭。`MEDICATION_AGENT_MODE` 默认 `local`。已部署专用云工作流后可使用 `live` 和 `MEDICATION_AGENT_RUNTIME_NAME`。从环境或云密钥管理注入该实例的 `MEDICATION_AGENT_API_KEY`，报告工作流仍使用自己的 `AGENTARTS_API_KEY`。原有共享凭据配置可在用药专用 Key 为空时继续使用。`disabled` 使常规解释明确返回 Agent 不可用。

## 阶段 6 Agent 任务入口

本地开发（`APP_ENV=development` 和开发 Compose）默认使用 `ORCHESTRATION_MODE=local`。总控读取有权限的业务数据，按确定性规则生成结果。返回 `agent_skipped=true`，技术视图中的模型步骤为 `skipped`。

如果旧配置显式写了 `ORCHESTRATION_MODE=disabled`，在 `deploy/.env` 中改为 `local` 后重建 worker。使用宿主 Python 时，在 `backend/.env` 修改并重启 Celery。回到 Agent 入口重新提交任务，原任务的失败状态会保留。

```powershell
docker compose --env-file deploy/.env -f deploy/docker-compose.dev.yml up -d --build report-worker
```

生产配置未设置模式时默认为 `disabled`。云端联调应显式设置 `ORCHESTRATION_MODE=live`，通过环境变量注入 `AGENTARTS_BASE_URL` 及四个专科的发布运行时和入站 Key。开启平台工具前按 [AgentArts 配置指南](../agentarts/SETUP_GUIDE.md) 验证 MCP 连通性和鉴权。单独的报告解读仍由 `AGENTARTS_MODE` 控制。

## 阶段 7全系统联调

复制 `deploy/.env.stage07.example` 为被 Git 忽略的 `deploy/.env.stage07`，设置本机专用凭据。`DEMO_PASSWORD` 需 12～128 字符，旧版 Playwright 使用其 `support.ts` 中的本地合成账户测试口令。`AGENT_TOOLS_TOKEN` 推荐独立随机值。已缓存的官方 Paddle 模型可通过样例中的目录配置挂载进容器。云报告 Agent 需要另外注入已发布运行时参数。

```powershell
./scripts/start-stage07.ps1
./scripts/reset-demo.ps1 -Stage07
```

首次运行构建生产前端，依次启动 PostgreSQL、Redis、MinIO、迁移、后端、工具、Celery 和 Nginx。默认浏览器打开 `http://127.0.0.1:18707`。构建使用 `/api/v1` 同源地址及关闭 Mock 的配置。Compose 使用独立项目和卷，只有 Nginx 绑定回环端口。重复启动保留数据，`-ResetDemo` 或单独运行重置脚本恢复合成数据，Linux 可用 `bash scripts/reset-demo.sh --stage07` 重置。详情见 [合成数据](../test_data/STAGE-07.md)。

```powershell
docker compose -p famwell-stage07 --env-file deploy/.env.stage07 -f deploy/docker-compose.dev.yml -f deploy/docker-compose.stage07.yml ps -a
docker compose -p famwell-stage07 --env-file deploy/.env.stage07 -f deploy/docker-compose.dev.yml -f deploy/docker-compose.stage07.yml down
```

`down` 保留合成卷。只在需要清除本地演示数据和累积的私有对象时，核对项目名是 `famwell-stage07` 后显式选用 `down --volumes`。此配置为回环验收环境，启用了合成账号重置。

### 阶段 7 报告在线续验

授权维护者在西南-贵阳一打开 `famwell-report-v1-integrated` 的「渠道管理 → 查看 API」。以「Curl」页签中的发布调用示例为准，提取 HTTPS origin、`/runtimes/{runtime_name}/invocations` 中的运行时名称和该示例的入站 API Key，分别配置为 `AGENTARTS_BASE_URL`、`AGENTARTS_RUNTIME_NAME`、`AGENTARTS_API_KEY`，并将 `AGENTARTS_MODE` 设为 `live`。通过安全环境注入，或在本机被 Git 忽略的 `deploy/.env.stage07` 中配置。完成后仅告知配置状态，凭据保留在安全环境中。2026-12-02 的控制台同时显示 Studio 请求示例和发布网关，使用 Studio 地址时 worker 连接失败，切换到 Curl 页签所示发布网关后才收到真实 SSE。API 渠道标签当时显示「未发布」，续验以实际调用及业务断言为准。

在仓库根目录刷新报告 worker 后，先串行跑三版式 API，再在同一次 Nginx 部署上串行运行四个核心浏览器用例。阶段 7 Compose 必须就绪，测试只使用合成数据，每轮从重置后的演示库开始。

```powershell
$composeArgs = @('compose', '-p', 'famwell-stage07', '--env-file', 'deploy/.env.stage07', '-f', 'deploy/docker-compose.dev.yml', '-f', 'deploy/docker-compose.stage07.yml')
docker @composeArgs up -d --no-build --no-deps --force-recreate --wait report-worker
if ($LASTEXITCODE -ne 0) { throw 'Report worker startup failed.' }
docker @composeArgs exec -T report-worker python -c "import os, sys; sys.exit(0 if os.environ.get('AGENTARTS_MODE') == 'live' and all(os.environ.get(name) for name in ('AGENTARTS_BASE_URL', 'AGENTARTS_RUNTIME_NAME', 'AGENTARTS_API_KEY')) else 1)"
if ($LASTEXITCODE -ne 0) { throw 'Live report runtime configuration is incomplete.' }
./scripts/reset-demo.ps1 -Stage07
if ($LASTEXITCODE -ne 0) { throw 'Stage 7 demo reset failed.' }
try {
    $env:STAGE07_DEMO_PASSWORD = docker @composeArgs exec -T backend printenv DEMO_PASSWORD
    if ($LASTEXITCODE -ne 0 -or -not $env:STAGE07_DEMO_PASSWORD) { throw 'Stage 7 demo credentials are unavailable.' }
    python scripts/check-stage07-reports.py --agent-mode live
    if ($LASTEXITCODE -ne 0) { throw 'Stage 7 live report API assertions failed.' }
    $env:FAMWELL_E2E_WEB_ORIGIN = 'http://127.0.0.1:18707'
    $env:FAMWELL_E2E_API_ORIGIN = $env:FAMWELL_E2E_WEB_ORIGIN
    $coreSpecs = @('report-closed-loop.spec.ts', 'medication-closed-loop.spec.ts', 'monitor-followup-closed-loop.spec.ts', 'stage05-delivery-safety.spec.ts')
    $coreCases = '完整闭环：上传|真实完整闭环：录入|FE-05 真实闭环：模拟异常血压|FE-05 独立随访：本人录入医生目标'
    pnpm --dir frontend exec playwright test --config playwright.integration.config.ts --trace off @coreSpecs --grep $coreCases
    if ($LASTEXITCODE -ne 0) { throw 'Stage 7 core browser assertions failed.' }
} finally {
    Remove-Item Env:STAGE07_DEMO_PASSWORD -ErrorAction SilentlyContinue
}
```

三版式 API 检查需要已安装 `httpx` 的后端 Python 环境，依次校验 OCR、确认后的历年趋势、真实解读的依据与追踪 ID、规则生成的复查建议及其确认后在首页的显示。仅在报告 Agent 禁用环境使用 `--agent-mode disabled` 检查 `70001` 降级。若使用非默认 Nginx 端口，同步设置 `STAGE07_WEB_PORT` 和浏览器回环地址。以 API 和浏览器实测为签收凭据，并完成 [阶段 7 的连续联调](../docs/test/E2E_CASES.md)。

主演示需提前按[合成数据说明](../test_data/STAGE-07.md#主演示预置)准备一条当天可打卡的计划。使用 `python scripts/prepare-stage07-checkin.py`，看到真实 API 返回 `can_checkin=true` 后再开始计时。
