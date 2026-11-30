# S5 股票自选快应用 · 质量与验收

## 固定后端契约

生产前缀：`https://api.hqzs.top/apis`，**禁止改用腾讯云测试域名**。

| 流程 | 方法/路径 | 验证 |
|---|---|---|
| 账户登录 | POST /account/login | `{account,password}`，响应 `status:"000"`、`data.token` |
| 用户股票持仓 | GET /position/info?type=1 | token 和 platform:3 请求头，`data.curGroup` + `data.groups[].position` |
| 股票分组列表 | GET /group/list?type=1 | token，只读 |
| 单分组股票 | GET /position/info/:groupId | token，只读，`data.position` |
| 东方财富行情 | GET https://push2.eastmoney.com/api/qt/ulist.np/get | `secids` 与 `f2/f3/f4/f12/f13/f14/f18` |

任何测试脚本均不使用新增/修改/删除持仓、备份或账户的接口。

## 覆盖维度

自动化包含以下可独立验证的功能（测试代码位于 `apps/stock-watch/tests`）：

- 登录：首次无 Token、已有 Token 跳过登录、单字段密码输入、删除、长度约束、登录成功保存 Token、登录失败不泄露凭据、服务器失败与网络错误。
- 用户数据：当前股票分组、默认分组回退、空分组、证券排序去重、前导零、深圳/上海交易所市场映射、基金过滤、异常字段。
- 首页：首次未登录状态、自动同步与实时行情、无需重复同步、手动刷新、弱网重试、会话过期、并发旧响应隔离。
- 行情：批量分片、接口字段、不同顺序的返回、合法 -1% 跌幅、停牌、缺失/空字段、空接口返回、部分失败、零结果。
- 设置：登录状态、重新同步返回首页、保存失败、退出确认/取消、成功清除登录、删除失败保持原会话。
- 结构：Vela 模板页面真实路径、中文文案、合法 manifest 权限、圆屏设计宽度、第三方键盘事件接线。

Node 单元测试/模拟生命周期校验不能证明 100% 的设备行为。真正的实机网络、蓝牙转发、点击精度与字体裁切需在 S5 确认。

## 真实 API 检查与 CI 入口

向 `main` 推送提交或创建目标分支为 `main` 的 PR 时会自动运行不使用 Secrets 的应用测试。手动入口为 GitHub **Actions → Stock Watch S5 CI and Release → Run workflow**，选择分支 `main` 和 `action`：`test`（默认）运行无密钥检查；`real-test` 运行生产 API 只读检查；`release` 还要求原生导航检查通过后才会签名发布。

真实 API 检查使用 Environment `STOCK_E2E_ACCOUNT` 中的 `STOCK_E2E_ACCOUNT` 与 `STOCK_E2E_PASSWORD`。Release 另需同一 Environment 中的固定签名 Secrets `VELA_SIGN_PRIVATE_PEM`、`VELA_SIGN_CERTIFICATE_PEM`。不在文档、代码、Issue、工作流输入或 Release 中保存 Secret 值。成功发布使用 `stock-watch-v<version>` tag，RPK 位于仓库 Releases 页面。

## 模拟器

Linux VelaOS 5.0 模拟器可用于观察部分渲染，不能完全验证实际触屏输入与蓝牙网络。`release` 入口会要求原生导航检查通过；截图或静态预览成功不等同于业务 E2E 成功。每次检查的实际结果以对应 Actions run 和产物为准.

## 0.2.1 登录生命周期回归

小米 Vela `@system.storage.get` 成功回调**直接返回字符串**，不是 `{ data: value }`。所有页面必须使用 `services/session.js:readStoredValue`，并用原始字符串模拟存储。登录页成功存储 Token 后立即读回校验，再 `router.replace({uri:'/pages/index'})`，避免重复页面回退。`tests/session-e2e.test.cjs` 覆盖整个跨页面流程，包含登录、Token 持久化、首页持仓、行情、设置同步、退出与重新登录。

## CI 与 Release 页面

工作流定义见 [Stock Watch S5 CI and Release](../.github/workflows/stock-watch-release.yml)。`test` 不读取 Secrets；`real-test` 与 `release` 使用 Environment `STOCK_E2E_ACCOUNT`。`release` 检查当前提交的源码测试、原生导航、生产 API 只读流程和固定签名，成功后创建 `stock-watch-v<version>` Release。具体状态以 Actions run 和仓库 Releases 页面为准。

## Bluetooth-only 连接诊断（v0.2.2）

`@system.network.getType` 仅表示网络类型，不能证明外部 HTTPS 可达。设置中的诊断明确给出后端与东方财富的独立请求结果，测试用例覆盖蓝牙、Wi-Fi、未知网络、网络 API 失败、重复点击、页面隐藏和过期响应。请在 S5 真机关闭 Wi-Fi、保持蓝牙及手机数据联网，点击网络诊断并记录“蓝牙 / 后端 / 行情”显示结果，再打开 Wi-Fi 对比。这一项无法在没有真实配对手机的 Linux Vela 模拟器内完成。

不能自动开启系统 Wi-Fi，也不能将蓝牙配对直接当作通用 HTTP 网络代理。
