# dsh-light-guard（轻量护航 · 会话界面性能优化）

> 本仓库是 [unifilitence/dsh-light-guard](https://github.com/unifilitence/dsh-light-guard) 的 fork（基线 `v0.10.1`，MIT），并融合了工作区里独立开发的 **在线会话快读（dsh-fast-session-read）** 与 **聊天行离屏卸载（dsh-chat-window）** 两个插件，形成一套完整的会话界面性能优化方案。

**让 DeepSeek Harness（DSH）在长会话、重度工具调用和大量历史会话下保持轻盈：在线会话快读、聊天行离屏卸载、可调参流瘦身、CSS 离屏跳过、可逆会话冷归档与按需体检。**

---

> DSH 0.4 起设置页迁移到插件面板：打开「插件 → 轻量护航 → 设置」。要求 DSH `>=0.4.0-rc.1 <0.5.0-0`。

## 安装

```bash
# 通过 DSH 插件管理器（推荐）
dsh plugin --profile web install github:dengnianchen/dsh-light-guard#v0.1.0-alpha.3

# Demo 环境把 web 换成 desktop
```

安装后打开 **插件 → 轻量护航 → 设置**。首次安装/换包名需要重启一次 DSH。

### 与上游的兼容性

- 包名改为 `@dyapple/dsh-light-guard`（遵循工作区 npm 前缀约定），**客户端模块 id 与包名一致**。
- 为兼容已有用户数据，沿用了上游对外契约：路由前缀 `/api/dsh-light-guard`、配置目录 `storages/dsh-light-guard/config.json`、设置页注册 id `dsh-light-guard`（`plugins.bundle.settings`）。
- 配置文件与上游格式兼容；新字段缺省时自动取默认值（全部新优化默认开启）。
- 如果旧版 `dsh-fast-session-read` 补丁仍在运行，宿主加载本插件时会自动识别并接管，卸载时恢复原始 `readSession`。

---

## 它解决了什么

| 之前的痛点 | 本插件的对应能力 |
|---|---|
| 回合结束时 `dsh-notify-me` 等调用 `sessionQuery.readSession()` 重放整份长会话日志，Host 停顿数秒 | **在线会话快读**：在线会话直接返回已冻结内存事件快照，跳过深拷贝/重放校验 |
| 聊天流全量挂载、折叠不卸载，向上加载历史后 DOM 只增不减，滚动/输入发涩 | **聊天行离屏卸载**：行远离会话视口即卸载原渲染组件，滚回来再挂载 |
| 打开会话首帧拉取 500 条历史、工具输出/Schema/参数过大 | **流窗口瘦身与内容裁剪**：收紧首页窗口与工具内容显示 |
| 视口外元素仍参与布局与绘制 | **CSS 离屏跳过**（`content-visibility: auto`） |
| 侧边栏堆积上千条历史会话 | **可逆冷归档** + 标题离线检索 + 原位置还原 |
| 不知道压力在前端还是后端 | **按需体检 + 前后端内存归因 + 快照 Δ**，支持有熔断护栏的软刷新前端 |

### 1. 在线会话快读（Host，合并自 `dsh-fast-session-read`）

`sessionQuery.readSession(id)` 的默认实现会对 header 和每条 event 做快照克隆、再全量重放校验。对已经挂在 `ctx.sessions` 上的在线会话，事件在追加时已校验并深度冻结，这一步是纯开销。

本插件只对**在线**会话走快路径：`readEvents()` 取冻结快照，`header` 做 `structuredClone`，返回浅拷贝的事件数组；非在线会话、无 `readEvents` 或读取失败时自动回退原始实现。可用 `fastSessionReadEnabled` 开关，关闭后立即回退原始读取。

沙箱真机（DSH 0.3.0-rc.3 / 0.4.0-rc.1，29,211 条事件的长会话）：

| 状态 | `readSession` 耗时 |
|---|---:|
| 关闭快读（原始实现） | **2,603 ms** |
| 开启快读 | **0.22 ms** |

### 2. 聊天行离屏卸载（Client，合并自 `dsh-chat-window`）

DSH 的 `ChatFlow` 会把已加载的聊天节点全部挂载。本插件给当前生效的 `conversation.chat.node` 渲染器包一层视口门控：

- 行距会话滚动容器超出设定边距（`chatWindowMarginPx`，默认 1200px）时，**卸载原节点组件**，只保留同高度占位块；
- 滚回可视区时自动重新挂载；
- 保留原 slot 条目的 locale、inject、children、`renderSlot` 等绑定，不重复声明子 slot；
- `steering` 行不处理；共享 `IntersectionObserver` / `ResizeObserver`，避免每行一个观察器；
- 可在设置中开关；关闭后已挂载的门控会立即还原为原始渲染，插件卸载时同样恢复。

沙箱真机（同一长会话，180 行聊天记录）：

| 状态 | DOM 节点数 |
|---|---:|
| 关闭离屏卸载 | 5,730 |
| 开启离屏卸载（2 行挂载 / 178 行暂停） | **2,417** |

向上滚动触发历史加载后（585 行，576 行暂停），DOM 稳定在约 3,939，控制台无错误。

**已知取舍**：被卸载的行会丢失组件本地状态（例如已展开的工具详情/推理状态），页内查找也无法命中尚未挂载的离屏行；首次出现的行用按节点类型估算的占位高度，进入视口后校准，快速滚动可能有轻微位置跳动。

### 3. 流窗口瘦身与内容裁剪（上游能力）

在 `SessionEventStream.follow / readPage` 入口收紧首页消息窗口（`maxMessages`，默认 heavy 档 100 条），并裁剪超大的工具 Schema（`maxHeaderToolsChars`）、工具输出（`maxToolResultChars`）与调用参数（`maxToolCallArgsChars`）。只影响前端显示，**不改落盘日志与模型上下文**；检测到 `dsh-lag-guard` 已接管时自动避让。

### 4. CSS 离屏跳过（上游能力）

为侧栏会话行、`[data-chat-turn]` 轮次与 `[data-step-process]` 工具步骤折叠块添加 `content-visibility: auto`。子节点仍在 DOM 中，与“离屏卸载”互补。

### 5. 冷归档、体检与快照（上游能力）

- **可逆冷归档**：把超龄/超大历史会话移动到 `$DSH_HOME/sessions-archive/`，支持按标题离线搜索、工作区分组勾选、子代理过滤，随时原位置还原；只移不删，带活跃会话保护与路径穿越防线。
- **按需体检**：只读扫描 `sessions/`、`storages/`、大附件与 profile 扩展列表，做前后端内存归因；平时零轮询。
- **软刷新前端界面**：仅重载前端释放渲染内存，不中断后台任务；带成功回执与失败熔断。
- **插件前后性能快照**：记录 DOM、会话数、存储文件数并计算 Δ。

---

## 设置页

**插件 → 轻量护航 → 设置** 中包含：

- **概览与预设**：4 套预设（轻量无感 / 重度长会话 / 海量历史档 / 插件排查档）、快捷开关（CSS 离屏、挂机减负、流瘦身、**会话离屏卸载**、**在线会话快读**）、高级参数（窗口、消息/轮次、工具输出/参数/Schema 截断、归档年龄）与实验性功能（代码块限高、激进渲染裁剪、30 秒 LoAF 采样、宿主模块热重载）。
- **会话优化**：四项会话性能能力的实时统计（在线快读命中/耗时、离屏卸载挂载/暂停行数、流瘦身拦截量、CSS 命中数）与开关；聊天行离屏卸载边距可调（200–5000px）。
- **体检与快照**：存储体检、前后端内存归因、软刷新、扩展开销盘点与快照对比。
- **冷归档库**：可逆归档预览、执行、离线搜索、还原与幽灵缓存清理。

配置保存在 `$DSH_HOME/storages/dsh-light-guard/config.json`，不触碰 `cordis.patch.yml` 或凭据。

### 新增配置字段

| 字段 | 默认 | 说明 |
|---|---|---|
| `fastSessionReadEnabled` | `true` | 在线会话 `readSession` 快路径 |
| `chatWindowEnabled` | `true` | 聊天行离屏卸载 |
| `chatWindowMarginPx` | `1200` | 离屏门控边距（200–5000） |

4 套预设默认都开启这三项（它们不改变消息流或落盘数据）；仍可在快捷开关或「会话优化」中单独关闭。

---

## 安全边界

- 0 后台轮询、0 rAF 循环、0 网络心跳；只在你打开设置/点击体检时采集。
- 不自动删除会话、附件或第三方插件数据；冷归档严格只移不删。
- 不修改 `app.asar`、`cordis.patch.yml`、`.credentials.yaml` 或其他插件存储。
- 全部状态修改都挂在对应 service/disposer 上：插件卸载时恢复 `readSession`、恢复聊天行渲染器、移除注入样式。
- Host 接口绑定 Cordis disposer；路由前缀与存储契约保持上游兼容。

---

## 开发与测试

```bash
npm test
```

测试覆盖：配置校验与迁移、扫描/归档/还原、Host 路由注册与卸载、在线会话快读（命中/回退/开关/旧补丁接管/卸载恢复）、配置 PUT 触发宿主动态开关、客户端 bundle 语法与重复注册保护、真实浏览器离屏卸载与设置面板（沙箱手工验证）。

仓库布局：

```
lib/index.js          Host 入口：路由 + 在线会话快读补丁安装
lib/session-read.js   在线会话 readSession 快路径
lib/config-store.js   配置/预设（新增三个字段）
lib/scanner.js        只读体检
lib/archiver.js       可逆冷归档
lib/client.js         浏览器端：CSS/流瘦身/聊天行离屏卸载/设置面板
```

---

## 卸载

```bash
dsh plugin --profile web remove @dyapple/dsh-light-guard
```

已归档会话完整保留在 `$DSH_HOME/sessions-archive/`，不会随卸载丢失。

---

## 更新日志与致谢

- 本 fork 的变更见 [CHANGELOG.md](./CHANGELOG.md)（`v0.1.0-alpha.1` 起）；更早版本记录保留自上游。
- 上游：[unifilitence/dsh-light-guard](https://github.com/unifilitence/dsh-light-guard)（MIT）。本 fork 保留其架构、审计边界与安全取舍。
- 合并来源：本工作区 `dsh-fast-session-read`、`dsh-chat-window`（均为在上游能力分析基础上开发的会话性能补位）。
- 流窗口裁剪思路参考并致谢 MIT 开源插件 [456erddgr/dsh-lag-guard](https://github.com/456erddgr/dsh-lag-guard)。
- Licensed under the [MIT License](./LICENSE).
