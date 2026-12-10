# AgentArts 集成

- 工作流说明覆盖[报告到复查](workflows/report_to_followup.md)、[医嘱到服药](workflows/instruction_to_medication.md)和[监测到就诊准备](workflows/metric_to_visit_prep.md)。
- 提示词见[总控](prompts/orchestrator.md)及[专科提示词目录](prompts/)，证据来源见[知识库来源](knowledge/SOURCES.md)。
- 运行模式、环境变量和联调步骤见[部署说明](../deploy/README.md)与[环境变量模板](../deploy/.env.example)，工具入口见[工具服务说明](../agent_tools/README.md)。

首次联调用部署说明中的 `local` 模式验证业务流程。使用 `live` 模式需配置已发布的 AgentArts 运行时，并通过环境变量提供凭据。
