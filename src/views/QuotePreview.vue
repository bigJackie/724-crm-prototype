<template>
  <div class="pv">
    <!-- 载入失败：与商机详情同口径，权限问题单独说，不并进「不存在」 -->
    <el-card v-if="loadError" shadow="never" data-guide="preview-error">
      <el-result
        v-if="loadError.code === 403 || loadError.code === 401"
        icon="info"
        title="无权查看该报价单"
        :sub-title="loadError.msg"
      >
        <template #extra>
          <el-button type="primary" @click="goList">返回报价单列表</el-button>
        </template>
      </el-result>
      <el-empty v-else :description="loadError.msg">
        <el-button @click="goList">返回报价单列表</el-button>
      </el-empty>
    </el-card>

    <template v-else-if="q">
      <!-- 屏幕工具条：只在屏幕上有，打印时连它一起消失（.no-print） -->
      <div class="pv-bar no-print" data-guide="preview-bar">
        <div class="pv-bar__left">
          <QuoteStatusTag :status="q.status" :label="statusLabel" />
          <span class="pv-bar__kv">
            <span class="pv-bar__k">含税合计</span>
            <b class="pv-bar__v">{{ fenToYuanText(q.amountInclTaxFen) }}</b>
          </span>
          <span class="pv-bar__kv muted">
            未税 {{ fenToYuanText(q.amountExclTaxFen) }} + 税额 {{ fenToYuanText(q.taxFen) }}
          </span>
          <span v-if="priceAsOf" class="pv-bar__kv muted">取价时点 {{ priceAsOf }}</span>
        </div>
        <div class="pv-bar__right">
          <el-button @click="goDoc">返回报价单</el-button>
          <el-button type="primary" :icon="Printer" @click="doPrint">打印 / 另存 PDF</el-button>
        </div>
      </div>

      <!-- 纸面：屏幕上模拟 A4 一页的宽度，打印时铺满并去掉阴影 -->
      <div class="paper" data-guide="preview-paper">
        <header class="doc-head">
          <div class="doc-head__brand">{{ supplier.name_cn }}</div>
          <h1 class="doc-head__title">{{ docTitle }}</h1>
          <div class="doc-head__meta">
            <span>报价单号：<b class="mono">{{ q.quoteNo }}</b></span>
            <span>有效期：{{ q.validFrom || '—' }} 至 {{ q.validTo || '—' }}</span>
          </div>
        </header>

        <!-- 空字段整段不渲染：客户件上印三个「—」会让人以为这家公司连联系人都没填 -->
        <section class="doc-cust">
          <div class="doc-cust__item"><span class="k">客户</span><span class="v">{{ q.customerName || '—' }}</span></div>
          <div v-if="q.contactName" class="doc-cust__item"><span class="k">联系人</span><span class="v">{{ q.contactName }}</span></div>
          <div v-if="q.contactPhone" class="doc-cust__item"><span class="k">电话</span><span class="v">{{ q.contactPhone }}</span></div>
        </section>

        <table class="doc-table">
          <colgroup>
            <col class="c-no" />
            <col class="c-item" />
            <col class="c-model" />
            <col v-if="isMaint" class="c-years" />
            <col class="c-qty" />
            <col class="c-unit" />
            <col class="c-amt" />
            <col v-if="hasAnyRemark" class="c-remark" />
          </colgroup>
          <thead>
            <tr>
              <th>序号</th>
              <th>项目</th>
              <th>型号</th>
              <th v-if="isMaint">使用年限</th>
              <th>数量</th>
              <!-- 计价单位写死在表头：客户会先拿「单价 × 数量」去对金额，
                   维保还要再乘年限，不写明单位就会被当成算错 -->
              <th class="num">{{ isMaint ? '单价（折后 / 台·年）' : '单价（折后 / 次）' }}</th>
              <th class="num">金额</th>
              <th v-if="hasAnyRemark">备注</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(l, i) in lines" :key="l.lineNo || i">
              <td class="center">{{ i + 1 }}</td>
              <td>{{ itemName(l) }}</td>
              <td>{{ l.modelCode || '—' }}</td>
              <td v-if="isMaint" class="center">{{ l.serviceYears ? `${l.serviceYears} 年` : '—' }}</td>
              <td class="center">{{ l.quantity }}</td>
              <td class="num">{{ fenToYuanText(l.unitPriceFinalFen) }}</td>
              <td class="num">{{ fenToYuanText(l.lineAmountFen) }}</td>
              <td v-if="hasAnyRemark" class="remark">{{ l.remark || '' }}</td>
            </tr>
            <tr v-if="!lines.length">
              <td :colspan="emptyColspan" class="center empty">本报价单没有明细行</td>
            </tr>
          </tbody>
        </table>

        <!-- 口径说明：客户第一眼看税额，不写清楚「含税」会被追问 -->
        <div class="taxnote">
          {{ isMaint
            ? '单价为每台每年的含税价；金额 = 单价 × 使用年限 × 数量。'
            : '单价为每次的含税价；金额 = 单价 × 数量。' }}
          未税金额与税额按 {{ rateText }} 从含税价倒拆。
        </div>

        <section class="doc-sum">
          <div class="doc-sum__row">
            <span>标准合计（折扣前）</span>
            <span class="num">{{ fenToYuanText(q.standardAmountTotalFen) }}</span>
          </div>
          <div class="doc-sum__row">
            <span>优惠金额</span>
            <span class="num">{{ fenToYuanText(discountAmountFen) }}</span>
          </div>
          <div class="doc-sum__row">
            <span>未税金额</span>
            <span class="num">{{ fenToYuanText(q.amountExclTaxFen) }}</span>
          </div>
          <div class="doc-sum__row">
            <span>税额（{{ rateText }}）</span>
            <span class="num">{{ fenToYuanText(q.taxFen) }}</span>
          </div>
          <div class="doc-sum__row doc-sum__row--total">
            <span>含税合计</span>
            <span class="num total">{{ fenToYuanText(q.amountInclTaxFen) }}</span>
          </div>
        </section>

        <section v-if="q.remark" class="doc-remark">
          <span class="k">备注</span><span class="v">{{ q.remark }}</span>
        </section>

        <footer class="doc-foot">
          <div class="doc-foot__valid">本报价有效期至 {{ q.validTo || '—' }}，逾期需重新确认。</div>
          <!-- 供方信息目前没有配置来源，宁可只印公司名 + 盖章处，
               也不要用三个「—」凑一行（客户会读成「这公司没填联系方式」） -->
          <div class="doc-foot__supplier">
            <span>供方：{{ supplier.name_cn }}<template v-if="supplier.address"> · {{ supplier.address }}</template><template v-if="supplier.phone"> · {{ supplier.phone }}</template></span>
            <span class="doc-foot__stamp">（盖章处）</span>
          </div>
        </footer>
      </div>
      <div v-if="appendixServices.length || inspectionStandard.length" class="paper appendix-paper">
        <header class="doc-head"><div class="doc-head__brand">{{ supplier.name_cn }}</div><h1 class="doc-head__title">服务内容与验机标准</h1><div class="appendix-notice">{{ appendixNotice }}</div></header>
        <section v-for="group in appendixServices" :key="group.levelCode" class="appendix-section">
          <h2>{{ group.title || levelName(group.levelCode) + '服务内容' }}</h2>
          <p v-if="group.positioning">{{ group.positioning }}</p>
          <table class="appendix-table"><colgroup><col v-for="(column,index) in group.columns" :key="column.key" :style="{ width: columnPercent(group.columns)[index] }" /></colgroup><thead><tr><th v-for="column in group.columns" :key="column.key">{{ column.label }}</th></tr></thead><tbody>
            <tr v-for="(item,index) in group.items" :key="index"><td v-for="column in group.columns" :key="column.key">{{ item[column.key] }}</td></tr>
          </tbody></table>
        </section>
        <section v-if="inspectionStandard.length" class="appendix-section"><h2>{{ inspectionSchema.title }}</h2><table class="appendix-table"><colgroup><col v-for="(column,index) in inspectionSchema.columns" :key="column.key" :style="{ width: columnPercent(inspectionSchema.columns)[index] }" /></colgroup><thead><tr><th v-for="column in inspectionSchema.columns" :key="column.key">{{ column.label }}</th></tr></thead><tbody>
          <tr v-for="(item,index) in inspectionStandard" :key="index"><td v-for="column in inspectionSchema.columns" :key="column.key">{{ item[column.key] }}</td></tr>
        </tbody></table></section>
      </div>
    </template>
  </div>
