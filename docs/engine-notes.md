# 原站取证与实现边界

目标：https://xiaoku2300.github.io/ 。取证于 2026-12-05。

## 判级与范围

A 类：静态 HTML / CSS / 可下载浏览器 JavaScript。根页双抓 SHA-256 完全相同；无 RSC、WordPress、内容 API。签名视觉由 `assets/observatory/scene.bundle.js?v=9` 的 WebGL 实现，站点内容与导航来自 `site.js?v=7`；开场来自 `boot.js?v=3` 的 2D Canvas。

本次范围：主页、文章归档、文章详情、项目、关于、联系，以及写作室。原站 footer 指向的历史 `gov.html` 世界线与独立诗歌作品属于其它视觉作品，不在博客范围。原文章内容保留在证据中，交付站替换为原创天文示例。

## 源码坐标

源码本来可读，不引入 beautifier，以镜像文件行号与 manifest 中的 sha256 为坐标：

- `mirror/index.html` L9–23：字体、CSS、GSAP、DOMPurify 与入口顺序；L30–46：导航、motion、移动菜单。
- `mirror/assets/observatory/site@@v=7.js` L48–65：路由、页面标题、文章行；L71–106：首页、筛选、项目、关于、联系；L107–138：文章目录与写作室；L140–141：页脚；L193–210：换页生命周期；L269–294：motion 与 scene 初始化。
- `mirror/assets/observatory/boot@@v=3.js`：原版开场；保留 ASTER 字形及原场景机制。
- `mirror/assets/observatory/scene.bundle@@v=9.js`：压缩独立场景与 vendor；整体复制，不拆解、不重新实现 shader。
- `mirror/assets/observatory/observatory@@v=7.css`、`fonts.css`：全部视觉数值与本地字体来源。

原始字节只存在 mirror；最终 `src/` 为用户要求的天文主题衍生层，不对内容变更声称逐字等价。静态手写站采用技能 DOM 策略 A，无单独 port 层。

## 假设证否

| 假设 | 证据 | 结论 |
|---|---|---|
| 完全依赖 WebGL 才能阅读 | 首页文本由 site.js DOM 模板生成，有 world-fallback | WebGL 是视觉层；内容可独立阅读 |
| 只需复制首页 HTML | main 初始为空，scene / writer 为动态 import | 必须连同数据、入口、动态模块、字体抓取 |
| 需要 React/Vite | 未发现框架容器，站点是普通 script + ESM 场景 | 保持零构建依赖，Node 24 内置 API 足够 |
| 整个开场是 Three.js | boot.js 文件头明确 2D Canvas 固定帧序列 | 保留原版，不另做近似开场 |
| 投稿是后端功能 | 原 writer.js 写入原作者 GitHub API | 衍生层改为本地草稿、Markdown 导出，无外部写入 |

## 版本与可维护内容

保留原文件中的 Three.js / GSAP / DOMPurify / marked 版本与许可头；不从 npm 替换。站点内容统一由 `content/site-data.mjs` 提供，`scripts/build.mjs` 从证据生成本地无查询别名文件名并执行有计数守卫的主题文本变换。CSS 与场景引擎按字节复制，仅主题涉及的场景标注会显式登记。

## 取证特殊项

`/` 和 `/index.html` 是 GitHub Pages 的同内容别名，两条账本 SHA 相同。上游原版单射门会报该别名冲突；本项目组合验收对这一对精确别名检查同 SHA、同 bytes、实际文件哈希，并拒绝其它任何冲突，再运行原版剩余门。没有删除证据或全局跳过路径检查。

Windows 原生运行的仪器适配仅在项目 `scripts/lib/chrome.mjs`：用 CIM 查询工具所属 Chrome，使用 taskkill /PID /T 清理自身浏览器树，保留独立 profile 与端口身份验证。临时 profile 全部放 PI_SCRATCH_DIR。

## 开工评级

素材 ★★：135 个初始磁盘文件，字体本地提供；场景 ★★★：保留完整已有 WebGL 引擎；动画 ★★：GSAP + 原生 Canvas，直接复制；私有格式 ★：无；平台 ★：静态站；素材许可 ★★★：第三方许可头保留，原站自有视觉与字体授权见 DEPLOY.md。预计本次会话完成本地工程与验证，不包含公开部署。

## v2 当前实现说明

以上为v1原站取证与移植事实。用户后续授权全局天文UI改版后，CSS、场景、开场和公共HTML壳改用content/原创维护文件；site-app.js保留文章、筛选、导航、目录和本地写作接口，再重新设计视图与转场。src不再使用原scene.bundle，原证据仍在mirror。字体、GSAP、DOMPurify和marked按原字节保留。当前设计/API与验收以docs/astronomy-ui-redesign.md、README.md和docs/acceptance-report.json为准，不应继续将本页v1字节等价要求用于v2定制视觉。

## v3 动效集成

用户要求继续提升动效后，场景采用真实对象树和本地天体贴图；原版开场保留投影、面排序、六拍边界与八层字形，原版 DOM 入场仍使用 power3.out 与 .85 / 1.15 秒时长。v3 的艺术化天体是授权衍生实现，不对它们声明原站逐像素等价。

原 bundle 是 Three.js r180 的裁剪构建：原始字节 `[0,499864)` 为库，随后才是原 app；导出 23 个可证实的类与常量，脚本验证原文件/片段/输出哈希、语义身份与两个消费者的全部依赖。不能从不存在的构造器推造别名，因此参数球面、环面、环境光/点光参数和本地 Image 装载单列在 content/astronomy-primitives.mjs，使用原 BufferGeometry、Texture 和 Light 基类。

维护与构建：content/astronomy-scene.mjs 是五种天体、部件运动与生命周期；astronomy-primitives.mjs 为裁剪库适配；astronomy-boot.js / .css 为开场。scripts/build.mjs 生成自包含 src；scripts/check.mjs 守静态新鲜度和来源；scripts/motion-acceptance.mjs 用真实鼠标/触摸驱动中间态、回弹、惯性、暂停、开场及清理。完整记录见 docs/motion-v3-plan.md 与 docs/motion-quality/。

## v5 连续宇宙航程与完整天体转换

当前运行层已替换旧六拍开场及碎片重组。cosmic-bodies.mjs 共享立体银河与高精度地球，cosmic-journey.mjs 用一个开场 renderer 和连续三次空间曲线完成银河、旋臂、太阳系、地球的 15 秒摄影航程。页面 renderer 在后方准备并暂停，交接后恢复；开场资源随之释放。完整天体转场保留网格形状，以远近与弧线位移衔接。

库提取边界不变，现验证六个消费者的 23 个导出依赖。新材质没有新增纹理下载；地球移除了近景可见的高频波纹混叠，银河尘带改为破碎低密度云团。当前设计、调试入口与验收范围以 cosmic-journey.md 为准，以上 v1–v3 内容为历史记录。
