/* Online prototype persistence with local-first fallback.
 * Collections remain JSON snapshots so the current synchronous Mock API stays usable.
 * Server-side row versions prevent concurrent snapshots from silently overwriting.
 */
const TABLE = '/rest/v1/crm_records'
const SAVE_RPC = '/rest/v1/rpc/crm_save_record'
const COLLECTIONS = ['leads','followLogs','assignLogs','statusLogs','opportunities','activities','dicts','clients','fieldLogs','importRecords','messages','mesCustomers','customerOwnerMap','quotes','QUOTE_MODELS','QUOTE_AGE_BANDS','QUOTE_SERVICE_LEVELS','QUOTE_RATE_MATRIX','QUOTE_PRICE_LIST','QUOTE_REPAIR_CODES','QUOTE_SERVICE_CONTENT','QUOTE_INSPECTION_STANDARD','QUOTE_POLICY','QUOTE_OPERATION_LOGS','QUOTE_COMPANIES','STAFF']
const RETRY_MS = 8000
const REQUEST_TIMEOUT_MS = 2200
const DIRTY_KEY = 'crm-remote-pending:v1'
const VERSION_KEY = 'crm-remote-versions:v1'
let online = false
let initialized = false
let retryTimer = null
let pollTimer = null
let busy = false
const dirty = new Set()
const versions = new Map()
let activeCollections = null
let conflict = false

function rememberDirty() {
  if (typeof window === 'undefined' || !window.localStorage) return
  try { window.localStorage.setItem(DIRTY_KEY, JSON.stringify([...dirty])) } catch (_) { /* local demo remains usable */ }
}
function restoreDirty() {
  if (typeof window === 'undefined' || !window.localStorage) return
  try {
    const saved = JSON.parse(window.localStorage.getItem(DIRTY_KEY) || '[]')
    if (Array.isArray(saved)) saved.filter((name) => COLLECTIONS.includes(name)).forEach((name) => dirty.add(name))
  } catch (_) { /* ignore a damaged sync marker */ }
}
function restoreVersions() {
  if (typeof window === 'undefined' || !window.localStorage) return
  try {
    const saved = JSON.parse(window.localStorage.getItem(VERSION_KEY) || '{}')
    Object.entries(saved).forEach(([name, version]) => {
      if (COLLECTIONS.includes(name) && Number.isInteger(Number(version)) && Number(version) >= 0) versions.set(name, Number(version))
    })
  } catch (_) { /* a damaged cache is treated as a conflict */ }
}
function rememberVersions() {
  if (typeof window === 'undefined' || !window.localStorage) return
  try { window.localStorage.setItem(VERSION_KEY, JSON.stringify(Object.fromEntries(versions))) } catch (_) { /* local demo remains usable */ }
}

