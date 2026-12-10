# 脚本

- `test-backend.ps1` 和 `test-backend.sh` 运行 pytest 并检查 Mock 漂移，默认使用 `backend/.venv`（若存在）。依赖安装方法见 [后端说明](../backend/README.md)。
- `generate-mocks.py` 从 OpenAPI 示例导出张家合成 Mock。添加 `--check` 验证现有文件。

## 阶段 2 权限回归

在可丢弃的 PostgreSQL 16 库执行 Alembic `upgrade head`。数据库名以 `_test` 结尾。设置 `STAGE02_TEST_DATABASE_URL` 与 `STAGE02_TEST_REDIS_URL`，再执行 `./scripts/test-backend.ps1 -q` 或 `bash scripts/test-backend.sh -q`。未设置时会跳过 PostgreSQL 集成测试。集成测试会重建合成家庭并清空测试库的审计行。重置工具和演示账号参见 [部署说明](../deploy/README.md) 和 [演示账号](../docs/DEMO_ACCOUNTS.md)。
