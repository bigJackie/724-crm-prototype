/* 持久化层 —— 把「改过的数据」落到 localStorage，刷新不丢。
 *
 * 为什么不用 indexedDB：mock 数据量在百 KB 级，idb 的异步 API 会把整个 mock 层
 * 变成 async，所有页面调用都要加 await，得不偿失。等数据涨到 MB 级再换，
 * 本文件对外接口不变，调用方不用改。
 *
 * 两个关键点：
 *  1. hydrate() 必须**就地**改数组（清空后 push），不能重新赋值 ——
 *     各业务模块闭包里持有的是原数组引用，换引用等于没还原。
 *  2. 存档 key 带版本号：种子结构一改就把 VERSION +1，旧存档自动作废。
 *     这比写迁移逻辑划算得多。
 */

/* v7：报价配置可维护 —— 费率矩阵与维修报价代码进入落盘清单（改费率 = 追加生效版本）。
   旧快照里没有这两个集合，配置一改就会丢；而且报价单行上的 priceSourceRefId 指向费率行 id，
   配置被整体重置、单子还留着时，追溯链就断了，必须一并重播种。
   v6：报价单上线 + 客户档案补齐 —— 新增 quotes 集合（报价单本体 + 内嵌明细，配置种子见
   mock/quote-data.js）；同时把转商机线索的 customer_code 补齐（新增客户档案 XN-E / XN-F）。
   旧快照里既没有 quotes，线索也没有新补的 customer_code，混着用会出现
   「建了报价单刷新就没了」「商机详情带不出客户」，必须整体作废重新播种。
   v5：（未单独发版，与 v6 合并）报价单集合上线。
   v4：客户档案上线 —— 客户主数据搬到 MES（mesCustomers），CRM 只存归属（customerOwnerMap），
   线索侧新增 customer_code 关联字段。结构变了，旧快照里的线索没有 customer_code、
   也没有客户档案与归属，混着用会出现「线索指向一个不存在的客户编码」，必须整体作废重新播种。
   v3：删除审核环节——状态机去掉 PENDING_REVIEW（9 态 → 8 态），
   种子与状态日志一并改为「登记齐全直达待分配」。
   旧快照里若留着 PENDING_REVIEW，新代码里已无该状态的流转出口，必须整体作废重新播种。 */
const VERSION = 7
const PREFIX = `crm-mock:v${VERSION}:`

/** 已建存档登记表：resetAll / usage 从这里取 */
const registry = {}

/** 数据版本号：任何写操作 +1，外壳拼进 router-view 的 key 实现跨页刷新 */
let revision = 0

export const getRev = () => revision
export const bumpRev = () => ++revision

function hydrate(target, saved) {
  if (Array.isArray(target)) {
    if (!Array.isArray(saved)) return
    target.length = 0
    saved.forEach((x) => target.push(x))
    return
  }
  if (!saved || typeof saved !== 'object') return
  Object.keys(target).forEach((k) => delete target[k])
  Object.assign(target, saved)
}

function safeGet(key) {
  try {
    return window.localStorage.getItem(key)
  } catch (e) {
    console.warn('[mock/store] 读取失败，本次不持久化：' + e.message)
    return null
  }
}

export function createStore(name, collections) {
  const key = PREFIX + name

  const store = {
    name,
    key,

    /**
     * 从 localStorage 重新灌一遍（就地 hydrate，数组引用不变）。
     *
     * 为什么需要它：每个标签页/进程各有一份内存副本，另一处写入 localStorage 后，
     * 这边的内存就旧了。写操作如果不先对齐，会同时踩两个坑：
     *   ① 乐观锁失效 —— `rowVersion` 比的是自己内存里的旧值，永远"一致"，冲突复现不出来；
     *   ② 整份旧快照回写 —— `save()` 写的是整个集合，会把别处刚存的数据冲掉。
     * 所以凡是「读-校验-改-写」的写路径，都必须先 reload 再读。
     */
    load() {
      const raw = safeGet(key)
      if (!raw) return false
      try {
        const saved = JSON.parse(raw)
        Object.keys(collections).forEach((k) => {
          if (saved[k] === undefined) return
          hydrate(collections[k], saved[k])
        })
        return true
      } catch (e) {
        console.warn('[mock/store] 存档损坏，已丢弃 ' + key + '：' + e.message)
        try {
          window.localStorage.removeItem(key)
        } catch (err) {
          void err
        }
        return false
      }
    },

    save() {
      const snap = {}
      Object.keys(collections).forEach((k) => {
        snap[k] = collections[k]
      })
      try {
        window.localStorage.setItem(key, JSON.stringify(snap))
        return true
      } catch (e) {
        // 最常见 QuotaExceededError（超 5MB）
        console.warn('[mock/store] 持久化失败 ' + key + '：' + e.message)
        return false
      }
    },

    /**
     * 写前对齐（组合根 index.js 的写包装在调用业务函数前统一调它）。
     *
     * 为什么必须有：每个标签页各有一份内存副本，别的标签页写入 localStorage 后这边就旧了。
     * 不 reload 直接 save，等于用**旧快照**覆盖真实数据：既让乐观锁永远"版本一致"，
     * 也会把别人刚改的其它集合（线索/商机/客户…）一起冲掉 —— 后者比前者更难发现。
     *
     * ★ 本仓库约定：**任何内存修改必须紧接一次 save，不允许跨调用持有未落盘状态**。
     *   所以 reload 丢弃「未落盘修改」这件事在约定内不可能发生；若哪天出现攒批次的写法，
     *   先改那条写法，不要在这里加保护。
     */
    reload() {
      return this.load()
    },

    clear() {
      try {
        window.localStorage.removeItem(key)
      } catch (e) {
        void e
      }
    },
  }

  registry[name] = store
  return store
}

export function resetAll() {
  Object.keys(registry).forEach((n) => registry[n].clear())
  bumpRev()
}

export function usage() {
  let bytes = 0
  let saved = 0
  Object.keys(registry).forEach((n) => {
    const v = safeGet(registry[n].key)
    if (v) {
      saved += 1
      bytes += v.length
    }
  })
  return { saved, total: Object.keys(registry).length, kb: Math.round(bytes / 1024) }
}

export const STORAGE_VERSION = VERSION
