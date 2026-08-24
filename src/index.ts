/**
 * @dsh-external/diff-viewer — Host 端。
 *
 * 按会话隔离跟踪各会话 AI 的 edit/write 文件改动（tools/result 后处理，零拦截零阻塞），
 * 提供文件级聚合 diff 状态与确认/回退能力，通过 /diff-viewer/api JSON 路由暴露给 Client。
 *
 * V21 模型（从动态插件演进而来）：
 *  - 每条记录带改动所属会话（sid，子 agent 归父会话）与工作区（cwd）；
 *  - 会话登记自愈：任何 state 调用带上 sessionId 即自动登记，无"首绑定生效"竞态；
 *  - 各会话面板只看到自己会话的记录，互不串扰；
 *  - 回退写盘按记录自身的 cwd（各会话工作区不同），插件以宿主身份直接读写 node fs（无沙箱限制）。
 */
import type { Context } from 'cordis'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { readFile, stat, unlink, writeFile } from 'node:fs/promises'
import z from 'schemastery'

export const name = '@dsh-external/diff-viewer'
export const inject = ['webServer']

export interface Config {}
export const Config = z.object({})

const MAX_BASELINE_BYTES = 1 * 1024 * 1024
const MAX_DIFF_CELLS = 2000000
const MAX_FULL_LINES = 5000
const EXCLUDE_DIRS = ['.git', 'node_modules', 'Binaries', 'Saved', '.ai-review', 'build', 'dist', 'out', '.vs', '.idea']
const BINARY_EXT = ['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.ico', '.webp', '.zip', '.rar', '.7z', '.gz', '.tgz', '.exe', '.dll', '.lib', '.pdb', '.obj', '.o', '.a', '.bin', '.pak', '.uasset', '.umap', '.wav', '.mp3', '.mp4', '.avi', '.fbx', '.dds', '.tga', '.psd', '.ttf', '.otf', '.woff', '.woff2', '.pdf', '.wasm']

interface Rec {
  rel: string
  abs: string
  sid: string
  cwd: string
  existed: boolean
  baseline: string | null
  oversized: boolean
}

const record = new Map<string, Rec>()
const debug = { rev: 0, results: 0, captured: 0, skipped: 0, foreign: 0, root: '', errors: 0, lastError: '', lfIgnored: 0, unchanged: 0 }
const boundSessions = new Set<string>()
const bump = (): void => { debug.rev++ }

// ── 设置：忽略换行符变化（CRLF vs LF）──
// 运行时真值为 optIgnoreLF（buildState 直接读取）；Settings 服务（若有）负责持久化，
// watch 外部改动同步回内存。无 Settings 服务时退化为纯内存开关。
interface SettingsScopeLike {
  get(): { ignoreLineEndings?: boolean }
  watch(cb: (next: { ignoreLineEndings?: boolean }) => void): () => void
  update(patch: Record<string, unknown>): Promise<void>
}
let optIgnoreLF = false
let settingsScope: SettingsScopeLike | null = null

const normPath = (p: string): string => String(p).replace(/\\/g, '/')
const keyOf = (abs: string): string => normPath(abs).toLowerCase()
function relOf(abs: string): string | null {
  const p = normPath(abs)
  if (/^[A-Za-z]:/.test(p)) return p.replace(/^[A-Za-z]:/, '').replace(/^\/+/, '')
  return p.replace(/^\/+/, '') || null
}
function isExcluded(rel: string): boolean {
  if (!rel || rel === '.') return true
  const parts = rel.split('/')
  if (parts.some((p) => EXCLUDE_DIRS.includes(p))) return true
  const m = rel.match(/\.[^/.]+$/)
  return !!m && BINARY_EXT.includes(m[0].toLowerCase())
}

function capture(path: string, before: string | null | undefined, after: string | null | undefined, sid: string, cwd: string): void {
  const rel = relOf(path)
  if (!rel || isExcluded(rel)) { debug.skipped++; return }
  const key = keyOf(path)
  // 首次触碰后基线锁定：后续修改只更新 diff（基线 vs 当前），不覆盖基线
  if (record.has(key)) return
  if (cwd) debug.root = cwd
  const base = { rel, abs: path, sid, cwd }
  if (before === null || before === undefined) {
    const size = typeof after === 'string' ? after.length : 0
    record.set(key, { ...base, existed: false, baseline: null, oversized: size > MAX_BASELINE_BYTES })
  } else if (before.length > MAX_BASELINE_BYTES) {
    record.set(key, { ...base, existed: true, baseline: null, oversized: true })
  } else {
    record.set(key, { ...base, existed: true, baseline: before, oversized: false })
  }
  debug.captured++
  bump()
}