</template>

<script setup>
/* 报价单预览（客户交付件第 1 页）—— 客户真正拿到手的那张纸。
 *
 * 三条它必须守住的事：
 *  1. **金额全部来自后端**：明细单价/金额、五项合计都是 getQuote 的返回值，
 *     页面只做 /100 与格式化。预览和编辑页显示不同的钱，等于自己打自己。
 *  2. **价税分离必须露出来**：客户第一眼看税额，只给一个含税总数会被追问「税多少」。
 *  3. **口径要写明**：行金额是含税价，不标一句会被当成未税去对账。
 *
 * 打印走浏览器 ⌘P，不做 PDF 生成：这个原型里多一个 PDF 库只为了导出，
 * 不值得；用户要 PDF 时系统打印对话框里选「另存为 PDF」就行。
 */
import { inspectionTemplate } from '@/lib/quote/templates'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Printer } from '@element-plus/icons-vue'
import Mock from '@/mock'
import { fenToYuanText } from '@/quote-display'
import QuoteStatusTag from './components/QuoteStatusTag.vue'

const route = useRoute()
const router = useRouter()

const q = ref(null)
const loadError = ref(null)
const enums = ref({ levels: [], repairCodes: [], statuses: [], caliber: null, serviceAppendix: [], inspectionStandard: [], appendixNotice: '' })
const appendixData = computed(() => q.value?.appendixSnapshot || enums.value)
const inspectionSchema = computed(() => appendixData.value.inspectionTemplate || inspectionTemplate({}, appendixData.value.inspectionStandard || []))
const columnPercent = columns => { const total = columns.reduce((sum, col) => sum + Number(col.width), 0); return columns.map(col => `${Number(col.width) / total * 100}%`) }
const appendixServices = computed(() => [...new Set(lines.value.map((line) => line.levelCode).filter(Boolean))]
  .map((code) => (appendixData.value.serviceAppendix || []).find((group) => group.levelCode === code)).filter(Boolean))
