# dsh-DLNA-Miracast-TV

把**这台电脑的屏幕**投到**同一 Wi-Fi 下的电视**，入口就在 DSH 左侧栏（电视图标）。两条通道，一个面板：

| 通道 | 延迟 | 声音 | 前提 |
| --- | --- | --- | --- |
| **系统投屏（Miracast）** | 约 0.1–0.5 s，音画同步 | 有 | Win10/11，无线网卡与显卡支持无线显示（不需要装任何东西） |
| **DLNA 直连** | 约 1–2 s | 可选（含系统声音） | 电视支持 DLNA/UPnP 的 MediaRenderer |

不需要虚拟声卡、不需要系统级安装、不依赖任何 npm 包。唯一的外部程序是 FFmpeg，**首次用 DLNA 时由插件自己下载到插件目录**（约 196 MB，一次就好）。

> 已在 Samsung UA55K6800（2016 款 55 寸）上真机验证两条通道；创维/酷开一类「DLNA 栈只是摆设」的电视会被明确识别并提示（见 [docs/DETAIL.md](docs/DETAIL.md)）。

![笔记本的屏幕通过无线投到电视上](docs/preview.svg)

## 安装

**从市场装（推荐）**：DSH 侧边栏 → 插件市场（dshmarket）→ 搜 `DLNA` 或 `Miracast` → 安装。

**从源码装**：`plugin_manager` → `install_bundle`，target 填本仓库地址 `git+https://github.com/SeekDeepest/dsh-DLNA-Miracast-TV.git`，或本地克隆目录的绝对路径。装完在左侧栏点电视图标即可。

## 首次使用

1. 左侧栏点 **电视图标**，面板会扫描同一局域网里的电视。
2. **系统投屏**：先把电视切到「屏幕镜像 / 无线显示」，再点「开始投屏」——插件会打开系统投射面板（Windows 不允许程序直接建立会话），在那里选电视。连上后面板自己会变成「投屏中」，并自动切成**复制**模式；想看扩展桌面就点「扩展屏幕」（会自动把第二块屏钉到 1080p，否则不少电视是黑的）。
3. **DLNA 直连**：选中电视 → 点「开始投屏」。首次会提示下载 FFmpeg，点一下就行；之后自动起播，想带声音就勾「包含系统声音」。
4. 停止：面板上的「停止投屏」。Miracast 会真的把无线显示会话摘掉；如果电视上还留着画面，在系统快速设置里点一次「断开」即可。

## 画质档位（按你的 Wi-Fi 选）

如果电视拉流一会儿就断（典型是拉到 5 MB 左右），那是**链路带宽不够**，不是插件出错：

| 档位 | 码率 | 适用 |
| --- | --- | --- |
| `1080p25` | 4.5 Mbps | 5 GHz 或有线 |
| `720p30` | 2.5 Mbps | 5 GHz 边缘、画面多动 |
| `720p25` | 2.0 Mbps | **2.4 GHz 推荐** |
| `720p15` | 1.2 Mbps | 极差链路，只求连得上 |

插件检测到电脑在 2.4 GHz 时会默认选 `720p25`；把路由器 5 GHz 打开是最有效的画质提升。

## 目录

```
index.js            Host 半边：SSDP 发现、ffmpeg 进程、局域网中继、DLNA 控制、面板 API、安全闸门
client.js           Client 半边：侧边栏图标 + 投屏面板（无构建步骤，交给 __ModuleLoader__）
lib/discovery.js    SSDP M-SEARCH（多轮 + 单播）+ description.xml 解析（含 GBK 兜底）
lib/dlna.js         手写 SOAP：SetAVTransportURI / Play / Stop / GetTransportInfo
lib/ffmpeg.js       采集参数、画质档位、dshow 录音设备枚举（始终带一条 AAC 轨）
lib/streamer.js     临时 HTTP 中继：/live.ts 或 /live.mp4，按需起停编码
lib/setup.js        首次运行下载/解包 FFmpeg 到插件自己的 bin/ffmpeg
lib/miracast.js     系统投屏：能力检测、打开快速设置里的「投射」、会话探测、WLAN 链路读数
lib/cast-panel.ps1  PowerShell 辅助：模拟 Win+K、读前台窗口、读会话特征、把副屏钉到 1080p
lib/display.js      复制 / 扩展 / 仅内屏 / 仅外屏（DisplaySwitch）
tools/link-bench.mjs  量链路：造一段 40 s 的 TS 推给电视，看它拉完要多久（≈ 实际带宽）
tools/watch-cast.mjs  起播并盯着 viewers 与断开点
tools/selftest.mjs    自检：用假 Host 上下文把面板 API 跑一遍（发版前跑 `node tools/selftest.mjs`）
```

采集优先用 **DXGI desktop duplication**（lavfi `ddagrab`），不可用时回落 `gdigrab`；编码 `libx264`，GOP 固定 1 秒便于电视起播。

## 面板 API

`/dlna-miracast-tv/api` 前缀路由，**只应答本机回环地址、且 Origin 必须同源**，否则 403：

`GET /status`、`POST /discover`、`POST /start`、`POST /stop`、`POST /reconnect`、`POST /cast-panel`、`POST /display {mode}`、`POST /screens`、`POST /setup/ffmpeg`、`POST /setup/cancel`

## 已知限制

- 只支持 **Windows**（屏幕采集走 Windows API，Miracast 面板走 Win+K）。
- Miracast 分辨率由电视协商（多数电视 1920×1080），电脑分辨率更高时会被缩放或留边，这是协议决定的。
- 用不认识的电视（DLNA 栈是残桩、只认私有协议）时插件会明确报错而不是假装在投。
- 电脑只有一块无线网卡时，镜像会和安全 Wi-Fi 抢射频；延迟大先看链路读数（面板会显示）。

## 第三方

- **FFmpeg**：首次用 DLNA 时从 [BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds) 下载 GPL 静态构建，只放在插件目录 `bin/ffmpeg/`，不装进系统、不改 PATH；也可用 `SCREEN_CAST_FFMPEG` 指向你自己那份。
- 方案参考过 go2tv、Deskreen 这类开源项目的思路，**没有复用它们的代码**。
- 本项目自身 MIT，见 [LICENSE](LICENSE)。

## 文档

- 用法、原理、排错详解：[docs/DETAIL.md](docs/DETAIL.md)
- 插件详情页里的那张图：`docs/PREVIEW.md`（DSH 的详情页只接受一行图片，长文档放在上一行的链接里）