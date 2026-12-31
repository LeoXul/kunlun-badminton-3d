# 《昆仑羽刃》v3.3

一款优先适配手机竖屏的 3D 羽毛球网页游戏，支持触屏和键盘操作。单机模式可直接游玩，联机对战需先注册或登录。

[在线试玩](https://bm.leoxulei.com)

![《昆仑羽刃》v3.1 桌面端双打画面](verify/live_v31_desktop_doubles.png)

## v3.3 更新

- **赛场彩蛋**　连续重杀、连续接杀可解锁连杀和连防特效。多拍相持满 15 拍触发「神仙打架」，林丹与李宗伟隔网对阵触发「林李大战」。关键分擦网获胜对应「天命滚网」。战报展示徽章与次数，生涯累计记录。
- **房间聊天室与实时弹幕**　点「聊」查看消息或快捷发言，点「弹」开关弹幕。观众可在底栏直接发送，单机模式也有虚拟观众助威。
- **好友邀请**　打开带 `?room=XXXXXX` 的链接，首页顶部可直接加入或观战，登录后自动继续。房主在等待房断连时，房间保留 5 分钟，好友可等待房主返回。

## 核心特性

- **击球与战术**：结合正反手击球、网前小球和假动作调动对手，也可选择发球战术。
- **步伐与体力**：模拟分腿垫步、跨步上网等专业步伐。体力下降时移动速度会减慢。
- **选手与双打**：徐磊、林丹、李宗伟等选手各有力量、速度、耐力、技巧四维属性。2v2 双打可选择搭档、切换战术。
- **赛场细节**：击球可能打框或出界，羽毛球磨损呲毛后可以换球。羽球馆音效由 ElevenLabs 生成。
- **联机对战**：提供轻量注册与登录，支持好友房、快速匹配和观战。

## 本地启动

建议使用与 Dockerfile 一致的 Node.js 24 和 npm。在仓库根目录执行：

```sh
npm ci
npm start
```

打开 [本地游戏](http://localhost:8780)。默认端口为 `8780`，可通过环境变量 `PORT` 修改。

## 测试

安装项目依赖后运行：

```sh
npm run test:physics      # 击球、移动与判分
npm run test:multiplayer  # 联机协议与对局，脚本自行启动服务
```

浏览器端到端测试命令为 `npm run test:e2e`，额外需要 Playwright 和 Chromium 或本机 Chrome。当前 [测试脚本](verify/e2e_playwright.mjs) 从固定的外部绝对路径导入 Playwright，且仍校验旧版页面标题。仅运行 `npm ci` 无法满足依赖，运行前还需调整导入路径和标题断言。

## Cloudflare 部署

使用 Cloudflare Workers 托管服务，Static Assets 提供静态资源，Durable Objects 管理对战房间和快速匹配。先在 `wrangler.toml` 中核对自定义域名、绑定和迁移配置，再执行：

```sh
npm run build:cf
npx wrangler login
npx wrangler deploy
```

部署后检查站点的 `/health` 和 WebSocket 端点 `/ws`。详细配置与验证步骤见 [部署指南](deploy/README.md)。

## 许可证

本项目采用 [MIT License](LICENSE)。`vendor/` 中的第三方代码保留各自的许可证。
