# DSH Better GUI

一个面向 DeepSeek Harness 的本地增强插件：把多个独立小插件收进同一个包，并在同一个设置页面里分别控制各模块。

> 最新预构建版本为 [`v0.1.6`](https://github.com/Shimizu233/DSH-Better-GUI/releases/tag/v0.1.6)，提供 Windows x64 ZIP、SHA256 校验文件与 JSON 元数据。

## Requirements

- DeepSeek Harness `>=0.3.0-rc.5 <2.0.0-0`
- 源码构建需要 Node.js `>=22.5` 与 npm；Windows 预构建包安装后不需要这些工具

### 兼容内核版本

| DSH | 状态 |
| --- | --- |
| `0.3.0-rc.5` | 支持 |
| `0.4.0-alpha.1` | 支持 |
| `0.4.0-rc.1` | 支持 |

## 目标模块

- 自动审查默认值与评审覆盖（官方自动审查插件不存在时自动停用本模块）
- 首页标题、角标与最多 300 条预设的随机轮播文案
- 模式切换工具、会话顶部模式标签热切换，以及本地模式显示名/隐藏定制
- 本机 Web 认证与来源围栏控制
- 从上游标准模式派生的自定义 Prompt 预设
- 可配置、可扩展的侧栏条目隐藏
- 工作区悬浮卡打开目录与窗口置前

各模块使用独立配置与生命周期；关闭一个模块时，只撤销该模块的路由、事件、样式、计时器或插槽。

### 自定义 Prompt 预设

在 Better GUI 设置页开启「自定义预设」后，可以新增、编辑和删除模式。`replace` 使用完整的人格前缀，`append` 保留官方人格并追加自定义文本；两种方式都保留上游 `standard` 的工具与配置。

预设正文保存在 `$DSH_HOME/better-gui/derived-presets.json`，写盘采用临时文件原子替换并保留上一份 `.bak`。这些本机数据不会进入源码包。保存会立即协调模式注册；新会话使用新 revision，已有会话可重新选择该模式。

### 侧栏隐藏扩展 API

其他浏览器插件可以在自己的 Client 工厂中取得 dbg 模块，并注册一条额外的 CSS 选择器：

```js
const dbg = require('dsh-better-gui/client')
const unregister = dbg.registerSidebarRule({
  key: 'my-sidebar-row',
  selector: 'button[aria-label="My panel"]',
})

// 在调用方自己的卸载清理中执行；重复调用是幂等的。
unregister()
```

`key` 必须唯一，`selector` 必须是单个 CSS 选择器。规则只在 dbg 的侧栏隐藏模块启用时生效，注册方与 dbg 都可以安全回收它。

## 安装与构建

### Windows x64

从 [Releases](https://github.com/Shimizu233/DSH-Better-GUI/releases) 下载 `dsh-better-gui-0.1.6-win32-x64.zip` 及同名 `.zip.sha256` 校验文件。ZIP 包含构建产物与生产依赖（当前版本无额外运行时依赖），解压后通过 DSH 的插件管理器添加该目录即可，不需要执行 npm 或构建命令。

### 其他系统

从源码构建：

```sh
npm ci
npm run build
```

随后通过 DSH 的插件管理器添加本目录。

## License

[MITNC-1.0](LICENSE) © 2026 Shimizu233
