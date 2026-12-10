# 康护家架构初稿

## 目标

以家庭为边界管理成员、报告、医嘱、监测和随访。前置规则负责数据质量和风险分级，AgentArts 负责工作流编排、知识检索、解释和 Trace；业务后端负责权限、状态、持久化和审计。

## 固定技术栈

- Python 3.11、FastAPI、Pydantic v2、SQLAlchemy 2.x、Alembic
- PostgreSQL 16、Redis 7、MinIO（本地）/ OBS（云端）
- Celery（异步任务，方案确定后不更换）
- 独立 `agent_tools/` FastAPI + MCP 服务
- OCR 适配器：华为云 OCR 优先，PaddleOCR 备用
- Docker、Docker Compose、Nginx；云端 ECS/CCE + RDS/自建 PostgreSQL + OBS + AgentArts

## 运行边界

1. 前端只调用后端 `/api/v1`，不直接持有云密钥。
2. 后端先做身份、家庭成员授权、输入校验、急症规则和高风险阻断，再调用工具或 AgentArts。
3. 工具返回结构化结果和证据；模型只解释工具结果，不能改变 `risk_level`。
4. Agent 失败、超时或知识库无结果时，保留明确失败/降级状态，不生成猜测性结论。
5. 报告对象存储使用私有桶和短时授权 URL；日志只记录脱敏摘要、ID、耗时和错误码。

## 异步任务

统一状态：`uploaded` → `processing` → `need_confirmation` → `completed`，异常进入 `failed`。报告 OCR、Agent 解读、周报和资料包均可异步执行。

## 里程碑

- M1：骨架、家庭权限、契约和首页真实接口
- M2：报告上传到复查任务闭环
- M3：用药安全和服药计划闭环
- M4：监测、随访、总控多 Agent 闭环
- M5：联调、安全和候选发布
- M6：云端部署、回滚和最终验收

## 拓扑与职责（阶段 0 设计，尚未全部实现）

```mermaid
flowchart TD
    UI[React 前端 / Kimi] --> N[Nginx / HTTPS]
    N --> API[FastAPI / 身份与成员授权 / 安全前置规则]
    API --> DB[(PostgreSQL 16 / 业务状态与审计)]
    API --> OBJ[(私有 MinIO 或 OBS)]
    API --> Q[(Redis 7 / Celery 队列)]
    Q --> W[Celery Worker / 幂等与超时]
    W --> TOOLS[独立 FastAPI agent_tools / HTTP 与 MCP]
    TOOLS --> OCR[OCRAdapter / 华为云 OCR 或 PaddleOCR]
    W --> AD[AgentAdapter / agentarts 或 disabled]
    AD --> AA[AgentArts / 总控与专科 / 工作流 / RAG]
    AA --> GW[已鉴权的工具入口 / 最小范围授权]
    GW --> TOOLS
    AA --> TM[记忆 / 观测 Trace / 评估]
    W --> DB
    API --> E[emergency 立即返回 120 或急诊提示]
```

AgentArts 负责模型编排、受控知识检索、解释、短期会话及经授权的偏好记忆、脱敏观测与评估；公开能力与账号可用性见 `agentarts/PLATFORM_NOTES.md`。后端负责身份、家庭隔离、授权撤销、文件访问、规则定级、计算、业务状态和审计；即使 Agent 内还有权限节点，也不能取代后端检查。工具每次调用重新核对成员范围，禁止信任模型自己生成的 family_id/member_id。

浏览器不直连 AgentArts。HTTP/MCP 复用同一确定性服务层；工具服务只接受后端签发或已核验的服务凭据及短期任务范围，不能由普通用户任意调用云资源。平台所支持的具体 MCP 传输、接入表单、工具配额须实测后确定。这里的拓扑是目标设计，不是已有部署证明。

## 数据流与状态机

1. 上传：后端鉴权→文件大小/类型/内容检查→私有对象存储→数据库建任务→事务提交后投递 Celery。队列只携带不敏感任务 ID，不携带报告全文。
2. OCR：Worker 读取已授权文件→适配器解析→待确认字段保存为草稿；低置信度、单位冲突和缺失位置明确标记→用户确认后入正式档案。
3. 风险：读取结构化已确认数据→数据质量及紧急规则→命中 emergency 立即返回固定提示、终止普通编排；高风险医学问题强制人工复核。阈值、来源与版本由后续规则文件落实。
4. Agent：只传最少授权上下文→检索证据→解释→后端校验结构、证据和风险值。模型与规则冲突则拒绝模型结果并转复核，不静默接受新的风险等级。
5. 任务与导出：用户确认建议或执行已存在的计划→创建复查/服药/随访任务→数据库更新→首页聚合。周报与资料包从已授权记录生成，导出再次鉴权，链接短时且不可公开枚举。

