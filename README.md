# DEAD AIR / 死寂频段

**在线游玩：** https://zbbttsx.github.io/dead-air/

一个约 10–15 分钟的 3D 第一人称恐怖短篇。1989 年冬天，暴雪封山前，你是 Kestrel Ridge 中继站最后一班值守员。三段式模拟广播的最后一盘磁带，正在等你。

## 故事

1989 年 12 月，62°18′N / 34°07′E。Kestrel Ridge 中继站已经停播十九天，但紧急频段 74.13 MHz 仍在发送一段循环信号。你奉命上山恢复供电、锁定频段，然后切断主馈线。

电台里那个声音知道你会来。

## 玩法

1. **进入中继站**：沿红色引导灯找到入口，按住 `E` 打开舱门。
2. **恢复供电**：在发电机房合上主断路器。
3. **调谐频段**：回到控制室，在主控台前按住 `E` 扫描，锁定 74.13 MHz。
4. **前往发射机室**：从机房地板门沿梯子下到地下室，穿过隧道。
5. **切断主馈线**：在发射机正面按住 `E` 拉下主馈线开关。
6. **逃回地面**：它醒了。沿原路爬回机房，穿过大厅，冲出舱门。

场景中藏有 6 份文件，记录着这座站里发生过什么。文件不是通关必需品，但会改变结局页上的一段附言。

## 操作

| 按键 | 功能 |
| --- | --- |
| `W A S D` | 移动 |
| 鼠标 | 观察 |
| `E` | 交互 / 按住交互 |
| `Shift` | 奔跑 |
| `F` | 手电开关 |
| `Esc` | 暂停 |

建议佩戴耳机。本作包含突发音效、闪烁灯光和模拟信号故障画面。

## 启动

已安装 Node.js 20.19+ 或 22.12+ 时，双击 **`play.cmd`**。它会启动本地服务器并自动打开浏览器；首次运行会自动安装依赖并构建。

手动方式：

```bash
npm install
npm run build
npm run preview
```

开发模式：

```bash
npm run dev
```

浏览器需要支持 WebGL2、Pointer Lock 与 Web Audio。推荐最新版 Chrome / Edge。点击进入后浏览器会请求锁定鼠标；按 `Esc` 释放鼠标并暂停。

如果指针锁定被浏览器扩展或嵌入页阻止，可在地址后加 `?nolock`，用鼠标拖拽观察。

## 分享给别人

**同一 Wi-Fi / 局域网**

双击 `play-lan.cmd`，窗口里会列出形如 `http://192.168.x.x:5199/` 的地址。同一网络下的人用浏览器打开即可。首次运行时如果 Windows 弹出防火墙提示，请允许 Node.js 访问专用网络；主机窗口需要保持开启。

**发给别人（离线包）**

`DEAD-AIR-share.zip` 已经打包好：解压后双击 `play.cmd` 就能玩，不需要 `npm install`，但对方电脑需要安装 Node.js 20.19+ 或 22.12+。

**公开链接（推荐给没有 Node 的朋友）**

把 `dist` 文件夹里的内容上传到任意静态网站托管，例如 [Netlify Drop](https://app.netlify.com/drop)：打开页面，将整个 `dist` 文件夹拖进去，等待几秒即可得到一个可分享的网址。游戏是纯静态页面，不需要后端。

## 技术

- **Three.js 0.187** + **Vite 8**，无游戏引擎。
- 后期：N8AO、HDR Bloom、ACES Filmic、SMAA、自定义胶片颗粒 / 暗角 / 色差 / 信号撕裂。
- 全程序化 UI、字幕、无线电示波器与音效（Web Audio 合成，无外部音频文件）。
- 本地 PBR 材质贴图来自 [Poly Haven](https://polyhaven.com/)，CC0。
- 字体：Cormorant Garamond、IBM Plex Mono（SIL Open Font License）。

## 结构

```
src/
  main.js      渲染器、加载与主循环
  game.js      流程、交互、追逐、死亡与结局
  world.js     中继站、地下室、灯光、道具与文档
  player.js    第一人称控制、碰撞、手电
  entity.js    “播音员”的模型、追逐与面包屑寻路
  post.js      后期处理与信号故障
  textures.js  程序化贴图、表盘、标牌、划痕
  materials.js PBR 材质与环境反射
  audio.js     程序化环境声、无线电、脚步与惊吓
  ui.js        HUD、调谐示波器、文档、死亡/结局界面
public/
  textures/    Poly Haven CC0 PBR 贴图
  fonts/       Cormorant Garamond / IBM Plex Mono
```

## 说明

这是一个完整的短篇流程：标题 → 室外 → 控制室 → 发电机房 → 地下室 → 追逐 → 结局。死亡后可从发电机房重试，已恢复的供电与调谐会保留。

愿你下山时，耳机里只有雪的声音。
