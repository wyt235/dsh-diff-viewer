# @dsh-external/diff-viewer

DSH 正式 bundle 插件：**按会话隔离**跟踪各会话 AI 通过 edit/write 工具对工作区的文件改动，提供**文件级聚合 diff**（基线 vs 当前，LCS 行级）与一键**确认/撤回**。

## 特性

- **后处理捕获**：监听 `tools/result`（edit/write），读返回值 `before` 作基线，零拦截零阻塞
- **多会话隔离**（v21 模型）：每条记录带改动所属会话（子 agent 归父会话）+ 工作区 cwd；`sessionId` 随 RPC 上报即自动登记（自愈，无"首绑定生效"竞态）；各窗口面板只显示自己会话的改动
- **聚合 diff**：同一文件改 N 次只呈现最终增删；长上下文自动折叠、↑↓ 变更块跳转、空白差异可见化（␍/·/→/空行占位 + 「仅空白差异」徽标）
- **居中模态弹窗**：点文件行弹出（shell.overlay 框架层，脱出会话列），点遮罩空白 / Esc / × 关闭
- **确认/回退**：单文件与全局两档；回退按记录自身 cwd 直接写盘（宿主身份 node fs，无沙箱限制），新建文件删除
- **诊断条**：rev/results/captured/skipped/foreign/sess/root/errors 一目了然

## 构建与注入

```bash
# 环境无 bash 时用 PowerShell 版构建（本仓库自带 scripts/build.ps1）
pwsh -File scripts\build.ps1          # tsc 编译 host + tsdown 打包 client → lib/

# 注入（免重启，重启后经 profile bundles 自动装配）
dev_inject_plugin  F:\DeepSeekHarnessPlugins\diff-viewer
```

产物：`lib/index.js`（host：tools/result 监听 + `/diff-viewer/api` JSON 路由）、`lib/client.js`（client：dock 面板 + overlay 弹窗，ModuleLoader 模块）。

## API（POST /diff-viewer/api，body: { method, payload }）

| method | payload | 说明 |
|---|---|---|
| `state` | `{sessionId}` | 该会话的记录快照（调用即登记会话） |
| `confirm` | `{sessionId}` | 接受该会话全部改动，清空记录 |
| `revert` | `{sessionId}` | 按基线回退该会话全部改动（新建文件删除） |
| `confirm-file` | `{rel, sessionId}` | 接受单文件 |
| `revert-file` | `{rel, sessionId}` | 回退单文件 |
| `poll` | `{sessionId}` | rev + total（备用） |

## 边界

- shell/pwsh 直写、宿主工具（dev_*）写入检测不到
- >1MB 文件只标记不记基线（不可撤回）
- 同一绝对路径被多个会话修改时，首次触碰的会话锁定基线
