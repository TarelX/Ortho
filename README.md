<div align="center">
  <img src="./docs/assets/banner.svg" alt="Ortho - 无损角色三视图与设定板一键合成工具" width="100%" />
</div>

<br />

把重复繁琐的 PS 抠排、扶正、对齐与人脸打码交给 **Ortho**，让每一套角色设定板都能在本地几秒钟真无损出图

<br />

<p align="center">
  <a href="https://github.com/TarelX/Ortho/stargazers"><img src="https://img.shields.io/github/stars/TarelX/Ortho?style=flat-square&label=Stars&labelColor=19191b&color=E59A3C" alt="GitHub Stars" /></a>
  <a href="https://github.com/TarelX/Ortho/releases"><img src="https://img.shields.io/github/v/release/TarelX/Ortho?include_prereleases&style=flat-square&label=Release&labelColor=19191b&color=e4e4e7" alt="Latest Release" /></a>
  <img src="https://img.shields.io/badge/Engine-Rust%20%2B%20Tauri%202-E59A3C?style=flat-square&labelColor=19191b" alt="Rust + Tauri 2" />
  <img src="https://img.shields.io/badge/Pose%20AI-YOLOv8n--Pose%20Offline-e4e4e7?style=flat-square&labelColor=19191b" alt="Offline ONNX AI" />
  <img src="https://img.shields.io/badge/Export-PNG%20%C2%B7%20JPG%20%C2%B7%20Layered%20PSD-E59A3C?style=flat-square&labelColor=19191b" alt="Export Formats" />
  <img src="https://img.shields.io/badge/Platform-Windows%20%C2%B7%20macOS-e4e4e7?style=flat-square&labelColor=19191b" alt="Windows and macOS" />
</p>

<br />

<img src="./docs/assets/section-01.svg" alt="01 核心能力" width="100%" />

<br />

<img src="./docs/assets/workflow.svg" alt="Ortho 四步离线无损合成工作流" width="100%" />

<br />

| 核心模块 | 技术细节与体验 |
| :--- | :--- |
| **无视 EXIF 四向自动扶正** | 内置本地 `YOLOv8n-Pose` 17 关键点 ONNX 引擎，即使相机原片将 `EXIF_Orientation` 写死为 `1` 导致照片横躺，也能自动识别并扶正站直；单格同时提供手动左/右旋 90° 兜底 |
| **多视角智能归槽** | 自动区分**全身照 / 特写照**及**正面 / 左45° / 右45° / 左90° / 右90° / 背面**，通过全局最优二分匹配一键对号入座，并为左上主特写优选最高清正面近景 |
| **全身人脸羽化高斯模糊** | 基于头部关键点自动框选正面、45° 与 90° 侧脸五官区域，**背面照自动跳过**；采用可分离高斯模糊 + `smoothstep` 径向柔边羽化，保留发丝与衣领锐利，支持画布直接拖拽椭圆手柄微调|
| **全身等高防裁切对齐** | 统一同一画布内所有全身照的身高占比并齐平脚底基准线，自动约束横向宽度防止裁切；特写照自动归一化头身比例并对齐眼位 |
| **多角色工作区与批量导出** | 顶部标签页独立管理多个角色（支持双击重命名），可一次批量导入多个角色子文件夹并一键批量导出全部设定板 |
| **双通道真无损渲染** | 交互端采用 60fps 代理图实时缩放拖拽；导出时由 Rust + `rayon` 多核直读原始高清大图，`fast_image_resize` SIMD `Lanczos3` 一次性重采样，支持 **2K / 4K / 6K 无损 PNG、超清 JPG、Adobe Photoshop 分层 `.psd`** |

<br />

<img src="./docs/assets/section-02.svg" alt="02 内置版式与交互" width="100%" />


### 内置 5 套专业设定板版式

所有版式均支持右侧自由切换画幅比例（`跟随版式` / `1:1` / `4:3` / `3:2` / `16:9` / `3:4` / `自定义`），且**切换模板时会自动记忆你在每个模板上的手工缩放与位置微调**。

| 版式名称 | 默认比例 | 槽位构成 | 适用场景 |
| :--- | :---: | :--- | :--- |
| **九格角色设定** | `1:1` | 1 正面大特写 + 4 全身（正/右90°/左90°/背）+ 4 视角特写 | 角色全案标准方图设定板 |
| **十格全视角** | `4:3` | 1 正面大特写 + 4 全身（含 45° 侧身）+ 5 视角特写（含后脑） | 影视/建模全角度参考 |
| **三视图 + 特写** | `16:9` | 1 正面大特写 + 3 标准全身三视图（正/侧/背） | 横屏汇报、立绘设定展示 |
| **全身三视图** | `3:2` | 3 标准全身等高排列（正/侧/背） | 纯净服装与体型三视图 |
| **六格精简设定** | `4:3` | 1 正面大特写 + 3 全身三视图 + 2 侧脸特写 | 精简快速出图 |

