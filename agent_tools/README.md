# FamWell Agent Tools

服务提供 `GET /health`、工具 HTTP 接口与 Streamable HTTP MCP `/tools/mcp`。除健康检查外均需 `Authorization: Bearer` 及服务配置中的 `AGENT_TOOLS_TOKEN`。OCR 正文只允许后端 worker 在私有网络内提交。MCP 仅公开确定性工具，不接受原始文件。切勿输出原始 OCR 正文或上传请求到日志。

## 模拟设备

独立工具 `POST /device_sim/generate` 和 MCP `device_sim_generate` 接收 `scenario`（`normal/single_high/sustained_high/emergency`）和可选带时区 `measured_at`。结果全部标记 `source=simulated_device`；不写入患者记录、不连接真实设备、不给出医疗建议。前端只使用家庭 API `/api/v1/metrics/simulation`，不得索取工具密钥。录入时由 `/api/v1/metrics` 重做质量与风险判定。`rules/metric_rules.yaml` 的医学来源是背景参考，质量区间和分级组合为项目规则。

- `OCR_PROVIDER=huawei_ocr` 使用华为云通用文字识别，需配置 `HUAWEI_OCR_URL`、`HUAWEI_OCR_PROJECT_ID`、`HUAWEI_OCR_AK` 与 `HUAWEI_OCR_SK`。
- `OCR_PROVIDER=paddle_ocr` 需要额外安装 `paddlepaddle==3.2.2`、`paddleocr==3.3.3`，以及官方 `PP-OCRv5_mobile_det`、`PP-OCRv5_mobile_rec` 推理模型。模型本地路径可用 `PADDLE_OCR_DET_DIR/PADDLE_OCR_REC_DIR` 指定。网络允许时可通过 Paddle 官方模型源拉取。
- 在独立 Python 3.11 环境执行 `pip install -r agent_tools/requirements.txt`。从仓库根目录用 `python -m uvicorn agent_tools.main:app --port 8100 --no-access-log` 启动。生产走私有工具服务地址。

每页先转换为固定光栅，与预览共享归一化坐标。OCR 无法识别的字段保留空值。解析覆盖命名指标和常见同一行的表格结构，其他版式按识别结果进入人工确认或返回无法识别。置信度阈值 0.80 是项目质量门槛。阈值以下或未知置信度、缺失或冲突单位、不可解析数值以及缺失或无效参考区间均要求复核。

`data/indicators.yaml` 仅包含明确列出的换算系数。以数值单位相匹配的原报告参考范围比较。报告风险不得从往年检测结果推定当前症状。急症前置规则用于有当前症状输入的流程。若报告阶段触发急症规则，应直接返回紧急提示并中断模型调用。复查的三个月规则为任务书中的站内提醒规则，具体复查时间由医务人员决定。

## 阶段 4 用药

独立工具服务的 `POST /drug_normalize` 接收 `query`。`POST /drug_screen` 接收已选择的 `drug_id`、`active_drug_ids`、`allergies`、`special_populations`。工具也可通过 `/tools/mcp` 调用，需提供 Bearer 令牌。网关通过 `AGENT_TOOLS_MCP_ALLOWED_HOSTS` 配置明确的主机名和端口。用药字典和规则位于 `data/drugs.yaml` 与 `rules/medication_safety.yaml`。首次确认、提醒及补打卡由后端验证成员权限。
