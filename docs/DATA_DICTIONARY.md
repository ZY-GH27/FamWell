# 数据字典

## 阶段 5（迁移 0005）

| 实体/派生数据 | 语义与敏感性 |
|---|---|
| `metrics` / `risk_alerts` | 每指标一个原始值、单位、带时区时间、来源及测量条件。规则结果关联 `metric_id`、`rule_id` 和触发用 `record_ids`；不得写入应用日志。 |
| `chronic_plans` / `monitoring_schedules` | 医生给出的目标由本人录入，`source=doctor_instruction` 记录录入方声明，非平台认证。`next_due_at` 是计划起点，`occurrences` 是查询区间展开值。 |
| `follow_up_answers` | 单任务一份问卷；保留结构化回答和固定人工复核提示。问卷与摘要均为敏感数据。 |
| 周报 | 从原始记录实时计算，不存跨授权副本；监测 ID 是 `metric_id`、依从性 ID 是 `plan_id`。非授权栏与授权但无记录严格区分。 |
| `visit_packages` | PostgreSQL 私有快照和 PDF 字节，只允许本人访问；仅审计请求关联信息，不记录正文。 |
| `caregiver_notifications` | 一名获授权照护者一条站内提醒。保存通用文案、资源 ID、状态、失败原因和尝试次数，不复制源记录。 |

2026-11-27 · v1.1。字段名及结构以 `docs/api/openapi.yaml` 为准。标记内部标识的字段可关联家庭资料，应按权限访问，不进入常规日志。日期时间包含时区，存储 UTC，界面展示 Asia/Shanghai。健康数值和原始单位配对，缺失值按契约标记。

## 数据库实体 `users`（迁移 0001）

| 字段 | 类型 / 单位 | 取值与用途 | 敏感性 |
|---|---|---|---|
| `id` | UUID | 主键，应用生成 | 内部标识 |
| `username` | varchar(100) | 唯一登录名 | 个人资料 |
| `display_name` | varchar(100) | 展示名 | 个人资料 |
| `password_hash` | varchar(255) | 锁定的口令哈希字段，禁止序列化 | 高敏感 |
| `is_active` | boolean | 默认 true | 账户安全 |
| `created_at` | timestamptz | 数据库创建时间 | 否 |
| `updated_at` | timestamptz | 应用更新时刷新 | 否 |

## 阶段 2 关系与敏感性（迁移 0002）

| 实体 | 关联及语义 | 敏感性 |
|---|---|---|
| `users`、`refresh_sessions` | `is_demo`、`is_demo_admin` 与 `auth_version` 管理演示与会话。刷新会话记录 JWT 的 `jti`、账号与到期时间。 | 认证元数据。Refresh JWT 不落库。 |
| `families`、`family_members`、`member_roles` | 家庭、成员、每家庭角色 `self/caregiver`、受邀账号、接受和移除时间。 | 个人资料。花名册不含私有档案。 |
| `grants` | 主体 `member_id` 向 `grantee_user_id` 共享范围。`expires_at`、`revoked_at` 均为可空 timestamptz。 | 授权关系，只允许本人管理。 |
| `health_profiles` | `member_id` 为主键。`birth_date`、`allergies`、`chronic_conditions` 标记为敏感，姓名通过成员表管理。 | 本人健康数据。 |
| `reports`、`report_items` | 成员的报告摘要、状态和私有对象键。报告项含数值、原单位、原文位置和置信度。 | 健康数据。对象键不进入 API 响应、日志或 Trace。 |
| `medication_orders`、`medication_plans`、`medication_checkins` | 成员医嘱、计划和打卡。计划经医嘱关联到成员。 | 健康数据。 |
| `metrics`、`follow_ups`、`risk_alerts` | 同一成员的监测值、复查任务与未解除的风险提醒。 | 健康数据。首页提醒单独使用 `notifications` 范围。 |
| `agent_tasks`、`agent_traces` | 异步任务与技术阶段。Trace 仅有请求关联、阶段、结果、耗时、token 数和错误码。 | 脱敏技术元数据。 |
| `audit_logs` | 记录操作账号、成员、家庭、资源标识、动作、时间与请求 ID。保留已删除数据的操作证据。 | 仅访问元数据。审计不含请求内容或健康明文。 |

## API 枚举

- `RiskLevel` 为 `info / attention / urgent / emergency`。
- `AsyncStatus` 为 `uploaded / processing / need_confirmation / completed / failed`。

## API 实体与请求字段

### `Health`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `status` | string | `ok` | 进程存活 | 否 | 是 |
| `service` | string | `famwell-api` | 服务名称 | 否 | 是 |
| `environment` | string | `development`、`test`、`production` | 配置环境 | 否 | 是 |
| `checked_at` | string / date-time | 见字段说明 | 探测时间 | 否 | 是 |

### `ReadinessChecks`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `database` | string | `ok`、`unavailable` | 连通性状态 | 否 | 是 |
| `redis` | string | `ok`、`unavailable` | 连通性状态 | 否 | 是 |
| `object_storage` | string | `ok`、`unavailable` | 连通性状态 | 否 | 是 |

