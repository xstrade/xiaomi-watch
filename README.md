# Xiaomi Watch Quick Apps

**自选行情**是为 Xiaomi Watch S5 开发的 Vela 快应用。在表盘上可以查看自选股涨跌幅，左右滑动切换分组，点开个股查看分时图和近半年走势。[应用功能与版本说明](apps/stock-watch/README.md)

## 如何安装到手表

先在手机或带蓝牙的电脑上安装 **AstroBox**，再用它把「自选行情」传到 Xiaomi Watch S5。整个流程的配图见 [AstroBox 官方使用教程](https://abox.run/docs/usage)。

1. **安装 AstroBox。** 打开[官方安装指南](https://abox.run/docs/usage/install)，按手机或电脑的系统选择安装包。iPhone 或 iPad 可从 App Store 安装。首次打开时完成引导，并按提示允许蓝牙或附近设备权限。
2. **连接自己的手表。** 在 AstroBox 打开设备列表，选择「导入设备」，登录绑定这块手表的小米账号。在手表的「设置 → 我的设备」中选择「连接新手机」并确认，然后回到 AstroBox 选择自己的 S5，在手表和手机或电脑上确认配对。使用 iPhone 连接 S5 时，安装快应用前还需按 AstroBox 的说明配置「安卓伪装」，详见[官方设备连接说明](https://abox.run/docs/usage/connection)。
3. **下载「自选行情」。** 在装有 AstroBox 的手机或电脑上打开[本项目的 Releases 页面](https://github.com/xstrade/xiaomi-watch/releases)，展开所选版本的 **Assets**，下载后缀为 `.rpk` 的文件。
4. **把 RPK 安装到手表。** 保持手表已连接，打开 AstroBox 的「队列」，点右上角 **＋**，选择快应用和刚下载的 `.rpk`。电脑端也可以把文件直接拖进 AstroBox 窗口。如果任务停在队列里，点队列上方的开始按钮。安装完成后，在手表的应用列表打开「自选行情」。[官方本地资源安装图解](https://abox.run/docs/usage/resource)

## 支持的机型

目前适配 **Xiaomi Watch S5**（VelaOS 5.x，480 × 480 圆屏），已在 S5 真机上验证首页显示。v0.2.9 的首页、设置页和个股详情导航已在通用 VelaOS 5.0 圆表模拟器（466 × 466）上通过自动检查。[查看验证记录](https://github.com/xstrade/xiaomi-watch/actions/runs/46432940387)

Xiaomi Watch S3、S4、S4 Sport 和小米手环尚无对应机型的实测结论。欢迎在 [Issues](https://github.com/xstrade/xiaomi-watch/issues) 分享机型、系统版本和试用结果。

## 如何添加自选股

手表表盘小，输入股票名称或代码、搜索股票和整理分组都不方便。**请在网页版添加和管理自选股，再用同一账号登录手表查看行情。**

1. 打开 [AI Invest Map 网页版「我的自选」](https://aiinvestmap.com/zh/tools/watchlist)。已有「股票基金管家」账号可以直接登录。新用户点击「注册账号」，填写账号、密码和图形验证码，完成注册后登录。
2. 在「股票分组」中选择目标分组，也可以点击「新建分组」。输入股票名称、代码或拼音，点击搜索结果中的股票，即可加入当前分组。
3. 在手表打开「自选行情」，用同一账号登录。网页上增删股票后，要立即更新手表列表，点手表首页的 **设置 → 同步自选**。

## 二次开发

准备 Git、Node.js 22 和 npm。仓库中每个 `apps/` 子目录都是独立的 Vela 应用。下面的命令会下载源码、运行测试，并生成可安装的调试包。

```bash
git clone https://github.com/xstrade/xiaomi-watch.git
cd xiaomi-watch/apps/stock-watch
npm install
npm test
npm run build
```

首次构建会下载项目固定版本的输入法组件。调试安装包生成在 `apps/stock-watch/dist/`，文件名含 `.debug.`。修改页面和交互可从 [src/pages](apps/stock-watch/src/pages) 入手，登录、分组同步和行情请求在 [src/services](apps/stock-watch/src/services)，回归用例在 [tests](apps/stock-watch/tests)。新增快应用时，单独创建 `apps/<应用名>/`，使用自己的 manifest。

## 在电脑上安装和运行模拟器

**图形界面（AIoT-IDE）**

1. 按小米的安装指南下载并安装适合电脑的 AIoT-IDE。官方列出的最低系统版本为 macOS 14、Windows 10 或 Ubuntu 20.04 LTS。[小米安装指南](https://iot.mi.com/vela/quickapp/zh/guide/start/use-ide.html)
2. 完成上面的项目构建，用 IDE 打开 `apps/stock-watch/`。在开发向导点击「检查模拟器环境，创建模拟器实例」，选择「自动安装」。
3. 打开「模拟器」的设备管理页，创建手表实例，选择 `vela-miwear-watch-5.0` 镜像。等待镜像下载完成并启动实例。
4. 想体验发布版，在运行中的实例点「安装 Rpk」，选择从 Releases 下载的 RPK。想调试自己的改动，在 IDE 顶部选中该实例，点「调试」，即可打开应用并查看日志。[小米模拟器设备管理说明](https://iot.mi.com/vela/quickapp/zh/tools/emulator/create-emulator.html)

**命令行（AIoT Toolkit）**

完成「二次开发」中的构建后，留在 `apps/stock-watch/` 目录，启动支持热更新的模拟器。

```bash
npx aiot start --watch
```

首次运行按提示创建或选择手表模拟器。之后修改源码会触发重新编译。Linux 上复现本仓库的自动化导航检查，可参考 [Ubuntu 24.04 工作流](.github/workflows/vela-linux.yml)。[小米命令行工具说明](https://iot.mi.com/vela/quickapp/zh/tools/toolkit/start.html)

## 提建议和提交 PR

欢迎[提功能建议、报告问题](https://github.com/xstrade/xiaomi-watch/issues/new)。如果遇到显示或操作问题，请写明手表型号、系统版本、应用版本，以及怎样复现。附截图时请遮住账号和个人持仓。

1. [Fork 本仓库](https://github.com/xstrade/xiaomi-watch/fork)，将示例中的 `YOUR-GITHUB-NAME` 换成你的 GitHub 用户名，然后创建改动分支。

   ```bash
   git clone https://github.com/YOUR-GITHUB-NAME/xiaomi-watch.git
   cd xiaomi-watch
   git switch -c feat/watchlist-layout
   ```

2. 完成修改，在 `apps/stock-watch/` 运行 `npm test` 和 `npm run build`。涉及界面时，可附模拟器截图，并注明测试机型。
3. 提交改动并运行 `git push -u origin feat/watchlist-layout`。在 GitHub 点击 **Compare & pull request**，目标选 `xstrade/xiaomi-watch` 的 `main`，来源选自己的功能分支。说明改了什么、怎样验证，再提交 PR。

## CI 与 Release

推送到 `main` 或提交目标为 `main` 的 PR，会自动运行应用测试并构建调试包。贡献者可以直接运行这些检查，无需配置业务账号。

维护者在 [Stock Watch S5 CI and Release](https://github.com/xstrade/xiaomi-watch/actions/workflows/stock-watch-release.yml) 点击 **Run workflow**，选择 `main` 和运行模式。

| 模式 | 用途 |
| --- | --- |
| `test`（默认） | 运行源码检查和应用测试。 |
| `real-test` | 使用专用账号执行真实接口的只读测试和应用流程检查。 |
| `release` | 应用测试、真实接口和模拟器导航通过后，用固定签名构建 RPK 并发布到 GitHub Releases。 |

发布标签格式为 `stock-watch-v<version>`。业务测试的账号和密码保存在 GitHub Environment `STOCK_E2E_ACCOUNT` 的同名 Secret 与 `STOCK_E2E_PASSWORD` 中。正式签名使用同一环境的 `VELA_SIGN_PRIVATE_PEM` 和 `VELA_SIGN_CERTIFICATE_PEM`。请勿将凭据、签名私钥或个人持仓写进代码、日志、Issue 或 PR。

## 许可

项目采用 [MIT 许可证](LICENSE)。输入法组件保留其[第三方 MIT 许可](apps/stock-watch/THIRD_PARTY_LICENSES/VELA_INPUT_METHOD_LICENSE.txt)。
