# 星序 · Aster — 天文观测札记 v6

从 Aster 原站取证与第一版复刻出发，按“全局 UI 天文化”和“参考原博客全面提升动效”的要求制作。原始 mirror/ 保留不动；当前页面、深空配色与三维天体在 content/ 中维护。

## 启动

需要 Node.js 22+；本机使用 Node.js 24.20.0，无 npm 依赖，不需要 npm install。

在本目录运行：

```powershell
npm.cmd start
```

打开 http://127.0.0.1:4321/ 。也可双击 `启动博客.cmd`。如果端口占用，可用：

```powershell
node scripts/dev-server.mjs --port 4322
```

站点使用 ESM 和本地模块，需要 HTTP 服务，不建议双击 HTML 文件。

## 新版 UI 与特效

- 深空靛蓝、月光白、冷蓝与星云紫，少量星尘金；导航、筛选、列表、阅读、表单和错误页统一设计。
- 首页：真实三维土星与云带贴图，连续冰岩星环；桌面 11 万、手机 3.6 万颗细粒与少量较大冰块，保留径向环带、卡西尼间隙和投影。
- 文章归档：带真实月海与陨石坑纹理的月球；阅读和写作时背景调暗。
- 探索：右侧太阳系，包含动态太阳、日冕、八颗行星、共面轨道及小行星带；距离与体积为视觉压缩。
- 关于：立体银河，桌面 13.2 万、手机 5.1 万恒星，配合旋臂柔光、暖色核球和破碎尘云。来信：地球、独立云层、海面反射及薄大气。大屏上的土星、太阳系、银河和地球按用户参考图放大，舞台占右侧约 54%；独立月球页面保持原尺寸和位置。手机天体仍位于标题上方靠右，避免遮挡正文。
- 12.4 秒入场：银河 → 一次加速星轨穿梭、闪光抵达太阳系 → 正常减速靠近地球 → 地球缓停、揭示博客。没有目标圆圈、锁定提示或第二次穿梭。远景和高清地球在 8.85–9.55 秒交接，保持位置、半径和经线连续。Escape、Enter、空格或“跳过航行”可跳过；`/?boot` 强制重播。
- 首次天体揭示约 0.85 秒，换页约 0.82 秒；右上方轻微位移、同步淡入淡出，保持大小与景深稳定。每个天体保留拖动和缩放状态；中途换页可续接当前透明度，材质在首次显示前预热。
- 拖动旋转、滚轮缩放和“复位视角”；星环始终保持完整。天体操作期间阻止选字，松手即恢复正文选择；手机纵向手势继续滚动页面。
- 暂停会取消场景动画帧，静态模式和 reduced-motion 直接显示完整天体。高负载降低渲染分辨率，WebGL 不可用时降级为 Canvas。
- 天体采用本地贴图和艺术化场景，不提供实时天象数据。贴图来源与 CC BY 4.0 署名见站内来源页。

保留 6 篇原创示例文章、6 个探索入口、分类搜索、URL 筛选、文章目录、相邻文章、代码复制、RSS、阅读进度、手机菜单和本地写作室。没有填入用户未提供的联系方式或个人经历。

写作室支持 Markdown / HTML 预览、清理 HTML、自动草稿、刷新恢复、复制文章对象和导出 Markdown。不会向远程仓库或服务发布。

## 修改入口

| 文件 | 用途 |
|---|---|
| content/site-data.mjs | 文章、项目、介绍、联系渠道和英文短句 |
| content/shell.html | 公共导航、页面壳、无障碍入口 |
| content/site-app.js | 页面模板、栏目文案、SVG 天文图示、筛选与换页 |
| content/astronomy.css | 全站颜色、字体、布局、手机适配 |
| content/astronomy-scene.mjs | 五种三维场景、完整天体转场、惯性、暂停与 Canvas 降级 |
| content/saturn-rings.mjs | 连续环带、差速轨道粒子、冰岩颗粒、间隙与投影 |
| content/solar-system.mjs | 动态太阳、日冕、八颗行星与小行星带 |
| content/cosmic-bodies.mjs | 页面与入场共用的立体银河和地球 |
| content/cosmic-journey.mjs | 连续摄影路径、跨尺度航程和高精度地球交接 |
| content/cosmic-warp.mjs | 相机本地的三维星轨通道、确定性位移与深度循环 |
| content/astronomy-boot.js / .css | 入场播放、字幕、跳过、焦点与页面交接 |
| content/vendor/three.module.js | 原 bundle 字节提取的 Three.js 运行库 |
| content/assets/ | 土星、星环、月面、地球与云层贴图 |
| content/writer.mjs | 本地写作室 |

编辑后执行：

```powershell
npm.cmd run build
npm.cmd run check
```

`src/` 是生成文件，直接修改会被下次构建覆盖。`mirror/` 是原始证据，请不要修改。

文章 slug 要唯一，使用小写英文、数字和连字符；日期使用 YYYY-MM-DD。项目分类键 bot / sys / hw 对应“星图与工具 / 观测与计划 / 器材与摄影”。

## 验收

```powershell
npm.cmd run check
npm.cmd run test:browser
npm.cmd run test:motion
```

浏览器验收前先启动本站，电脑需要 Chrome 或 Edge；使用专用临时浏览器，下载与临时 profile 在 PI scratch 中，无需安装测试依赖。

`test:browser` 覆盖四种视口下的全路由、右上角天体与标题避让、文章与写作功能、暂停截图稳定、12.4 秒开场完整播放及 WebGL 丢失后的降级。`test:motion` 使用真实鼠标和触摸输入，检查拖动与选择恢复、完整运动星环、紧凑天体构图、视角保留与快速切换，以及单次穿梭各阶段的真实 GPU 绘制、一次加速、无目标标记、太阳系内连续减速、无第二次闪光、反向定位、时钟、高清地球交接和资源稳定性。

静态检查验证原镜像、113 个字体、基础 vendor、生成文件新鲜度、Three.js 提取可重复性、贴图哈希、当前航程模块与文字对比。`npm.cmd run vendor:extract` 可重建运行库，提取来源见 docs/three-vendor.json。当前实现与验收说明见 docs/cosmic-journey.md。

本轮结果以 `docs/acceptance-report.json`、`docs/celestial-quality/acceptance.json` 为准；关键截图在 `docs/compare/`、`docs/celestial-quality/`。上一轮动效基线和对照保留在 `docs/motion-quality/`，不作为本轮帧率结论。

需要复测原站 / v2 / v3 提交帧率时，先在 4317、4325、4321 分别启动三份服务，再运行 `npm.cmd run test:benchmark`；该测量是 WebGL 帧提交节奏，不是 GPU 单独执行时间。

## 独立运行与本地状态

`src/` 包含字体、样式、脚本、文章数据、自带服务器和 package.json，可单独复制后运行 `npm.cmd start`。不需要原始镜像或外部资源。

已配置 GitHub Pages 自动部署：推送 `main` 会运行 `npm.cmd run build` 和 `npm.cmd run check`，并发布 `src/` 到 https://sunny-0501.github.io/universe/。页面仍保留 noindex 与 robots 禁止索引设置。来源与第三方文件说明见站内“非官方复刻 · 来源署名”和项目 DEPLOY.md。