### `Readiness`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `status` | string | `ready` | 基础依赖就绪 | 否 | 是 |
| `checks` | ReadinessChecks | 见字段说明 | 依赖状态 | 否 | 是 |
| `checked_at` | string / date-time | 见字段说明 | 探测时间 | 否 | 是 |

### `ReadinessDetails`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `status` | string | `not_ready` | 至少一个基础依赖未就绪 | 否 | 是 |
| `checks` | ReadinessChecks | 见字段说明 | 依赖状态 | 否 | 是 |
| `checked_at` | string / date-time | 见字段说明 | 探测时间 | 否 | 是 |

### `ValidationIssue`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `location` | string | `body`、`query`、`path`、`header`、`cookie`、`request` | 请求错误位置 | 否 | 是 |
| `type` | string | 1–100 字符 | 安全的验证错误类型 | 否 | 是 |

### `ValidationDetails`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `issues` | array&lt;ValidationIssue&gt; | 见字段说明 | 验证错误，不回显字段值 | 否 | 是 |

### `ReservedDetails`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `status` | string | `not_implemented` | 接口保留 | 否 | 是 |

### `LoginRequest`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `username` | string | 1–100 字符 | 登录账号 | 个人资料 | 是 |
| `password` | string | 1–128 字符 | 登录口令 | 密钥 | 是 |

### `RefreshRequest`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `refresh_token` | string | 非空 | 刷新令牌 | 密钥 | 是 |

### `TokenPair`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `access_token` | string | 1–500 字符 | 访问令牌 | 密钥 | 是 |
| `refresh_token` | string | 1–500 字符 | 刷新令牌 | 密钥 | 是 |
| `token_type` | string | `bearer` | 令牌类型 | 否 | 是 |
| `expires_in` | integer | ≥ 1 | 访问令牌有效期，秒 | 否 | 是 |

### `CurrentUser`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `user_id` | string / uuid | 见字段说明 | 账户标识 | 内部标识 | 是 |
| `username` | string | 1–100 字符 | 登录账号 | 个人资料 | 是 |
| `display_name` | string | 1–100 字符 | 显示名称 | 个人/家庭资料 | 是 |
| `roles` | array&lt;string&gt; | `self`、`caregiver`、`demo_admin` | 系统角色 | 授权资料 | 是 |

### `FamilyCreateRequest`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `name` | string | 1–100 字符 | 家庭名称 | 个人/家庭资料 | 是 |

### `Family`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `family_id` | string / uuid | 见字段说明 | 家庭标识 | 内部标识 | 是 |
| `name` | string | 1–100 字符 | 家庭名称 | 个人/家庭资料 | 是 |
| `created_by` | string / uuid | 见字段说明 | 创建账户标识 | 内部标识 | 是 |
| `created_at` | string / date-time | 见字段说明 | 创建时间 | 否 | 是 |

### `MemberCreateRequest`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `name` | string | 1–100 字符 | 显示名称 | 个人/家庭资料 | 是 |
| `family_role` | string | 1–100 字符 | 与家庭关系 | 个人资料 | 是 |
| `birth_date` | string / date / null | 见字段说明 | 出生日期，未知为 null | 个人资料 | 否 |
| `history_labels` | array&lt;string&gt; | 1–100 字符 | 用户录入的既往史标签 | 健康资料 | 否 |

### `MemberPatchRequest`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `member_id` | string / uuid | 见字段说明 | 健康档案成员标识 | 内部标识 | 是 |
| `name` | string | 1–100 字符 | 显示名称 | 个人/家庭资料 | 否 |
| `family_role` | string | 1–100 字符 | 与家庭关系 | 个人资料 | 否 |
| `birth_date` | string / date / null | 见字段说明 | 出生日期，未知为 null | 个人资料 | 否 |
| `history_labels` | array&lt;string&gt; | 1–100 字符 | 用户录入的既往史标签 | 健康资料 | 否 |

### `Member`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `member_id` | string / uuid | 见字段说明 | 健康档案成员标识 | 内部标识 | 是 |
| `family_id` | string / uuid | 见字段说明 | 家庭标识 | 内部标识 | 是 |
| `name` | string | 1–100 字符 | 显示名称 | 个人/家庭资料 | 是 |
| `family_role` | string | 1–100 字符 | 与家庭关系 | 个人资料 | 是 |
| `birth_date` | string / date / null | 见字段说明 | 出生日期，未知为 null | 个人资料 | 是 |
| `history_labels` | array&lt;string&gt; | 1–100 字符 | 用户录入的既往史标签 | 健康资料 | 是 |
| `created_at` | string / date-time | 见字段说明 | 创建时间 | 否 | 是 |