/** 行级 LCS：输出 [add|del|ctx] 序列（保序，供统一 diff 视图） */
function diffFull(a: string[], b: string[]): Array<{ t: 'ctx' | 'del' | 'add'; oldN: number | null; newN: number | null; text: string }> | null {
  const n = a.length
  const m = b.length
  if (n * m > MAX_DIFF_CELLS) return null
  const cols = m + 1
  const dp = new Int32Array((n + 1) * cols)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * cols + j] = a[i] === b[j] ? dp[(i + 1) * cols + j + 1] + 1 : Math.max(dp[(i + 1) * cols + j], dp[i * cols + j + 1])
    }
  }
  const ops: Array<{ t: 'ctx' | 'del' | 'add'; oldN: number | null; newN: number | null; text: string }> = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) { ops.push({ t: 'ctx', oldN: i + 1, newN: j + 1, text: a[i] }); i++; j++ }
    else if (dp[(i + 1) * cols + j] >= dp[i * cols + j + 1]) { ops.push({ t: 'del', oldN: i + 1, newN: null, text: a[i] }); i++ }
    else { ops.push({ t: 'add', oldN: null, newN: j + 1, text: b[j] }); j++ }
  }
  while (i < n) { ops.push({ t: 'del', oldN: i + 1, newN: null, text: a[i] }); i++ }
  while (j < m) { ops.push({ t: 'add', oldN: null, newN: j + 1, text: b[j] }); j++ }
  return ops
}

/** 只返回指定会话的记录（v21 多会话隔离） */
async function buildState(sessionId: string): Promise<unknown> {
  const files: unknown[] = []
  const errors: string[] = []
  for (const entry of record.values()) {
    if (entry.sid !== sessionId) continue
    let curExists = false
    try { curExists = (await stat(entry.abs)).isFile() } catch { curExists = false }
    if (entry.oversized) {
      files.push({ rel: entry.rel, status: curExists ? 'oversized' : 'deleted', added: 0, removed: 0, diff: null, full: null })
      continue
    }
    if (!entry.existed && !curExists) {
      files.push({ rel: entry.rel, status: 'gone', added: 0, removed: 0, diff: null, full: null })
      continue
    }
    if (!entry.existed && curExists) {
      let cur = ''
      try { cur = await readFile(entry.abs, 'utf8') } catch (e) {
        errors.push(entry.rel + ':read:' + String(e))
        files.push({ rel: entry.rel, status: 'unreadable', added: 0, removed: 0, diff: null, full: null })
        continue
      }
      const lines = cur.split('\n').slice(0, -1)
      const unified = lines.map((t, idx) => ({ oldN: null, newN: idx + 1, text: t, type: 'add' }))
      files.push({ rel: entry.rel, status: 'created', added: lines.length, removed: 0, diff: null, full: lines.length <= MAX_FULL_LINES ? { unified } : null })
      continue
    }
    if (entry.existed && !curExists) {
      const lines = (entry.baseline || '').split('\n').slice(0, -1)
      const unified = lines.map((t, idx) => ({ oldN: idx + 1, newN: null, text: t, type: 'del' }))
      files.push({ rel: entry.rel, status: 'deleted', added: 0, removed: lines.length, diff: null, full: lines.length <= MAX_FULL_LINES ? { unified } : null })
      continue
    }
    let cur = ''
    try { cur = await readFile(entry.abs, 'utf8') } catch (e) {
      errors.push(entry.rel + ':read:' + String(e))
      files.push({ rel: entry.rel, status: 'unreadable', added: 0, removed: 0, diff: null, full: null })
      continue
    }
    const a = (entry.baseline || '').split('\n').slice(0, -1)
    const b = cur.split('\n').slice(0, -1)
    // 设置项「忽略换行符变化」：比较前把 \r 全部剥掉（CRLF/LF 视为相同），
    // 仅换行符差异的文件直接跳过（不算改动），内容差异则只显示非换行符部分
    if (optIgnoreLF) {
      for (let i = 0; i < a.length; i++) a[i] = a[i].replace(/\r/g, '')
      for (let i = 0; i < b.length; i++) b[i] = b[i].replace(/\r/g, '')
    }
    const ops = diffFull(a, b)
    if (ops === null || a.length + b.length > MAX_FULL_LINES) {
      files.push({ rel: entry.rel, status: 'modified', added: -1, removed: -1, diff: null, full: null })
    } else {
      let added = 0
      let removed = 0
      const unified: Array<{ oldN: number | null; newN: number | null; text: string; type: 'add' | 'del' | 'ctx' }> = []
      for (const op of ops) {
        if (op.t === 'add') { added++; unified.push({ oldN: null, newN: op.newN, text: op.text, type: 'add' }) }
        else if (op.t === 'del') { removed++; unified.push({ oldN: op.oldN, newN: null, text: op.text, type: 'del' }) }
        else { unified.push({ oldN: op.oldN, newN: op.newN, text: op.text, type: 'ctx' }) }
      }
      // 零增删 = 内容与基线完全相同（测试回环 / 被外部工具还原）——不是改动，整文件跳过，不出现在面板
      if (added === 0 && removed === 0) {
        if (optIgnoreLF) debug.lfIgnored++
        else debug.unchanged++
        continue
      }
      files.push({ rel: entry.rel, status: 'modified', added, removed, diff: null, full: { unified } })
    }
  }
  files.sort((x: any, y: any) => x.rel.localeCompare(y.rel))
  debug.errors = errors.length
  debug.lastError = errors[0] || ''
  return { files, total: files.length, debug: { ...debug, bound: boundSessions.size }, settings: { ignoreLineEndings: optIgnoreLF } }
}