### 画布高频快捷键

| 操作 | Windows | macOS |
| :--- | :---: | :---: |
| 缩放当前画格照片 | 鼠标滚轮 | 鼠标滚轮 / 触控板滚动 |
| 缩放整个画布视口 | `Ctrl` + 滚轮 | `⌘` + 滚轮 / 双指捏合 |
| 交换任意两个画格照片 | 按住 `Shift` 拖动 | 按住 `Shift` 拖动 |
| 全局撤销 / 重做（40 步） | `Ctrl + Z` / `Ctrl + Shift + Z` | `⌘ + Z` / `⌘ + Shift + Z` |
| 开关参考线与视角标签 | `G` | `G` |
| 单格智能对齐 | 双击画格 | 双击画格 |

<details open>
<summary><b>查看技术栈与工程目录结构</b></summary>

<br />

- **桌面框架**：Tauri 2（原生窗口、系统文件对话框、资源打包）
- **核心渲染与 AI 引擎**：Rust + `ort`（本地离线 ONNX Runtime）+ `YOLOv8n-Pose` + `fast_image_resize`（SIMD Lanczos3）+ `rayon` + 自研纯 Rust 8-bit 分层 `.psd` 编码器（PackBits RLE + Unicode 中文图层名）
- **前端工作台**：React 19 + TypeScript + Tailwind CSS v4 + HTML5 Canvas 2D 代理预览引擎

```text
Ortho/
├── docs/assets/                 # README 矢量视觉素材
├── src/                         # React + TypeScript 暗房工作台界面
│   ├── components/              # 画布编辑器、多角色标签栏、侧边检查器、矢量图标库
│   ├── lib/                     # 等高防裁切算法、全局最优视角二分匹配、Tauri IPC 桥
│   └── templates/               # 5 套内置版式与画幅比例配置
├── src-tauri/                   # Rust 原生无损引擎与离线 AI 推理
│   ├── models/                  # 内置离线 yolov8n-pose.onnx 模型
│   ├── icons/                   # Windows (.ico) 与 macOS (.icns) 全尺寸品牌图标
│   └── src/                     # pose_ai.rs / vision.rs / composer.rs / psd_writer.rs
└── .github/workflows/           # Windows + macOS 双端自动打包发版流水线
```

</details>

<br />

<img src="./docs/assets/section-03.svg" alt="03 安装与双端构建" width="100%" />


### 直接下载安装包（推荐）

前往本仓库的 [Releases 页面](https://github.com/TarelX/Ortho/releases) 下载对应系统的离线安装包（内置 AI 模型，无需配置 Python 或任何运行库）：

- **Windows（x64）**：下载 `Ortho_*_x64-setup.exe` 双击安装。
- **macOS（Apple Silicon M1/M2/M3/M4）**：下载 `Ortho_*_aarch64.dmg`
- **macOS（Intel 芯片）**：下载 `Ortho_*_x64.dmg`。

> **macOS 首次打开提示说明**：若系统提示“无法验证开发者”或“已损坏”，请将 `Ortho.app` 拖入「应用程序」后，在终端执行一次：
> ```bash
> xattr -cr /Applications/Ortho.app
> ```

### 本地开发与打包

#### Windows
需要安装 [Node.js 20+](https://nodejs.org/)、[Rust](https://rustup.rs/) 与 Visual Studio C++ 生成工具：

```powershell
# 启动桌面端开发模式（自动加载本机 MSVC 环境）
.\dev.bat

# 一键构建 Windows NSIS 独立安装包
.\build.bat
```

#### macOS
需要安装 Xcode Command Line Tools、Node.js 20+ 与 Rust：

```bash
npm install
# 启动开发模式
npm run tauri dev
# 构建 macOS .dmg 安装包
npm run tauri build
```

### GitHub Actions 云端双端自动发布

仓库已内置 [release.yml](./.github/workflows/release.yml)，无需本地拥有 Mac，推送版本标签即可自动在云端并行打包 Windows `.exe` 与 macOS（Apple Silicon / Intel）`.dmg` 并创建 Release 草稿：

```bash
git tag v0.0.1
git push origin v0.0.1
```

也可以在 GitHub 仓库的 **Actions → Release Ortho (Windows & macOS) → Run workflow** 中手动一键触发构建