### `GrantCreateRequest`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `grantee_user_id` | string / uuid | 见字段说明 | 被授权账户 | 内部标识 | 是 |
| `scopes` | array&lt;string&gt; | `reports`、`medications`、`metrics`、`follow_ups`、`notifications` | 可读数据范围 | 授权资料 | 是 |
| `expires_at` | string / date-time | 见字段说明 | 授权到期时间，可省略 | 否 | 否 |

### `Grant`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `grant_id` | string / uuid | 见字段说明 | 授权标识 | 内部标识 | 是 |
| `member_id` | string / uuid | 见字段说明 | 健康档案成员标识 | 内部标识 | 是 |
| `grantee_user_id` | string / uuid | 见字段说明 | 被授权账户 | 内部标识 | 是 |
| `scopes` | array&lt;string&gt; | `reports`、`medications`、`metrics`、`follow_ups`、`notifications` | 可读数据范围 | 授权资料 | 是 |
| `expires_at` | string / date-time / null | 见字段说明 | 到期时间，永久为 null | 否 | 是 |
| `created_at` | string / date-time | 见字段说明 | 创建时间 | 否 | 是 |

### `RevokedGrant`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `grant_id` | string / uuid | 见字段说明 | 授权标识 | 内部标识 | 是 |
| `revoked_at` | string / date-time | 见字段说明 | 撤销时间 | 否 | 是 |

### `FileUpload`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `family_id` | string / uuid | 见字段说明 | 家庭标识 | 内部标识 | 是 |
| `member_id` | string / uuid | 见字段说明 | 健康档案成员标识 | 内部标识 | 是 |
| `file` | string / binary | 见字段说明 | 原始合成或严格脱敏报告，单个 PDF/PNG/JPEG，最多 10 MiB | 健康资料 | 是 |

### `SourcePosition`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `page` | integer | ≥ 1 | 原始页码，从 1 起 | 否 | 是 |
| `x_min` | number | 0–1 | 边界坐标，按原图宽高归一化 | 否 | 是 |
| `y_min` | number | 0–1 | 边界坐标，按原图宽高归一化 | 否 | 是 |
| `x_max` | number | 0–1 | 边界坐标，按原图宽高归一化 | 否 | 是 |
| `y_max` | number | 0–1 | 边界坐标，按原图宽高归一化 | 否 | 是 |

### `ReportField`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `field_id` | string / uuid | 见字段说明 | 报告字段标识 | 内部标识 | 是 |
| `name` | string | 1–100 字符 | 指标名称 | 健康资料 | 是 |
| `value` | number / null | 见字段说明 | 数值，未知为 null | 健康资料 | 是 |
| `unit` | string / null | 见字段说明 | 报告原单位，未知为 null | 健康资料 | 是 |
| `confidence` | number / null | 见字段说明 | OCR 置信度，0 至 1，未知为 null | 健康资料 | 是 |
| `source_position` | SourcePosition / null | 见字段说明 | 原文位置，未知为 null | 健康资料 | 是 |
| `reference_range` | string / null | 见字段说明 | 原报告参考区间，未知为 null | 健康资料 | 是 |

### `ReportCorrection`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `field_id` | string / uuid | 见字段说明 | 需确认字段标识 | 内部标识 | 是 |
| `value` | number | 见字段说明 | 人工确认的指标数值 | 健康资料 | 是 |
| `unit` | string | 1–32 字符 | 人工确认的原报告单位 | 健康资料 | 是 |

### `ReportConfirmRequest`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `fields` | array&lt;ReportCorrection&gt; | 见字段说明 | 人工确认字段，服务端核验归属 | 健康资料 | 是 |

### `PublicFailure`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `code` | integer | ≥ 1 | 业务码 | 否 | 是 |
| `message` | string | 1–500 字符 | 安全错误文案 | 否 | 是 |
| `retryable` | boolean | 见字段说明 | 是否允许重试 | 否 | 是 |

### `ReportSummary`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `report_id` | string / uuid | 见字段说明 | 报告标识 | 内部标识 | 是 |
| `member_id` | string / uuid | 见字段说明 | 健康档案成员标识 | 内部标识 | 是 |
| `title` | string | 1–100 字符 | 报告标题 | 健康资料 | 是 |
| `status` | AsyncStatus | 见字段说明 | 异步任务状态 | 健康资料 | 是 |
| `report_date` | string / date / null | 见字段说明 | 报告日期，未知为 null | 否 | 是 |
| `created_at` | string / date-time | 见字段说明 | 创建时间 | 否 | 是 |

### `Report`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `report_id` | string / uuid | 见字段说明 | 报告标识 | 内部标识 | 是 |
| `member_id` | string / uuid | 见字段说明 | 健康档案成员标识 | 内部标识 | 是 |
| `title` | string | 1–100 字符 | 报告标题 | 健康资料 | 是 |
| `status` | AsyncStatus | 见字段说明 | 异步任务状态 | 健康资料 | 是 |
| `report_date` | string / date / null | 见字段说明 | 报告日期，未知为 null | 否 | 是 |
| `created_at` | string / date-time | 见字段说明 | 创建时间 | 否 | 是 |
| `fields` | array&lt;ReportField&gt; | 见字段说明 | OCR 字段 | 健康资料 | 是 |
| `failure` | PublicFailure / null | 见字段说明 | 失败时的公开信息 | 否 | 是 |

