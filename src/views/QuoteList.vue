<template>
  <div>
    <!-- 筛选区：关键字 + 状态 + 类型。三个都是「找那张单」的维度，
         客户/商机两个维度留给跳转参数（从客户档案、商机详情进来时带），不在列表页手填 -->
    <el-card shadow="never" class="mb12">
      <div class="toolbar">
        <el-input
          v-model="q.keyword"
          class="toolbar__search"
          placeholder="报价单号 / 客户名称"
          clearable
          :prefix-icon="Search"
          @keyup.enter="reload"
          @clear="reload"
        />
        <el-select v-model="q.status" class="toolbar__select" clearable placeholder="全部状态" @change="reload">
          <el-option v-for="s in enums.statuses" :key="s.value" :label="s.label" :value="s.value" />
        </el-select>
        <el-select v-model="q.quoteType" class="toolbar__select" clearable placeholder="全部类型" @change="reload">
          <el-option v-for="t in enums.quoteTypes" :key="t.value" :label="t.label" :value="t.value" />
        </el-select>
        <el-button type="primary" @click="reload">查询</el-button>
        <el-button :icon="Refresh" @click="resetQuery">重置</el-button>
        <span class="toolbar__gap" />
        <el-button v-if="can('quote.create')" type="primary" :icon="Plus" @click="goNew">新建报价单</el-button>
      </div>
    </el-card>

    <el-card shadow="never">
      <template #header>
        <div class="card-head">
          <span class="card-head__title">报价单</span>
          <span class="muted">报价单从商机发起，这里按单号 / 客户跨商机检索</span>
        </div>
      </template>

      <!-- 错误态：接口失败时不留一张空表，否则分不清「没数据」还是「没取到」 -->
      <el-empty v-if="errorMsg" :description="errorMsg" :image-size="80">
        <el-button @click="load">重试</el-button>
      </el-empty>

      <template v-else>
        <el-table highlight-current-row v-loading="loading" :data="rows" size="small" border data-guide="quote-table">
          <el-table-column label="报价单号" width="164">
            <template #default="{ row }"><span class="mono">{{ row.quoteNo }}</span></template>
          </el-table-column>
          <el-table-column label="类型" width="88">
            <template #default="{ row }">
              <el-tag v-if="row.quoteType" size="small" effect="plain">{{ enumLabel(enums.quoteTypes, row.quoteType) }}</el-tag>
              <span v-else class="muted">—</span>
            </template>
          </el-table-column>
          <el-table-column label="客户" min-width="200" show-overflow-tooltip>
            <template #default="{ row }">{{ row.customerName || '—' }}</template>
          </el-table-column>
          <el-table-column label="关联商机" width="148">
            <template #default="{ row }">
              <span v-if="row.oppNo" class="mono">{{ row.oppNo }}</span>
              <span v-else class="muted">—</span>
            </template>
          </el-table-column>
          <el-table-column label="含税金额" width="132" align="right">
            <!-- 列头补一行口径：金额是**含税**的，税率跟随后端 caliber，不写死 -->
            <template #header>
              <div class="amt-head">
                <span>含税金额</span>
                <span class="amt-head__sub">{{ amountCaliberText }}</span>
              </div>
            </template>
            <template #default="{ row }">{{ fenToYuanText(row.amountInclTaxFen) }}</template>
          </el-table-column>
          <el-table-column label="状态" width="96">
            <template #default="{ row }">
              <QuoteStatusTag :status="row.status" :label="enumLabel(enums.statuses, row.status)" />
            </template>
          </el-table-column>
          <el-table-column label="有效期" width="196">
            <template #default="{ row }">
              <span v-if="validityText(row.validFrom, row.validTo)">{{ validityText(row.validFrom, row.validTo) }}</span>
              <span v-else class="muted">—</span>
            </template>
          </el-table-column>
          <el-table-column label="创建人" width="92">
            <template #default="{ row }">{{ row.createByName || '—' }}</template>
          </el-table-column>
          <el-table-column label="创建时间" width="172">
            <template #default="{ row }">{{ row.createTime || '—' }}</template>
          </el-table-column>
          <el-table-column label="操作" width="112" fixed="right">
            <template #default="{ row }">
              <el-button link type="primary" @click="goDetail(row)">查看</el-button>
              <!-- 预览是客户交付件，与编辑页分开两个入口：销售常要「先看一眼再发」 -->
              <el-button link type="primary" @click="goPreview(row)">预览</el-button>
            </template>
          </el-table-column>

          <!-- 空态放在表格内：表头保留，用户能看出「这些列将来会有值」，且不会整块空白。
               空态里**不放主按钮** —— 顶栏已经有「新建报价单」，同一屏两个同义主按钮会让人先犹豫点哪个；
               句中的「在这里直接新建」做成文字链接，动作可达但不抢注意力。 -->
          <template #empty>
            <div v-if="!loading" class="empty">
              <!-- 顺序有讲究：emptyReason 先判。
                   范围内本来就是 0 的角色，带关键词搜后端仍返回 OUT_OF_SCOPE ——
                   这时说「换个筛选条件」会让他一直换关键词，永远搜不出来。 -->
              <div v-if="emptyVisibleText" class="empty__text">{{ emptyVisibleText }}</div>
              <template v-else-if="hasFilter">
                <div class="empty__text">没有符合条件的报价单，换个筛选条件试试。</div>
                <el-link type="primary" class="empty__link" :underline="false" @click="resetQuery">清空筛选</el-link>
              </template>
              <div v-else class="empty__text">
                还没有报价单。报价单从商机里发起，或<el-link
                  v-if="can('quote.create')"
                  type="primary"
                  class="empty__link"
                  :underline="false"
                  @click="goNew"
                >在这里直接新建</el-link><span v-else>在这里直接新建</span>。
              </div>
            </div>
          </template>
        </el-table>

        <!-- 一条数据都没有时不显示分页：「共 0 条 / 1」既是噪音，也是空态下方那段大留白的主要来源 -->
        <el-pagination
          v-if="total"
          class="pager"
          background
          layout="total, sizes, prev, pager, next"
          :total="total"
          v-model:current-page="q.pageNum"
          v-model:page-size="q.pageSize"
          :page-sizes="[10, 20, 50]"
          @current-change="load"
          @size-change="reload"
        />
      </template>
    </el-card>
  </div>
