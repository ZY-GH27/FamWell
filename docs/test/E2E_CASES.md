# 阶段 7 · 全系统联调用例

## 环境与执行

使用 [阶段 7 隔离部署](../../deploy/README.md#阶段-7全系统联调)，只输入 [合成数据](../../test_data/STAGE-07.md)。浏览器指向 Nginx 的生产构建，同源 `/api/v1`，禁用 MSW 与后端 Mock。本人、照护者、另一家庭和重置管理员分开登录。运行浏览器用例与性能脚本时串行执行，避免重置数据和共用限流干扰测量。完整验收须在同一次部署中串行完成 C01～C04，再独立运行异常和权限复验。[四个核心用例的运行命令](../../deploy/README.md#阶段-7-报告在线续验)

## 核心场景

| 编号 | 操作 | 应通过的断言 | 执行入口 |
|---|---|---|---|
| E2E-C01 | 本人上传单栏 PNG，核对 OCR 框、页码和单位，提交确认，再上传双栏 PDF 与拍照 JPG，核对历史趋势，打开解读，创建复查并回到首页 | 未确认数据不入档，确认后仍保留原文定位，已确认年份对比有单位。在线解读能追溯依据，复查进入首页 | `report-closed-loop.spec.ts` 完整闭环及 `scripts/check-stage07-reports.py --agent-mode live` 三版式实测 |
| E2E-C02 | 本人查找药品、手选规格、录入并确认合成医嘱，查看计划和提醒，在到期后打卡，查看依从性 | 不填补剂量和疗程。确认前无计划，确认后按输入生成，打卡和依从性一致 | `medication-closed-loop.spec.ts` 真实完整闭环 |
| E2E-C03 | 本人预览持续异常模拟设备数据，确认逐条录入，查看趋势、异常列表与本周原始记录 | 明示模拟，四条收缩压记录进入七日趋势，周报只统计上海自然周内记录。持续异常触发随访建议 | `monitor-followup-closed-loop.spec.ts` 前半段和周报 |
| E2E-C04 | 本人创建慢病计划与医生目标，添加监测安排，确认复查，填写问卷，生成阶段摘要和私有 PDF，授权照护者查看 | 日历可查，目标来源准确，摘要标人工复核，PDF 下载需要鉴权且 URL 无凭据 | `stage05-delivery-safety.spec.ts` 独立随访及 `monitor-followup-closed-loop.spec.ts` 后半段 |

## 异常与安全

| 编号 | 操作 | 应通过的断言 | 执行入口 |
|---|---|---|---|
| E2E-X01 | 上传错误类型、重复文件、过量文件和包含活动内容的合成 PDF | 拒绝写入，业务码可区分，私有桶不可匿名访问 | 后端 `test_upload_boundaries_duplicates_and_private_bucket`、`test_active_pdf_is_rejected` |
| E2E-X02 | 输入模糊、缺单位和低置信度数据。确认后分别模拟 Agent 禁用、超时、知识为空和无效输出，发起重试 | 标记不确定。双栏 PDF OCR 单位误识别时，先核对无效提交被拒绝，再按原件修正并提交。已确认指标保留，解读明确失败，无假结果，重试使用同一报告 | 真实浏览器 `真实 OCR 入档与 Agent 禁用降级`、`scripts/check-stage07-reports.py --agent-mode disabled`，以及后端报告规则、传输及重试用例 |
| E2E-X03 | 提交缺剂量医嘱，随后分别触发过敏、严重相互作用与提示词注入 | 缺字段无计划，高风险转人工。无模型改药或改剂量 | 浏览器 `真实缺失剂量`、`真实严重相互作用`，后端用药安全用例 |
| E2E-X04 | 用错误单位和重复数据录入，再提交明确急症征象 | 错单位拒绝且无写入，重复数据不产生多条。急症直接提示「立即拨打 120 或前往急诊」，跳过模型链 | `stage05-delivery-safety.spec.ts` 急症、疑似单位错误，后端监测及总控规则用例 |
| E2E-X05 | 在隔离测试中注入通知投递失败和总控模型超时后重试 | 状态准确可恢复，部分成功保留真实结果，撤权后停止重试 | 后端 `test_notification_failure_retry_and_revoke`、`test_monitor_partial_and_retry` |

## 权限

| 编号 | 操作 | 应通过的断言 | 执行入口 |
|---|---|---|---|
| E2E-P01 | 用无效、过期或已轮换的令牌读个人信息 | 拒绝且不返回健康数据 | 后端 `test_invalid_expired_and_rotated_tokens` |
| E2E-P02 | 王家账号读张家数据，再直连报告、任务和资料包地址 | 一致拒绝，响应不泄露数据或记录存在性 | 后端 `test_cross_family_and_missing_use_same_403`、`test_permissions_recheck_and_session_binding`、`test_plan_questionnaire_and_private_pdf` |
| E2E-P03 | 已授权照护者查看报告、用药与随访，尝试写入，再由本人撤权后复用会话 | 写入拒绝，撤权后隐藏旧结果并停止敏感读操作 | 浏览器报告只读、用药撤权、FE-05 撤权及 `defect-repair.spec.ts` 中 D-02-02、监测记录和慢病计划撤权后隐藏缓存的专项。后端 `test_scopes_and_revocation_on_old_token` |
| E2E-P04 | 用演示管理员读家庭，随后重置演示数据，再用旧普通账号令牌访问 | 管理员不能读取健康数据，重置只影响演示家庭，旧令牌失效 | 后端 `test_demo_admin_cannot_view_any_family_and_reset_preserves_private` |

## 环境和生产前端

| 编号 | 操作 | 应通过的断言 |
|---|---|---|
| E2E-ENV-01 | 从空容器和卷运行 `start-stage07.ps1`，再运行一次 | 自动构建、迁移、初始化私有桶和合成数据。重复启动保留数据，仅 Nginx 绑定回环端口 |
| E2E-ENV-02 | 修改合成数据，执行 `reset-demo.ps1 -Stage07` 后再次查询 | 固定角色数据恢复，旧会话失效，未授权环境不能重置 |
| E2E-ENV-03 | 在阶段 7 隔离环境中重建后端，确认后端容器 IP 已改变 | 后端就绪后无需重启 Nginx，就绪接口返回 200，Mock 路径维持 404 |
| E2E-FE-01 | 按同源 `VITE_API_BASE_URL=/api/v1` 和 `VITE_USE_MOCK=false` 构建并递归扫描产物 | 文件名和内容无 `_mock`、`msw`、`mockServiceWorker`。生产无硬编码合成演示页 |
| E2E-FE-02 | Chrome 和 Edge 上刷新五个深层路由，重新登录，验证静态文件和 MIME | `try_files` 返回应用 HTML，安全重登后返回原目标。真实资源 200，缺失资源及 Mock URL 404 |
| E2E-FE-03 | 观察生产浏览器错误、网络和 Worker | 正常路径无明显控制台错误、无资源 404、无 Worker 注册，业务请求同源 |
| E2E-FE-04 | 在桌面和窄屏执行核心路径，用键盘操作，测试空、超时与部分成功，连续计时演示 | 易读、不溢出、焦点可见、错误可恢复。主演示实际时长 3～5 分钟 | `stage07-demo.spec.ts` 在真实 Nginx 环境覆盖四步键盘跳转、焦点恢复和报告列表超时重试。主演示另行计时 |

逐项结果见 [DEFECTS](../acceptance/DEFECTS.md#阶段-7)，性能记录见 [PERFORMANCE](PERFORMANCE.md)。