### `ReportTask`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `report_id` | string / uuid | 见字段说明 | 报告标识 | 内部标识 | 是 |
| `status` | AsyncStatus | 见字段说明 | 异步任务状态 | 健康资料 | 是 |

### `MedicationCreateRequest`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `family_id` | string / uuid | 见字段说明 | 家庭标识 | 内部标识 | 是 |
| `member_id` | string / uuid | 见字段说明 | 健康档案成员标识 | 内部标识 | 是 |
| `name` | string | 1–100 字符 | 录入的药品名称 | 健康资料 | 是 |
| `dosage` | string | 1–500 字符 | 已有医嘱原文，含原始单位，缺失时不推断 | 健康资料 | 否 |
| `instruction_confirmed` | boolean | 见字段说明 | 提交人是否已确认来自既有医嘱 | 否 | 否 |

### `Medication`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `medication_id` | string / uuid | 见字段说明 | 药品记录 | 内部标识 | 是 |
| `order_id` | string / uuid | 见字段说明 | 医嘱记录 | 内部标识 | 是 |
| `family_id` | string / uuid | 见字段说明 | 家庭标识 | 内部标识 | 是 |
| `member_id` | string / uuid | 见字段说明 | 健康档案成员标识 | 内部标识 | 是 |
| `name` | string | 1–100 字符 | 录入的药品名称 | 健康资料 | 是 |
| `dosage` | string / null | 见字段说明 | 已有医嘱原文，缺失为 null | 健康资料 | 是 |
| `order_status` | string | `draft`、`confirmed` | 人工确认状态 | 健康资料 | 是 |
| `need_human_review` | boolean | 见字段说明 | 是否需要医生或药师确认 | 健康资料 | 是 |
| `created_at` | string / date-time | 见字段说明 | 创建时间 | 否 | 是 |

### `OrderConfirmRequest`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `instruction_confirmed` | boolean | `true` | 确认是已有医嘱，不生成或调整医嘱 | 健康资料 | 是 |

### `MedicationPlan`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `plan_id` | string / uuid | 见字段说明 | 用药计划标识 | 内部标识 | 是 |
| `member_id` | string / uuid | 见字段说明 | 健康档案成员标识 | 内部标识 | 是 |
| `order_id` | string / uuid | 见字段说明 | 已确认的医嘱记录 | 内部标识 | 是 |
| `medication_name` | string | 1–100 字符 | 药名 | 健康资料 | 是 |
| `dosage` | string | 1–500 字符 | 已有医嘱原文，含原单位 | 健康资料 | 是 |
| `scheduled_at` | string / date-time | 见字段说明 | 计划执行时间 | 否 | 是 |

### `CheckinRequest`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `plan_id` | string / uuid | 见字段说明 | 计划标识 | 内部标识 | 是 |
| `scheduled_at` | string / date-time | 见字段说明 | 对应计划执行时间 | 否 | 是 |
| `status` | string | `taken`、`missed`、`skipped` | 执行状态 | 健康资料 | 是 |

### `Checkin`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `checkin_id` | string / uuid | 见字段说明 | 打卡标识 | 内部标识 | 是 |
| `plan_id` | string / uuid | 见字段说明 | 计划标识 | 内部标识 | 是 |
| `scheduled_at` | string / date-time | 见字段说明 | 对应计划执行时间 | 否 | 是 |
| `status` | string | `taken`、`missed`、`skipped` | 执行状态 | 健康资料 | 是 |
| `recorded_at` | string / date-time | 见字段说明 | 打卡记录时间 | 否 | 是 |

### `Adherence`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `member_id` | string / uuid | 见字段说明 | 健康档案成员标识 | 内部标识 | 是 |
| `from` | string / date-time | 见字段说明 | 统计起点（含） | 否 | 是 |
| `to` | string / date-time | 见字段说明 | 统计终点（不含） | 否 | 是 |
| `planned` | integer | ≥ 0 | 应执行次数 | 健康资料 | 是 |
| `taken` | integer | ≥ 0 | 已服次数 | 健康资料 | 是 |
| `ratio` | number / null | 见字段说明 | 已服次数除以应执行次数，无计划为 null | 健康资料 | 是 |

### `MetricCreateRequest`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `family_id` | string / uuid | 见字段说明 | 家庭标识 | 内部标识 | 是 |
| `member_id` | string / uuid | 见字段说明 | 健康档案成员标识 | 内部标识 | 是 |
| `metric_name` | string | 1–100 字符 | 指标名称 | 健康资料 | 是 |
| `type` | string | `blood_pressure_systolic`、`blood_pressure_diastolic`、`blood_glucose`、`heart_rate`、`weight`、`other` | 指标分类 | 健康资料 | 是 |
| `value` | number | 见字段说明 | 测量数值 | 健康资料 | 是 |
| `unit` | string | 1–32 字符 | 测量原单位，必须显式提交 | 健康资料 | 是 |
| `measured_at` | string / date-time | 见字段说明 | 测量时间 | 否 | 是 |
| `source` | string | `manual`、`simulated_device` | 手工录入或模拟设备 | 健康资料 | 否 |

