# 康护家前端

康护家 FE-01 前端骨架与 API 契约接入。当前交付包含 React 工程、生成类型、统一请求层、契约 Mock、全局布局、通用安全组件、FE-00 页面路由壳和自测；不代表真实后端或医学业务闭环已经验收。

## 1. 环境与固定技术栈

本次实测环境：Node.js `v24.21.0`、pnpm `12.23.0`。建议使用相同主版本，包管理器固定为 pnpm。

- React 18、TypeScript strict、Vite 5、React Router 6
- Ant Design 5、ECharts 5、TanStack Query 5、Zustand
- axios、dayjs（展示时区 Asia/Shanghai）
- MSW 2、openapi-typescript
- Vitest、Testing Library、Playwright
- ESLint、Prettier，路径别名 `@/` 指向 `src/`

## 2. 安装与启动

```bash
cd frontend
pnpm install
```

### Mock 开发模式

```bash
pnpm dev:mock
```

该命令通过 `cross-env` 设置 `VITE_USE_MOCK=true` 和 `VITE_API_BASE_URL=http://localhost:8000`，无需创建环境文件。Vite 默认端口为 `7100`，可覆盖：

```bash
pnpm dev:mock --port 7100
```

Mock 仅使用 `../docs/api/mock/` 中的合成数据。启动后会载入张家合成会话，方便检查所有页面；这不代表真实鉴权成功。

### 真实后端开发模式

```bash
Copy-Item .env.example .env.local
```

将 `.env.local` 中 `VITE_USE_MOCK` 改为 `false`，再执行：

```bash
pnpm dev
```

| 变量                | 示例                    | 说明                                              |
| ------------------- | ----------------------- | ------------------------------------------------- |
| `VITE_API_BASE_URL` | `http://localhost:8000` | API 根地址；未以 `/api/v1` 结尾时请求层会自动补齐 |
| `VITE_USE_MOCK`     | `true`                  | 仅在开发环境且值严格等于 `true` 时启动 MSW        |

`.env.example` 仅含本地占位值。不得在前端环境文件、源码或仓库中放真实密钥。

## 3. 常用脚本

| 命令                 | 用途                                                    |
| -------------------- | ------------------------------------------------------- |
| `pnpm dev`           | 启动普通开发服务器                                      |
| `pnpm dev:mock`      | 启动契约 Mock 开发服务器                                |
| `pnpm gen:api`       | 从 `../docs/api/openapi.yaml` 生成 `src/types/api.d.ts` |
| `pnpm lint`          | ESLint 检查                                             |
| `pnpm test`          | 运行 Vitest 单元与组件测试                              |
| `pnpm e2e`           | 依次运行 Mock 与无 MSW 紧急风险 Playwright 回归         |
| `pnpm e2e:emergency` | 仅运行无 MSW 的紧急风险、桌面和移动端回归               |
| `pnpm build`         | TypeScript 严格检查与生产构建                           |
| `pnpm preview`       | 预览已有 `dist/` 生产构建                               |

`pnpm typegen` 和 `pnpm test:e2e` 分别是 `gen:api`、`e2e` 的兼容别名。Playwright 使用本机 Chrome，运行前无需先构建；Mock 回归使用 `7100`，紧急风险回归使用 `7101`，两套服务都会在结束后自动停止。

## 4. 契约类型与 API 模块

```bash
pnpm gen:api
```

`src/types/api.d.ts` 是生成文件，禁止手改。`src/api/` 的请求参数、请求体和响应均引用生成文件中的 `components` 或 `operations`，不得另写重复业务接口类型。

模块按领域划分：

- `auth.ts`：登录、刷新会话、当前用户。
- `family.ts`：家庭、Dashboard、成员、授权与撤销。
- `report.ts`：报告列表、上传、详情、确认、重试。
- `medication.ts`：药品与医嘱、确认、计划、打卡、依从性。
- `metric.ts`：监测列表、录入、趋势。
- `followup.ts`：随访、周报、就诊资料包。
- `agent.ts`：Agent 任务、脱敏 Trace、带鉴权和恢复标识的 SSE。
- `audit.ts`、`health.ts`：审计与健康检查。

### 请求层行为

`src/api/client.ts` 统一处理：

- 从内存会话附带 `Authorization: Bearer <token>`，不持久化 token。
- 成功信封仅解包 `data`；业务非零和 HTTP 错误统一转换为 `BusinessError`。
- 错误对象保留 `code`、`message`、`details`、`httpStatus`、`request_id`／`requestId`。
- `401` 清空内存会话并派发登录过期事件；`2xxxx` 映射为鉴权／权限状态。
- 默认超时 30 秒，上传 120 秒，Agent 请求及 SSE 60 秒。长超时数值为本阶段前端默认值，待真实服务 SLA 联调确认。
- 错误码和公开文案见 `src/utils/errorCodes.ts`，对照 `../docs/ERROR_CODES.md`。

## 5. Mock 与生产隔离

`src/mocks/handlers.ts` 通过 `import.meta.glob` 读取 `../docs/api/mock/*.json`，按契约 `operationId` 注册 HTTP 和 SSE 响应。开发请求可带 `X-Mock-Scenario`：

