// AI Review V21 — Client 端源码
// 用法：cordis_define 时把本文件内容原样作为 code.client 传入（纯 JS 函数体，返回 Cordis Plugin）
// v21：多会话各自隔离——所有 RPC 带本会话 sessionId（Host 按会话过滤、调用即自动登记）；
//       废弃 review/bind 与 foreign 隐藏逻辑（v17~v20 单绑定模型有多窗口抢绑竞态，被抢窗口面板整片消失）
// v20：弹窗挪入 shell.overlay 框架级浮层（凌驾各列、脱离会话列 stacking/clip 陷阱）；
//       dock 与 overlay 经闭包共享 modal store 通信；backdrop 需 pointer-events:auto（overlay 层默认点击穿透）；
//       文件被确认/回退出记录后其弹窗自动关闭
// v19：diff 视图改为居中模态弹窗（遮罩点任意空白 / Esc / × 关闭）；移除刷新按钮（会话快照变化已驱动自动刷新）
// v16：抽屉空白差异可见化（空行占位 + ␍/·/→ 显形 + 「仅空白差异」徽标）
// v15：统一 diff 视图（old/new 双行号列）；长上下文自动折叠；状态徽标映射修正 + 配色排版修整
return {
  apply(ctx) {
    const slots = ctx.get('slots')
    if (slots === undefined) return

    const css = `
.airev-wrap { display:flex; flex-direction:column; align-items:center; width:100%; position:relative; z-index:40; }
.airev-bar { display:inline-flex; align-items:center; gap:6px; padding:3px 8px; border-radius:9px; background:color-mix(in srgb, var(--dsw-alias-bg-layer-1, #888888) 65%, transparent); backdrop-filter:blur(10px); -webkit-backdrop-filter:blur(10px); box-shadow:0 1px 4px rgba(0,0,0,.15); border:1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.3)); font-size:12px; line-height:1.6; }
.airev-count { font-weight:600; white-space:nowrap; }
.airev-btn { padding:1px 8px; border-radius:6px; border:1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.4)); background:transparent; color:var(--dsw-alias-label-primary, inherit); cursor:pointer; font-size:12px; white-space:nowrap; }
.airev-btn:hover { background:color-mix(in srgb, var(--dsw-alias-bg-layer-2, #999999) 40%, transparent); }
.airev-btn:disabled { opacity:.5; cursor:default; }
.airev-btn-ok { border-color:color-mix(in srgb, var(--dsw-alias-state-success-primary, #4cae5a) 60%, transparent); color:var(--dsw-alias-state-success-primary, #4cae5a); }
.airev-btn-x { border-color:color-mix(in srgb, var(--dsw-alias-state-error-primary, #e05555) 60%, transparent); color:var(--dsw-alias-state-error-primary, #e05555); }
.airev-btn-armed { background:color-mix(in srgb, var(--dsw-alias-state-error-primary, #e05555) 18%, transparent); border-color:var(--dsw-alias-state-error-primary, #e05555); }
.airev-btn-sm { padding:0 5px; font-size:11px; }
.airev-msg { color:var(--dsw-alias-label-secondary, rgba(127,127,127,.9)); font-size:12px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:36vw; }
.airev-panel { margin-top:6px; border:1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.25)); border-radius:10px; overflow:hidden; font-size:12px; width:100%; max-width:min(760px, 92vw); background:color-mix(in srgb, var(--dsw-alias-bg-layer-1, #888888) 78%, transparent); backdrop-filter:blur(12px); -webkit-backdrop-filter:blur(12px); box-shadow:0 2px 8px rgba(0,0,0,.18); }
.airev-file { border-top:1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.15)); }
.airev-file:first-child { border-top:none; }
.airev-filehead { display:flex; align-items:center; gap:8px; padding:6px 10px; cursor:pointer; }
.airev-filehead:hover { background:color-mix(in srgb, var(--dsw-alias-bg-layer-2, #999999) 35%, transparent); }
.airev-filebtns { display:inline-flex; gap:4px; flex-shrink:0; }
.airev-badge { padding:0 6px; border-radius:4px; font-weight:600; font-size:11px; flex-shrink:0; }
.airev-b-modified { background:color-mix(in srgb, #d99a2b 18%, transparent); color:#d99a2b; }
.airev-b-created { background:color-mix(in srgb, #4cae5a 18%, transparent); color:#4cae5a; }
.airev-b-deleted { background:color-mix(in srgb, #e05555 16%, transparent); color:#e05555; }
.airev-b-x { background:color-mix(in srgb, var(--dsw-alias-bg-layer-2, #999999) 35%, transparent); color:var(--dsw-alias-label-secondary, rgba(127,127,127,.95)); }
.airev-rel { flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.airev-stat { color:var(--dsw-alias-label-secondary, rgba(127,127,127,.85)); white-space:nowrap; }
.airev-stat-add { color:#6ccb76; }
.airev-stat-del { color:#e87878; }
.airev-empty { padding:8px 10px; color:var(--dsw-alias-label-secondary, rgba(127,127,127,.85)); }
.airev-debug { margin-top:6px; padding:3px 10px; border:1px dashed var(--dsw-alias-border-l1, rgba(127,127,127,.3)); border-radius:8px; color:var(--dsw-alias-label-secondary, rgba(127,127,127,.7)); font-size:11px; font-family:ui-monospace,Consolas,monospace; max-width:min(760px, 92vw); background:color-mix(in srgb, var(--dsw-alias-bg-layer-1, #888888) 55%, transparent); }
/* 居中模态：统一 diff 视图（遮罩点空白 / Esc 关闭；v20 起挂在 shell.overlay 框架层） */
.airev-backdrop { position:fixed; inset:0; background:rgba(0,0,0,.45); backdrop-filter:blur(3px); -webkit-backdrop-filter:blur(3px); z-index:90; display:flex; align-items:center; justify-content:center; pointer-events:auto; }
.airev-drawer { position:relative; width:min(88vw, 980px); height:min(85vh, 920px); background:var(--dsw-alias-bg-layer-1, #1c1c1e); border:1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.3)); border-radius:12px; box-shadow:0 12px 48px rgba(0,0,0,.45); display:flex; flex-direction:column; overflow:hidden; font-size:12px; outline:none; }
.airev-drawer-head { display:flex; align-items:center; gap:8px; padding:8px 12px; border-bottom:1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.25)); flex-shrink:0; background:color-mix(in srgb, var(--dsw-alias-bg-layer-1, #1c1c1e) 92%, transparent); backdrop-filter:blur(8px); -webkit-backdrop-filter:blur(8px); }
.airev-drawer-title { flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:600; font-family:ui-monospace,Consolas,monospace; }
.airev-drawer-hunks { color:var(--dsw-alias-label-secondary, rgba(127,127,127,.8)); font-size:11px; white-space:nowrap; }
.airev-drawer-body { flex:1; overflow:auto; padding:4px 0 16px; }
.airev-dl { display:flex; font-family:ui-monospace,Consolas,monospace; font-size:12px; line-height:1.55; white-space:pre; }
.airev-dl:hover { background:color-mix(in srgb, var(--dsw-alias-bg-layer-2, #999999) 16%, transparent); }
.airev-g { min-width:3.2em; padding:0 6px; text-align:right; user-select:none; flex-shrink:0; color:var(--dsw-alias-label-secondary, rgba(127,127,127,.45)); }
.airev-g-old { border-right:1px solid color-mix(in srgb, var(--dsw-alias-border-l1, rgba(127,127,127,.25)) 60%, transparent); }
.airev-sign { width:1.4em; text-align:center; user-select:none; flex-shrink:0; }
.airev-text { flex:1; padding:0 14px 0 6px; }
.airev-row-add { background:color-mix(in srgb, #4cae5a 15%, transparent); box-shadow:inset 3px 0 0 #4cae5a; }
.airev-row-add .airev-sign { color:#6ccb76; font-weight:700; }
.airev-row-del { background:color-mix(in srgb, #e05555 13%, transparent); box-shadow:inset 3px 0 0 #e05555; }
.airev-row-del .airev-sign { color:#e87878; font-weight:700; }
.airev-row-ctx { color:var(--dsw-alias-label-primary, inherit); }
.airev-fold { display:flex; align-items:center; justify-content:center; gap:6px; margin:2px 0; padding:3px 0; cursor:pointer; user-select:none; font-size:11px; color:var(--dsw-alias-label-secondary, rgba(127,127,127,.75)); background:color-mix(in srgb, var(--dsw-alias-bg-layer-2, #999999) 16%, transparent); border-top:1px dashed color-mix(in srgb, var(--dsw-alias-border-l1, rgba(127,127,127,.3)) 70%, transparent); border-bottom:1px dashed color-mix(in srgb, var(--dsw-alias-border-l1, rgba(127,127,127,.3)) 70%, transparent); }
.airev-fold:hover { background:color-mix(in srgb, var(--dsw-alias-bg-layer-2, #999999) 30%, transparent); color:var(--dsw-alias-label-primary, inherit); }
.airev-drawer-empty { padding:24px; color:var(--dsw-alias-label-secondary, rgba(127,127,127,.7)); text-align:center; }
.airev-drawer-nav { display:inline-flex; gap:4px; align-items:center; }
.airev-ph { color:var(--dsw-alias-label-secondary, rgba(127,127,127,.6)); font-style:italic; }
.airev-wschip { padding:0 6px; border-radius:4px; font-size:11px; font-weight:600; background:color-mix(in srgb, #d99a2b 18%, transparent); color:#d99a2b; white-space:nowrap; }
`
    ctx.effect(() => styles.insert(css))

    const CONTEXT = 3
    const FOLD_MIN = 10

    // 把统一 diff 行序列折叠成展示行：连续 ctx 超过 FOLD_MIN 行时首尾各留 CONTEXT 行，中间折叠
    function buildRows(lines, expandedFolds) {
      const rows = []
      let i = 0
      while (i < lines.length) {
        if (lines[i].type === 'ctx') {
          let j = i
          while (j < lines.length && lines[j].type === 'ctx') j++
          const len = j - i
          if (len > FOLD_MIN && !expandedFolds[i]) {
            for (let k = i; k < i + CONTEXT; k++) rows.push({ line: lines[k], idx: k })
            rows.push({ foldStart: i, count: len - CONTEXT * 2, idx: -1 })
            for (let k = j - CONTEXT; k < j; k++) rows.push({ line: lines[k], idx: k })
          } else {
            for (let k = i; k < j; k++) rows.push({ line: lines[k], idx: k })
          }
          i = j
        } else {
          rows.push({ line: lines[i], idx: i })
          i++
        }
      }
      return rows
    }

    // 空白差异可见化——␍ 显形回车、尾随空格显形为 ·、制表符为 →
    function visibleText(t) {
      return String(t).replace(/\r/g, '␍').replace(/[ \t]+$/g, (m) => m.replace(/ /g, '·').replace(/\t/g, '→'))
    }

    // 跨槽共享状态——dock 写（openFile）、shell.overlay 读（OverlayHost），弹窗脱出会话列渲染
    const modal = {
      file: null,
      subs: [],
      open(f) { modal.file = f; modal.subs.forEach((fn) => fn(f)) },
      close() { modal.file = null; modal.subs.forEach((fn) => fn(null)) }
    }

    function Drawer({ file, onClose }) {
      const [expandedFolds, setExpandedFolds] = React.useState({})
      const [hunkIdx, setHunkIdx] = React.useState(0)
      const bodyRef = React.useRef(null)
      const focusRef = React.useRef(null)
      React.useEffect(() => { if (focusRef.current) focusRef.current.focus() }, [])
      const unified = file && file.full ? file.full.unified : null
      if (!unified) return null

      // 变更块起点（非 ctx 连续段的首行下标；变更行不会被折叠，下标稳定）
      const hunks = []
      const hunkStart = {}
      let prevChange = false
      unified.forEach((l, i) => {
        const ch = l.type !== 'ctx'
        if (ch && !prevChange) { hunks.push(i); hunkStart[i] = true }
        prevChange = ch
      })

      // 全部变更行仅含空白（空行/空格/制表/回车）时给提示——这类差异肉眼本来不可见
      const wsOnly = unified.some((l) => l.type !== 'ctx') && unified.every((l) => l.type === 'ctx' || String(l.text).trim() === '')

      const scrollTo = (idx) => {
        if (!bodyRef.current) return
        const el = bodyRef.current.querySelector('[data-hunk="' + idx + '"]')
        if (el) el.scrollIntoView({ block: 'center' })
      }
      const goPrev = () => {
        if (!hunks.length) return
        const ni = (hunkIdx - 1 + hunks.length) % hunks.length
        setHunkIdx(ni)
        scrollTo(ni)
      }
      const goNext = () => {
        if (!hunks.length) return
        const ni = (hunkIdx + 1) % hunks.length
        setHunkIdx(ni)
        scrollTo(ni)
      }
      const openFold = (fs) => setExpandedFolds((p) => ({ ...p, [fs]: true }))

      const rows = buildRows(unified, expandedFolds)
      let hunkNo = 0
      // 居中模态——backdrop 点击空白关闭；内容区 stopPropagation；Esc 关闭（弹窗挂载即获焦）
      return React.createElement('div', { className: 'airev-backdrop', onClick: onClose },
        React.createElement('div', { className: 'airev-drawer', ref: focusRef, tabIndex: -1, onClick: (e) => e.stopPropagation(), onKeyDown: (e) => { if (e.key === 'Escape') onClose() } },
        React.createElement('div', { className: 'airev-drawer-head' },
          React.createElement('span', { className: 'airev-drawer-title' }, file.rel),
          React.createElement('span', { className: 'airev-stat' },
            React.createElement('span', { className: 'airev-stat-add' }, '+' + file.added),
            ' ',
            React.createElement('span', { className: 'airev-stat-del' }, '-' + file.removed)
          ),
          hunks.length ? React.createElement('span', { className: 'airev-drawer-hunks' }, (Math.min(hunkIdx, hunks.length - 1) + 1) + '/' + hunks.length + ' 处') : null,
          wsOnly ? React.createElement('span', { className: 'airev-wschip', title: '所有变更仅涉及空白字符（空行 / 空格 / 制表符 / 回车换行差异）' }, '仅空白差异') : null,
          React.createElement('div', { className: 'airev-drawer-nav' },
            React.createElement('button', { className: 'airev-btn airev-btn-sm', onClick: goPrev, title: '上一处修改' }, '↑'),
            React.createElement('button', { className: 'airev-btn airev-btn-sm', onClick: goNext, title: '下一处修改' }, '↓')
          ),
          React.createElement('button', { className: 'airev-btn airev-btn-x airev-btn-sm', onClick: onClose, title: '关闭' }, '×')
        ),
        React.createElement('div', { className: 'airev-drawer-body', ref: bodyRef },
          rows.map((r) => {
            if (r.foldStart !== undefined) {
              return React.createElement('div', { key: 'fold-' + r.foldStart, className: 'airev-fold', onClick: () => openFold(r.foldStart), title: '点击展开' },
                '··· ' + r.count + ' 行未更改 ···'
              )
            }
            const l = r.line
            const cls = l.type === 'add' ? 'airev-row-add' : l.type === 'del' ? 'airev-row-del' : 'airev-row-ctx'
            const dH = hunkStart[r.idx] ? { 'data-hunk': hunkNo++ } : null
            const changed = l.type !== 'ctx'
            const emptyChanged = changed && String(l.text).replace(/\r/g, '') === ''
            return React.createElement('div', { key: r.idx, className: 'airev-dl ' + cls, ...(dH || {}) },
              React.createElement('span', { className: 'airev-g airev-g-old' }, l.oldN === null ? '' : l.oldN),
              React.createElement('span', { className: 'airev-g' }, l.newN === null ? '' : l.newN),
              React.createElement('span', { className: 'airev-sign' }, l.type === 'add' ? '+' : l.type === 'del' ? '-' : ''),
              React.createElement('span', { className: 'airev-text' + (emptyChanged ? ' airev-ph' : '') }, emptyChanged ? '（空行）' : changed ? visibleText(l.text) : l.text)
            )
          }),
          unified.length === 0 ? React.createElement('div', { className: 'airev-drawer-empty' }, '（空文件）') : null
        )
        )
      )
    }

    // 挂在 shell.overlay 的弹窗宿主——读共享 modal store，无内容时渲染 null（层本身点击穿透，不干扰页面）
    function OverlayHost() {
      const [file, setFile] = React.useState(modal.file)
      React.useEffect(() => {
        const fn = (f) => setFile(f)
        modal.subs.push(fn)
        return () => { modal.subs = modal.subs.filter((x) => x !== fn) }
      }, [])
      if (!file) return null
      return React.createElement(Drawer, { file, onClose: () => modal.close() })
    }

    function ReviewDock(props) {
      const [state, setState] = React.useState(null)
      const [open, setOpen] = React.useState(false)
      const [busy, setBusy] = React.useState(false)
      const [armed, setArmed] = React.useState(false)
      const [armedRel, setArmedRel] = React.useState(null)
      const [msg, setMsg] = React.useState('')
      const [expanded, setExpanded] = React.useState({})

      const session = props && props.session ? props.session : null
      // v21：本会话 id 随每次 RPC 上报——Host 按会话过滤并自动登记（自愈，无绑定竞态）
      const sessionId = props && props.sessionId ? String(props.sessionId) : ''

      // 静默拉取（面板随会话快照变化自动刷新）
      const refresh = () => {
        if (!sessionId) return
        host.call('review/state', { sessionId }).then((s) => {
          setState((prev) => (prev && JSON.stringify(prev) === JSON.stringify(s) ? prev : s))
          // 文件已不在记录里（被确认/回退）时关掉它的弹窗
          if (modal.file && !(s && s.files ? s.files : []).some((f) => f.rel === modal.file.rel)) modal.close()
        }).catch(() => {})
      }

      const signal = session ? String(session.nodes.length) + ':' + String(session.running) : 'none'
      React.useEffect(() => { refresh() }, [signal])

      const doConfirm = () => {
        setBusy(true)
        host.call('review/confirm', { sessionId }).then(() => { refresh(); setArmed(false); setMsg('已接受改动') }).catch((e) => setMsg('失败: ' + String(e))).finally(() => setBusy(false))
      }
      const doRevert = () => {
        if (!armed) { setArmed(true); return }
        setBusy(true)
        host.call('review/revert', { sessionId }).then((r) => {
          setArmed(false)
          refresh()
          setMsg(r && r.failed && r.failed.length ? '部分回退失败: ' + r.failed.join('；') : '已回退全部改动')
        }).catch((e) => setMsg('回退失败: ' + String(e))).finally(() => setBusy(false))
      }
      const doConfirmFile = (rel) => {
        setBusy(true)
        host.call('review/confirm-file', { rel, sessionId }).then(() => { refresh(); setMsg('已接受: ' + rel) }).catch((e) => setMsg('失败: ' + String(e))).finally(() => setBusy(false))
      }
      const doRevertFile = (rel) => {
        if (armedRel !== rel) { setArmedRel(rel); return }
        setBusy(true)
        host.call('review/revert-file', { rel, sessionId }).then((r) => {
          setArmedRel(null)
          refresh()
          setMsg(r && r.failed && r.failed.length ? '回退失败: ' + r.failed.join('；') : '已回退: ' + rel)
        }).catch((e) => setMsg('回退失败: ' + String(e))).finally(() => setBusy(false))
      }

      const total = state ? state.total : 0
      // 无改动时完全隐藏
      if (total === 0) return null

      const badge = (s) => ({ modified: 'M 修改', created: 'A 新增', deleted: 'D 删除', gone: '? 消失', unreadable: '! 不可读', oversized: '! 过大' }[s] || s)
      const badgeCls = (s) => ({ modified: 'airev-b-modified', created: 'airev-b-created', deleted: 'airev-b-deleted' }[s] || 'airev-b-x')
      // 点击文件行 = 经共享 store 由 shell.overlay 弹出完整 diff；仅无 full 数据的异常文件保留内联展开提示
      const openFile = (f) => {
        if (f.full) {
          setExpanded((p) => { const n = { ...p }; delete n[f.rel]; return n })
          modal.open(f)
        } else {
          setExpanded((p) => ({ ...p, [f.rel]: !p[f.rel] }))
        }
      }

      const files = state ? state.files : []
      const dbg = state ? state.debug : null
      return React.createElement('div', { className: 'airev-wrap' },
        React.createElement('div', { className: 'airev-bar' },
          React.createElement('span', { className: 'airev-count' }, '🛡 AI 改动: ' + total + ' 个文件'),
          total > 0 && React.createElement('button', { className: 'airev-btn', onClick: () => setOpen(!open) }, open ? '收起' : '查看'),
          total > 0 && React.createElement('button', { className: 'airev-btn airev-btn-ok', onClick: doConfirm, disabled: busy, title: '接受全部改动，清空记录' }, '✓ 全部确定'),
          total > 0 && React.createElement('button', { className: 'airev-btn airev-btn-x' + (armed ? ' airev-btn-armed' : ''), onClick: doRevert, disabled: busy, title: '回退全部改动' }, armed ? '再点一次回退全部?' : '× 全部回退'),
          msg ? React.createElement('span', { className: 'airev-msg' }, msg) : null
        ),
        dbg ? React.createElement('div', { className: 'airev-debug' },
          'debug: rev=' + dbg.rev + ' results=' + dbg.results + ' captured=' + dbg.captured + ' skipped=' + dbg.skipped + ' foreign=' + (dbg.foreign || 0) + ' sess=' + (dbg.bound || 0) + ' root=' + dbg.root + (dbg.errors ? ' errors=' + dbg.errors + ' last=' + dbg.lastError : '')
        ) : null,
        open && total > 0 ? React.createElement('div', { className: 'airev-panel' },
          files.map((f) => React.createElement('div', { key: f.rel, className: 'airev-file' },
            React.createElement('div', { className: 'airev-filehead', onClick: () => openFile(f), title: f.full ? '点击查看完整 diff（空白处 / Esc 关闭）' : '无法查看完整 diff（点击展开说明）' },
              React.createElement('span', { className: 'airev-badge ' + badgeCls(f.status) }, badge(f.status)),
              React.createElement('span', { className: 'airev-rel' }, f.rel),
              React.createElement('span', { className: 'airev-stat' }, f.added < 0 ? '' :
                React.createElement(React.Fragment, null,
                  React.createElement('span', { className: 'airev-stat-add' }, '+' + f.added),
                  ' ',
                  React.createElement('span', { className: 'airev-stat-del' }, '-' + f.removed)
                )
              ),
              React.createElement('span', { className: 'airev-filebtns', onClick: (e) => e.stopPropagation() },
                React.createElement('button', { className: 'airev-btn airev-btn-ok airev-btn-sm', onClick: () => doConfirmFile(f.rel), disabled: busy, title: '接受此文件改动' }, '✓'),
                React.createElement('button', { className: 'airev-btn airev-btn-x airev-btn-sm' + (armedRel === f.rel ? ' airev-btn-armed' : ''), onClick: () => doRevertFile(f.rel), disabled: busy, title: '回退此文件' }, armedRel === f.rel ? '再点?' : '×')
              )
            ),
            expanded[f.rel] && !f.full ? React.createElement('div', { className: 'airev-empty' }, f.status === 'oversized' ? '文件超过 1MB 或不可读，未记录基线，无法显示 diff 与回退' : '无法生成行级 diff') : null
          ))
        ) : null
      )
    }

    slots.inject('conversation.input.dock', () => slots.register(
      { name: 'conversation.input.dock', id: 'ai-review', order: 30, label: 'AI 改动' },
      (props) => React.createElement(ReviewDock, props)
    ))
    slots.inject('shell.overlay', () => slots.register(
      { name: 'shell.overlay', id: 'ai-review-modal', order: 10, label: 'AI Review 详情' },
      () => React.createElement(OverlayHost)
    ))
  },
}
