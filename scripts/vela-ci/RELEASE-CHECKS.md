# 原生 Vela 发布门禁说明

本目录的模拟器自动化包含两种独立验证能力：

- `navigation`：基于真实 VelaOS 5.0/NuttX 的 `@system.storage` 读取、`router.replace`、设置页 `router.push`、同步返回首页的生命周期验证（模拟器内的临时虚构 Token，不访问真实用户数据）。**它是发布前必过的原生测试。**
- `controls`：尝试通过 GitHub 托管 Ubuntu 模拟器的 gRPC、ADB 和 Xvfb 向点击事件注入输入。已发现此模拟器的输入桥接未触发 `onclick`，**不能拿它代替 S5 真机的触控验收，也不应混淆为页面逻辑失败**。

Release Workflow 只接受**与构建 Git SHA 完全一致**的 `navigation` 工作流成功结果，并且必须先通过生产 API Secrets 支持的只读登录、持仓及行情 E2E。实际 S5 屏幕触控、键盘操作和蓝牙网络仍需人工验收。

本文件作为 `scripts/vela-ci/**` 里的 CI 测试说明，也确保有意发布的那个提交触发 Vela 验证，而不只触发 RPK 构建。
