# 报告 → 复查

| 节点 | 输入 | 输出与失败行为 |
|---|---|---|
| 后端总控 | 成员及 `report_id` | `check_access` 要求 `reports` 与 `follow_ups`。引用必须同成员且人工确认，急症结束。 |
| 确定性工具 | 任务绑定上下文 | `get_confirmed_report_items` 读取确认结构，`compute_trend` 生成同期对比。无历史明确标注。 |
| `report_agent` | `report_payload` | 核对检索来源后解释指标，证据缺失 `70003`，超时重试一次。 |
| `chronic_agent` | `chronic_payload`，`create_follow_up_draft` 结果 | 返回复查草稿提示。正式复查由本人经业务接口确认。 |
| 后端汇总 | 专科结果 | 校验 Schema 和规则。专科结果不齐返回部分完成或失败，风险冲突升级人工复核。 |

平台使用阶段 3 已核验的任务流图建立独立阶段 6 草稿，开始、知识检索、来源核验、判断、模型、JSON 校验、结束。MCP 工具节点和慢病专科以 [部署说明](../../deploy/README.md) 绑定。