</template>

<script setup>
/* 报价单列表 —— 跨商机的检索入口（客户要「上次那个价」时用得上）。
 * 详情/编辑页不在本轮范围：/quote/:id 落到 Placeholder 是预期行为。 */
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { Plus, Refresh, Search } from '@element-plus/icons-vue'
import Mock from '@/mock'
import { canCap } from '@/permissions'
import { enumLabel, fenToYuanText, taxRateText, validityText } from '@/quote-display'
import QuoteStatusTag from './components/QuoteStatusTag.vue'

const router = useRouter()
/* 角色在挂载时取一次，与 ModuleShell / 其它列表页同一口径 */
const meRole = (Mock.crmMe().data || {}).role
const can = (cap) => canCap(meRole, cap)

/* caliber = 金额口径（含税/默认税率），随 quoteEnums 一起下发 */
const enums = ref({ quoteTypes: [], statuses: [], caliber: null })
const rows = ref([])
const total = ref(0)
const loading = ref(false)
const errorMsg = ref('')

const q = reactive({ keyword: '', status: '', quoteType: '', pageNum: 1, pageSize: 10 })

const hasFilter = computed(() => !!(q.keyword || q.status || q.quoteType))

/* 报价单已按角色裁范围：看到 0 条时不能笼统写「暂无报价单」——那是在说系统里一条都没有。
 *
 * 判断依据只有一个：后端的 `emptyReason`（`listQuotes` L619：范围内 0 条时才给）。
 *   NO_DATA      = 系统里真没有     → 「暂无报价单」
 *   OUT_OF_SCOPE = 有，但不归你     → 按角色说清「你能看到哪些」
 * 之前字段没上线时这里有一段「按角色猜」，字段到位后已删掉 —— 两套判断并存，
 * 角色口径一改就会说反话（商机列表那次踩过）。
 */
const emptyReason = ref('')
/* ⚠ 分工：**emptyReason 决定「是哪种空」，角色只决定「怎么说」**。
   谁要为了「某个角色看起来更合理」去改分支，就等于回到按角色猜（历史教训）。
   新增角色只需在这里补一句文案，不要动上面的判断。 */
