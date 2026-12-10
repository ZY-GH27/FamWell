# 康护家 FE-00 合成低保真原型

仅用于信息架构、用户流程、页面布局和跳转验收。无业务逻辑、真实认证、文件上传、医学规则、后端请求或 Agent 调用。

## 查看

```bash
pnpm install
pnpm dev
```

打开终端显示的本地地址。全部页面通过 Hash 路由访问；左侧导航和页面操作均可点击。顶部可切换老人模式，“异常记录”可打开静态紧急中断层。

## 构建与验收

```bash
pnpm build
pnpm test:wireframes
```

测试使用本机 Chrome 验收 `dist/`，Playwright 自动启动并关闭生产预览服务。截图写入 `../docs/design/wireframes/`。

## 数据边界

张家成员来自 `test_data/zhang_family.json`，其余内容均为合成原型或示例字段占位。常驻免责声明与风险文案以 `docs/handoff/FE-00.md` 为准。
