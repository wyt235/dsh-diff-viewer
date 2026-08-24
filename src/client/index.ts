/**
 * @dsh-external/diff-viewer — Client 端。
 *
 * dock 面板（conversation.input.dock）+ 居中 diff 弹窗（shell.overlay）。
 * 所有 host 交互走 /diff-viewer/api JSON 路由；sessionId 随每次调用上报（host 自愈登记，无绑定竞态）。
 * 弹窗经闭包共享 modal store 通信：dock 写、overlay 读，脱出会话列渲染。
 *
 * 构建：npm run build:client（tsdown → lib/client.js，ModuleLoader.load 注册）。
 */
import { Fragment, createElement, useEffect, useRef, useState } from 'react'

type ClientContext = {
  effect(fn: () => void | (() => void), label?: string): void
  slots: {
    inject(name: string, fn: () => unknown, label?: string): unknown
    register(options: Record<string, unknown>, component?: unknown): () => void
  }
}

export const inject = ['slots']

// ─── host API（/diff-viewer/api JSON 路由）───
interface DiffLine { oldN: number | null; newN: number | null; text: string; type: 'add' | 'del' | 'ctx' }
interface FileState {
  rel: string
  status: string
  added: number
  removed: number
  full: { unified: DiffLine[] } | null
}
interface StateResult {
  files: FileState[]
  total: number
  debug: { rev: number; results: number; captured: number; skipped: number; foreign: number; root: string; errors: number; lastError: string; bound: number; lfIgnored?: number }
  settings?: { ignoreLineEndings?: boolean }
}

async function call<T>(method: string, payload: Record<string, unknown>): Promise<T> {
  const res = await fetch('/diff-viewer/api', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ method, payload }),
  })
  const parsed: any = await res.json().catch(() => null)
  if (!parsed || parsed.ok !== true) throw new Error((parsed && parsed.error && parsed.error.message) || 'API 错误')
  return parsed.value as T
}