### `Metric`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `metric_id` | string / uuid | 见字段说明 | 测量标识 | 内部标识 | 是 |
| `family_id` | string / uuid | 见字段说明 | 家庭标识 | 内部标识 | 是 |
| `member_id` | string / uuid | 见字段说明 | 健康档案成员标识 | 内部标识 | 是 |
| `metric_name` | string | 1–100 字符 | 指标名称 | 健康资料 | 是 |
| `type` | string | `blood_pressure_systolic`、`blood_pressure_diastolic`、`blood_glucose`、`heart_rate`、`weight`、`other` | 指标分类 | 健康资料 | 是 |
| `value` | number | 见字段说明 | 测量数值 | 健康资料 | 是 |
| `unit` | string | 1–32 字符 | 测量原单位，必须显式提交 | 健康资料 | 是 |
| `measured_at` | string / date-time | 见字段说明 | 测量时间 | 否 | 是 |
| `source` | string | `manual`、`simulated_device` | 手工录入或模拟设备 | 健康资料 | 是 |
| `risk_level` | RiskLevel | 见字段说明 | 规则确定的风险等级 | 健康资料 | 是 |
| `need_human_review` | boolean | 见字段说明 | 是否需要医生或药师确认 | 健康资料 | 是 |

### `MetricPoint`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `measured_at` | string / date-time | 见字段说明 | 测量时间 | 否 | 是 |
| `value` | number | 见字段说明 | 测量值 | 健康资料 | 是 |
| `unit` | string | 1–32 字符 | 测量原单位 | 健康资料 | 是 |
| `source` | string | `manual`、`simulated_device` | 测量来源 | 健康资料 | 是 |

### `MetricTrend`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `member_id` | string / uuid | 见字段说明 | 健康档案成员标识 | 内部标识 | 是 |
| `type` | string | `blood_pressure_systolic`、`blood_pressure_diastolic`、`blood_glucose`、`heart_rate`、`weight`、`other` | 指标分类 | 健康资料 | 是 |
| `from` | string / date-time | 见字段说明 | 窗口起点（含） | 否 | 是 |
| `to` | string / date-time | 见字段说明 | 窗口终点（不含） | 否 | 是 |
| `points` | array&lt;MetricPoint&gt; | 见字段说明 | 时间升序，不合并不同单位 | 健康资料 | 是 |

### `FollowUpCreateRequest`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `family_id` | string / uuid | 见字段说明 | 家庭标识 | 内部标识 | 是 |
| `member_id` | string / uuid | 见字段说明 | 健康档案成员标识 | 内部标识 | 是 |
| `title` | string | 1–100 字符 | 随访任务名称 | 健康资料 | 是 |
| `due_at` | string / date-time | 见字段说明 | 计划复查时间 | 否 | 是 |

### `FollowUpPatchRequest`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `status` | string | `pending`、`completed`、`cancelled` | 任务状态 | 健康资料 | 否 |
| `due_at` | string / date-time | 见字段说明 | 计划复查时间 | 否 | 否 |

### `FollowUp`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `id` | string / uuid | 见字段说明 | 随访标识 | 内部标识 | 是 |
| `family_id` | string / uuid | 见字段说明 | 家庭标识 | 内部标识 | 是 |
| `member_id` | string / uuid | 见字段说明 | 健康档案成员标识 | 内部标识 | 是 |
| `title` | string | 1–100 字符 | 随访任务名称 | 健康资料 | 是 |
| `due_at` | string / date-time | 见字段说明 | 计划复查时间 | 否 | 是 |
| `status` | string | `pending`、`completed`、`cancelled` | 任务状态 | 健康资料 | 是 |
| `created_at` | string / date-time | 见字段说明 | 创建时间 | 否 | 是 |

### `WeeklyReport`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `member_id` | string / uuid | 见字段说明 | 健康档案成员标识 | 内部标识 | 是 |
| `week` | string / date | 见字段说明 | Asia/Shanghai 周一日期 | 否 | 是 |
| `summary` | string | 1–500 字符 | 一周内档案摘要 | 健康资料 | 是 |
| `metrics` | array&lt;MetricTrend&gt; | 见字段说明 | 监测趋势 | 健康资料 | 是 |
| `follow_ups` | array&lt;FollowUp&gt; | 见字段说明 | 随访任务 | 健康资料 | 是 |
| `risk_level` | RiskLevel | 见字段说明 | 规则确定的风险等级 | 健康资料 | 是 |
| `need_human_review` | boolean | 见字段说明 | 是否需要医生或药师确认 | 健康资料 | 是 |

