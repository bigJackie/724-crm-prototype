/* Mock 层统一出口 —— 页面一律 `import Mock from '@/mock'`。
 *
 * 接真后端时，把这个文件换成 axios 实例即可，页面代码一行不用改：
 * 所有方法都返回 { code, msg, rows/total | data }，与若依 TableDataInfo / AjaxResult 同构。
 *
 * 落盘机制：只包装「写方法」。所以各业务文件里不需要逐处调 save()，
 * 新增一个写方法只要命中下面的 WRITE_RE，就自动落盘并 bumpRev。
 * ★ 命名必须对齐这个正则 —— 命不中不会报错，但会静默不落盘 + 页面不刷新，
 *   表现为「改了数据，刷新就丢」或「列表还显示旧值」，排查成本很高。
 */
import { createStore, getRev, bumpRev, resetAll as resetStore, usage, STORAGE_VERSION } from './store.js'
import {
  leads, followLogs, assignLogs, statusLogs, opportunities, activities, dicts, clients, fieldLogs, importRecords, messages,
  /* 客户主数据（MES 模拟）+ CRM 归属关系：两个都要落盘，
     否则刷新后「新建的客户没了、转交记不下来」，而线索上的 customer_code 还指着它 */
  mesCustomers, customerOwnerMap,
} from './data.js'
/* 报价单集合与它的配置种子同在 quote-data.js：集合必须在这里注册落盘，否则刷新就丢。
   配置（费率矩阵 / 维修报价代码）同样要落盘 —— 改完费率刷新就丢，演示时会以为没保存成功。 */
import {
  quotes, QUOTE_MODELS, QUOTE_AGE_BANDS, QUOTE_SERVICE_LEVELS, QUOTE_RATE_MATRIX, QUOTE_PRICE_LIST,
  QUOTE_REPAIR_CODES, QUOTE_SERVICE_CONTENT, QUOTE_INSPECTION_STANDARD, QUOTE_POLICY, QUOTE_OPERATION_LOGS, QUOTE_COMPANIES,
} from './quote-data.js'
import * as api from './api.js'
import * as pipelineApi from './opportunity-pipeline.js'
import * as report from './report.js'
import * as workbench from './workbench.js'
import * as io from './io.js'
/* 数据集合与模块同名，导入时改名为 msgApi，避免 binding 冲突 */
import * as msgApi from './messages.js'
/* 报价单：数据层 + 取价引擎（引擎在 src/lib/quote/，见该文件头部的搬入说明） */
import * as quoteApi from './quote.js'
import { repairQuoteCosts } from './quote-cost.js'
import * as mesWorkOrderApi from './mes-work-order.js'
import { roleName, STAFF, SCOPE_TEXT, ROLE_LABEL, QUOTE_REVIEWER_ROLE, DEMO_QUOTE_REVIEWER } from './constants.js'
import { actionsOf, canDo } from './engine.js'
import { initializeRemote, resolveRemoteConflict, syncRemote, refreshRemote } from './remote.js'

/* ---------- 存档 ---------- */
const store = createStore('crm', {
  leads,
  followLogs,
  assignLogs,
  statusLogs,
  opportunities,
  activities,
  dicts,
  clients,
  /* 下面四类以前没落盘，刷新就丢：人员改动、字段级变更记录、导入批次、站内消息。
     「历史可查」要求它们必须持久化，否则操作日志页每次刷新都少一半记录。 */
  fieldLogs,
  importRecords,
  messages,
  mesCustomers,
  customerOwnerMap,
  /* 报价单：独立集合，不进 clients / opportunities（客户与商机只存编码 + 名称快照） */
  quotes,
  /* 报价配置：费率矩阵与维修报价代码也是「会变的数据」，必须落盘 */
  QUOTE_MODELS,
  QUOTE_AGE_BANDS,
  QUOTE_SERVICE_LEVELS,
  QUOTE_RATE_MATRIX,
  QUOTE_PRICE_LIST,
  QUOTE_REPAIR_CODES,
  QUOTE_SERVICE_CONTENT,
  QUOTE_INSPECTION_STANDARD,
  QUOTE_POLICY,
  repairQuoteCosts,
  QUOTE_OPERATION_LOGS,
  QUOTE_COMPANIES,
  STAFF,
})