- `partial`、`empty`、`failed`、`emergency`：选择对应 operation 的场景 fixture。
- `error_20002` 等 `error_*`：选择错误 fixture，并按错误码返回 HTTP 状态。
- 未提供场景或场景不存在时，回退到 operation 默认 fixture。

`src/main.tsx` 只在 `import.meta.env.DEV && VITE_USE_MOCK=true` 分支动态加载 MSW 和合成会话。`vite.config.ts` 仅在开发服务器暴露 `public/`，生产构建不复制 Worker。生产验收同时搜索 `dist/` 中的 MSW、Worker、fixture 标识与合成 token。

## 6. 页面与通用组件

业务页面配置集中在 `src/app/pageDefinitions.ts`，共享页面壳和数据视图位于 `src/features/shared/`。打开页面只读取契约数据，不自动创建或修改任务。

- 家庭：`/family`、`/family/roles`、`/profile`。
- 报告：`/reports`、`/reports/upload`、`/reports/:report_id/confirm`、`/reports/:report_id/interpretation`；另保留 `/reports/confirm`、`/reports/interpretation` 静态 Mock 别名。
- 用药：`/medications`、`/medications/instructions`、`/medications/calendar`、`/medications/checkins`、`/medications/adherence`。
- 监测：`/metrics`、`/metrics/entry`、`/metrics/trends`、`/metrics/abnormal`。
- 随访：`/follow-ups`、`/follow-ups/calendar`、`/follow-ups/tasks`、`/follow-ups/questionnaire`、`/follow-ups/summary`。
- 周报与资料包：`/weekly`、`/visit-package`。
- Agent：`/agent`、`/agent/tasks/:task_id`，静态 Mock 别名为 `/agent/result`。
- 技术与状态：`/tech-view`、`/states`。
- 其他：`/`、`/login`、`/403`、`/error`、404。

通用组件包括 `RiskTag`、`HumanReviewBanner`、`EmergencyAlert`、`EmergencyInterruption`、`EvidenceList`、`UncertaintyList`、`TaskStatus`、`UnitValue`、`SimulatedBadge`、`EmptyState`、`ErrorState`、`NoPermission`、`PageLoading`、`TimeoutState`、`PartialSuccess`、`Disclaimer` 和 `AgentResultCard`。每个组件均有 Vitest 断言，交互组件另有点击或展开测试。

## 7. 主题、响应式与数据安全

- `src/styles/tokens.ts` 提供普通／老人模式 token，`AppProviders.tsx` 切换 Ant Design `ConfigProvider` 主题。
- 顶栏包含当前家庭、当前成员、老人模式和用户菜单；窄屏使用抽屉导航。
- 仅 `famwell:display-preferences` 中的老人模式偏好可持久化；会话、token、家庭和健康上下文只存内存。
- 固定风险文案、人工复核文案和页脚免责声明不得改写。
- Dashboard 整体或最新监测、监测列表、周报及 Agent 结果中的契约 `emergency` 直接全屏中断普通结果，提供 `href="tel:120"`，不展示推理过程或自动处置。关闭弹层后仍保留静态紧急中断状态，不恢复普通业务内容；同页收到不同契约紧急记录时重新弹出，同一记录重取保持关闭。前端不计算或改变风险等级。
- 查询已经报错时，不再把 TanStack Query 保留的旧响应送入紧急判定。已展示 `200 emergency` 后，重取及自动重试返回 403／20002 会显示“暂无访问权限”，并隐藏缓存的紧急状态、人工复核和业务记录；直接 403 对照走同一权限视图。
- OCR 未知值、缺失单位、无计划依从率和不一致趋势单位均明确提示，不由前端补造。
- 证据按契约展示 `source_id`、标题、章节、摘录和可用的 HTTPS 链接；契约没有机构字段，不虚构机构。
- 技术视图只展示脱敏事件，不展示原始思维链、报告原文或敏感凭据。

## 8. 测试与构建

```bash
pnpm lint
pnpm test
pnpm build
pnpm e2e
```

本轮最终结果：lint 无错误或警告；17 个测试文件共 76 项通过；55 项 Playwright 测试通过，其中 41 项为原 Mock 与路由回归，14 项为无 MSW 紧急风险与权限缓存回归；35 个静态／动态／工具路由均可打开且 console error、page error、资源 404 为 0；375、768、1024、1440 像素代表页面无横向溢出。截图和跟踪位于被 Git 忽略的 `test-results/`。

生产构建可通过，但 Ant Design vendor 与主包仍有超过 500 kB 的 Vite 体积提示，后续按实际页面性能做路由级拆包，不以增大警告阈值掩盖。

## 9. 当前边界与待联调

- 当前是 FE-01 页面壳和只读 Mock 接入；上传、人工确认、计划调整、打卡等写入业务细节留待后续任务包。
- 真实登录、刷新、家庭成员授权、路由守卫、401／2xxxx 后端组合场景和 SSE 重连需要 Codex 联调。
- 不用 Mock 成功冒充真实后端、OCR、Agent、设备或外部机构接入。
- 页面状态组件已覆盖加载、空、错误、无权限、超时、局部成功；真实接口的逐页组合状态仍需联调验收。
