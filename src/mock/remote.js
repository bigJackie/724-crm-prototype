/* Online prototype persistence with local-first fallback.
 * The collections remain JSON snapshots so the current synchronous Mock API
 * stays usable. Concurrent edits within one collection are last-write-wins.
 */
const TABLE = '/rest/v1/crm_records'
const COLLECTIONS = ['leads','followLogs','assignLogs','statusLogs','opportunities','activities','dicts','clients','fieldLogs','importRecords','messages','mesCustomers','customerOwnerMap','quotes','QUOTE_RATE_MATRIX','QUOTE_REPAIR_CODES','QUOTE_OPERATION_LOGS','STAFF']
const RETRY_MS = 8000
const REQUEST_TIMEOUT_MS = 2200
const DIRTY_KEY = 'crm-remote-pending:v1'
let online = false
let initialized = false
let retryTimer = null
let pollTimer = null
let busy = false
const dirty = new Set()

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
  const res = await request(`${cfg.url}${TABLE}?select=collection_key,record_key,payload&order=collection_key`, { headers: headers(cfg.key) })
  if (!res.ok) throw new Error(`Supabase read failed (${res.status})`)
  return res.json()
}
async function writeRows(cfg, collections, names) {
  const rows = [...names].filter((name) => collections[name] !== undefined).map((name) => ({
    collection_key: name.toLowerCase(), record_key: 'snapshot', payload: collections[name], row_version: 1,
  }))
  if (!rows.length) return
  const res = await request(`${cfg.url}${TABLE}?on_conflict=collection_key,record_key`, {
    method: 'POST', headers: headers(cfg.key, { Prefer: 'resolution=merge-duplicates,return=minimal' }), body: JSON.stringify(rows),
  })
  if (!res.ok) {
    // PostgREST returns the useful constraint/policy error in its response body.
    // Keep it visible in the console so a 400 can be diagnosed from the browser
    // without exposing request headers or the publishable key.
    const detail = (await res.text()).slice(0, 600)
    throw new Error(`Supabase write failed (${res.status})${detail ? `: ${detail}` : ''}`)
  }
}
function markOffline(error) {
  online = false
  status('offline')
  if (error) console.warn('[crm/remote] using local demo data; cloud sync will retry:', error.message)
}

export async function initializeRemote(collections) {
  restoreDirty()
  const cfg = config()
  if (!cfg) { initialized = true; status('local'); return { enabled: false } }
  status('connecting')
  try {
    const rows = await readRows(cfg)
    if (rows.length) applyRows(collections, rows, { onlyClean: true })
    else if (!dirty.size) await writeRows(cfg, collections, new Set(COLLECTIONS))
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
    markOffline(error)
    startBackgroundSync(collections)
    return { enabled: false, error: error.message }
  }
}

export async function syncRemote(collections, names = COLLECTIONS) {
  names.forEach((name) => dirty.add(name))
  rememberDirty()
  const cfg = config()
  if (!cfg || busy) { if (!cfg) status('local'); return false }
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
    markOffline(error)
    return false
  } finally { busy = false }
}

function startBackgroundSync(collections) {
  if (retryTimer) return
  retryTimer = setInterval(async () => {
    const cfg = config()
    if (!cfg || document.hidden || busy) return
    if (!online) {
      try {
        status('connecting')
        const rows = await readRows(cfg)
        if (rows.length) applyRows(collections, rows, { onlyClean: true })
        else if (!dirty.size) COLLECTIONS.forEach((name) => dirty.add(name))
        online = true
        status('online')
        window.dispatchEvent(new Event('crm-remote-change'))
        if (dirty.size) await syncRemote(collections, [])
      } catch (error) { markOffline(error); return }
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
  } catch (error) { markOffline(error) }
}
