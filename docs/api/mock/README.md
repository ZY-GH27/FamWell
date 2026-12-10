# 张家合成 Mock

在仓库根目录运行 `python scripts/generate-mocks.py` 更新示例，`--check` 检查漂移。数据来自 OpenAPI 响应 `examples`，并关联 `test_data/zhang_family.json`。所有 JSON 文件都带 `_mock: true`，真实响应不包含该字段。

默认示例为 `<operationId>.json`，分支示例为 `<operationId>.<variant>.json`，例如 `get_dashboard.partial.json` 和 `get_agent_task.emergency.json`。共享失败为 `error_<业务码>.json`。MSW 使用 OpenAPI 中的 HTTP 状态，设置与信封一致的 `X-Request-ID`。SSE Mock 的 `events` 是事件数组，MSW 需将 `event`、`id`、JSON `data` 重新编码为 `text/event-stream`，每帧以空行结尾。

启用 `APP_ENV=development` 且设置 `SERVE_MOCKS=true` 后，可从 `/api/v1/mock/<文件名>` 读取。前端仅在开发 Mock 模式加载这些文件，页面须显示合成数据标识。生产构建需扫描 `_mock`，且不打包这些 JSON。