const EMPTY_BY_ROLE = {
  SALES: '暂无报价单。你只能看到自己创建的、以及你名下商机的报价单。',
  ASSISTANT: '暂无报价单。你只能看到自己录入的报价单。',
  SALES_DIRECTOR: '暂无报价单。你只能看到本部门创建的报价单。',
}
const emptyVisibleText = computed(() => {
  /* 不变量：后端只在 0 行时给 emptyReason。真有行时这里恒为空 ——
     写成显式返回，是为了让「有字段但行数 > 0」这种异常在页面上不可能出现，
     也免得以后有人把这段挪出空态槽。 */
  if (rows.value.length) return ''
  if (emptyReason.value === 'NO_DATA') return '暂无报价单'
  if (emptyReason.value === 'OUT_OF_SCOPE') return EMPTY_BY_ROLE[meRole] || '暂无可查看的报价单，如需查看请联系管理员。'
  /* 无字段 = 有行（不显示空态）或筛选筛空；两种情况都由模板里的分支处理 */
  return ''
})

/* 列头小字：「含税价 · 6%」。caliber 没下发时退化成「含税价」，不猜税率 */
const amountCaliberText = computed(() => {
  const rate = taxRateText(enums.value.caliber)
  return rate ? `含税价 · ${rate}` : '含税价'
})
/* 「一条都没有」和「筛掉了」要说不同的话：前者引导去新建，后者引导改条件。
   两句话都写反而会让人以为数据丢了一半。
   空态文案直接写在模板里（不再走 computed 拼字符串）：现在句中的「在这里直接新建」
   是个可点的 el-link，拆成计算属性反倒要多一层拼接与 v-html。 */

function load() {
  loading.value = true
  errorMsg.value = ''
  const r = Mock.listQuotes({
    keyword: q.keyword,
    status: q.status,
    quoteType: q.quoteType,
    pageNum: q.pageNum,
    pageSize: q.pageSize,
  })
  loading.value = false
  if (r.code !== 200) {
    rows.value = []
    total.value = 0
    emptyReason.value = ''
    errorMsg.value = r.msg
    return ElMessage.error(r.msg)
  }
  rows.value = r.rows || []
  total.value = r.total || 0
  emptyReason.value = r.emptyReason || ''
}

function reload() {
  q.pageNum = 1
  load()
}

function resetQuery() {
  q.keyword = ''
  q.status = ''
  q.quoteType = ''
  reload()
}

function goDetail(row) {
  router.push({ name: 'quote-detail', params: { id: row.quoteNo } })
}

function goPreview(row) {
  router.push(`/quote/${row.quoteNo}/preview`)
}

function goNew() {
  router.push('/quote/new')
}

onMounted(() => {
  /* 枚举只给「能看报价单」的角色取：没 quote.view 的角色调它必然 403，
     页面本身也会由 load() 弹一条后端原文，不必一次弹两条 */
  if (can('quote.view')) {
    const r = Mock.quoteEnums()
    if (r.code !== 200) ElMessage.error(r.msg)
    /* 枚举取不到也不拦着列表加载：列表能看，只是下拉和标签名不全。
       两块用各自的错误提示，不合并成一句含糊的「加载失败」 */
    const e = r.data || {}
    enums.value = { quoteTypes: e.quoteTypes || [], statuses: e.statuses || [], caliber: e.caliber || null }
  }
  load()
})
</script>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.toolbar__search {
  width: 260px;
}
.toolbar__select {
  width: 140px;
}
.toolbar__gap {
  flex: 1;
  min-width: 8px;
}
/* 空态：只留一行文案（筛选态多一个文字链接），上下留白收紧 ——
   原先 26/18 的 padding 再叠上 el-table 空块自带的最小高度，文字到卡片底边有一百多像素的空洞。 */
.empty {
  padding: 16px 0;
  text-align: center;
  /* el-table 的空内容外层带了 line-height: 60px（它给默认空文本做垂直居中用的），
     不清掉的话这一行字会占 60px 高，留白怎么调都下不来 */
  line-height: 1.5;
}
/* 覆盖 el-table 空块的默认最小高度，否则上面那 18px 控不住；
   用 :deep 只影响本组件里的这张表，不动其它页的 el-empty */
:deep(.el-table__empty-block) {
  min-height: 0;
}
.empty__text {
  color: var(--c-muted-2);
  font-size: 13px;
}
/* 句中的动作入口：文字链接，与正文同字号。
   el-link 默认是 inline-flex，塞进句子里会把前后文字挤成独立行（实测 innerText 变成三行），
   这里强制回 inline，让「或…在这里直接新建。」连成一行。 */
.empty__link {
  font-size: 13px;
  display: inline;
  vertical-align: baseline;
}
/* 「含税金额」列头两行：标题 + 口径小字。右列对齐，跟列上的 align="right" 一致 */
.amt-head {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  line-height: 1.35;
}
.amt-head__sub {
  font-size: 10.5px;
  font-weight: 400;
  color: var(--c-muted-2);
}
</style>
