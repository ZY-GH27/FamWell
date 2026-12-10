# 康护家 · FamWell

家庭全周期健康管理多智能体系统，覆盖体检报告解读、医嘱执行、日常监测和复查随访。它是健康管理和医嘱执行辅助工具，不是 AI 医生，不用于诊断、处方或调整用药。

## 仓库入口

- [GitCode 主仓库](https://gitcode.com/ZY6688/FamWell)：提交 Issue 和 Pull Request。
- [GitHub 镜像](https://github.com/ZY-GH27/FamWell)：查看代码，请勿在镜像上单独提交改动。GitHub Actions 每半小时从 GitCode 同步 `main` 和 `develop`，也支持手动运行。
- `main` 只放发布基线；`develop` 用于联调；开发走 `feature/backend-*` 或 `feature/frontend-*`，自测后向 `develop` 提 PR。自动化改动通过功能分支和人工评审合入。

## 项目目录

| 位置 | 内容 |
| --- | --- |
| [backend/](backend/) | FastAPI 业务接口、Celery 任务、数据库迁移和后端测试 |
| [agent_tools/](agent_tools/) | HTTP 与 MCP 工具服务、OCR 和规则工具 |
| [agentarts/](agentarts/README.md) | Agent 提示词、工作流、知识库与配置入口 |
| [frontend/](frontend/) | 正式前端、Mock、组件测试和端到端测试 |
| [frontend-prototype/](frontend-prototype/) | 早期交互原型 |
| [deploy/](deploy/) 与 [scripts/](scripts/) | 本地部署配置、测试、初始化和评估脚本 |
| [test_data/](test_data/) | 合成样例、演示数据及来源 |
| [docs/](docs/README.md) | 需求、架构、接口、风险和验收文档 |

## 开发与验证

需要 Python 3.11、Node.js 20 LTS 或更高、pnpm、Docker 和 Docker Compose。启动依赖与环境变量见[部署说明](deploy/README.md)，后端见[后端说明](backend/README.md)，前端见[前端说明](frontend/README.md)。首次运行只使用[合成数据](test_data/SOURCES.md)。`.env.example` 是模板，不得把实际凭据写入仓库。

```powershell
py -3.11 -m venv backend/.venv
./backend/.venv/Scripts/python -m pip install -r backend/requirements-test.lock
./scripts/test-backend.ps1 -Python ./backend/.venv/Scripts/python.exe
```

前端在 `frontend` 目录执行 `pnpm install --frozen-lockfile`、`pnpm test` 和 `pnpm build`。新环境按部署说明配置，AgentArts 尚未配置时不能声称已接入在线模型。

- [API 契约](docs/api/openapi.yaml) / [变更记录](docs/api/CHANGELOG.md)
- [系统架构](docs/ARCHITECTURE.md) / [协作规则](AGENTS.md)

本仓库从已有发布候选导出首发源码，不含内部 Git 历史、云控制台截图、平台工单、部署现场证据或未提交内容。源码公开不等同于已授予开源许可；许可证待维护者确认。
