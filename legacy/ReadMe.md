# AI Review 插件（V21）

动态 Cordis 插件：跟踪**各会话** AI 通过 edit/write 工具对各自工作区的文件改动（按会话隔离），提供**文件级聚合 diff**（基线 vs 当前，不关心改了几次）与一键**确认/撤回**。

> ⚠️ **动态插件定义只存活于当前进程**：Harness 重启后插件消失，需按下方"恢复步骤"重新定义运行。

## 功能

- **后处理记录**：监听 `tools/result` 事件，读取 edit/write 工具返回值里的 `before` 字段作为基线（零拦截、零阻塞）
- **聚合 diff**：基线 vs 当前文件的 LCS 行级 diff；同一文件改 N 次只呈现最终增删。**基线锁定**：首次触碰后基线不再覆盖（v11 修复：此前后续修改会用中间状态覆盖基线，导致 diff 不聚合）
- **单文件操作**（v11）：面板展开后每个文件行有独立 ✓ 接受 / × 回退（× 两段式防误触），与全局"✓ 全部确定 / × 全部回退"并存
- **多会话各自隔离 + 绑定自愈**（v21）：废弃"单一绑定会话 + 首绑定生效"模型（v16~v20）——它有多窗口抢绑竞态：Host 更新后绑定清空，多个浏览器窗口的 dock 抢绑，被抢窗口面板整片消失。现改为：每条记录带改动所属会话（`entry.sid`，子 agent 归父会话）与工作区 cwd（回退写盘策略按记录自身 cwd）；`review/state` 等 RPC 一律带 `sessionId` 过滤，且**调用即自动登记会话**（自愈，包更新/重启无需重新绑定）；各窗口面板各自只显示自己会话的改动，彻底无竞态
- **弹窗挪入 shell.overlay**（v20）：弹窗不再渲染在 dock 子树内（会话列容器的层叠上下文/裁剪会困住 position:fixed，v19 出现"本列不弹、别的视图乱弹"），改挂框架级浮层 `shell.overlay`（凌驾各列、脱离滚动容器）；dock 与 overlay 经闭包共享 modal store 通信；遮罩需 `pointer-events:auto`（overlay 层默认点击穿透）；文件被确认/回退出记录后其弹窗自动关闭
- **居中模态 diff 弹窗**（v19）：点击文件行弹出**居中模态**（宽 min(88vw,980px) × 高 min(85vh,920px)），遮罩层点任意空白 / Esc / × 均可关闭；同时移除刷新按钮（会话快照变化已驱动自动刷新，手动刷新无存在意义）
- **绑定固定 + 非属主隐藏**（v17，**已被 v21 多会话模型取代**）：`review/bind` 首绑定生效（first bind wins），其它会话的 bind 返回 `ignored` 不覆盖；Client 发现 bound≠自身 sessionId 时整个面板隐藏。修复 v16 的"后绑覆盖先绑"：插件 Client 在浏览器页面里全局运行，切到其它会话视图时那边的 dock 会抢绑 Host，跨会话串录复发。已知边界（v21 已消除）：Host 重启后绑定清空，多窗口抢绑抛硬币，被抢窗口面板整片消失
- **会话隔离**（v16）：Client 挂载时经 `review/bind` 上报本会话 sessionId（取自 dock 槽 standard props），Host 只记录该会话（及其直接子 agent 会话，`header.id`/`header.parentSession` 匹配）的 edit/write；其它会话的改动计入 debug.foreign 不再混入面板（修复：root 域监听会收到所有会话的 tools/result，跨会话串扰）
- **空白差异可见化**（v16）：抽屉中空行变更显示「（空行）」占位、`␍` 显形回车、尾随空格显形为 `·`、制表符为 `→`；全部变更仅涉空白时标题栏显示「仅空白差异」徽标
- **右侧统一 diff 视图**（v15）：点击文件行直接在右侧抽屉（`shell.overlay`，additive 槽零风险）打开**统一 diff**——old/new 双行号列、红删绿增同屏、长上下文自动折叠（点击展开）、↑↓ 变更块跳转（带 n/N 计数）；>5000 行自动降级。v15 修复：v12~v14 的旧 new/old 双视图无切换入口，删除行永远不可见；且文件行点击与内联展开并存易混淆（v15 起点击=开抽屉，仅异常文件保留内联提示）；徽标 map key 与 status 不匹配的显示 bug 一并修正
- **诊断**（v14）：buildState 的 resolve 失败记录到 debug（errors/lastError），不再静默跳过
- **UI**（`conversation.input.dock`，输入框上方）：`🛡 AI 改动: N 个文件` + [查看] [✓ 全部确定] [× 全部回退]（v19 起无刷新按钮）
  - 无改动时整个 UI 自动隐藏
  - 会话快照变化时自动刷新（零轮询）
  - 点文件行 → 居中模态 diff 弹窗（shell.overlay 框架层，点空白 / Esc / × 关闭）
  - ✓ 确定 = 接受改动、清空记录；× 回退 = 按基线恢复（新建文件删除），两段式防误触
  - 毛玻璃主题感知背景（layer-1 token + backdrop blur），滚动不与内容重合
