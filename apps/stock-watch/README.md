# 股票自选行情 · 小米手表 S5

`apps/stock-watch/` 是本多快应用仓库中的独立 VelaOS 5.x 项目，480×480 圆屏；使用 AstroBox 侧载。

## 版本 0.2.9

登录页账号默认为空，输入账号后再填写密码。已有有效会话可直接进入自选行情。

## 版本 0.2.8

实时行情和分时主接口被对端关闭连接时，按来源超时切换东方财富备用域名与腾讯行情。腾讯报价和分时覆盖沪深 A 股、美股；美股使用独立 UsMinute 接口及当地交易时间，半年收盘价继续使用不复权日线。请求必须匹配证券代码、有效日期和价格。图表切换或离开后，旧请求不能继续更新页面；全部来源失败时保留已有缓存。详情提示区分数据异常与行情源暂不可用，不再统一归因于用户网络。短期优先使用已验证可用源，保留全部备用链路；合并相同进行中的请求，减少重复解析及无变化重绘，并用有容量上限的内存图表缓存加快重进详情。功能、行情校验和刷新频率保持不变。

## 版本 0.2.7

个股详情可左右滑动切换分时与近半年走势，记住上次查看的类型（首次默认分时）。分时每分钟自动更新，离开页面暂停；横轴固定为完整交易时段，未到的时间不补点、不延长价格线。A 股显示 09:30–15:00，港股与美股显示当地 09:30–16:00；A 股与港股午休压缩。非交易日显示接口最近交易日并明确标注日期。不支持的市场可切换到半年走势。

两种走势均使用原生 chart 绘制价格折线；未找到受支持的圆点关闭配置，保留原生节点，不使用图片绘图。

## 版本 0.2.6

点击个股进入近六个月的每日收盘价折线图（不复权，不含当天未完成日线）。切换分组时立即复用内存行情缓存并后台更新；请求失败保留已有数值。行情缓存按会话隔离，退出或更换账号会清除。

- 圆屏自适应最多四列，中心优先；满屏按 3/4/4/3 显示 14 只，只有一只时居中。超过单屏容量上下滑动翻页。
- 左右滑动切换股票分组；按分组 ID 记住最后选择，重新打开优先恢复，不修改云端默认分组。
- 仅显示股票名称及纯文本涨跌幅，不显示股票代码、价格、图表、刷新按钮或常驻说明文案。
- 名称和涨跌幅相对上一四列开发版各增大 2px；四列为 20px / 23px，双列为 24px / 27px，单只为 29px / 32px。
- 左右首选外边距减半；中心四行底边距由 98px 缩到 49px。外侧逐行沿圆弧收窄，保留 6px 圆内安全间距。长名称单行省略，不越过表盘边缘。
- 进入页面、切换分组自动更新；切组及退出后不接受旧请求回写。
- 登录请求固定为 `POST https://api.hqzs.top/apis/account/login`，JSON 为 `{account,password}`；只保留会话 token，不持久化密码。
- 登录后通过 `GET https://api.hqzs.top/apis/position/info?type=1` 读取用户股票分组，header `token`、`platform: 3`。
- 从 `data.curGroup`、`data.groups[].position` 解析股票（只读）。忽略基金，保留代码前导零、去重、排序；行情使用东方财富公开批量接口，每次最多 40 只。
- **不调用云备份恢复 API，也不依赖浏览器插件手动云备份。**

## 分组缓存（v0.2.6）

进入或恢复首页先检查 `GET /apis/position/info/last` 的股票更新时间。未变化时复用本地完整股票分组；有变化、缓存缺失/损坏时再请求 `GET /apis/position/info?type=1`。行情继续更新。设置同步强制拉取分组。缓存按账号隔离，仅保留显示必要字段；分组数据与更新时间一起保存，失败不提前更新缓存版本。

## 开发 / 构建

```bash
cd apps/stock-watch
npm install
npm test
npm run release
```

`npm run release` 仅生成 RPK；编译成功不等于通过真实 S5 的触控、蓝牙及全部显示验收。

## 发布与 CI

向 `main` 推送提交或创建目标分支为 `main` 的 PR 时，会自动运行不使用 Secrets 的应用测试。手动运行入口为 GitHub **Actions → Stock Watch S5 CI and Release → Run workflow**，选择 `main` 分支及 `action`：

- `test`（默认）运行源码检查与应用测试，不需要 Secrets。
- `real-test` 运行生产 API 只读检查和完整应用流程，需要 Environment `STOCK_E2E_ACCOUNT` 中的 `STOCK_E2E_ACCOUNT`、`STOCK_E2E_PASSWORD`。
- `release` 运行上述检查和原生导航检查，通过后使用固定签名构建并发布 RPK。除账号 Secrets 外，还需要同一 Environment 中的 `VELA_SIGN_PRIVATE_PEM`、`VELA_SIGN_CERTIFICATE_PEM`。

Release tag 格式为 `stock-watch-v<version>`，发布包可在仓库 **Releases** 页面获取。不要将 Secret 值写入代码、Issue、工作流输入或 Release；检查不得输出密码、Token、持仓代码或完整响应体，模拟器只使用合成数据。CI 结果以对应 Actions run 为准，模拟器导航和程序调用不能替代 S5 真机触控、蓝牙及显示验收。

## 蓝牙与网络诊断

原生网络请求沿用 `@system.fetch`。只连接蓝牙时，应保持手机联网，并确认小米运动健康正常运行且未被限制后台。实际连接效果仍需在目标手机和手表组合上验证，不能据此推断所有手机与系统版本均已兼容。

设置页的网络诊断分别检查后端和东方财富的公开 HTTPS 地址；诊断不发送密码、Token 或用户持仓，每个请求设有 8 秒超时。本项目未引入 SimpleFetch 或额外手机端代理。

## 安装与签名

使用 AstroBox 安装 Release 中的 `.rpk`。当前版本号为 `0.2.9`，`versionCode` 为 `20`。

GitHub Release 使用固定签名；本地 `npm run release` 没有签名材料时可使用临时签名。签名不同可能无法覆盖安装，卸载旧版再装会清除本地登录状态和分组记忆。

## 组件与依赖

输入组件使用 MIT 开源 `NEORUAA/Vela_input_method`，固定版本 `67338b1e16ee3c72f3ec3c9f3756b4f8746672fe`，构建时执行 `scripts/prepare-keyboard.cjs`。这不是系统自带输入法。

本仓库采用 MIT License；该输入法组件的第三方 MIT 许可见 [VELA_INPUT_METHOD_LICENSE.txt](THIRD_PARTY_LICENSES/VELA_INPUT_METHOD_LICENSE.txt)。

证券行情为第三方数据，可能延迟、缺失或短时不可用，仅供参考。账户 token 保存在 Vela `@system.storage` 中，公开代码和安装包不预置密码。
