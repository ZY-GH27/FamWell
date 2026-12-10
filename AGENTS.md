# 康护家项目协作规则

本仓库的主开发入口是 GitCode；GitHub 为镜像。Codex 负责后端、AgentArts 集成、联调、部署和验收；Kimi 负责前端实现和前端自测。请先阅读 docs/REQUIREMENTS.md 和 docs/api/openapi.yaml。仓库自动化只可提交待审 PR，不能直接向 main 写入或自行合并。


## 工程边界

- `backend/`、`agent_tools/`、`agentarts/`、`docs/`、`scripts/`、`deploy/` 和 `test_data/` 由 Codex 维护。
- `frontend/` 的业务页面由 Kimi 维护，Codex 负责按接口、权限、异常和安全要求验收。
- 先更新 `docs/api/openapi.yaml` 和示例，再实现接口或下发前端任务。
- 任何接口变更必须同步 `docs/api/CHANGELOG.md`、Mock、实现、测试和下一份 `docs/handoff/FE-xx.md`。

## 安全底线

系统是健康管理和医嘱执行辅助工具，不是 AI 医生。禁止自动确诊、开药、改剂量、续方、调整医嘱和自动急救处置。急症由前置规则判定为 `emergency`，直接提示立即拨打 120 或前往急诊；高风险用药和医学决策必须 `need_human_review=true`。模型只能解释规则和证据，不能单独改变风险等级。

只允许合成或严格脱敏数据。密钥只能来自环境变量或华为云密钥管理。日志和 Trace 不得保存完整报告原文、身份证号、手机号等敏感明文。

## 分支和验收

- `main` 只放可发布版本，`develop` 用于联调，功能使用 `feature/backend-*` 或 `feature/frontend-*`。
- 每阶段先更新 `docs/BOARD.md`，结束时写 `docs/acceptance/STAGE-<编号>.md`。
- 验收必须运行接口、权限、异常和安全检查；失败写入 `docs/acceptance/DEFECTS.md`。

## 项目目标与执行依据

项目：康护家——家庭全周期健康管理多智能体系统。参加第十一届华为 ICT 大赛创新赛“基于华为云 AgentArts 智能体开发平台的 Agent 设计和应用”。


## 固定技术栈（不得中途更换）

- 后端：Python 3.11、FastAPI、Pydantic v2、SQLAlchemy 2.x、Alembic、PostgreSQL 16、Redis 7、pytest + httpx。
- 对象存储：本地 MinIO，云端华为云 OBS；以 S3 兼容接口为设计目标，实际兼容性须核实后测试。
- 异步：沿用架构已确定的 Celery，不改为 RQ。
- 工具：`agent_tools/` 独立 FastAPI 服务，同时提供 HTTP 与 MCP 服务端。
- OCR：适配器接口，优先华为云 OCR、备选 PaddleOCR；必须返回字段置信度和原文位置，未提供时明确未知。
- 部署：Docker + docker compose + Nginx；华为云 ECS（或 CCE）+ RDS for PostgreSQL（或 ECS 自建）+ OBS + AgentArts。
- Kimi 前端：React 18 + TypeScript + Vite + Ant Design 5 + ECharts + TanStack Query + Zustand + MSW + Vitest + Playwright。Codex 不直接修改业务页面。

## 安全规则的完整约束

1. 本系统是健康管理与医嘱执行辅助工具，不是 AI 医生。
2. 禁止自动确诊、开药、改剂量、续方、调整医嘱、自动急救处置。
3. 胸痛伴大汗、意识改变、收缩压 ≥180 mmHg 伴症状、血糖 ≤3.9 mmol/L 伴症状等是用户指定的保守安全触发需求。实现前将具体条件、单位、来源、版本写入规则文件并验证；不得把任务需求写成已核实的临床指南。前置规则命中直接返回 `emergency` 和“立即拨打 120 或前往急诊”，中断普通流程，不进入模型长链推理。
4. 高风险用药问题和医学决策必须 `need_human_review=true`，提示咨询医生或药师；不推断缺失剂量或疗程。
5. 风险只允许 `info / attention / urgent / emergency`，由规则与证据确定；模型只能解释，不得升级、降级或覆盖。
6. 模型失败、超时、知识库无结果均返回明确失败/降级。`disabled` 模式提示“Agent 服务不可用”，禁止假成功。
7. 只用合成或严格脱敏数据；本项目测试计划全部合成，禁止来源不明的真实患者资料。
8. 密钥仅来自环境变量或华为云密钥管理，不入仓库、日志和前端。
9. 日志/Trace 不保存完整报告原文、身份证号、手机号等敏感明文；技术视图仅允许脱敏事件，不展示原始思维链。

## 统一接口规范

- `/api/v1`，JSON 字段 `snake_case`；`docs/api/openapi.yaml` 是唯一契约来源。
- 成功：`{"code":0,"message":"ok","data":{},"request_id":"..."}`。
- 失败：`{"code":10001,"message":"...","details":{},"request_id":"..."}`，业务码非零。
- 分页请求 `page/page_size`，响应 `data={"items":[],"page":1,"page_size":20,"total":0}`。
- ISO 8601 带时区；存储 UTC，展示 Asia/Shanghai。
- 医学数值必须带 `unit`；不得静默补单位。
- 异步状态：`uploaded / processing / need_confirmation / completed / failed`。
- Agent 输出：`summary`、`findings[]`、`evidence[]`（`source_id/title/section/excerpt/url`）、`actions[]`、`risk_level`、`uncertainties[]`、`need_human_review`、`trace_id`。
- 错误码：1xxxx 通用、2xxxx 鉴权权限、3xxxx 报告、4xxxx 用药、5xxxx 监测、6xxxx 随访、7xxxx Agent、8xxxx 文件。
- 先契约与示例，再实现/下发前端。接口变更同步 OpenAPI、Mock、实现、测试、CHANGELOG 和下一份 FE 任务包；无契约字段只可标注为设计需求，不可伪装已支持的接口。

## 前端协作与验收

每阶段写 `docs/handoff/FE-xx.md`：页面清单、逐页字段/接口、加载/空/错/无权限/超时/部分成功、风险原文、验收标准、截止里程碑。Kimi 在 `FE-xx-report.md` 写完成页面、自测、构建方法、已知问题、待联调项。任务通过仓库文档下发，不能伪造 Kimi 的回执。

Codex 必须实际启动前端、调用接口、检查权限和异常；不得仅凭页面存在或 Kimi 自测判通过。失败写 `docs/acceptance/DEFECTS.md`：编号、环境、前置数据、步骤、期望、实际、截图或日志、P0（安全/数据错误）/P1（核心流程阻断）/P2（体验）。复验原用例及相关回归。

DoD：代码完成、自测通过、文档更新、无伪造数据、异常已处理、安全满足、前后端联调通过、Codex 验收记录完成。项目完成还需在线 Demo、四场景复现、全新环境重部署、最终清单通过。

## 看板、版本和外部授权

- 每阶段先更新 `docs/BOARD.md`；状态为待办/进行中/待联调/待验收/已完成/阻塞，每项注明负责人、输入、输出、完成标准、关联测试。
- 阶段结束写 `docs/acceptance/STAGE-xx.md`：完成/未完成/阻塞、命令与原文摘要、下一步、通过/不通过结论。
- 功能自测后合并 develop；m1～m6 达标打标签；禁止 main 直接开发、force push、reset --hard。
- 所有效果数字来自真实测试，不为展示编造。模拟挂号、设备和医院查询明确标记模拟，不冒充真实外部接入。
