# 原站指标驱动的动效重做 v3

用户反馈v2动效质量明显不足，要求以原博客为指标进行全方位优化。本轮不以“程序无报错”代替效果验收，先保存v2运行副本与原站镜像，实测并读取原站源码。

## 已确认缺口

- v2气态纹理由低分辨率正弦条纹生成，星环同样高度周期化；图像重复，材质缺乏真实表面信息。
- v2主效果是全屏fragment绘制，主体不是真正的三维对象树，指针只移动几个屏幕像素。
- v2跨页直接改变scene id，没有原站的10对象布局变形、首屏forming、aperture与形态变化过程。
- v2开场为单个日食圈淡入，原站为多阶段立体星芒聚合、轨道校准与字形穿越。
- v2交互测试只覆盖暂停、路由和最终态，没有覆盖鼠标按压、拖拽、途中状态和真实渲染节奏。

## 基准事实

原站证据：mirror/assets/observatory/site@@v=7.js、scene.bundle@@v=9.js、boot@@v=3.js。原开场时间轴为OPEN22/FORGE80/ALIGN96/LOCK146/NAME160/EXIT245/END284，30fps规格时间，实际rAF连续绘制。标题等DOM入场原参数为power3.out、duration .85/.1.15、stagger .07/.13。

同一Chrome、1440×900、4秒WebGL提交采样：原站稳态29.6fps，v2约30fps。该指标只记录实际WebGL帧提交间隔，不代表GPU单独执行时间或视觉质量。结果见motion-quality/baseline.json。原站有复杂状态机而非简单恒速自转；必须同时比较静止、按压、指针、首屏与切页状态。

## 实现目标

重新使用原站Three.js vendor（字节级提取并保留许可头），三维对象/灯光/相机而非平面替代。土星、月球和地球使用Solar System Scope作者提供的2k贴图，环带使用透明纹理；所有资源下载到本地并记录出处、哈希与CC BY4.0署名。贴图不是实时天象数据。

保留天文主题与阅读功能，恢复原站级的聚合揭示、物体层次、惯性旋转、按压展开/回弹、拖拽和星野深度。换页不闪切主天体，旧形态解构后汇入新形态；暂停/reduced-motion仍可阅读；高负载调像素而不是固定30fps。

开场使用原版投影、面排序、立体字形和六拍编排作基座，适配星序配色与完善无障碍交接。

## 验收

原站、v2与v3同浏览器采样对照；留存静止/按压/开场分阶段/换页中间态。验证3D对象存在和真实渲染、交互状态非零/恢复、暂停稳定、纹理加载、性能配置、手机与桌面、全路由与写作导出。视觉评价须实际查看关键画面，不宣称“极致”或用测试数量证明质感。

## 集成与来源边界

原站 bundle 的 Three.js 为 r180，经过 tree-shaking，缺少 SphereGeometry、RingGeometry、AmbientLight、PointLight 和 TextureLoader。运行库从原文件 `[0,499864)` 字节提取；renderer、材料、缓冲、Texture 与 Light 基类保持原字节。提取脚本和导出坐标在 scripts/extract-three.mjs、docs/three-vendor.json。

content/astronomy-primitives.mjs 为本项目适配层：参数球面和环面生成 BufferGeometry，灯光继承原 Light 基类，本地 Image 写入原 Texture。没有把这些新增实现声称为原 bundle 内容。构建将适配层及五张贴图一并复制到独立 src。

静态模式直接显示完成态；暂停后“展开 / 复位”按钮直接更新姿态。探针只在 `?__probe` 暴露，包含聚合量、网格数、绘制计数和动画帧状态，用于核对真实输入与过渡中间态。六拍开场使用原调试接口 `?boot&bootframe=N` 留存各阶段证据。