const inspectionStandard = computed(() => inspectionSchema.value.items || appendixData.value.inspectionStandard || [])
const supplier = computed(() => q.value?.companySnapshot || (enums.value.companies?.list || []).find((x) => x.id === q.value?.companyId) || (enums.value.companies?.list || []).find((x) => x.id === enums.value.companies?.defaultId) || { name_cn: '服务主体待配置', address: '', phone: '' })
const appendixNotice = computed(() => (enums.value.appendixNotice || '') + (q.value && q.value.status !== 'DRAFT' && !q.value.appendixSnapshot ? ' 旧报价没有附页快照，当前附页仅为配置参考。' : ''))
const levelName = (code) => (enums.value.levels || []).find((item) => item.code === code)?.name || code

const lines = computed(() => (q.value && q.value.lines) || [])
/* 维修单没有「使用年限」概念（后端 REPAIR_ITEM 不存 serviceYears），整列不渲染 */
const isMaint = computed(() => (q.value ? q.value.quoteType === 'MAINT' : true))

const docTitle = computed(() => (isMaint.value ? '维保服务报价单' : '维修服务报价单'))

/* 备注列只在「有任意一行写了备注」时渲染：整列为空还占宽度，会把金额列挤窄 */
const hasAnyRemark = computed(() => lines.value.some((l) => String(l.remark || '').trim() !== ''))
/* 空态跨列数：序号/项目/型号/(年限)/数量/单价/金额/(备注) */
const emptyColspan = computed(() => {
  let n = 6 // 序号 项目 型号 数量 单价 金额
  if (isMaint.value) n += 1
  if (hasAnyRemark.value) n += 1
  return n
})