function config() {
  const env = import.meta.env || {}
  const url = env.VITE_SUPABASE_URL
  const key = env.VITE_SUPABASE_ANON_KEY
  return url && key ? { url: url.replace(/\/$/, ''), key } : null
}
function headers(key, extra = {}) {
  return { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', ...extra }
}
function status(value) {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent !== 'undefined') {
    window.__crmSyncStatus = value
    window.dispatchEvent(new CustomEvent('crm-sync-status', { detail: value }))
  }
}
async function request(url, options = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try { return await fetch(url, { ...options, signal: controller.signal }) }
  finally { clearTimeout(timer) }
}
function applyRows(collections, rows, { onlyClean = false } = {}) {
  rows.forEach((row) => {
    const name = COLLECTIONS.find((collection) => collection.toLowerCase() === String(row.collection_key).toLowerCase())
    if (!COLLECTIONS.includes(name) || row.record_key !== 'snapshot' || !collections[name]) return
    if (onlyClean && dirty.has(name)) return
    const target = collections[name], saved = row.payload
    if (Array.isArray(target) && Array.isArray(saved)) target.splice(0, target.length, ...saved)
    else if (target && saved && typeof target === 'object' && typeof saved === 'object') {
      Object.keys(target).forEach((k) => delete target[k]); Object.assign(target, saved)
    }
  })
}
async function readRows(cfg) {
  const res = await request(`${cfg.url}${TABLE}?select=collection_key,record_key,payload,row_version&order=collection_key`, { headers: headers(cfg.key) })
  if (!res.ok) throw new Error(`Supabase read failed (${res.status})`)
  return res.json()
}
async function writeRows(cfg, collections, names) {
  for (const name of names) {
    if (collections[name] === undefined) continue
    const expectedVersion = versions.has(name) ? versions.get(name) : 0
    const res = await request(`${cfg.url}${SAVE_RPC}`, {
      method: 'POST', headers: headers(cfg.key),
      body: JSON.stringify({
        p_collection_key: name.toLowerCase(), p_record_key: 'snapshot',
        p_payload: collections[name], p_expected_version: expectedVersion,
      }),
    })
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 600)
      throw new Error(`Supabase write failed (${res.status})${detail ? `: ${detail}` : ''}`)
    }
    const result = await res.json()
    if (!result || result.ok !== true) {
      const error = new Error(`Cloud snapshot changed (collection: ${name})`)
      error.code = 'CRM_SYNC_CONFLICT'
      error.collection = name
      throw error
    }
    versions.set(name, Number(result.row_version))
  }
  rememberVersions()
}
function markOffline(error) {
  online = false
  status('offline')
  if (error) console.warn('[crm/remote] using local demo data; cloud sync will retry:', error.message)
}
function markConflict(error) {
  conflict = true
  online = true
  status('conflict')
  console.warn('[crm/remote] shared data changed elsewhere; automatic overwrite paused:', error.message)
}
function captureVersions(rows, { preserveDirty = true } = {}) {
  rows.forEach((row) => {
    const name = COLLECTIONS.find((collection) => collection.toLowerCase() === String(row.collection_key).toLowerCase())
    if (!name || row.record_key !== 'snapshot') return
    const serverVersion = Number(row.row_version) || 1
    if (preserveDirty && dirty.has(name)) {
      if (!versions.has(name) || versions.get(name) !== serverVersion) {
        const error = new Error(`Cloud version differs for ${name}`)
        error.code = 'CRM_SYNC_CONFLICT'
        error.collection = name
        throw error
      }
      return
    }
    versions.set(name, serverVersion)
  })
  rememberVersions()
}

export async function initializeRemote(collections) {
  activeCollections = collections
  restoreDirty()
  restoreVersions()
  const cfg = config()
  if (!cfg) { initialized = true; status('local'); return { enabled: false } }
  status('connecting')
  try {
    const rows = await readRows(cfg)
    captureVersions(rows)
    if (rows.length) {
      applyRows(collections, rows, { onlyClean: true })
      const present = new Set(rows.map((row) => String(row.collection_key).toLowerCase()))
      const missing = COLLECTIONS.filter((name) => !present.has(name.toLowerCase()))
      if (!dirty.size && missing.length) await writeRows(cfg, collections, missing)
    } else if (!dirty.size) await writeRows(cfg, collections, new Set(COLLECTIONS))
    if (dirty.size) {
      await writeRows(cfg, collections, dirty)
      dirty.clear(); rememberDirty()
    }
    online = true; initialized = true
    status('online')
    startBackgroundSync(collections)
    window.dispatchEvent(new Event('crm-remote-change'))
    return { enabled: true }
  } catch (error) {
    initialized = true
    if (error.code === 'CRM_SYNC_CONFLICT') markConflict(error)
    else markOffline(error)
    startBackgroundSync(collections)
    return { enabled: false, error: error.message }
  }
}

export async function syncRemote(collections, names = COLLECTIONS) {
  names.forEach((name) => dirty.add(name))
  rememberDirty()
  const cfg = config()
  if (!cfg || busy || conflict) { if (!cfg) status('local'); return false }
  if (!initialized) { status('connecting'); return false }
  busy = true
  status('saving')
  try {
    await writeRows(cfg, collections, dirty)
    dirty.clear()
    rememberDirty()
    online = true
    status('online')
    return true
  } catch (error) {
    if (error.code === 'CRM_SYNC_CONFLICT') markConflict(error)
    else markOffline(error)
    return false
  } finally { busy = false }
}

