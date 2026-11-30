# Xiaomi Watch Quick Apps

面向 Xiaomi Watch S5（480×480 圆屏）的多快应用仓库，每个 `apps/<app-name>/` 是独立 Vela 项目，可以单独编译、安装。当前只有 [股票自选行情](apps/stock-watch/README.md)。

```bash
cd apps/stock-watch
npm install
npm test
npm run build
```

使用 AstroBox 安装该应用构建的 RPK。新增项目请放到 `apps/<new-app>/`，不要与其他项目共享 manifest / 构建输出。

## CI 与 Release

向 `main` 推送提交或创建目标分支为 `main` 的 PR 时，会自动运行不使用 Secrets 的应用测试。

手动运行时，打开 GitHub 仓库的 **Actions → Stock Watch S5 CI and Release → Run workflow**，分支选择 `main`，再选择 `action`：

- `test`（默认）：运行源码检查与应用测试，不需要 Secrets。
- `real-test`：运行生产 API 只读测试，需要 Environment `STOCK_E2E_ACCOUNT` 中的 `STOCK_E2E_ACCOUNT`、`STOCK_E2E_PASSWORD`。
- `release`：运行测试、真实 API 只读检查和原生导航检查，通过后用固定签名构建并发布 RPK。除账号 Secrets 外，还需要同一 Environment 中的 `VELA_SIGN_PRIVATE_PEM`、`VELA_SIGN_CERTIFICATE_PEM`。

Release tag 格式为 `stock-watch-v<version>`；发布后在仓库 **Releases** 页面获取 RPK。CI 结果以对应 Actions run 为准。

本仓库采用 MIT License，详见 [LICENSE](LICENSE)。输入法组件的第三方 MIT 许可见[组件许可文件](apps/stock-watch/THIRD_PARTY_LICENSES/VELA_INPUT_METHOD_LICENSE.txt)。