通用状态枚举保持五种。报告 OCR 任务走 `uploaded → processing → need_confirmation → completed`；确认完成后创建独立 Agent 任务，Agent 任务走 `processing → completed/failed`。不把未完成的解读伪装成报告 OCR 已成功。失败保留原因、关联 request_id、可重试性与尝试次数；任务重试不重复建档/建计划/发送提醒。

## ADR-001：异步固定为 Celery

沿用既有选择：Redis 7 为 broker；PostgreSQL 的任务记录为业务状态事实来源。Celery 承担 OCR、模型调用、周报与文件导出，API 快速返回任务标识，前端按契约轮询；SSE 仅在后续契约明确后使用。

后续实现幂等键、任务去重、有限重试、指数退避、超时与失败落库；授权/参数错误不重试。通知与业务写入采用事务 outbox 或等价投递保证，避免数据库已写入但消息丢失。队列不承载紧急分级，紧急规则同步执行。阶段 0 未启动 worker，不宣称已实现这些机制。

## OCRAdapter

内部输出目标：provider、文档/页标识、字段文本、confidence（0～1 或显式未知）、page_number、bbox（坐标系及单位）、原文片段引用、warnings。供应商不提供置信度/位置时不能编造，应标未知并进入人工确认。OCR 输出留在私有业务存储，日志仅留 ID/耗时/错误类型。

优先华为云 OCR，备选 PaddleOCR；每个具体识别 API、凭据、区域、单页限制和计费另行核验。切换备用需要记录 provider 和原因，不使用假 OCR 结果。单位不一致不自动猜测转换，必须人工确认。

## AgentAdapter

| 模式/状态 | 设计行为 | 前端含义 |
|---|---|---|
| `agentarts` | 配置有效且授权可用才发起实际平台调用；解析终态、工具错误及结构化输出 | 有可追溯来源的真实结果 |
| `disabled`（默认设计） | 不访问云端；明确非零业务错误、任务 failed、原因 disabled | 原文“Agent 服务不可用”；不得返回合成解读 |
| 缺少配置/鉴权失败 | 失败并提示配置/授权阻塞，不回显凭证 | 不可用 |
| 模型超时/限流/故障 | 有限重试后 failed；保留已完成的确定性步骤，展示缺失项 | 明确失败或部分成功，不补造文本 |
| 知识库无结果 | 解释不可生成；标明 evidence 缺失与不确定项 | 无依据时不作医学断言 |

具体 7xxxx 错误码、状态响应 schema、HTTP 状态须先更新 OpenAPI/示例再实现。当前骨架没有该适配器，现有 Agent 路由只返回“接口尚未实现”。

Managed Agent 的调用路径、请求头和 SSE 以平台记录为依据。屏蔽 `chat.reasoning`，不传给产品页面或保存原始思维链；流中断不能当成成功终态。`risk_level` 必须复用可信规则结果，缺失规则结果不得默认 info。

## 数据、安全与部署

数据库采用 family_id/member_id 范围约束、角色和显式共享授权；查询、后台任务、缓存、导出及工具调用均执行相同权限校验，授权撤销使后续读取与通知失效。重要写操作与授权变更审计。存储 UTC；展示 Asia/Shanghai。

云端目标采用 ECS + RDS PostgreSQL 16 + Redis 7 + OBS + AgentArts；可按既定允许范围使用 CCE/自建数据库。OBS 的 S3 兼容范围、签名和预签名私有访问尚未验证，必须在接入前核对；不能把 MinIO 行为直接当成 OBS 行为。

开发、测试/演示环境隔离，生产密钥来自环境或华为云密钥管理，Nginx 只暴露必要入口。现有 Compose 是本地草稿，本轮已移除默认口令并绑定本机端口（D-00-03）；完整服务编排、固定镜像和生产加固待阶段 1 及部署阶段完成，不可部署公网。备份恢复、回滚及全新环境重部署在 M6 实测。
