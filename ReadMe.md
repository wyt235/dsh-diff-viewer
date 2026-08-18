# AI Review 插件（V1 · pkg-14）

动态 Cordis 插件：跟踪本会话 AI 通过 edit/write 工具对工作区的文件改动，提供**文件级聚合 diff**（基线 vs 当前，不关心改了几次）与一键**确认/撤回**。

> ⚠️ **动态插件定义只存活于当前进程**：Harness 重启后插件消失，需按下方"恢复步骤"重新定义运行。

## 功能

- **后处理记录**：监听 `tools/result` 事件，读取 edit/write 工具返回值里的 `before` 字段作为基线（零拦截、零阻塞）
- **聚合 diff**：基线 vs 当前文件的 LCS 行级 diff；同一文件改 N 次只呈现最终增删。**基线锁定**：首次触碰后基线不再覆盖（v11 修复：此前后续修改会用中间状态覆盖基线，导致 diff 不聚合）
- **单文件操作**（v11）：面板展开后每个文件行有独立 ✓ 接受 / × 回退（× 两段式防误触），与全局"✓ 全部确定 / × 全部回退"并存
- **右侧完整 diff 视图**（v12+）：点击文件名在右侧浮层（`shell.overlay`，additive 槽零风险，不占用 shipped 的 details 栏）打开完整文件视图——行号 + 新增绿/删除红/上下文 + ↑↓ 变更块跳转；>5000 行自动降级为仅变更行
- **诊断**（v14）：buildState 的 resolve 失败记录到 debug（errors/lastError），不再静默跳过
- **UI**（`conversation.input.dock`，输入框上方）：`🛡 AI 改动: N 个文件` + [查看] [✓ 确定] [× 回退] [刷新]
  - 无改动时整个 UI 自动隐藏
  - 会话快照变化时自动刷新（零轮询）
  - ✓ 确定 = 接受改动、清空记录；× 回退 = 按基线恢复（新建文件删除），两段式防误触
  - 毛玻璃主题感知背景（layer-1 token + backdrop blur），滚动不与内容重合
- **边界**：shell/pwsh 直写、宿主工具（dev_*）写入检测不到；>1MB 文件只标记不记基线（不可撤回）

## 文件

| 文件 | 内容 |
|---|---|
| `host.js` | Host 端源码（监听 tools/result、记录基线、diff、revert/confirm RPC） |
| `client.js` | Client 端源码（dock UI） |

## 恢复步骤（进程重启后）

1. 新建会话（或当前会话）中对 AI 说："按 `E:\Harness-Plugin\ai-review\` 目录恢复 AI Review 插件"
2. AI 会读取 `host.js` / `client.js`，用 `cordis_define`（idPrefix 建议 `airev`）重新定义
3. `cordis_run` 激活（需在 UI 批准一次）
4. 完成

## 换浏览器 / 刷新页面（重要）

动态插件分两端运行，生命周期不同：

| 端 | 运行位置 | 换浏览器/刷新后 |
|---|---|---|
| Host 端 | Harness 宿主 Node 进程 | **不受影响**，监听与记录持续工作 |
| Client 端（UI） | 浏览器页面 | **掉线**，需重新激活 |

**症状**：左侧 Cordis Plugin 显示 0 running / Client 待激活，输入框上方面板消失（但 Host 记录仍在内存里，新改动照常被捕获）。

**处理**：左侧 Cordis Plugin → airev-1 → 点开 → 对 Client 待激活的包执行激活（run）。无需重新定义插件，定义与 Host 都在；激活后面板恢复，掉线期间的记录直接可见。

> 这是动态插件的固有行为。若希望换浏览器/重启后自动加载，需将插件转为正式 bundle 插件走注入器（dev_scaffold_plugin + dev_build_plugin + dev_inject_plugin）持久化装配。

## 关键实现要点（改代码时注意）

- **回退写回**：插件 ctx 是宿主 root，`sandboxPolicy.resolve()` 的 workspaceRoot 是部署目录。必须从 `tools/result` 的 `exec.agent.session.header.cwd` 提取真实会话工作区，构造 `{ mode: 'workspace-write', workspaceRoot: cwd }` 传给 `fs.writeText`，否则回退被沙箱拒绝（FS_SANDBOX_DENIED）
- **路径**：直接用工具返回值 `v.path`（绝对路径）做 key/读写目标，不要拼 workspaceRoot
- **自动刷新**：`conversation.input.dock` 的注册回调会收到 `props.session`（ConversationSnapshot），`nodes.length + running` 变化即 useEffect 触发重拉；无改动 `return null` 隐藏
- **删除文件**：fs 服务无 delete 方法，新建文件撤回用 `subprocess` spawn `cmd /c del`