const remoteCollections = {
  leads, followLogs, assignLogs, statusLogs, opportunities, activities, dicts, clients,
  fieldLogs, importRecords, messages, mesCustomers, customerOwnerMap, quotes,
  QUOTE_MODELS, QUOTE_AGE_BANDS, QUOTE_SERVICE_LEVELS, QUOTE_RATE_MATRIX, QUOTE_PRICE_LIST,
  QUOTE_REPAIR_CODES, QUOTE_SERVICE_CONTENT, QUOTE_INSPECTION_STANDARD, QUOTE_POLICY, repairQuoteCosts, QUOTE_OPERATION_LOGS, QUOTE_COMPANIES, STAFF,
}
const initialSeed = JSON.parse(JSON.stringify(remoteCollections))
export async function initializeOnlineStore() {
  const result = await initializeRemote(remoteCollections)
  if (ensureQuoteReviewer()) {
    store.save()
    await syncRemote(remoteCollections, ['STAFF'])
  }
  return result
}
export async function resolveOnlineConflict(strategy) {
  const resolved = await resolveRemoteConflict(strategy)
  if (resolved) {
    store.save()
    bumpRev()
  }
  return resolved
}
export async function resetOnlineStore() {
  store.save()
  return syncRemote(remoteCollections, Object.keys(remoteCollections))
}

const restored = store.load()

function ensureQuoteReviewer() {
  if (STAFF.some(person => person.role === QUOTE_REVIEWER_ROLE || person.quoteApproverSeed)) return false
  const preferredId = DEMO_QUOTE_REVIEWER.userId
  const userId = STAFF.some(person => Number(person.userId) === preferredId)
    ? Math.max(...STAFF.map(person => Number(person.userId) || 0)) + 1 : preferredId
  STAFF.push({ ...DEMO_QUOTE_REVIEWER, userId })
  return true
}
if (restored && ensureQuoteReviewer()) store.save()

/* ---------- 写方法前缀 ----------
 * ★ update / invalidat 是客户档案带进来的：updateCustomer、invalidateCustomer。
 *   漏了它们不会报错，只会「改完刷新就丢」—— 客户资料尤其不能这样，
 *   所以新增写方法时先对照这里搜一遍。
 * ★ issue / contract / void 是报价单带进来的：issueQuote、contractQuote、voidQuote
 *   （都是状态流转，同样要落盘）。acceptQuote / rejectQuote 命中既有的 accept / reject 前缀。
 * ★ retire 是报价配置带进来的：retireRepairCode（停用即写 status，必须落盘）。
 *   saveRateCell / saveRepairCode 命中 save 前缀。
 *   同理，新增写方法先看这个正则认不认。 */
const WRITE_RE =
  /^(save|add|del|create|convert|assign|accept|return|transfer|hold|restart|close|reopen|submit|approve|reject|merge|win|lose|migrate|auto|import|read|set|update|invalidat|restore|issue|contract|void|retire|dispatch|request|link)/

/* 只读方法：报价单的 quoteEnums / getQuote / listQuotes / listQuotesByOpportunity /
   quoteActions 前缀都命不中 WRITE_RE，天然按只读处理（不会误触发落盘）。 */
const RAW = { ...api, ...pipelineApi, ...report, ...workbench, ...io, ...msgApi, ...quoteApi, ...mesWorkOrderApi }

/** 只读方法（这些尽管前缀像写，实际不改数据） */
const READ_ONLY = new Set(['listLeads', 'listFollows', 'listOpportunities', 'listActivities', 'listDict', 'listStaff', 'getLead', 'getOpportunity', 'matchSubject', 'reportOverview', 'reportChannel', 'reportFollow', 'reportFunnel', 'reportOpportunity', 'reportIndustry', 'enums', 'crmMe', 'configApi', 'canDo', 'actionsOf', 'decorateLead', 'missingFields', 'canonicalDictType', 'dictOf', 'isValidOpportunity', 'workbench', 'panelOf', 'scopeOf', 'MSG_TYPE'])
const READ_ONLY2 = new Set(['listMessages', 'unreadCount', 'scanAlerts'])
const QUOTE_WRITE_ACTIONS = new Set(['saveQuoteAgeBands','saveQuoteServiceLevels','createQuoteRevision','saveQuote','issueQuote','acceptQuote','rejectQuote','contractQuote','voidQuote','deleteQuote','saveRateCell','savePriceVersion','deletePriceVersion','saveRepairCode','saveTemporaryRepairCode','setRepairCodeStatus','saveRepairCodeCopy','deleteRepairCode','retireRepairCode','restoreQuoteDefaults','saveQuoteCompanies','addQuoteMarkupTier','deleteQuoteMarkupTier','saveQuotePolicy','saveQuoteModel','setQuoteModelStatus','deleteQuoteModel','saveQuoteMaintenance','saveQuoteAppendix','saveQuoteCompany','setQuoteCompanyStatus','setDefaultQuoteCompany','deleteQuoteCompany'])

/**
 * 重置数据：清存档 + 让派生缓存失效。
 * 必须在组合根（这里）串起来 —— store 是持久化层，不该反过来 import 业务层；
 * 而在 store 里 reset 后忘了清缓存，表现就是「重置了但列表/导出还是旧名」。
 */
