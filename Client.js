// AI Review V14 (pkg-14) — Client 端源码
// 用法：cordis_define 时把本文件内容原样作为 code.client 传入（纯 JS 函数体，返回 Cordis Plugin）
// v12+：右侧抽屉（shell.overlay 浮层）完整文件 diff 视图，行号 + 红绿高亮 + 上下文 + ↑↓ 跳转
// v14：恢复无改动时隐藏（v13 重构时误删 return null）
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
.airev-badge { padding:0 6px; border-radius:4px; font-weight:600; font-size:11px; }
.airev-b-m { background:color-mix(in srgb, #d99a2b 18%, transparent); color:#d99a2b; }
.airev-b-a { background:color-mix(in srgb, #4cae5a 18%, transparent); color:#4cae5a; }
.airev-b-d { background:color-mix(in srgb, #e05555 16%, transparent); color:#e05555; }
.airev-b-x { background:color-mix(in srgb, var(--dsw-alias-bg-layer-2, #999999) 35%, transparent); color:var(--dsw-alias-label-secondary, rgba(127,127,127,.95)); }
.airev-rel { flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.airev-stat { color:var(--dsw-alias-label-secondary, rgba(127,127,127,.85)); white-space:nowrap; }
.airev-diff { padding:4px 10px 8px; max-height:320px; overflow:auto; background:color-mix(in srgb, var(--dsw-alias-bg-layer-2, #999999) 25%, transparent); }
.airev-line { font-family:ui-monospace,Consolas,monospace; font-size:11px; white-space:pre; display:flex; gap:8px; }
.airev-ln { color:var(--dsw-alias-label-secondary, rgba(127,127,127,.55)); min-width:2.6em; text-align:right; user-select:none; }
.airev-add { color:#6ccb76; }
.airev-del { color:#e87878; }
.airev-empty { padding:8px 10px; color:var(--dsw-alias-label-secondary, rgba(127,127,127,.85)); }
.airev-debug { margin-top:6px; padding:3px 10px; border:1px dashed var(--dsw-alias-border-l1, rgba(127,127,127,.3)); border-radius:8px; color:var(--dsw-alias-label-secondary, rgba(127,127,127,.7)); font-size:11px; font-family:ui-monospace,Consolas,monospace; max-width:min(760px, 92vw); background:color-mix(in srgb, var(--dsw-alias-bg-layer-1, #888888) 55%, transparent); }
/* 右侧浮层（完整文件 diff 视图） */
.airev-drawer { position:fixed; top:0; right:0; bottom:0; width:min(48vw, 720px); background:var(--dsw-alias-bg-layer-1, #1c1c1e); border-left:1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.3)); box-shadow:-4px 0 20px rgba(0,0,0,.3); display:flex; flex-direction:column; z-index:100; font-size:12px; }
.airev-drawer-head { display:flex; align-items:center; gap:8px; padding:8px 12px; border-bottom:1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.25)); flex-shrink:0; }
.airev-drawer-title { flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:600; }
.airev-drawer-body { flex:1; overflow:auto; padding:8px 0; }
.airev-drawer-line { font-family:ui-monospace,Consolas,monospace; font-size:12px; white-space:pre; display:flex; }
.airev-drawer-ln { color:var(--dsw-alias-label-secondary, rgba(127,127,127,.5)); min-width:3.2em; text-align:right; padding:0 8px; user-select:none; flex-shrink:0; }
.airev-drawer-text { flex:1; padding-right:12px; }
.airev-drawer-add { background:color-mix(in srgb, #4cae5a 22%, transparent); color:var(--dsw-alias-label-primary, inherit); }
.airev-drawer-del { background:color-mix(in srgb, #e05555 20%, transparent); color:var(--dsw-alias-label-primary, inherit); }
.airev-drawer-ctx { color:var(--dsw-alias-label-primary, inherit); }
.airev-drawer-empty { padding:20px; color:var(--dsw-alias-label-secondary, rgba(127,127,127,.7)); text-align:center; }
.airev-drawer-nav { display:inline-flex; gap:4px; }
`
    ctx.effect(() => styles.insert(css))

    function Drawer({ file, onClose }) {
      const full = file && file.full ? file.full : null
      if (!full) return null
      const bodyRef = React.useRef(null)
      const [view, setView] = React.useState('new')
      const [hunkIdx, setHunkIdx] = React.useState(0)
      const lines = view === 'new' ? full.newLines : full.oldLines
      const hunks = []
      let cur = null
      ;(lines || []).forEach((l, i) => {
        if (l.type !== 'ctx') {
          if (!cur || cur.end !== i - 1) { cur = { start: i, end: i }; hunks.push(cur) }
          else cur.end = i
        }
      })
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
      let hunkNo = 0
      return React.createElement('div', { className: 'airev-drawer' },
        React.createElement('div', { className: 'airev-drawer-head' },
          React.createElement('span', { className: 'airev-drawer-title' }, file.rel),
          React.createElement('span', { className: 'airev-stat' }, '+' + file.added + ' -' + file.removed),
          React.createElement('div', { className: 'airev-drawer-nav' },
            React.createElement('button', { className: 'airev-btn airev-btn-sm', onClick: goPrev, title: '上一处修改' }, '↑'),
            React.createElement('button', { className: 'airev-btn airev-btn-sm', onClick: goNext, title: '下一处修改' }, '↓')
          ),
          React.createElement('button', { className: 'airev-btn airev-btn-x airev-btn-sm', onClick: onClose, title: '关闭' }, '×')
        ),
        React.createElement('div', { className: 'airev-drawer-body', ref: bodyRef },
          (lines || []).map((l, i) => {
            const cls = l.type === 'add' ? 'airev-drawer-add' : l.type === 'del' ? 'airev-drawer-del' : 'airev-drawer-ctx'
            const isHunk = l.type !== 'ctx'
            const dH = isHunk ? { 'data-hunk': hunkNo++ } : null
            return React.createElement('div', { key: i, className: 'airev-drawer-line ' + cls, ...(dH || {}) },
              React.createElement('span', { className: 'airev-drawer-ln' }, l.n),
              React.createElement('span', { className: 'airev-drawer-text' }, l.text)
            )
          }),
          (!lines || lines.length === 0) ? React.createElement('div', { className: 'airev-drawer-empty' }, '（空文件）') : null
        )
      )
    }

    function ReviewDock(props) {
      const [state, setState] = React.useState(null)
      const [open, setOpen] = React.useState(false)
      const [busy, setBusy] = React.useState(false)
      const [armed, setArmed] = React.useState(false)
      const [armedRel, setArmedRel] = React.useState(null)
      const [msg, setMsg] = React.useState('')
      const [expanded, setExpanded] = React.useState({})
      const [drawerRel, setDrawerRel] = React.useState(null)

      const refresh = (silent) => {
        host.call('review/state', {}).then((s) => {
          setState((prev) => (prev && JSON.stringify(prev) === JSON.stringify(s) ? prev : s))
          if (!silent) setMsg('')
        }).catch((e) => { if (!silent) setMsg('加载失败: ' + String(e)) })
      }

      const session = props && props.session ? props.session : null
      const signal = session ? String(session.nodes.length) + ':' + String(session.running) : 'none'
      React.useEffect(() => { refresh(true) }, [signal])

      const doConfirm = () => {
        setBusy(true)
        host.call('review/confirm', {}).then(() => { refresh(true); setArmed(false); setMsg('已接受改动') }).catch((e) => setMsg('失败: ' + String(e))).finally(() => setBusy(false))
      }
      const doRevert = () => {
        if (!armed) { setArmed(true); return }
        setBusy(true)
        host.call('review/revert', {}).then((r) => {
          setArmed(false)
          refresh(true)
          setMsg(r && r.failed && r.failed.length ? '部分回退失败: ' + r.failed.join('；') : '已回退全部改动')
        }).catch((e) => setMsg('回退失败: ' + String(e))).finally(() => setBusy(false))
      }
      const doConfirmFile = (rel) => {
        setBusy(true)
        host.call('review/confirm-file', { rel }).then(() => { refresh(true); setMsg('已接受: ' + rel) }).catch((e) => setMsg('失败: ' + String(e))).finally(() => setBusy(false))
      }
      const doRevertFile = (rel) => {
        if (armedRel !== rel) { setArmedRel(rel); return }
        setBusy(true)
        host.call('review/revert-file', { rel }).then((r) => {
          setArmedRel(null)
          refresh(true)
          setMsg(r && r.failed && r.failed.length ? '回退失败: ' + r.failed.join('；') : '已回退: ' + rel)
        }).catch((e) => setMsg('回退失败: ' + String(e))).finally(() => setBusy(false))
      }

      const total = state ? state.total : 0
      // 无改动时完全隐藏（v14 恢复：v13 重构 Drawer 时误删了这一行导致常驻）
      if (total === 0) return null
      const drawerFile = state && drawerRel ? state.files.find((f) => f.rel === drawerRel) : null

      const badge = (s) => ({ m: 'M 修改', a: 'A 新增', d: 'D 删除', x: '! 异常', gone: '? 消失', unreadable: '! 不可读', oversized: '! 过大' }[s] || s)
      const badgeCls = (s) => ({ m: 'airev-b-m', a: 'airev-b-a', d: 'airev-b-d', x: 'airev-b-x', gone: 'airev-b-x', unreadable: 'airev-b-x', oversized: 'airev-b-x' }[s] || 'airev-b-x')
      const toggleFile = (rel) => setExpanded((p) => ({ ...p, [rel]: !p[rel] }))

      const files = state ? state.files : []
      const dbg = state ? state.debug : null
      return React.createElement('div', { className: 'airev-wrap' },
        React.createElement('div', { className: 'airev-bar' },
          React.createElement('span', { className: 'airev-count' }, '🛡 AI 改动: ' + total + ' 个文件'),
          total > 0 && React.createElement('button', { className: 'airev-btn', onClick: () => setOpen(!open) }, open ? '收起' : '查看'),
          total > 0 && React.createElement('button', { className: 'airev-btn airev-btn-ok', onClick: doConfirm, disabled: busy, title: '接受全部改动，清空记录' }, '✓ 全部确定'),
          total > 0 && React.createElement('button', { className: 'airev-btn airev-btn-x' + (armed ? ' airev-btn-armed' : ''), onClick: doRevert, disabled: busy, title: '回退全部改动' }, armed ? '再点一次回退全部?' : '× 全部回退'),
          React.createElement('button', { className: 'airev-btn', onClick: () => refresh(false) }, '刷新'),
          msg ? React.createElement('span', { className: 'airev-msg' }, msg) : null
        ),
        dbg ? React.createElement('div', { className: 'airev-debug' },
          'debug: rev=' + dbg.rev + ' results=' + dbg.results + ' captured=' + dbg.captured + ' skipped=' + dbg.skipped + ' root=' + dbg.root + (dbg.errors ? ' errors=' + dbg.errors + ' last=' + dbg.lastError : '')
        ) : null,
        open && total > 0 ? React.createElement('div', { className: 'airev-panel' },
          files.map((f) => React.createElement('div', { key: f.rel, className: 'airev-file' },
            React.createElement('div', { className: 'airev-filehead', onClick: () => toggleFile(f.rel) },
              React.createElement('span', { className: 'airev-badge ' + badgeCls(f.status) }, badge(f.status)),
              React.createElement('span', { className: 'airev-rel', onClick: (e) => { e.stopPropagation(); if (f.full) setDrawerRel(f.rel) }, title: f.full ? '点击在右侧查看完整 diff' : '无法查看完整 diff' }, f.rel),
              React.createElement('span', { className: 'airev-stat' }, f.added < 0 ? '' : '+' + f.added + ' -' + f.removed),
              React.createElement('span', { className: 'airev-filebtns', onClick: (e) => e.stopPropagation() },
                React.createElement('button', { className: 'airev-btn airev-btn-ok airev-btn-sm', onClick: () => doConfirmFile(f.rel), disabled: busy, title: '接受此文件改动' }, '✓'),
                React.createElement('button', { className: 'airev-btn airev-btn-x airev-btn-sm' + (armedRel === f.rel ? ' airev-btn-armed' : ''), onClick: () => doRevertFile(f.rel), disabled: busy, title: '回退此文件' }, armedRel === f.rel ? '再点?' : '×')
              )
            ),
            expanded[f.rel] && f.diff ? React.createElement('div', { className: 'airev-diff' },
              f.diff.slice(0, 500).map((d, i) => React.createElement('div', { key: i, className: 'airev-line ' + (d.t === '+' ? 'airev-add' : 'airev-del') },
                React.createElement('span', { className: 'airev-ln' }, d.n),
                React.createElement('span', null, (d.t === '+' ? '+' : '-') + ' ' + d.text)
              )),
              f.diff.length > 500 ? React.createElement('div', { className: 'airev-empty' }, '（仅显示前 500 行，共 ' + f.diff.length + ' 行）') : null
            ) : null,
            expanded[f.rel] && !f.diff ? React.createElement('div', { className: 'airev-empty' }, f.status === 'oversized' ? '文件超过 1MB 或不可读，未记录基线，无法显示 diff 与回退' : '无法生成行级 diff') : null
          ))
        ) : null,
        drawerFile && drawerFile.full ? React.createElement(Drawer, { file: drawerFile, onClose: () => setDrawerRel(null) }) : null
      )
    }

    slots.inject('conversation.input.dock', () => slots.register(
      { name: 'conversation.input.dock', id: 'ai-review', order: 30, label: 'AI 改动' },
      (props) => React.createElement(ReviewDock, props)
    ))
    slots.inject('shell.overlay', () => slots.register(
      { name: 'shell.overlay', id: 'ai-review-drawer', order: 10, label: 'AI Review 详情' },
      () => null
    ))
  },
}