function startBackgroundSync(collections) {
  if (retryTimer) return
  retryTimer = setInterval(async () => {
    const cfg = config()
    if (!cfg || document.hidden || busy || conflict) return
    if (!online) {
      try {
        status('connecting')
        const rows = await readRows(cfg)
        captureVersions(rows)
        if (rows.length) applyRows(collections, rows, { onlyClean: true })
        else if (!dirty.size) COLLECTIONS.forEach((name) => dirty.add(name))
        online = true
        status('online')
        window.dispatchEvent(new Event('crm-remote-change'))
        if (dirty.size) await syncRemote(collections, [])
      } catch (error) {
        if (error.code === 'CRM_SYNC_CONFLICT') markConflict(error)
        else markOffline(error)
        return
      }
    }
    if (dirty.size) await syncRemote(collections, [])
    else await pullRemote(cfg, collections)
  }, RETRY_MS)
  pollTimer = retryTimer
}

async function pullRemote(cfg, collections) {
  if (busy || dirty.size) return
  try {
    const rows = await readRows(cfg)
    captureVersions(rows)
    let changed = false
    rows.forEach((row) => {
      const name = COLLECTIONS.find((collection) => collection.toLowerCase() === String(row.collection_key).toLowerCase())
      const target = collections[name]
      if (!COLLECTIONS.includes(name) || row.record_key !== 'snapshot' || !target || dirty.has(name)) return
      if (JSON.stringify(target) === JSON.stringify(row.payload)) return
      applyRows(collections, [row]); changed = true
    })
    online = true; status('online')
    if (changed) window.dispatchEvent(new Event('crm-remote-change'))
  } catch (error) {
    if (error.code === 'CRM_SYNC_CONFLICT') markConflict(error)
    else markOffline(error)
  }
}

export async function resolveRemoteConflict(strategy) {
  if (!conflict || !activeCollections || !['cloud', 'local'].includes(strategy)) return false
  const cfg = config()
  if (!cfg || busy) return false
  busy = true
  status('connecting')
  try {
    const rows = await readRows(cfg)
    if (strategy === 'cloud') {
      dirty.clear()
      captureVersions(rows, { preserveDirty: false })
      applyRows(activeCollections, rows)
      rememberDirty()
    } else {
      const remoteNames = new Set()
      rows.forEach((row) => {
        const name = COLLECTIONS.find((collection) => collection.toLowerCase() === String(row.collection_key).toLowerCase())
        if (name && row.record_key === 'snapshot') {
          remoteNames.add(name)
          versions.set(name, Number(row.row_version) || 1)
        }
      })
      dirty.forEach((name) => { if (!remoteNames.has(name)) versions.set(name, 0) })
      rememberVersions()
      await writeRows(cfg, activeCollections, dirty)
      dirty.clear()
      rememberDirty()
    }
    conflict = false
    online = true
    status('online')
    window.dispatchEvent(new Event('crm-remote-change'))
    return true
  } catch (error) {
    if (error.code === 'CRM_SYNC_CONFLICT') markConflict(error)
    else markOffline(error)
    return false
  } finally { busy = false }
}

/** 手动刷新只拉取远端干净集合，保留待同步修改和冲突保护。 */
export async function refreshRemote(collections, beforeApply = () => {}, afterApply = () => {}) {
  const cfg = config()
  if (!cfg) return
  if (busy) throw new Error('数据正在同步，请稍后刷新')
  if (conflict) throw new Error('存在同步冲突，请先处理冲突后刷新')
  busy = true
  try {
    const rows = await readRows(cfg)
    // 网络请求期间其他标签页可能写入；应用远端数据前再次对齐磁盘。
    beforeApply()
    restoreDirty()
    captureVersions(rows)
    applyRows(collections, rows, { onlyClean: true })
    afterApply()
    online = true
    status('online')
  } catch (error) {
    if (error.code === 'CRM_SYNC_CONFLICT') markConflict(error)
    else markOffline(error)
    throw error
  } finally { busy = false }
}