### `VisitPackageCreateRequest`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `family_id` | string / uuid | 见字段说明 | 家庭标识 | 内部标识 | 是 |
| `member_id` | string / uuid | 见字段说明 | 健康档案成员标识 | 内部标识 | 是 |
| `from` | string / date-time | 见字段说明 | 资料起点（含） | 否 | 是 |
| `to` | string / date-time | 见字段说明 | 资料终点（不含） | 否 | 是 |

### `VisitPackage`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `id` | string / uuid | 见字段说明 | 就诊资料包标识 | 内部标识 | 是 |
| `member_id` | string / uuid | 见字段说明 | 健康档案成员标识 | 内部标识 | 是 |
| `status` | AsyncStatus | 见字段说明 | 异步任务状态 | 健康资料 | 是 |
| `report_ids` | array&lt;string / uuid&gt; | 见字段说明 | 授权范围内的报告标识 | 健康资料 | 是 |
| `questions` | array&lt;string&gt; | 1–500 字符 | 待咨询问题 | 健康资料 | 是 |
| `failure` | PublicFailure / null | 见字段说明 | 失败时的公开信息 | 否 | 是 |

### `AgentInput`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `report_id` | string / uuid | 见字段说明 | 已确认的报告 | 内部标识 | 否 |
| `order_id` | string / uuid | 见字段说明 | 已有医嘱记录 | 内部标识 | 否 |
| `metric_id` | string / uuid | 见字段说明 | 档案测量记录 | 内部标识 | 否 |
| `follow_up_id` | string / uuid | 见字段说明 | 已有随访记录 | 内部标识 | 否 |

### `AgentTaskCreateRequest`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `family_id` | string / uuid | 见字段说明 | 家庭标识 | 内部标识 | 是 |
| `member_id` | string / uuid | 见字段说明 | 健康档案成员标识 | 内部标识 | 是 |
| `workflow` | string | `report_to_followup`、`instruction_to_medication`、`metric_to_visit_prep`、`followup_to_visit_prep` | 流程标识 | 否 | 是 |
| `input` | AgentInput | 见字段说明 | 与流程匹配的同成员已授权引用 | 健康资料 | 是 |

### `Evidence`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `source_id` | string / uuid | 见字段说明 | 证据来源标识 | 内部标识 | 是 |
| `title` | string | 1–100 字符 | 资料标题 | 个人/家庭资料 | 是 |
| `section` | string | 1–100 字符 | 可回查章节 | 否 | 是 |
| `excerpt` | string | 1–500 字符 | 可展示短摘录 | 否 | 是 |
| `url` | string / uri / null | 见字段说明 | 可公开核查的链接，未知为 null | 否 | 是 |

### `AgentResult`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `summary` | string | 1–500 字符 | 规则和证据摘要 | 健康资料 | 是 |
| `findings` | array&lt;string&gt; | 1–500 字符 | 发现列表 | 健康资料 | 是 |
| `actions` | array&lt;string&gt; | 1–500 字符 | 可展示建议列表，不自动执行 | 健康资料 | 是 |
| `uncertainties` | array&lt;string&gt; | 1–500 字符 | 缺失和不确定项 | 健康资料 | 是 |
| `evidence` | array&lt;Evidence&gt; | 见字段说明 | 可回查证据 | 否 | 是 |
| `risk_level` | RiskLevel | 见字段说明 | 规则确定的风险等级 | 健康资料 | 是 |
| `need_human_review` | boolean | 见字段说明 | 是否需要医生或药师确认 | 健康资料 | 是 |
| `trace_id` | string / uuid | 见字段说明 | 脱敏 Trace 标识 | 内部标识 | 是 |

### `AgentTask`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `task_id` | string / uuid | 见字段说明 | 任务标识 | 内部标识 | 是 |
| `member_id` | string / uuid | 见字段说明 | 健康档案成员标识 | 内部标识 | 是 |
| `workflow` | string | `report_to_followup`、`instruction_to_medication`、`metric_to_visit_prep`、`followup_to_visit_prep` | 流程标识 | 否 | 是 |
| `status` | AsyncStatus | 见字段说明 | 异步任务状态 | 健康资料 | 是 |
| `trace_id` | string / uuid | 见字段说明 | 脱敏 Trace 标识 | 内部标识 | 是 |
| `result` | AgentResult / null | 见字段说明 | 仅完成时可见的规则与证据结果 | 健康资料 | 是 |
| `failure` | PublicFailure / null | 见字段说明 | 失败时的公开信息 | 否 | 是 |
| `created_at` | string / date-time | 见字段说明 | 创建时间 | 否 | 是 |

### `TraceEvent`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `step` | string | `authorization`、`rules`、`tool`、`retrieval`、`model`、`summary` | 预定义处理阶段 | 否 | 是 |
| `status` | string | `started`、`completed`、`failed`、`skipped` | 该步骤的公开状态 | 否 | 是 |
| `duration_ms` | integer / null | 见字段说明 | 时长，毫秒，未知为 null | 否 | 是 |
| `at` | string / date-time | 见字段说明 | 事件发生时间 | 否 | 是 |

