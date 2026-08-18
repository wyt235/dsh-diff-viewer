// AI Review V21 — Host 端源码
// 用法：cordis_define 时把本文件内容原样作为 code.host 传入（纯 JS 函数体，返回 Cordis Plugin）
// v21：多会话各自隔离——记录按"改动所属会话"归属（entry.sid + entry.cwd），review/state、confirm、revert 等
//       RPC 一律带 sessionId 过滤；绑定自愈：review/state 自动登记调用方会话（废弃 review/bind 与
//       "首绑定生效"）——修复 v17~v20 的多窗口抢绑竞态：Host 更新后绑定清空，两个浏览器窗口的 dock 抢绑，
//       被抢窗口的 dock foreign 隐藏、面板整片不出现
// v16/v17：会话隔离演进史（单绑定 → 首绑定生效），已被 v21 多会话模型取代
// v15：full 为统一 diff 行序列 unified[{oldN,newN,text,type}]（红删绿增同屏）
// v14：buildState 带 errors/lastError 诊断
return {
  inject: ['fs'],
  apply(ctx) {
    const fs = ctx.fs
    const subprocess = ctx.get('subprocess')
    const MAX_BASELINE_BYTES = 1 * 1024 * 1024
    const MAX_DIFF_CELLS = 2000000
    const MAX_FULL_LINES = 5000
    const EXCLUDE_DIRS = ['.git', 'node_modules', 'Binaries', 'Saved', '.ai-review', 'build', 'dist', 'out', '.vs', '.idea']
    const BINARY_EXT = ['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.ico', '.webp', '.zip', '.rar', '.7z', '.gz', '.tgz', '.exe', '.dll', '.lib', '.pdb', '.obj', '.o', '.a', '.bin', '.pak', '.uasset', '.umap', '.wav', '.mp3', '.mp4', '.avi', '.fbx', '.dds', '.tga', '.psd', '.ttf', '.otf', '.woff', '.woff2', '.pdf', '.wasm']

    const record = new Map()
    const debug = { rev: 0, results: 0, captured: 0, skipped: 0, foreign: 0, root: '', errors: 0, lastError: '' }
    // v21：已登记会话集合——任何会话的 dock 拉取状态即自动登记，无竞态
    const boundSessions = new Set()
    const bump = () => { debug.rev++ }

    const normPath = (p) => String(p).replace(/\\/g, '/')
    const keyOf = (abs) => normPath(abs).toLowerCase()
    function relOf(abs) {
      const p = normPath(abs)
      if (/^[A-Za-z]:/.test(p)) return p.replace(/^[A-Za-z]:/, '').replace(/^\/+/, '')
      return p.replace(/^\/+/, '') || null
    }
    function isExcluded(rel) {
      if (!rel || rel === '.') return true
      const parts = rel.split('/')
      if (parts.some((p) => EXCLUDE_DIRS.includes(p))) return true
      const m = rel.match(/\.[^/.]+$/)
      return !!m && BINARY_EXT.includes(m[0].toLowerCase())
    }

    function captureFromResult(path, before, after, sid, cwd) {
      const rel = relOf(path)
      if (!rel || isExcluded(rel)) { debug.skipped++; return }
      const key = keyOf(path)
      // 关键：首次触碰后基线锁定，后续修改只更新 diff（基线 vs 当前），不覆盖基线
      if (record.has(key)) return
      if (cwd) debug.root = cwd
      const base = { rel, abs: path, sid, cwd }
      if (before === null || before === undefined) {
        const size = typeof after === 'string' ? after.length : 0
        if (size > MAX_BASELINE_BYTES) { record.set(key, { ...base, existed: false, baseline: null, oversized: true }); debug.captured++ }
        else { record.set(key, { ...base, existed: false, baseline: null, oversized: false }); debug.captured++ }
      } else if (before.length > MAX_BASELINE_BYTES) {
        record.set(key, { ...base, existed: true, baseline: null, oversized: true })
        debug.captured++
      } else {
        record.set(key, { ...base, existed: true, baseline: before, oversized: false })
        debug.captured++
      }
      bump()
    }

    ctx.on('tools/result', (exec, result) => {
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
      } catch (e) { debug.foreign++; return }
      debug.results++
      bump()
      try {
        const v = result.value
        if (!v || typeof v !== 'object') return
        const path = v.path
        if (typeof path !== 'string') return
        captureFromResult(path, v.before, v.after, owner, cwd)
      } catch (e) { console.error('[ai-review] capture failed', e) }
    })

    // 行级 LCS：输出 [add|del|ctx] 序列（保序，供统一 diff 视图）
    function diffFull(a, b) {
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
      const ops = []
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

    // v21：只返回指定会话的记录
    async function buildState(sessionId) {
      const files = []
      const errors = []
      for (const entry of record.values()) {
        if (entry.sid !== sessionId) continue
        let target
        try { target = await fs.resolve(entry.abs) } catch (e) { errors.push(entry.rel + ':resolve:' + String(e)); continue }
        let info
        try { info = await fs.stat(target) } catch (e) { info = undefined }
        const curExists = !!info && info.type === 'file'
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
          try { cur = await fs.readText(target) } catch (e) {
            files.push({ rel: entry.rel, status: 'unreadable', added: 0, removed: 0, diff: null, full: null })
            continue
          }
          const lines = cur.split('\n').slice(0, -1)
          const diff = lines.map((t, idx) => ({ t: '+', n: idx + 1, text: t }))
          const unified = lines.map((t, idx) => ({ oldN: null, newN: idx + 1, text: t, type: 'add' }))
          files.push({ rel: entry.rel, status: 'created', added: lines.length, removed: 0, diff, full: lines.length <= MAX_FULL_LINES ? { unified } : null })
          continue
        }
        if (entry.existed && !curExists) {
          const lines = (entry.baseline || '').split('\n').slice(0, -1)
          const diff = lines.map((t, idx) => ({ t: '-', n: idx + 1, text: t }))
          const unified = lines.map((t, idx) => ({ oldN: idx + 1, newN: null, text: t, type: 'del' }))
          files.push({ rel: entry.rel, status: 'deleted', added: 0, removed: lines.length, diff, full: lines.length <= MAX_FULL_LINES ? { unified } : null })
          continue
        }
        let cur = ''
        try { cur = await fs.readText(target) } catch (e) {
          files.push({ rel: entry.rel, status: 'unreadable', added: 0, removed: 0, diff: null, full: null })
          continue
        }
        const a = (entry.baseline || '').split('\n').slice(0, -1)
        const b = cur.split('\n').slice(0, -1)
        const ops = diffFull(a, b)
        if (ops === null || a.length + b.length > MAX_FULL_LINES) {
          files.push({ rel: entry.rel, status: 'modified', added: -1, removed: -1, diff: null, full: null })
        } else {
          let added = 0
          let removed = 0
          const diff = []
          const unified = []
          for (const op of ops) {
            if (op.t === 'add') { added++; diff.push({ t: '+', n: op.newN, text: op.text }); unified.push({ oldN: null, newN: op.newN, text: op.text, type: 'add' }) }
            else if (op.t === 'del') { removed++; diff.push({ t: '-', n: op.oldN, text: op.text }); unified.push({ oldN: op.oldN, newN: null, text: op.text, type: 'del' }) }
            else { unified.push({ oldN: op.oldN, newN: op.newN, text: op.text, type: 'ctx' }) }
          }
          files.push({ rel: entry.rel, status: 'modified', added, removed, diff, full: { unified } })
        }
      }
      files.sort((x, y) => x.rel.localeCompare(y.rel))
      debug.errors = errors.length
      debug.lastError = errors[0] || ''
      return { files, total: files.length, debug: { ...debug, bound: boundSessions.size } }
    }

    // v21：回退写盘策略按记录自身的 cwd（各会话工作区不同）
    function writePolicy(cwd) {
      if (!cwd) return undefined
      return { mode: 'workspace-write', workspaceRoot: cwd }
    }
    async function deleteFile(abs) {
      if (!subprocess) return '无删除能力(subprocess 不可用)'
      try {
        const exe = await subprocess.resolveExecutable('cmd.exe')
        const handle = subprocess.spawn({ argv: [exe, '/c', 'del', '/f', '/q', abs], cwd: normPath(abs).replace(/\/[^/]+$/, '') || '.', stdio: { stdin: 'ignore', stdout: 'inherit', stderr: 'inherit' }, graceMs: 10000 })
        const outcome = await handle.done
        if (outcome.exitCode !== 0) return '删除失败 exit=' + outcome.exitCode
        return null
      } catch (e) { return '删除失败: ' + String(e) }
    }
    async function revertOne(entry) {
      if (entry.oversized) return '文件过大，未记录基线，无法回退'
      if (!entry.existed) {
        return await deleteFile(entry.abs)
      }
      if (entry.baseline === null) return '无基线内容'
      const target = await fs.resolve(entry.abs)
      await fs.writeText(target, entry.baseline, undefined, undefined, writePolicy(entry.cwd))
      return null
    }
    async function doRevert(sessionId) {
      const failed = []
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

    // v21：自愈登记——任何 RPC 调用方带上自己的 sessionId 即完成登记
    const touchBind = (sid) => { if (sid && !boundSessions.has(sid)) { boundSessions.add(sid); bump() } }
    const sidOf = (args) => (args && typeof args.sessionId === 'string' ? args.sessionId : '')

    ctx.effect(() => harness.handle('review/state', async (args) => {
      const sid = sidOf(args)
      touchBind(sid)
      return buildState(sid)
    }))
    ctx.effect(() => harness.handle('review/poll', async (args) => {
      const sid = sidOf(args)
      touchBind(sid)
      let total = 0
      for (const e of record.values()) if (e.sid === sid) total++
      return { rev: debug.rev, total }
    }))
    ctx.effect(() => harness.handle('review/confirm', async (args) => {
      const sid = sidOf(args)
      if (!sid) return { ok: false, error: 'no sessionId' }
      touchBind(sid)
      for (const [key, entry] of record) if (entry.sid === sid) record.delete(key)
      bump()
      return { ok: true }
    }))
    ctx.effect(() => harness.handle('review/revert', async (args) => {
      const sid = sidOf(args)
      if (!sid) return { ok: false, error: 'no sessionId' }
      touchBind(sid)
      return doRevert(sid)
    }))
    ctx.effect(() => harness.handle('review/confirm-file', async (args) => {
      const rel = args && args.rel
      const sid = sidOf(args)
      if (typeof rel !== 'string') return { ok: false, error: 'no rel' }
      touchBind(sid)
      for (const [key, entry] of record) {
        if (entry.rel === rel && entry.sid === sid) { record.delete(key); bump(); return { ok: true } }
      }
      return { ok: false, error: 'not found: ' + rel }
    }))
    ctx.effect(() => harness.handle('review/revert-file', async (args) => {
      const rel = args && args.rel
      const sid = sidOf(args)
      if (typeof rel !== 'string') return { ok: false, error: 'no rel' }
      touchBind(sid)
      let hit = null
      for (const [key, entry] of record) {
        if (entry.rel === rel && entry.sid === sid) { hit = { key, entry }; break }
      }
      if (!hit) return { ok: false, error: 'not found: ' + rel }
      let err = null
      try { err = await revertOne(hit.entry) } catch (e) { err = String(e) }
      record.delete(hit.key)
      bump()
      return { ok: !err, failed: err ? [err] : [] }
    }))

    console.log('[ai-review] host ready (v21, per-session records + self-healing bind)')
  },
}
