# Deliver · 设计稿标注与切图交付台

> 类似蓝湖的轻量替代：**上传设计稿 → 点选看属性标注 → 一键下载切图**。纯前端 + 零依赖，可直接部署到 GitHub Pages。
>
> 在线地址：<https://zihanhao.github.io/design-handoff/>

![preview](test/shots/01-demo-login.png)

所有解析、渲染、导出都在浏览器本地完成，文件不会上传到任何服务器（Figma API 模式除外，请求由浏览器直连 `api.figma.com`）。

## 功能

| 模块 | 说明 |
|---|---|
| 导入 | 拖拽 / 点击导入 `.sketch`、`.svg`、`.json`（Figma REST `files` 响应或单个节点），或填 Figma 文件链接 + Token 直接拉取 |
| 图层树 | 画板切换、图层搜索、展开/折叠、悬停与画布联动、切图标记 |
| 标注面板 | X / Y / W / H、圆角（四角）、不透明度、旋转、填充（纯色 / 渐变 / 图片）、边框（粗细 / 位置）、阴影、文本（字体 / 字重 / 字号 / 行高 / 字距 / 对齐 / 颜色） |
| 间距测量 | 选中一个图层后，鼠标划过其它图层，实时画出两者之间的水平 / 垂直间距（带 px 标注） |
| CSS 代码 | 每个图层实时生成等价的 CSS 片段（尺寸、背景、渐变、圆角、边框、阴影、字体样式），一键复制；所有数值与色值也可单独点击复制 |
| 切图导出 | 单图层导出或「下载全部切图（ZIP）」；倍率 0.5x / 1x / 2x / 3x / 4x；格式 PNG / JPG / WEBP（SVG 文件额外支持原样导出 SVG） |
| 切图列表 | 画板默认全部在列；任意图层可勾选「设为切图」加入列表（Sketch 的 exportFormats、Figma 的 exportSettings 会自动识别） |

## 操作

| 操作 | 效果 |
|---|---|
| 点击图层 / 画布 | 选中并查看属性 |
| 树节点悬停 / 画布悬停 | 高亮 + 测量与选中图层的间距 |
| 滚轮 | 平移画布 |
| ⌘/Ctrl + 滚轮 | 以指针为中心缩放 |
| 空格 + 拖拽 / 鼠标中键拖拽 | 平移画布 |
| `Esc` | 取消选中（或关闭弹窗） |

## 支持格式

| 格式 | 解析方式 | 属性 | 切图导出 | 备注 |
|---|---|---|---|---|
| `.sketch` | 内置 ZIP 解析（`DecompressionStream`，无需第三方库）读取 `pages/*.json` | ✅ | ✅ PNG/JPG/WEBP | 支持画板、编组、shapeGroup（矩形/椭圆/路径）、文本、位图、渐变、阴影 |
| `.svg` | 原生 DOM 渲染 + 计算样式读取 | ✅ 填充/描边/字号/圆角 | ✅ PNG/JPG/WEBP + 原样 SVG | 顶层图层 / 编组自动作为切图项 |
| `.json` | Figma REST API `GET /v1/files/:key` 响应、单个节点或节点数组 | ✅ | ✅ PNG/JPG/WEBP | 也支持 `?geometry=paths` 之外的标准响应 |
| `.fig` | ❌ 私有二进制（kiwi 编码） | — | — | 会弹出指引：改用 Figma API 拉取，或导出 SVG / 插件导出 JSON |
| `.psd` | ❌ | — | — | 可用即时设计 / 摹客等带 PS 插件的工具同步后导出 SVG/Sketch |

## 已知限制（属于解析精度，不影响交付主流程）

- **文字渲染为近似**：画布用系统字体按 `字号 / 行高 / 字重 / 对齐 / 字距` 绘制，不处理复杂排版（如基线路由、竖排、字距抖动）；导出切图与预览一致，但可能与 Sketch/Figma 原文像素级有 1–2px 差异。纯文字切图若要求严格一致，建议源文件补充导出。
- **Sketch 布尔运算**（shapeGroup 多子路径的 subtract/intersect）按首个子形状近似；**内阴影**、**蒙版（mask）**、**旋转的编组内子图层**不做精确处理；渐变角度按 from/to 近似。
- **Figma REST JSON 不含矢量路径数据**：`VECTOR` / `BOOLEAN_OPERATION` 等节点只能识别尺寸与样式，预览不绘制路径图形；需要精确图形请用 SVG。
- **SVG**：切图导出仅支持顶层图层 / 编组；带外部 `href` 图片的 SVG 光栅化可能被浏览器拦截。
- **字体**：不内嵌字体文件，使用本机字体回退；PingFang SC / Helvetica Neue 等已做名称归一化映射。
- JPG 导出为白底；带动效、模糊滤镜（`backdrop-blur`）不参与导出。

## 本地运行

不需要构建与依赖（仅使用浏览器原生 API：`DecompressionStream` 需 Chrome 103+ / Safari 16.4+ / Firefox 113+）：

```bash
# 方式 1：直接打开
open index.html

# 方式 2：本地静态服务
python3 -m http.server 8080
# 打开 http://localhost:8080/?demo=1 可直接加载内置示例
```

内置示例：点击顶部「示例」按钮，或拖入 `samples/deliver-demo.json` / `samples/sample.sketch` 试玩。

## 测试

```bash
python3 test/make_sketch.py      # 生成合成 .sketch 测试文件
node test/parse.test.mjs         # ZIP 读写 / Figma JSON / Sketch 解析 / CSS 生成
node test/browser.test.mjs       # 无头 Chrome 端到端：加载、点选、测量、导出 PNG/JPG、SVG 引擎、Sketch 上传
# 截图输出到 test/shots/
```

## 目录结构

```
index.html            页面骨架
css/style.css         深色 + 青色主题
js/zip.js             极简 ZIP 读取 (deflate-raw) / 写入 (STORE) / CRC32
js/model.js           颜色、路径、CSS 生成、选区与间距测量叠加层
js/sketch.js          .sketch → 统一图层 IR
js/figma.js           Figma REST JSON → 统一图层 IR，API 拉取
js/canvas-view.js     IR 画布渲染、命中测试、缩放平移、PNG/JPG/WEBP 导出
js/svg-view.js        SVG 内联渲染、DOM 量测、单顶层节点导出
js/demo.js            内置示例设计稿数据
js/app.js             界面控制：导入、图层树、属性面板、切图列表、弹窗、提示
samples/              可直接拖入的示例文件
test/                 Node + 无头 Chrome 测试与截图
```

## 部署

本仓库为纯静态站点，推送到 GitHub 的 `main` 分支后在仓库 Settings → Pages 选择 `main / (root)` 即可；当前线上地址：<https://zihanhao.github.io/design-handoff/>。