const statusLabel = computed(() => {
  const hit = (enums.value.statuses || []).find((s) => s.value === (q.value && q.value.status))
  return hit ? hit.label : (q.value && q.value.status) || ''
})

/* 税率：单据自己的 taxRateBp（客户看到的那份口径）。1% = 100bp，只是单位换算 */
const rateText = computed(() => {
  const bp = Number((q.value && q.value.taxRateBp) || 0)
  return `${Number((bp / 100).toFixed(2))}%`
})

/* 优惠金额 = 标准合计 − 含税合计（两个都是后端值，同为含税口径）。
   team-lead 裁决：**不再让后端存 discountAmountFen** —— 那会是第三个派生真相，
   迟早和前两个对不上。所以这里保留这个减法，并明确它不是「重算业务金额」，
   只是把同一口径的两个数相减展示。 */
const discountAmountFen = computed(() => {
  if (!q.value) return null
  const std = Number(q.value.standardAmountTotalFen)
  const incl = Number(q.value.amountInclTaxFen)
  if (!Number.isFinite(std) || !Number.isFinite(incl)) return null
  return std - incl
})

/* 取价时点：明细上带（priceAsOfAt），多行取最新那个 —— 客户不需要看每行的时点 */
const priceAsOf = computed(() => {
  const stamps = lines.value.map((l) => l.priceAsOfAt).filter(Boolean).sort()
  return stamps.length ? stamps[stamps.length - 1] : ''
})

/* 项目列：维保行=档位名、备件行=备件服务、维修行=故障现象。
   故障现象不在单据行上（落库只存 repairCode），从维修代码字典反查。 */
function itemName(line) {
  if (line.lineType === 'REPAIR_ITEM') {
    const rc = (enums.value.repairCodes || []).find((c) => c.repairCode === line.repairCode)
    return rc ? rc.faultSymptom : (line.repairCode || '—')
  }
  const lv = (enums.value.levels || []).find((l) => l.code === line.levelCode)
  return lv ? lv.name : (line.levelCode || '—')
}

function load() {
  const r = Mock.getQuote(String(route.params.id))
  if (r.code !== 200) {
    loadError.value = { code: r.code, msg: r.msg }
    return
  }
  loadError.value = null
  q.value = r.data
}

function doPrint() {
  const logged = Mock.addQuoteExportLog(q.value.quoteNo)
  if (logged.code !== 200) return
  window.print()
}

function goList() {
  router.push('/opportunity?tab=quotes')
}

/** 回到这张单的编辑/详情页（非草稿在那边是只读的） */
function goDoc() {
  router.push(`/quote/${route.params.id}`)
}

/* 打印时隐藏外壳（侧栏 / 顶栏 / 工具条）：这些是全局 DOM，只能靠 body 上的标记类来限定，
   组件卸载时摘掉，避免影响其它页面的打印。 */
onMounted(() => {
  const r = Mock.quoteEnums()
  if (r.code === 200) {
    const d = r.data || {}
    enums.value = {
      levels: d.levels || [],
      repairCodes: d.repairCodes || [],
      statuses: d.statuses || [],
      caliber: d.caliber || null,
      serviceAppendix: d.serviceAppendix || [],
      inspectionStandard: d.inspectionStandard || [],
      inspectionTemplate: d.inspectionTemplate,
      appendixNotice: d.appendixNotice || '',
      companies: d.companies || { list: [], defaultId: '' },
    }
  }
  load()
  document.body.classList.add('quote-preview-mode')
})

onBeforeUnmount(() => {
  document.body.classList.remove('quote-preview-mode')
})
</script>