const CSS = `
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

const CONTEXT = 3
const FOLD_MIN = 10

// 跨槽共享状态：dock 写（openFile）、shell.overlay 读（OverlayHost）
const modal: { file: FileState | null; subs: Array<(f: FileState | null) => void> } = { file: null, subs: [] }
function modalOpen(f: FileState): void { modal.file = f; modal.subs.forEach((fn) => fn(f)) }
function modalClose(): void { modal.file = null; modal.subs.forEach((fn) => fn(null)) }

// 把统一 diff 行序列折叠成展示行：连续 ctx 超过 FOLD_MIN 行时首尾各留 CONTEXT 行，中间折叠
function buildRows(lines: DiffLine[], expandedFolds: Record<number, boolean>): Array<{ line?: DiffLine; idx: number; foldStart?: number; count?: number }> {
  const rows: Array<{ line?: DiffLine; idx: number; foldStart?: number; count?: number }> = []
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

// 空白差异可见化：␍ 显形回车、尾随空格显形为 ·、制表符为 →
function visibleText(t: string): string {
  return String(t).replace(/\r/g, '␍').replace(/[ \t]+$/g, (m) => m.replace(/ /g, '·').replace(/\t/g, '→'))
}

function Drawer({ file, onClose }: { file: FileState; onClose: () => void }) {
  const [expandedFolds, setExpandedFolds] = useState<Record<number, boolean>>({})
  const [hunkIdx, setHunkIdx] = useState(0)
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const focusRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => { if (focusRef.current) focusRef.current.focus() }, [])
  const unified = file.full ? file.full.unified : null
  if (!unified) return null

  // 变更块起点（非 ctx 连续段的首行下标；变更行不会被折叠，下标稳定）
  const hunks: number[] = []
  const hunkStart: Record<number, boolean> = {}
  let prevChange = false
  unified.forEach((l, i) => {
    const ch = l.type !== 'ctx'
    if (ch && !prevChange) { hunks.push(i); hunkStart[i] = true }
    prevChange = ch
  })

  // 全部变更行仅含空白时给提示——这类差异肉眼本来不可见
  const wsOnly = unified.some((l) => l.type !== 'ctx') && unified.every((l) => l.type === 'ctx' || String(l.text).trim() === '')

  const scrollTo = (idx: number): void => {
    if (!bodyRef.current) return
    const el = bodyRef.current.querySelector('[data-hunk="' + idx + '"]')
    if (el) el.scrollIntoView({ block: 'center' })
  }
  const goPrev = (): void => {
    if (!hunks.length) return
    const ni = (hunkIdx - 1 + hunks.length) % hunks.length
    setHunkIdx(ni)
    scrollTo(ni)
  }
  const goNext = (): void => {
    if (!hunks.length) return
    const ni = (hunkIdx + 1) % hunks.length
    setHunkIdx(ni)
    scrollTo(ni)
  }
  const openFold = (fs: number): void => setExpandedFolds((p) => ({ ...p, [fs]: true }))

  const rows = buildRows(unified, expandedFolds)
  let hunkNo = 0
  return createElement('div', { className: 'airev-backdrop', onClick: onClose },
    createElement('div', { className: 'airev-drawer', ref: focusRef, tabIndex: -1, onClick: (e: any) => e.stopPropagation(), onKeyDown: (e: any) => { if (e.key === 'Escape') onClose() } },
      createElement('div', { className: 'airev-drawer-head' },
        createElement('span', { className: 'airev-drawer-title' }, file.rel),
        createElement('span', { className: 'airev-stat' },
          createElement('span', { className: 'airev-stat-add' }, '+' + file.added),
          ' ',
          createElement('span', { className: 'airev-stat-del' }, '-' + file.removed)
        ),
        hunks.length ? createElement('span', { className: 'airev-drawer-hunks' }, (Math.min(hunkIdx, hunks.length - 1) + 1) + '/' + hunks.length + ' 处') : null,
        wsOnly ? createElement('span', { className: 'airev-wschip', title: '所有变更仅涉及空白字符（空行 / 空格 / 制表符 / 回车换行差异）' }, '仅空白差异') : null,
        createElement('div', { className: 'airev-drawer-nav' },
          createElement('button', { className: 'airev-btn airev-btn-sm', onClick: goPrev, title: '上一处修改' }, '↑'),
          createElement('button', { className: 'airev-btn airev-btn-sm', onClick: goNext, title: '下一处修改' }, '↓')
        ),
        createElement('button', { className: 'airev-btn airev-btn-x airev-btn-sm', onClick: onClose, title: '关闭' }, '×')
      ),
      createElement('div', { className: 'airev-drawer-body', ref: bodyRef },
        rows.map((r) => {
          if (r.foldStart !== undefined) {
            return createElement('div', { key: 'fold-' + r.foldStart, className: 'airev-fold', onClick: () => openFold(r.foldStart as number), title: '点击展开' },
              '··· ' + (r.count ?? 0) + ' 行未更改 ···'
            )
          }
          const l = r.line as DiffLine
          const cls = l.type === 'add' ? 'airev-row-add' : l.type === 'del' ? 'airev-row-del' : 'airev-row-ctx'
          const dH = hunkStart[r.idx] ? { 'data-hunk': hunkNo++ } : null
          const changed = l.type !== 'ctx'
          const emptyChanged = changed && String(l.text).replace(/\r/g, '') === ''
          return createElement('div', { key: r.idx, className: 'airev-dl ' + cls, ...(dH || {}) },
            createElement('span', { className: 'airev-g airev-g-old' }, l.oldN === null ? '' : l.oldN),
            createElement('span', { className: 'airev-g' }, l.newN === null ? '' : l.newN),
            createElement('span', { className: 'airev-sign' }, l.type === 'add' ? '+' : l.type === 'del' ? '-' : ''),
            createElement('span', { className: 'airev-text' + (emptyChanged ? ' airev-ph' : '') }, emptyChanged ? '（空行）' : changed ? visibleText(l.text) : l.text)
          )
        }),
        unified.length === 0 ? createElement('div', { className: 'airev-drawer-empty' }, '（空文件）') : null
      )
    )
  )
}

function OverlayHost() {
  const [file, setFile] = useState<FileState | null>(modal.file)
  useEffect(() => {
    const fn = (f: FileState | null): void => setFile(f)
    modal.subs.push(fn)
    return () => { modal.subs = modal.subs.filter((x) => x !== fn) }
  }, [])
  if (!file) return null
  return createElement(Drawer, { file, onClose: modalClose })
}

// ─── 设置面板（settings.section）───
// 走 /diff-viewer/api settings.get/set，host 侧经 Settings 服务持久化；
// 开关即改即生效（host buildState 实时读取，下一次拉取即按新值出 diff）。
function SettingsSection() {
  const [on, setOn] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    call<any>('settings.get', {}).then((r) => {
      if (r && typeof r.ignoreLineEndings === 'boolean') setOn(r.ignoreLineEndings)
    }).catch(() => {})
  }, [])
  const toggle = (v: boolean): void => {
    setBusy(true)
    setOn(v) // 乐观更新
    call<any>('settings.set', { ignoreLineEndings: v }).then((r) => {
      if (r && typeof r.ignoreLineEndings === 'boolean') setOn(r.ignoreLineEndings)
    }).catch(() => setOn(!v)).finally(() => setBusy(false))
  }
  return createElement('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px', padding: '4px 0' } },
    createElement('label', { style: { display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '13px' } },
      createElement('input', {
        type: 'checkbox',
        checked: on === true,
        disabled: busy || on === null,
        onChange: (e: any) => toggle(Boolean(e.target.checked)),
      }),
      createElement('span', null, '忽略换行符变化（CRLF / LF 视为相同）')
    ),
    createElement('div', { style: { color: 'var(--dsw-alias-label-secondary, rgba(127,127,127,.8))', fontSize: '12px' } },
      '开启后：仅换行符差异的文件不再显示为改动，内容差异照常呈现（即时生效）。'
    )
  )
}

interface DockProps {
  sessionId?: string
  session?: { nodes?: unknown[]; running?: boolean } | null
}

function ReviewDock(props: DockProps) {
  const [state, setState] = useState<StateResult | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [armed, setArmed] = useState(false)
  const [armedRel, setArmedRel] = useState<string | null>(null)
  const [msg, setMsg] = useState('')
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})

  // sessionId 随每次 RPC 上报——host 按会话过滤并自动登记（自愈，无绑定竞态）
  const sessionId = props.sessionId ? String(props.sessionId) : ''

  const refresh = (): void => {
    if (!sessionId) return
    call<StateResult>('state', { sessionId }).then((s) => {
      setState((prev) => (prev && JSON.stringify(prev) === JSON.stringify(s) ? prev : s))
      // 文件已不在记录里（被确认/回退）时关掉它的弹窗
      if (modal.file && !(s.files || []).some((f) => f.rel === modal.file?.rel)) modalClose()
    }).catch(() => {})
  }

  const session = props.session ?? null
  const signal = session ? String(session.nodes?.length ?? 0) + ':' + String(session.running ?? false) : 'none'
  useEffect(() => { refresh() }, [signal])

  const doConfirm = (): void => {
    setBusy(true)
    call('confirm', { sessionId }).then(() => { refresh(); setArmed(false); setMsg('已接受改动') }).catch((e) => setMsg('失败: ' + String(e))).finally(() => setBusy(false))
  }
  const doRevert = (): void => {
    if (!armed) { setArmed(true); return }
    setBusy(true)
    call('revert', { sessionId }).then((r: any) => {
      setArmed(false)
      refresh()
      setMsg(r && r.failed && r.failed.length ? '部分回退失败: ' + r.failed.join('；') : '已回退全部改动')
    }).catch((e) => setMsg('回退失败: ' + String(e))).finally(() => setBusy(false))
  }
  const doConfirmFile = (rel: string): void => {
    setBusy(true)
    call('confirm-file', { rel, sessionId }).then(() => { refresh(); setMsg('已接受: ' + rel) }).catch((e) => setMsg('失败: ' + String(e))).finally(() => setBusy(false))
  }
  const doRevertFile = (rel: string): void => {
    if (armedRel !== rel) { setArmedRel(rel); return }
    setBusy(true)
    call('revert-file', { rel, sessionId }).then((r: any) => {
      setArmedRel(null)
      refresh()
      setMsg(r && r.failed && r.failed.length ? '回退失败: ' + r.failed.join('；') : '已回退: ' + rel)
    }).catch((e) => setMsg('回退失败: ' + String(e))).finally(() => setBusy(false))
  }

  const total = state ? state.total : 0
  if (total === 0) return null

  const badge = (s: string): string => (({ modified: 'M 修改', created: 'A 新增', deleted: 'D 删除', gone: '? 消失', unreadable: '! 不可读', oversized: '! 过大' }) as Record<string, string>)[s] || s
  const badgeCls = (s: string): string => (({ modified: 'airev-b-modified', created: 'airev-b-created', deleted: 'airev-b-deleted' }) as Record<string, string>)[s] || 'airev-b-x'
  // 点击文件行 = 经共享 store 由 shell.overlay 弹出完整 diff；仅无 full 数据的异常文件保留内联展开提示
  const openFile = (f: FileState): void => {
    if (f.full) {
      setExpanded((p) => { const n = { ...p }; delete n[f.rel]; return n })
      modalOpen(f)
    } else {
      setExpanded((p) => ({ ...p, [f.rel]: !p[f.rel] }))
    }
  }

  const files = state ? state.files : []
  const dbg = state ? state.debug : null
  return createElement('div', { className: 'airev-wrap' },
    createElement('div', { className: 'airev-bar' },
      createElement('span', { className: 'airev-count' }, '🛡 AI 改动: ' + total + ' 个文件'),
      total > 0 && createElement('button', { className: 'airev-btn', onClick: () => setOpen(!open) }, open ? '收起' : '查看'),
      total > 0 && createElement('button', { className: 'airev-btn airev-btn-ok', onClick: doConfirm, disabled: busy, title: '接受全部改动，清空记录' }, '✓ 全部确定'),
      total > 0 && createElement('button', { className: 'airev-btn airev-btn-x' + (armed ? ' airev-btn-armed' : ''), onClick: doRevert, disabled: busy, title: '回退全部改动' }, armed ? '再点一次回退全部?' : '× 全部回退'),
      msg ? createElement('span', { className: 'airev-msg' }, msg) : null
    ),
    dbg ? createElement('div', { className: 'airev-debug' },
      'debug: rev=' + dbg.rev + ' results=' + dbg.results + ' captured=' + dbg.captured + ' skipped=' + dbg.skipped + ' foreign=' + (dbg.foreign || 0) + ' sess=' + (dbg.bound || 0) + ' root=' + dbg.root + ' lfIgnored=' + (dbg.lfIgnored || 0) + ' unchanged=' + (dbg.unchanged || 0) + (dbg.errors ? ' errors=' + dbg.errors + ' last=' + dbg.lastError : '')
    ) : null,
    open && total > 0 ? createElement('div', { className: 'airev-panel' },
      files.map((f) => createElement('div', { key: f.rel, className: 'airev-file' },
        createElement('div', { className: 'airev-filehead', onClick: () => openFile(f), title: f.full ? '点击查看完整 diff（空白处 / Esc 关闭）' : '无法查看完整 diff（点击展开说明）' },
          createElement('span', { className: 'airev-badge ' + badgeCls(f.status) }, badge(f.status)),
          createElement('span', { className: 'airev-rel' }, f.rel),
          createElement('span', { className: 'airev-stat' }, f.added < 0 ? '' :
            createElement(Fragment, null,
              createElement('span', { className: 'airev-stat-add' }, '+' + f.added),
              ' ',
              createElement('span', { className: 'airev-stat-del' }, '-' + f.removed)
            )
          ),
          createElement('span', { className: 'airev-filebtns', onClick: (e: any) => e.stopPropagation() },
            createElement('button', { className: 'airev-btn airev-btn-ok airev-btn-sm', onClick: () => doConfirmFile(f.rel), disabled: busy, title: '接受此文件改动' }, '✓'),
            createElement('button', { className: 'airev-btn airev-btn-x airev-btn-sm' + (armedRel === f.rel ? ' airev-btn-armed' : ''), onClick: () => doRevertFile(f.rel), disabled: busy, title: '回退此文件' }, armedRel === f.rel ? '再点?' : '×')
          )
        ),
        expanded[f.rel] && !f.full ? createElement('div', { className: 'airev-empty' }, f.status === 'oversized' ? '文件超过 1MB 或不可读，未记录基线，无法显示 diff 与回退' : '无法生成行级 diff') : null
      ))
    ) : null
  )
}

export function apply(ctx: ClientContext): void {
  ctx.effect(() => {
    const style = document.createElement('style')
    style.textContent = CSS
    document.head.appendChild(style)
    return () => { style.remove() }
  }, 'ai-review: styles')

  ctx.slots.inject('conversation.input.dock', () =>
    ctx.slots.register({ name: 'conversation.input.dock', id: 'diff-viewer', order: 30, label: 'AI 改动' }, ReviewDock as any),
    'diff-viewer: dock',
  )
  ctx.slots.inject('shell.overlay', () =>
    ctx.slots.register({ name: 'shell.overlay', id: 'diff-viewer-modal', order: 10, label: 'Diff 详情' }, OverlayHost as any),
    'diff-viewer: modal',
  )
  ctx.slots.inject('settings.section', () =>
    ctx.slots.register({ name: 'settings.section', id: 'diff-viewer', order: 50, label: () => 'Diff Viewer' }, SettingsSection as any),
    'diff-viewer: settings section',
  )
}
