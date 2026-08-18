// AI Review V14 (pkg-14) — Host 端源码
// 用法：cordis_define 时把本文件内容原样作为 code.host 传入（纯 JS 函数体，返回 Cordis Plugin）
// v12+：full diff 视图数据（完整行映射 oldLines/newLines，供右侧抽屉）
// v14：buildState 增加 errors/lastError 诊断（resolve 失败不再静默）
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
    const debug = { rev: 0, results: 0, captured: 0, skipped: 0, root: '', errors: 0, lastError: '' }
    let sessionCwd = ''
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

    function captureFromResult(path, before, after) {
      const rel = relOf(path)
      if (!rel || isExcluded(rel)) { debug.skipped++; return }
      const key = keyOf(path)
      // 关键：首次触碰后基线锁定，后续修改只更新 diff（基线 vs 当前），不覆盖基线
      if (record.has(key)) return
      if (before === null || before === undefined) {
        const size = typeof after === 'string' ? after.length : 0
        if (size > MAX_BASELINE_BYTES) { record.set(key, { rel, abs: path, existed: false, baseline: null, oversized: true }); debug.captured++ }
        else { record.set(key, { rel, abs: path, existed: false, baseline: null, oversized: false }); debug.captured++ }
      } else if (before.length > MAX_BASELINE_BYTES) {
        record.set(key, { rel, abs: path, existed: true, baseline: null, oversized: true })
        debug.captured++
      } else {
        record.set(key, { rel, abs: path, existed: true, baseline: before, oversized: false })
        debug.captured++
      }
      bump()
    }

    ctx.on('tools/result', (exec, result) => {
      if (!exec || !result || result.isError) return
      if (exec.name !== 'edit' && exec.name !== 'write') return
      debug.results++
      bump()
      try {
        try {
          const agent = exec.agent
          if (agent && agent.session && agent.session.header && typeof agent.session.header.cwd === 'string') {
            sessionCwd = agent.session.header.cwd
            debug.root = sessionCwd
          }
        } catch (e) {}
        const v = result.value
        if (!v || typeof v !== 'object') return
        const path = v.path
        if (typeof path !== 'string') return
        captureFromResult(path, v.before, v.after)
      } catch (e) { console.error('[ai-review] capture failed', e) }
    })

    // 行级 LCS：输出 [add|del|ctx] 序列（完整文件映射，供右侧视图）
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

    async function buildState() {
      const files = []
      const errors = []
      for (const entry of record.values()) {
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
          const newLines = lines.map((t, idx) => ({ n: idx + 1, text: t, type: 'add' }))
          files.push({ rel: entry.rel, status: 'created', added: lines.length, removed: 0, diff, full: lines.length <= MAX_FULL_LINES ? { oldLines: [], newLines } : null })
          continue
        }
        if (entry.existed && !curExists) {
          const lines = (entry.baseline || '').split('\n').slice(0, -1)
          const diff = lines.map((t, idx) => ({ t: '-', n: idx + 1, text: t }))
          const oldLines = lines.map((t, idx) => ({ n: idx + 1, text: t, type: 'del' }))
          files.push({ rel: entry.rel, status: 'deleted', added: 0, removed: lines.length, diff, full: lines.length <= MAX_FULL_LINES ? { oldLines, newLines: [] } : null })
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
          const oldLines = []
          const newLines = []
          for (const op of ops) {
            if (op.t === 'add') { added++; diff.push({ t: '+', n: op.newN, text: op.text }); newLines.push({ n: op.newN, text: op.text, type: 'add' }) }
            else if (op.t === 'del') { removed++; diff.push({ t: '-', n: op.oldN, text: op.text }); oldLines.push({ n: op.oldN, text: op.text, type: 'del' }) }
            else { oldLines.push({ n: op.oldN, text: op.text, type: 'ctx' }); newLines.push({ n: op.newN, text: op.text, type: 'ctx' }) }
          }
          files.push({ rel: entry.rel, status: 'modified', added, removed, diff, full: { oldLines, newLines } })
        }
      }
      files.sort((x, y) => x.rel.localeCompare(y.rel))
      debug.errors = errors.length
      debug.lastError = errors[0] || ''
      return { files, total: files.length, debug: { ...debug } }
    }

    function writePolicy() {
      if (!sessionCwd) return undefined
      return { mode: 'workspace-write', workspaceRoot: sessionCwd }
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
      await fs.writeText(target, entry.baseline, undefined, undefined, writePolicy())
      return null
    }
    async function doRevert() {
      const failed = []
      const entries = Array.from(record.values())
      for (const entry of entries) {
        try {
          const err = await revertOne(entry)
          if (err) failed.push(entry.rel + ' (' + err + ')')
        } catch (e) { failed.push(entry.rel + ' (' + String(e) + ')') }
      }
      record.clear()
      bump()
      return { ok: failed.length === 0, failed }
    }

    ctx.effect(() => harness.handle('review/state', async () => buildState()))
    ctx.effect(() => harness.handle('review/poll', async () => ({ rev: debug.rev, total: record.size })))
    ctx.effect(() => harness.handle('review/confirm', async () => { record.clear(); bump(); return { ok: true } }))
    ctx.effect(() => harness.handle('review/revert', async () => doRevert()))
    ctx.effect(() => harness.handle('review/confirm-file', async (args) => {
      const rel = args && args.rel
      if (typeof rel !== 'string') return { ok: false, error: 'no rel' }
      for (const [key, entry] of record) {
        if (entry.rel === rel) { record.delete(key); bump(); return { ok: true } }
      }
      return { ok: false, error: 'not found: ' + rel }
    }))
    ctx.effect(() => harness.handle('review/revert-file', async (args) => {
      const rel = args && args.rel
      if (typeof rel !== 'string') return { ok: false, error: 'no rel' }
      let hit = null
      for (const [key, entry] of record) {
        if (entry.rel === rel) { hit = { key, entry }; break }
      }
      if (!hit) return { ok: false, error: 'not found: ' + rel }
      let err = null
      try { err = await revertOne(hit.entry) } catch (e) { err = String(e) }
      record.delete(hit.key)
      bump()
      return { ok: !err, failed: err ? [err] : [] }
    }))

    console.log('[ai-review] host ready (post-process v14, hide + diag)')
  },
}