### `Trace`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `trace_id` | string / uuid | 见字段说明 | 脱敏 Trace 标识 | 内部标识 | 是 |
| `task_id` | string / uuid | 见字段说明 | 任务标识 | 内部标识 | 是 |
| `events` | array&lt;TraceEvent&gt; | 见字段说明 | 只含脱敏状态，不含原始推理或报告正文 | 否 | 是 |

### `SseProgress`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `event` | string | `progress` | SSE event 字段 | 否 | 是 |
| `id` | string | 1–100 字符 | 事件标识，用于重连恢复 | 否 | 是 |
| `data` | ProgressData | 见字段说明 | JSON 帧正文 | 否 | 是 |

### `ProgressData`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `task_id` | string / uuid | 见字段说明 | 任务标识 | 内部标识 | 是 |
| `status` | AsyncStatus | 见字段说明 | 异步任务状态 | 健康资料 | 是 |
| `progress` | integer | 0–100 | 处理进度，百分数 | 否 | 是 |

### `SseCompleted`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `event` | string | `completed` | SSE event 字段 | 否 | 是 |
| `id` | string | 1–100 字符 | 事件标识，用于重连恢复 | 否 | 是 |
| `data` | CompletedData | 见字段说明 | JSON 帧正文 | 否 | 是 |

### `CompletedData`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `task_id` | string / uuid | 见字段说明 | 任务标识 | 内部标识 | 是 |
| `result` | AgentResult | 见字段说明 | 可展示结果 | 健康资料 | 是 |

### `SseFailed`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `event` | string | `failed` | SSE event 字段 | 否 | 是 |
| `id` | string | 1–100 字符 | 事件标识，用于重连恢复 | 否 | 是 |
| `data` | FailedData | 见字段说明 | JSON 帧正文 | 否 | 是 |

### `FailedData`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `task_id` | string / uuid | 见字段说明 | 任务标识 | 内部标识 | 是 |
| `failure` | PublicFailure | 见字段说明 | 安全错误信息 | 否 | 是 |

### `AuditLog`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `audit_id` | string / uuid | 见字段说明 | 审计事件标识 | 内部标识 | 是 |
| `family_id` | string / uuid | 见字段说明 | 家庭标识 | 内部标识 | 是 |
| `actor_user_id` | string / uuid | 见字段说明 | 操作者账户标识 | 内部标识 | 是 |
| `action` | string | `read`、`create`、`update`、`grant`、`revoke` | 审计动作 | 否 | 是 |
| `resource_type` | string | `family`、`member`、`report`、`medication`、`metric`、`follow_up`、`visit_package`、`agent_task`、`grant` | 资源类型 | 否 | 是 |
| `resource_id` | string / uuid | 见字段说明 | 资源标识 | 内部标识 | 是 |
| `outcome` | string | `allowed`、`denied` | 权限结果 | 否 | 是 |
| `occurred_at` | string / date-time | 见字段说明 | 审计时间 | 否 | 是 |

### `Dashboard`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `family_id` | string / uuid | 见字段说明 | 家庭标识 | 内部标识 | 是 |
| `members` | array&lt;Member&gt; | 见字段说明 | 已授权成员 | 健康资料 | 是 |
| `medication_plans` | array&lt;MedicationPlan&gt; | 见字段说明 | 今日可见计划 | 健康资料 | 是 |
| `latest_reports` | array&lt;ReportSummary&gt; | 见字段说明 | 最近可见报告 | 健康资料 | 是 |
| `latest_metrics` | array&lt;Metric&gt; | 见字段说明 | 最近可见监测 | 健康资料 | 是 |
| `follow_ups` | array&lt;FollowUp&gt; | 见字段说明 | 待办随访 | 健康资料 | 是 |
| `risk_level` | RiskLevel | 见字段说明 | 规则确定的风险等级 | 健康资料 | 是 |
| `need_human_review` | boolean | 见字段说明 | 是否需要医生或药师确认 | 健康资料 | 是 |
| `unavailable_sections` | array&lt;string&gt; | `members`、`medication_plans`、`latest_reports`、`latest_metrics`、`follow_ups` | 因依赖异常缺失的板块；授权限制不据此枚举 | 否 | 是 |

### `MemberPage`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `items` | array&lt;Member&gt; | 见字段说明 | 当页项目 | 否 | 是 |
| `page` | integer | ≥ 1 | 当前页码 | 否 | 是 |
| `page_size` | integer | 1–100 | 每页条数 | 否 | 是 |
| `total` | integer | ≥ 0 | 匹配总条数 | 否 | 是 |

### `ReportSummaryPage`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `items` | array&lt;ReportSummary&gt; | 见字段说明 | 当页项目 | 否 | 是 |
| `page` | integer | ≥ 1 | 当前页码 | 否 | 是 |
| `page_size` | integer | 1–100 | 每页条数 | 否 | 是 |
| `total` | integer | ≥ 0 | 匹配总条数 | 否 | 是 |