function resetAll() {
  resetStore()
  Object.entries(initialSeed).forEach(([name, seed]) => {
    const target = remoteCollections[name]
    if (Array.isArray(target)) target.splice(0, target.length, ...JSON.parse(JSON.stringify(seed)))
    else {
      Object.keys(target).forEach((key) => delete target[key])
      Object.assign(target, JSON.parse(JSON.stringify(seed)))
    }
  })
  quoteApi.saveBuiltinRepairFaults()
  store.save()
  api.invalidateSourceLabel()
}

const Mock = {
  /* 基础信息 */
  roleName,
  staff: STAFF,
  scopeText: SCOPE_TEXT,
  roleLabel: ROLE_LABEL,

  resetAll,
  async refreshQuoteData() {
    store.reload()
    await refreshRemote(remoteCollections, () => store.reload(), () => store.save())
  },
  reloadApprovalInbox(key) { return key === store.key && store.reload() },
  getRev,
  usage,
  storageVersion: STORAGE_VERSION,
  restored,

  /* 状态机只读判定：页面用它渲染按钮 disabled，前端不再自己写一份守卫表 */
  canDo: (lead, action) => !!actionsOf(lead)[action],
  actionsOf,
}

Object.keys(RAW).forEach((k) => {
  const fn = RAW[k]
  if (typeof fn !== 'function') {
    Mock[k] = fn
    return
  }
  if (READ_ONLY.has(k) || READ_ONLY2.has(k) || !WRITE_RE.test(k)) {
    Mock[k] = fn
    return
  }
  // 写方法：**先对齐磁盘、后落盘** + 版本号 +1（外壳拼进 router-view key，实现跨页刷新）
  //   ① store.reload()：别的标签页可能刚改过任何集合，本进程内存里那份是旧的。
  //      不先对齐就 save，等于用旧快照覆盖真实数据 —— 表现是「乐观锁永远一致」+
  //      「别人刚改的线索/商机/客户被冲掉」，后者更难发现。
  //   ② 此时 内存 == 磁盘最新 + 本次变更，全量写回是安全的。
  // 这一行放在组合根而不是各业务文件：以后新增写方法自动获得保护，不会漏。
  Mock[k] = (...args) => {
    store.reload()
    const r = fn(...args)
    if (r?.code===200 && (QUOTE_WRITE_ACTIONS.has(k) || k==='issueEditedQuote' || (k==='saveOpportunitySigning' && r.data?.opp?.signed_quote_ref))) {
      const me = typeof api.crmMe === 'function' ? (api.crmMe().data || {}) : {}
      const linkedSigning=k==='saveOpportunitySigning'&&r.data?.opp?.signed_quote_ref
      const result=linkedSigning?(quoteApi.getQuote(r.data.opp.signed_quote_ref).data||{}):(r.data||{})
      QUOTE_OPERATION_LOGS.push({
        id: QUOTE_OPERATION_LOGS.reduce((m, row) => Math.max(m, Number(row.id) || 0), 0) + 1,
        action: linkedSigning?'CONTRACT_QUOTE_FROM_OPPORTUNITY':k==='issueEditedQuote'?'ISSUE_QUOTE':k.replace(/([A-Z])/g, '_$1').toUpperCase(),
        ...(linkedSigning?{opportunityId:r.data.opp.oppId}:{}),
        quoteNo: result.quoteNo || (args[0] && args[0].quoteNo) || (typeof args[0] === 'string' ? args[0] : ''),
        revisionNo:result.revisionNo || null,
        modelCode: result.model_code || '',
        actorId: me.userId || null, actorName: me.name || '演示用户', actorRole: me.role || null,
        createdAt: new Date().toISOString(),
      })
    }
    store.save()
    syncRemote(remoteCollections)
    bumpRev()
    return r
  }
})

// Additive fault dictionary only, plus rollback of the cancelled pre-release catalog import.
Mock.saveBuiltinRepairFaults()
delete Mock.saveBuiltinRepairFaults

/* 内部缓存失效器不外露：接真后端时没有这玩意，页面也不该调它 */
delete Mock.invalidateSourceLabel

/* 具名导出：页面里 validateRows / toTemplateAoa 这类是纯函数，
   不需要走 Mock 的落盘包装，直接导出更清楚 */
export {
  validateRows, importLeads, listImportRecords,
  toTemplateAoa, toTemplateGuideAoa, toExportAoa, toImportAoa,
  IMPORT_FIELDS, EXPORT_FIELDS,
} from './io.js'

export default Mock
export { roleName, getRev, resetAll, usage }
