# 后端开发

使用 Python 3.11。`pyproject.toml` 固定直接依赖，`requirements.lock` 与 `requirements-test.lock` 固定传递依赖。以下命令从仓库根目录运行。

```powershell
py -3.11 -m venv backend/.venv
backend/.venv/Scripts/python -m pip install -r backend/requirements-test.lock
Copy-Item backend/.env.example backend/.env
./scripts/test-backend.ps1
Push-Location backend
.venv/Scripts/python -m alembic upgrade head
.venv/Scripts/python -m app
Pop-Location
```

运行迁移前填写本地 `.env` 的数据库配置。独立运行时可用 `DATABASE_URL`，Compose 用分项设置，并先运行迁移。生产凭据由环境变量或密钥管理注入。`python -m app` 使用结构化安全日志，默认仅监听本机。需要连接依赖和访问 Mock 时，参阅 [开发部署](../deploy/README.md)。

`/api/v1/health` 检查进程存活，`/api/v1/health/ready` 分别检查 PostgreSQL 查询、Redis `PING` 和经过鉴权的桶访问。`/openapi.json` 来自仓库唯一契约，运行时健康响应类型也从该契约生成。其余登记的业务操作当前返回 501 / 10007。

## 阶段 3 体检报告

- 在开发环境从仓库根目录启用 `PYTHONPATH` 包含仓库根与 `backend/`。运行开发 Compose 时镜像已配置。报告状态机由 Redis/Celery worker 执行，Beat 每 20 秒查找失联事务；PostgreSQL 记录状态、租约、事件版本和确认前后快照。
- 上传只接受 magic number 对应的 PDF、JPEG、PNG，最多 10 文件、单文件 20 MiB。单 PDF 最多 30 页，图片最多 2400 万像素或单帧。通过鉴权代理读取逐页 PNG，坐标与 PDF 光栅或统一旋正后的图像对齐。预览返回 `Cache-Control: private, no-store`。
- OCR 候选与正式指标分表，确认后档案、趋势和家庭首页才显示新报告。解读失败可保留档案。确认时若变更单位，需同时明确原报告参考范围或显式置空。同比取上一周年附近 ±45 天内最近的一次已确认记录，无可比值时返回 null。缺失或正常的历史参考判断中断连续超范围计数。
- 测试使用独立且名称以 `_test` 结尾、已执行 Alembic 迁移的 PostgreSQL 数据库。设置 `STAGE02_TEST_DATABASE_URL`、`STAGE02_TEST_REDIS_URL`、MinIO 对象存储环境变量和 `STAGE03_TEST_OBJECT_STORAGE=1`。测试桶需以 `-test` 结尾。实测三种版式另需启动工具服务、设置 `AGENT_TOOLS_URL` 与 `AGENT_TOOLS_TOKEN`，并启用 `STAGE03_LIVE_OCR=1`。
- 三种版式的后端测试默认使用模拟 Agent。发布实例就绪后，在上述测试环境另启用 `STAGE03_LIVE_AGENTARTS=1`。设置 `AGENTARTS_MODE=live`、`AGENTARTS_BASE_URL`、`AGENTARTS_RUNTIME_NAME`，从安全存储注入 `AGENTARTS_API_KEY`。运行 `python -m pytest backend/tests/test_reports.py::test_three_layouts_confirmation_and_dashboard -q`，测试会使用生产调用适配器发送三份合成报告的脱敏指标。失败时断言报告文件名和业务错误码。

## 阶段 6 统一 Agent 任务

运行 Alembic 0006 后启动 Celery worker 和 beat。`ORCHESTRATION_MODE=disabled` 默认显式返回服务不可用，`local` 按规则和公开证据生成可验的解释，`live` 按 AgentArts 配置调用。短期会话严格绑定操作者、成员、工作流与授权版本，24 小时后停止续用。中期任务只持久化必要引用与状态，结束后清除资源引用。长期显示偏好通过本人确认接口维护。任务结果和脱敏 Trace 仍可按权限查询。详见 [AgentArts 接入入口](../agentarts/README.md)。
