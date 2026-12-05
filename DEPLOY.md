# 来源、署名与公开前待确认项

## 当前动作

本次用户要求是本地新建天文博客并复刻参考站，没有要求公开发布。当前只创建本地文件，服务器绑定 127.0.0.1，package.json 标记 private，页面与 HTTP 头设置 noindex，robots.txt 禁止索引。没有创建或推送远程仓库，没有公开部署。

以下为取证记录，不是对公开使用是否合法的判断。是否公开、如何替换资产与选择部署平台，留待用户明确决定；在此之前维持本地默认状态。

## 原站与资产

目标为 https://xiaoku2300.github.io/ 。源页面署名 Aster / XIAOKU2300。取得了匿名可公开访问的 136 条账本记录，对应 135 个磁盘文件；根页与 index.html 为同内容别名。文件来源、字节数与 SHA-256 逐项保存在 mirror/mirror-manifest.json，最终使用路径与 SHA 在 docs/build-manifest.json。

| 文件或类别 | 取证事实 | 尚未确认的事项 |
|---|---|---|
| 原站页面结构、site.js、boot.js、自有 scene 逻辑、SVG 与样式 | 原始证据完整保留。v5 使用天文 UI、完整三维天体转场，以及本项目新编排的银河至地球连续航程；旧六拍开场仅作为历史证据保留 | 没有在原响应中找到授权第三方公开复用自有设计与代码的完整许可 |
| 原 scene.bundle.js 中 Three.js | v3 将库本身从原 bundle 原字节提取为 content/vendor/three.module.js，保留 Three.js Authors 许可头；边界、版本与哈希见 docs/three-vendor.json，脚本可重复校验 | 公开分发应保留完整 MIT 许可文本及通知 |
| vendor/gsap.min.js | 头部为 GSAP 3.13.0，Copyright 2025 GreenSock，指向 gsap.com/standard-license；头部保留 | 公开部署时需根据实际用途核对该标准许可 |
| vendor/purify.min.js | DOMPurify 3.2.7，Cure53 与贡献者，头部列 Apache 2.0 / MPL 2.0；头部保留 | 公开分发时应保留对应完整许可及通知 |
| vendor/marked.js | marked 16.3.0，Christopher Jeffrey，头部注明 MIT；头部保留 | 公开分发时应补齐完整许可文本 |
| fonts/ 下 113 个 WOFF2 | 均从原站同源获取；fonts.css 指向 Newsreader、Noto Serif SC、Noto Sans SC、IBM Plex Mono 等字体系列；全部本地保存且字节验证一致 | 字体文件中没有随响应附带完整授权包，本轮没有逐个完成源字体版本及再分发授权核对 |
| content/assets/ 五份天体贴图 | Solar System Scope / INOVE 提供的土星、透明星环、月球、地球日面及云层贴图；来源页声明 CC BY 4.0，本地文件哈希、原始 URL 与修改说明见 docs/celestial-assets.json；站内来源页显著署名与链接许可 | 公开使用时继续保留作者、来源、CC BY 4.0 链接和修改说明 |
| content/ 下天体、银河至地球航程、全局 UI、文章与写作室 | 本项目新增的三维天文场景、摄影路径、材质、布局与示例内容，页面组织参考原站；共享银河与地球见 cosmic-bodies.mjs，航程见 cosmic-journey.mjs | 文章是示例，不是用户真实观测经历；正式使用时由用户替换或确认 |

没有沿用原作者邮箱、QQ、个人经历和 GitHub 发布目标。v2 以“星序”及新的轨道图标作为主标识，Aster 为副名，站内“非官方复刻 · 来源署名”入口保留原站来源与非隶属关系。

## 对外发布的待决内容

公开前需要明确站主真实身份、邮箱或社交地址、部署域名与 SITE_URL；确认原站自有视觉/代码与字体的公开使用条件，或替换成已确认可用的资产；保留第三方许可与显著署名。

可选后续路径包括继续本地使用、在确认授权后公开当前视觉版本，或先替换为自有视觉与资产再公开。当前没有代替用户作出其中任何公开决定。

RSS 默认链接为本地 http://127.0.0.1:4321/ 。将来如使用自己的域名，可在构建时设置 SITE_URL，例如 PowerShell 的 `$env:SITE_URL='https://your-domain.example/'`，再运行 npm.cmd run build。该示例不是已创建的域名或部署。