### `MedicationPage`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `items` | array&lt;Medication&gt; | 见字段说明 | 当页项目 | 否 | 是 |
| `page` | integer | ≥ 1 | 当前页码 | 否 | 是 |
| `page_size` | integer | 1–100 | 每页条数 | 否 | 是 |
| `total` | integer | ≥ 0 | 匹配总条数 | 否 | 是 |

### `MedicationPlanPage`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `items` | array&lt;MedicationPlan&gt; | 见字段说明 | 当页项目 | 否 | 是 |
| `page` | integer | ≥ 1 | 当前页码 | 否 | 是 |
| `page_size` | integer | 1–100 | 每页条数 | 否 | 是 |
| `total` | integer | ≥ 0 | 匹配总条数 | 否 | 是 |

### `MetricPage`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `items` | array&lt;Metric&gt; | 见字段说明 | 当页项目 | 否 | 是 |
| `page` | integer | ≥ 1 | 当前页码 | 否 | 是 |
| `page_size` | integer | 1–100 | 每页条数 | 否 | 是 |
| `total` | integer | ≥ 0 | 匹配总条数 | 否 | 是 |

### `FollowUpPage`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `items` | array&lt;FollowUp&gt; | 见字段说明 | 当页项目 | 否 | 是 |
| `page` | integer | ≥ 1 | 当前页码 | 否 | 是 |
| `page_size` | integer | 1–100 | 每页条数 | 否 | 是 |
| `total` | integer | ≥ 0 | 匹配总条数 | 否 | 是 |

### `AuditLogPage`

| 字段 | 类型 / 单位 | 取值 | 说明 | 敏感性 | 必填 |
|---|---|---|---|---|---|
| `items` | array&lt;AuditLog&gt; | 见字段说明 | 当页项目 | 否 | 是 |
| `page` | integer | ≥ 1 | 当前页码 | 否 | 是 |
| `page_size` | integer | 1–100 | 每页条数 | 否 | 是 |
| `total` | integer | ≥ 0 | 匹配总条数 | 否 | 是 |

## 统一响应信封

| 字段 | 类型 | 取值与用途 | 敏感性 |
|---|---|---|---|
| `code` | integer | 成功为 0，错误为非零业务码 | 否 |
| `message` | string | 固定的公开消息 | 否 |
| `data` | schema object | 成功时的业务数据 | 见各实体 |
| `details` | schema object | 仅失败时的公开明细 | 否 |
| `request_id` | UUID v4 | 请求与日志关联 | 否 |

## 阶段 3 报告字段

| 字段或存储 | 内容 | 敏感性 |
|---|---|---|
| `report_jobs` | 报告和任务绑定、成员内 SHA-256 去重、页数、阶段、进度、事件版本和租约 | 敏感元数据，仅内部存储 |
| `ReportField.raw_name/name` | OCR 候选名称、标准化名称 | 健康数据 |
| `ReportField.page/bbox` | 页码从 1 开始，框为 `[x_min,y_min,x_max,y_max]` 归一化坐标 | 健康数据 |
| `ReportField.flag/needs_review/review_reasons` | 原参考范围比较结果及质量复核原因 | 健康数据 |
| `confirmed_report_items` | 原记录、确认后记录、标准单位值、确认日期、操作人及时间 | 正式健康数据 |
| `ReportTrendPoint.reference_range/reference_unit` | 每个历史点使用当次原报告的参考范围与对应单位。`value/unit` 为标准单位值 | 正式健康数据 |
| `FollowUp.report_id` | 可选关联报告。`suggested` 表示待本人确认，变为 `pending` 后进入家庭首页待复查 | 健康数据 |
| `VisitQuestions` | 用户编辑的就诊问题清单及确认标识 | 健康数据 |


## 阶段 4 用药字段补充

| 表 | 阶段 4 字段和约束 |
| --- | --- |
| `drugs` | `generic_name/brand_name/strength/dosage_form/ingredients/evidence`，受版本化字典控制。 |
| `medication_orders` | `source/doctor/issued_on/dose_value/unit/frequency/route/course_start/course_end/daily_times`，包含原料药选择 `drug_id`。状态 `draft/confirmed/ended`。私有照片键和停发时间点仅保存在服务端。 |
| `medication_plans` | `(order_id, scheduled_at)` 唯一，排定时间为 UTC。疗程以 Asia/Shanghai 的日期为界。 |
| `medication_checkins` | `plan_id` 唯一，保存 `scheduled_at/taken_at/recorded_at/status` 与操作者，系统漏服无操作者。 |
| `safety_screenings` | 与医嘱关联，保存规则版本、证据、转人工和筛查时间。草稿编辑后需重筛。 |
| `medication_notifications` | `plan_id` 唯一，记录站内提醒。短信/推送适配器默认无实例。 |