- **边界**：shell/pwsh 直写、宿主工具（dev_*）写入检测不到；>1MB 文件只标记不记基线（不可撤回）

## 文件

| 文件 | 内容 |
|---|---|
| `host.js` | Host 端源码（监听 tools/result、按会话归属记录基线、diff、revert/confirm RPC） |
| `Client.js` | Client 端源码（dock 面板 + shell.overlay 居中弹窗） |

## 恢复步骤（进程重启后）

1. 新建会话（或当前会话）中对 AI 说："按 `F:\DeepSeekHarnessPlugins\diff-viewer\` 目录恢复 AI Review 插件"
2. AI 会读取 `host.js` / `Client.js`，用 `cordis_define`（idPrefix 建议 `airev`）重新定义
3. `cordis_run` 激活（需在 UI 批准一次）
4. 完成

## 换浏览器 / 刷新页面（重要）

动态插件分两端运行，生命周期不同：

| 端 | 运行位置 | 换浏览器/刷新后 |
|---|---|---|
| Host 端 | Harness 宿主 Node 进程 | **不受影响**，监听与记录持续工作 |
| Client 端（UI） | 浏览器页面 | **掉线**，需重新激活 |

**症状**：左侧 Cordis Plugin 显示 0 running / Client 待激活，输入框上方面板消失（但 Host 记录仍在内存里，新改动照常被捕获）。

**处理**：左侧 Cordis Plugin → airev-1 → 点开 → 对 Client 待激活的包执行激活（run）。无需重新定义插件，定义与 Host 都在；激活后面板恢复——v21 起 dock 首次拉取 `review/state` 即自动重新登记会话，掉线期间的记录直接可见。

> 这是动态插件的固有行为。若希望换浏览器/重启后自动加载，需将插件转为正式 bundle 插件走注入器（dev_scaffold_plugin + dev_build_plugin + dev_inject_plugin）持久化装配。

## 关键实现要点（改代码时注意）

- **回退写回**：插件 ctx 是宿主 root，`sandboxPolicy.resolve()` 的 workspaceRoot 是部署目录。必须从 `tools/result` 的 `exec.agent.session.header.cwd` 提取真实会话工作区，**存为 entry.cwd**（v21 起各会话工作区不同），回退时按记录构造 `{ mode: 'workspace-write', workspaceRoot: entry.cwd }` 传给 `fs.writeText`，否则回退被沙箱拒绝（FS_SANDBOX_DENIED）
- **路径**：直接用工具返回值 `v.path`（绝对路径）做 key/读写目标，不要拼 workspaceRoot
- **自动刷新**：`conversation.input.dock` 的注册回调会收到 `props.session`（ConversationSnapshot），`nodes.length + running` 变化即 useEffect 触发重拉；无改动 `return null` 隐藏
- **删除文件**：fs 服务无 delete 方法，新建文件撤回用 `subprocess` spawn `cmd /c del`