async function revertOne(entry: Rec): Promise<string | null> {
  if (entry.oversized) return '文件过大，未记录基线，无法回退'
  if (!entry.existed) {
    try { await unlink(entry.abs) } catch (e: any) {
      if (e && e.code === 'ENOENT') return null // 已不存在 = 已删除成功
      return '删除失败: ' + String(e)
    }
    return null
  }
  if (entry.baseline === null) return '无基线内容'
  try { await writeFile(entry.abs, entry.baseline, 'utf8') } catch (e) { return '写回失败: ' + String(e) }
  return null
}

async function doRevert(sessionId: string): Promise<unknown> {
  const failed: string[] = []
  const entries = Array.from(record.values()).filter((e) => e.sid === sessionId)
  for (const entry of entries) {
    try {
      const err = await revertOne(entry)
      if (err) failed.push(entry.rel + ' (' + err + ')')
    } catch (e) { failed.push(entry.rel + ' (' + String(e) + ')') }
  }
  for (const entry of entries) record.delete(keyOf(entry.abs))
  bump()
  return { ok: failed.length === 0, failed }
}

interface ApiRoute {
  kind: 'prefix' | 'exact'
  path: string
  handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
}
type AppContext = Context & {
  webServer: { register(route: ApiRoute): () => void }
}

