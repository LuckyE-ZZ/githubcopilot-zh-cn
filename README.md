# GitHub Copilot 桌面版 · 简体中文
（全部由deepseek完成）
把 [GitHub Copilot 桌面版](https://github.com/features/copilot)（Tauri + WebView2 应用）的英文界面部分汉化成简体中文。

**不改原程序一个字节**：签名完好、登录态不变、快捷键不变、官方升级照常。汉化在运行时注入。

![预览](docs/preview.png)

## 特性

- 侧边栏、工具栏、状态栏、设置全部 11 个分区 —— 全中文
- 按钮、菜单、标签、输入框占位符、`aria-label`、`title` —— 全中文（`Ctrl + B` 这类快捷键后缀自动保留原样）
- 动态文本走正则模板：`1 of 7 complete` → `已完成 1 / 7`、`Completed · 1` → `已完成 · 1`、日期本地化、`Not installed · 696 MB` → `未安装 · 696 MB`
- **精确整串匹配**：词典里没有的字符串保持英文原样，不会译错、不会出现半截中文
- **不碰你的内容**：与 Copilot 的对话、代码块、Markdown 正文、终端输出一律不动
- 页面重新渲染的新 DOM 由 `MutationObserver` 持续接管，不会翻一半就停

## 快速开始

**要求**：Windows 10/11 + GitHub Copilot 桌面版 + Node.js 18+（或直接用现成的 `node.exe`）

```powershell
git clone https://github.com/LuckyE-ZZ/copilot-zh-cn.git
cd copilot-zh-cn
.\install.ps1      # 右键 → 使用 PowerShell 运行（会自动提权）
```

装完双击桌面的 **「GitHub Copilot 中文版」** 即可。首次约 10~20 秒出中文。

卸载：

```powershell
.\uninstall.ps1
```

## 工作原理

```
install.ps1
  └─ 写组策略：HKLM\SOFTWARE\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments
                github.exe = --remote-debugging-port=9333
                （策略优先级高于 Tauri 代码里设的 AdditionalBrowserArguments）
                        ↓
start-cn.vbs → injector.mjs（隐藏窗口常驻）
  ├─ 拉起 github.exe
  ├─ 连上 127.0.0.1:9333 的 CDP
  └─ Page.addScriptToEvaluateOnNewDocument + Runtime.evaluate
        └─ 灌入 zh.mjs 里的翻译引擎（自带词典 + 正则 + MutationObserver）
```

为什么不直接改 exe：它是 600 MB+ 的 Tauri 单文件程序，前端 JS/CSS 全部 brotli 压缩后塞进 PE 节区。
就地替换等于重写节区、修 relocation、让 GitHub 的 Authenticode 签名失效，而且应用自带自动更新，升级一次就得全部重做。

## 加词 / 改词

编辑 `dict.mjs`，在 `ui` 里加一条：

```js
"Some English Text": "某段英文文字",
```

关掉 Copilot，重新双击快捷方式。引擎的版本指纹由词典内容算出，词典一变新引擎就自动接管，不需要手动清缓存。

动态文本（带数字、日期、计数的）在 `zh.mjs` 的 `RULES` 数组里加正则：

```js
[/^(\d+) issues? found$/, (m) => '发现 ' + m[1] + ' 个议题'],
```

## 项目结构

| 文件 | 作用 |
| --- | --- |
| `install.ps1` | 一次性安装：写组策略 + 检查 node + 建桌面快捷方式 |
| `uninstall.ps1` | 反向操作，回到纯英文原版 |
| `start-cn.vbs` | 启动器（UTF-16 编码，双击即用，无黑框） |
| `injector.mjs` | 常驻注入器：拉起应用、连 CDP、灌词典、页面重载后重注入、单实例锁 |
| `zh.mjs` | 页面内翻译引擎（词典匹配 + 正则模板 + DOM 遍历 + MutationObserver） |
| `dict.mjs` | 中文词典（约 700 条），就是全部工作量的所在 |
| `tools/cdp.mjs` | 调试工具：对页面求值 / 抓 DOM / 截图 / 注入 |
| `tools/sweep.mjs` | 调试工具：用真实鼠标事件遍历界面、批量抓文案（扩词典时用） |
| `config.json` | 安装时生成，记录 `appPath`（已被 .gitignore 忽略） |

## 已知限制

- 第三方插件 / MCP 的长段英文简介部分保留英文（含 URL 的描述故意不翻，避免译错链接）
- 只做了 Windows。macOS 版的 Copilot 也是 Tauri + WKWebView，但调试端口机制不同，没有适配
- 应用大版本升级后，新出现的英文需要往 `dict.mjs` 里补词
- 那个 9333 调试端口是全局策略，仅监听 `127.0.0.1`，但本机任意进程都能连。不想要就 `uninstall.ps1`

## 免责声明

非官方汉化。仅在本地通过 WebView2 调试协议向页面注入翻译脚本，不修改、不重打包、不绕过任何授权或付费校验。
GitHub Copilot 是 GitHub, Inc. 的商标与产品，本项目与其无关联。

## License

MIT
鸣谢：大肥鱼