<style scoped>
.pv {
  max-width: 940px;
  margin: 0 auto;
}
/* ---------------- 屏幕工具条 ---------------- */
.pv-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 12px 16px;
  margin-bottom: 14px;
  background: var(--c-card);
  border-radius: var(--c-radius-sm);
  box-shadow: var(--c-shadow-xs);
}
.pv-bar__left {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  flex: 1 1 auto;
  min-width: 0;
}
.pv-bar__kv {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  font-size: 12.5px;
}
.pv-bar__k {
  color: var(--c-muted);
}
.pv-bar__v {
  font-size: 16px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.pv-bar__right {
  display: flex;
  gap: 8px;
  flex: 0 0 auto;
  white-space: nowrap;
  /* 万一带宽不够换到第二行，也让按钮贴右，看起来是刻意的而不是被挤掉 */
  margin-left: auto;
}

/* ---------------- 纸面 ---------------- */
.paper {
  background: var(--c-card);
  border-radius: var(--c-radius);
  box-shadow: var(--c-shadow);
  padding: 44px 48px 36px;
  color: var(--c-ink);
}
.appendix-paper { margin-top: 24px; break-before: page; page-break-before: always; }
.appendix-notice { margin-top: 12px; padding: 8px 10px; border: 1px solid #d99b32; color: #855b14; background: #fff8e8; font-size: 12px; }
.appendix-section { margin-top: 22px; }
.appendix-section > p { white-space: pre-wrap; }
.appendix-section h2 { margin: 0 0 8px; font-size: 15px; }
.appendix-table { table-layout: fixed; overflow-wrap: anywhere; white-space: pre-wrap; width: 100%; border-collapse: collapse; font-size: 11px; }
.appendix-table th, .appendix-table td { border: 1px solid #d8d8d8; padding: 6px; text-align: left; vertical-align: top; }
.appendix-table th { background: #f4f5f7; }
.doc-head {
  border-bottom: 1.5px solid var(--c-ink);
  padding-bottom: 12px;
  margin-bottom: 16px;
}
.doc-head__brand {
  font-size: 12.5px;
  letter-spacing: 0.04em;
  color: var(--c-muted);
}
.doc-head__title {
  margin: 6px 0 10px;
  font-size: 22px;
  font-weight: 600;
  letter-spacing: -0.02em;
}
.doc-head__meta {
  display: flex;
  gap: 28px;
  flex-wrap: wrap;
  font-size: 12.5px;
  color: var(--c-ink-2);
}
.doc-cust {
  display: flex;
  gap: 32px;
  flex-wrap: wrap;
  padding: 10px 0 14px;
  font-size: 13px;
}
.doc-cust__item {
  display: inline-flex;
  gap: 8px;
}
.doc-cust .k,
.doc-remark .k {
  color: var(--c-muted);
  flex: 0 0 auto;
}
.doc-cust .v {
  font-weight: 500;
}

/* ---------------- 明细表 ---------------- */
.doc-table {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
  font-size: 12.5px;
}
.doc-table th,
.doc-table td {
  padding: 8px 6px;
  border-bottom: 1px solid var(--c-line);
  vertical-align: top;
  word-break: break-word;
}
.doc-table thead th {
  border-top: 1px solid var(--c-ink);
  border-bottom: 1px solid var(--c-ink);
  font-weight: 600;
  color: var(--c-ink-2);
  text-align: left;
  font-size: 12px;
}
.doc-table .num {
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.doc-table .center {
  text-align: center;
}
.doc-table .remark {
  color: var(--c-muted);
}
.doc-table .empty {
  color: var(--c-muted-2);
  padding: 18px 0;
}
/* 列宽：序号窄、项目/备注吃剩余、金额定宽避免抖动 */
.c-no { width: 44px; }
.c-item { width: 16%; }
.c-model { width: 12%; }
.c-years { width: 10%; }
.c-qty { width: 8%; }
.c-unit { width: 15%; }
.c-amt { width: 15%; }
.c-remark { width: 20%; }

.taxnote {
  margin-top: 8px;
  font-size: 11.5px;
  color: var(--c-muted-2);
  line-height: 1.5;
}

/* ---------------- 合计 ---------------- */
.doc-sum {
  margin: 14px 0 0 auto;
  width: 320px;
  font-size: 12.5px;
}
.doc-sum__row {
  display: flex;
  justify-content: space-between;
  padding: 5px 0;
  border-bottom: 1px dashed var(--c-line);
}
.doc-sum__row--total {
  border-bottom: 0;
  border-top: 1.5px solid var(--c-ink);
  margin-top: 6px;
  padding-top: 9px;
  align-items: baseline;
  font-weight: 600;
}
.doc-sum .num {
  font-variant-numeric: tabular-nums;
}
.doc-sum .total {
  font-size: 20px;
  letter-spacing: -0.02em;
}

.doc-remark {
  margin-top: 18px;
  font-size: 12.5px;
  line-height: 1.7;
  display: flex;
  gap: 8px;
}
.doc-foot {
  margin-top: 28px;
  padding-top: 12px;
  border-top: 1px solid var(--c-line);
  font-size: 11.5px;
  color: var(--c-muted);
  line-height: 1.8;
}
.doc-foot__supplier {
  color: var(--c-muted-2);
  display: flex;
  justify-content: space-between;
  gap: 24px;
}
.doc-foot__stamp {
  flex: 0 0 auto;
}

@media (max-width: 640px) {
  .paper {
    padding: 24px 18px 20px;
  }
  .doc-sum {
    width: 100%;
  }
}
</style>

<!-- 打印规则必须是非 scoped 的：要隐藏的侧栏/顶栏在 App.vue 里，不属于本组件。
     用 body.quote-preview-mode 限定作用范围，离开本页时标记被摘掉，不会污染其它页面。 -->
<style>
@media print {
  @page {
    size: A4 portrait;
    margin: 12mm 10mm;
  }
  body.quote-preview-mode .sidebar,
  body.quote-preview-mode .topbar,
  body.quote-preview-mode .nav-toggle,
  body.quote-preview-mode .nav-mask,
  body.quote-preview-mode .el-drawer,
  body.quote-preview-mode .el-overlay,
  body.quote-preview-mode .el-message,
  body.quote-preview-mode .el-popper,
  body.quote-preview-mode .no-print,
  /* 操作指引的悬浮球：「指引」按钮会印在客户那一页上，必须藏掉 */
  body.quote-preview-mode .guide-fab {
    display: none !important;
  }
  body.quote-preview-mode .app {
    display: block;
    height: auto;
    overflow: visible;
  }
  body.quote-preview-mode .main {
    display: block;
    height: auto;
    overflow: visible;
    min-width: 0;
  }
  body.quote-preview-mode .content {
    padding: 0 !important;
    overflow: visible !important;
  }
  body.quote-preview-mode .pv {
    max-width: none;
  }
  body.quote-preview-mode .paper {
    box-shadow: none !important;
    border-radius: 0 !important;
    padding: 0 !important;
    margin: 0 !important;
  }
  body.quote-preview-mode .appendix-paper { break-before: page; page-break-before: always; }
  /* 表格行别跨页断：一行金额被切两半最难读 */
  body.quote-preview-mode .doc-table tr,
  body.quote-preview-mode .doc-table thead {
    break-inside: avoid;
    page-break-inside: avoid;
  }
  body.quote-preview-mode .doc-sum,
  body.quote-preview-mode .doc-head,
  body.quote-preview-mode .doc-cust,
  body.quote-preview-mode .doc-foot {
    break-inside: avoid;
    page-break-inside: avoid;
  }
  /* 打印时用纯黑，别让浅灰在纸上糊成一片 */
  body.quote-preview-mode .paper,
  body.quote-preview-mode .doc-table td,
  body.quote-preview-mode .doc-table th {
    color: #000;
  }
}
</style>