export function apply(ctx: AppContext): void {
  // ── 插件独立配置：Settings 服务（若有）──
  // 命名空间 diff-viewer（^[a-z][a-z0-9-]*$），schema 默认 ignoreLineEndings=false；
  // 持久化由 dsh-settings-file 提供；watch 同步外部改动（多标签页 / 设置面板）回内存。
  const settingsSvc = ctx.get('settings') as undefined | {
    register(ns: string, schema: unknown, options?: unknown): SettingsScopeLike
  }
  if (settingsSvc) {
    try {
      const scope = settingsSvc.register('diff-viewer', z.object({
        ignoreLineEndings: z.boolean().default(false),
      }))
      settingsScope = scope
      optIgnoreLF = !!scope.get().ignoreLineEndings
      scope.watch((next) => { optIgnoreLF = !!next.ignoreLineEndings })
      console.log('[diff-viewer] settings namespace registered (ignoreLineEndings=' + String(optIgnoreLF) + ')')
    } catch (e) {
      console.warn('[diff-viewer] settings register failed, fallback to in-memory toggle', e)
      settingsScope = null
    }
  } else {
    console.log('[diff-viewer] no settings service, in-memory toggle only')
  }

  ctx.on('tools/result' as any, (exec: any, result: any) => {
    if (!exec || !result || result.isError) return
    if (exec.name !== 'edit' && exec.name !== 'write') return
    // v21：按会话归属——只记录已登记会话（及其直接子 agent 会话）的改动，其它一律忽略计入 debug.foreign
    let owner = ''
    let cwd = ''
    try {
      const h = exec.agent && exec.agent.session && exec.agent.session.header
      const sid = h && typeof h.id === 'string' ? h.id : ''
      const parent = h && typeof h.parentSession === 'string' ? h.parentSession : ''
      cwd = h && typeof h.cwd === 'string' ? h.cwd : ''
      if (sid && boundSessions.has(sid)) owner = sid
      else if (parent && boundSessions.has(parent)) owner = parent
      if (!owner) { debug.foreign++; return }
    } catch { debug.foreign++; return }
    debug.results++
    bump()
    try {
      const v = result.value
      if (!v || typeof v !== 'object') return
      const path = v.path
      if (typeof path !== 'string') return
      capture(path, v.before, v.after, owner, cwd)
    } catch (e) { console.error('[diff-viewer] capture failed', e) }
  })

  const touchBind = (sid: string): void => {
    if (sid && !boundSessions.has(sid)) { boundSessions.add(sid); bump() }
  }

  async function dispatch(method: string, payload: any): Promise<unknown> {
    const sid = payload && typeof payload.sessionId === 'string' ? payload.sessionId : ''
    switch (method) {
      case 'state':
        touchBind(sid)
        return buildState(sid)
      case 'poll': {
        touchBind(sid)
        let total = 0
        for (const e of record.values()) if (e.sid === sid) total++
        return { rev: debug.rev, total }
      }
      case 'confirm': {
        if (!sid) return { ok: false, error: 'no sessionId' }
        touchBind(sid)
        for (const [key, entry] of record) if (entry.sid === sid) record.delete(key)
        bump()
        return { ok: true }
      }
      case 'revert': {
        if (!sid) return { ok: false, error: 'no sessionId' }
        touchBind(sid)
        return doRevert(sid)
      }
      case 'confirm-file': {
        const rel = payload && payload.rel
        if (typeof rel !== 'string') return { ok: false, error: 'no rel' }
        touchBind(sid)
        for (const [key, entry] of record) {
          if (entry.rel === rel && entry.sid === sid) { record.delete(key); bump(); return { ok: true } }
        }
        return { ok: false, error: 'not found: ' + rel }
      }
      case 'revert-file': {
        const rel = payload && payload.rel
        if (typeof rel !== 'string') return { ok: false, error: 'no rel' }
        touchBind(sid)
        let hit: { key: string; entry: Rec } | null = null
        for (const [key, entry] of record) {
          if (entry.rel === rel && entry.sid === sid) { hit = { key, entry }; break }
        }
        if (!hit) return { ok: false, error: 'not found: ' + rel }
        let err: string | null = null
        try { err = await revertOne(hit.entry) } catch (e) { err = String(e) }
        record.delete(hit.key)
        bump()
        return { ok: !err, failed: err ? [err] : [] }
      }
      case 'settings.get':
        return { ok: true, ignoreLineEndings: optIgnoreLF, persisted: settingsScope !== null }
      case 'settings.set': {
        const v = payload && typeof payload.ignoreLineEndings === 'boolean' ? payload.ignoreLineEndings : false
        optIgnoreLF = v
        if (settingsScope) {
          try { await settingsScope.update({ ignoreLineEndings: v }) } catch (e) { console.warn('[diff-viewer] settings persist failed', e) }
        }
        bump()
        return { ok: true, ignoreLineEndings: optIgnoreLF }
      }
      default:
        return { ok: false, error: 'unknown method: ' + method }
    }
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: '/diff-viewer/api',
    handler: async (req, res) => {
      if (req.method !== 'POST') { res.writeHead(405); res.end(); return }
      let body = ''
      for await (const chunk of req) body += String(chunk)
      let parsed: any
      try { parsed = JSON.parse(body) } catch {
        res.writeHead(400, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: false, error: { message: 'bad json' } }))
        return
      }
      try {
        const value = await dispatch(String(parsed?.method ?? ''), parsed?.payload ?? {})
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: true, value }))
      } catch (e) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: false, error: { code: 'ERR', message: String(e) } }))
      }
    },
  }), 'diff-viewer: api route')

  console.log('[diff-viewer] host ready (v21 bundle: per-session records + self-healing bind)')
}
