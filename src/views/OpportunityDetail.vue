<template>
  <div v-if="opp">
    <el-card shadow="never" class="mb12" data-guide="oppd-actions">
      <div class="head">
        <div class="head__left">
          <span class="code">{{ opp.opp_no }}</span>
          <span class="name">{{ opp.opp_name }}</span>
          <el-tag :type="opp.statusTagType" effect="dark">{{ opp.statusName }}</el-tag>
          <el-tag effect="plain">{{ opp.stageName }}</el-tag>
        </div>
        <el-button size="small" :icon="Back" @click="goList">返回</el-button>
      </div>

      <div class="source muted" v-if="lead">
        来源线索
        <el-button link type="primary" @click="goLead">{{ lead.leadCode }} · {{ lead.customerName }}</el-button>
      </div>

      <el-divider />

      <div class="actions">
        <!-- 三个动作各自一道能力键（opportunity.stage / win / lose），不共用一个开关：
             商务能看全量商机但没有这三个权限，共用开关就没法表达「看得到、推不动」。
             禁用态包一层 span，否则 disabled 按钮不派发鼠标事件、tooltip 不出来。 -->
        <el-tooltip :disabled="can('opportunity.stage')" content="当前角色没有「推进商机阶段」权限" placement="top">
          <span>
            <el-button
              size="small"
              type="primary"
              :disabled="opp.status !== 'OPEN' || !can('opportunity.stage')"
              @click="openStage"
            >推进阶段</el-button>
          </span>
        </el-tooltip>
        <el-tooltip :disabled="can('opportunity.win')" content="当前角色没有「赢单」权限" placement="top">
          <span>
            <el-button
              size="small"
              type="success"
              :disabled="opp.status !== 'OPEN' || !can('opportunity.win')"
              @click="openWin"
            >赢单</el-button>
          </span>
        </el-tooltip>
        <el-tooltip :disabled="can('opportunity.lose')" content="当前角色没有「丢单」权限" placement="top">
          <span>
            <el-button
              size="small"
              type="danger"
              :disabled="opp.status !== 'OPEN' || !can('opportunity.lose')"
              @click="openLose"
            >丢单</el-button>
          </span>
        </el-tooltip>
        <!-- 原来的「接报价」禁用按钮已删：它写着「报价系统尚未接入，暂不可用」，
             而报价单本轮已经能建了，同一屏里既说不可用又给「发起报价」按钮是自相矛盾的。
             报价入口统一在下方的「报价记录」卡片右上（受 quote.create 控制），不再放两个。 -->
      </div>
    </el-card>

    <el-row :gutter="12">
      <el-col :xs="24" :lg="14">
        <el-card shadow="never" class="mb12" data-guide="oppd-info">
          <template #header><span class="card-head__title">商机信息</span></template>
          <el-descriptions :column="2" border size="small">
            <el-descriptions-item label="商机编号">{{ opp.opp_no }}</el-descriptions-item>
            <el-descriptions-item label="商机名称">{{ opp.opp_name }}</el-descriptions-item>
            <el-descriptions-item label="阶段">{{ opp.stageName }}</el-descriptions-item>
            <el-descriptions-item label="状态">{{ opp.statusName }}</el-descriptions-item>
            <el-descriptions-item label="金额">¥{{ (opp.amount || 0).toLocaleString() }}</el-descriptions-item>
            <el-descriptions-item label="预计签约">{{ opp.expect_sign_date || '—' }}</el-descriptions-item>
            <el-descriptions-item label="合同金额">
              <span v-if="opp.hasContract">¥{{ (opp.contract_amount || 0).toLocaleString() }}</span>
              <span v-else class="muted">未签约</span>
            </el-descriptions-item>
            <el-descriptions-item label="订单号">{{ opp.order_no || '—' }}</el-descriptions-item>
            <el-descriptions-item label="签约日期">{{ opp.sign_date || '—' }}</el-descriptions-item>
            <el-descriptions-item label="负责人">{{ opp.ownerName }}</el-descriptions-item>
            <el-descriptions-item label="创建时间">{{ opp.createTime }}</el-descriptions-item>
            <el-descriptions-item v-if="opp.lose_reason" label="丢单原因" :span="2">{{ opp.lose_reason }}</el-descriptions-item>
          </el-descriptions>
        </el-card>

        <!-- 报价记录：报价是商机的一个动作，就地展示，不让人跳去报价单列表再按商机搜回来。
             没有 quote.view 的角色整块不显示 —— mock 层会 403，若坚持渲染，
             商务每次打开商机都吃一个「没有查看报价单权限」的报错，比看不到更糟。 -->
        <el-card v-if="can('quote.view')" shadow="never" class="mb12" data-guide="oppd-quotes">
          <template #header>
            <div class="card-head">
              <span class="card-head__title">报价记录</span>
              <el-button v-if="can('quote.create')" size="small" type="primary" :icon="Plus" @click="goNewQuote">
                发起报价
              </el-button>
            </div>
          </template>

          <!-- 阶段已到「报价」却一张单都没有 —— 流程断在这里，明说比让人自己发现强。
               查询失败时不弹这条：那时不是「没有报价单」，而是「不知道有没有」。 -->
          <el-alert
            v-if="opp.stage === 'QUOTE' && quotesEmptyReason === 'NO_DATA' && !quotesError"
            class="mb12"
            type="warning"
            :closable="false"
            show-icon
            title="商机已进入报价阶段，但还没有报价单。"
          />

          <el-table highlight-current-row v-loading="quotesLoading" :data="quotes" size="small" border>
            <el-table-column label="报价单号" width="122">
              <template #default="{ row }"><span class="mono">{{ row.quoteNo }}</span></template>
            </el-table-column>
            <el-table-column label="类型" width="72">
              <template #default="{ row }">
                <el-tag v-if="row.quoteType" size="small" effect="plain">
                  {{ enumLabel(quoteEnums.quoteTypes, row.quoteType) }}
                </el-tag>
                <span v-else class="muted">—</span>
              </template>
            </el-table-column>
            <el-table-column label="含税金额" width="106" align="right">
              <!-- 与报价单列表同一句口径：金额含税、税率跟随后端 caliber -->
              <template #header>
                <div class="amt-head">
                  <span>含税金额</span>
                  <span class="amt-head__sub">{{ amountCaliberText }}</span>
                </div>
              </template>
              <template #default="{ row }">{{ fenToYuanText(row.amountInclTaxFen) }}</template>
            </el-table-column>
            <el-table-column label="状态" width="92">
              <template #default="{ row }">
                <QuoteStatusTag :status="row.status" :label="enumLabel(quoteEnums.statuses, row.status)" />
              </template>
            </el-table-column>
            <el-table-column label="创建时间" width="158">
              <template #default="{ row }">{{ row.createTime || '—' }}</template>
            </el-table-column>
            <el-table-column label="操作" width="56">
              <template #default="{ row }">
                <el-button link type="primary" @click="goQuote(row)">查看</el-button>
              </template>
            </el-table-column>
            <template #empty>
              <div v-if="!quotesLoading" class="quote-empty">
                {{ quotesError || (quotesEmptyReason === 'OUT_OF_SCOPE' ? '该商机有关联报价单，但当前身份无权查看。' : '该商机还没有报价单，点右上「发起报价」创建。') }}
              </div>
            </template>
          </el-table>
        </el-card>

        <el-card shadow="never">
          <template #header>
            <div class="card-head">
              <span class="card-head__title">关联跟进（来自线索）</span>
              
            </div>
          </template>
          <el-empty v-if="!follows.length" description="暂无跟进" :image-size="60" />
          <el-timeline v-else>
            <el-timeline-item v-for="f in follows" :key="f.log_id" :timestamp="f.followTime" placement="top">
              <div class="tl__head">
                <b>{{ f.operatorName }}</b>
                <el-tag size="small" effect="plain">{{ f.followMode }}</el-tag>
                <el-tag size="small" effect="plain">{{ f.followResult }}</el-tag>
              </div>
              <div>{{ f.content }}</div>
            </el-timeline-item>
          </el-timeline>
        </el-card>
      </el-col>

      <el-col :xs="24" :lg="10">
        <el-card shadow="never" class="mb12">
          <template #header><span class="card-head__title">阶段进度</span></template>
          <el-steps :active="stageIndex" direction="vertical" finish-status="success" process-status="process">
            <el-step v-for="s in normalStages" :key="s.value" :title="s.label" />
          </el-steps>
        </el-card>

        <el-card v-if="lead" shadow="never">
          <template #header><span class="card-head__title">来源线索概览</span></template>
          <el-descriptions :column="1" border size="small">
            <el-descriptions-item label="线索编号">{{ lead.leadCode }}</el-descriptions-item>
            <el-descriptions-item label="客户">{{ lead.customerName }}</el-descriptions-item>
            <el-descriptions-item label="状态">{{ lead.statusName }}</el-descriptions-item>
            <el-descriptions-item label="商机判断">{{ lead.oppFlagName || '—' }}</el-descriptions-item>
          </el-descriptions>
        </el-card>
      </el-col>
    </el-row>

    <!-- 阶段推进 -->
    <el-dialog append-to-body v-model="stageDlg.visible" title="推进阶段" width="440px">
      <el-form label-width="90px">
        <el-form-item label="当前阶段">
          <span>{{ opp && opp.stageName }}</span>
        </el-form-item>
        <el-form-item label="推进到" required>
          <el-select v-model="stageDlg.stage" style="width: 100%">
            <el-option v-for="s in nextStages" :key="s.value" :label="s.label" :value="s.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="金额">
          <el-input-number v-model="stageDlg.amount" :min="0" :step="10000" style="width: 100%" />
        </el-form-item>
        <el-form-item label="预计签约">
          <el-date-picker v-model="stageDlg.expect_sign_date" type="date" value-format="YYYY-MM-DD" style="width: 100%" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="stageDlg.visible = false">取消</el-button>
        <el-button type="primary" @click="doStage">确定</el-button>
      </template>
    </el-dialog>

    <!-- 赢单 -->
    <el-dialog append-to-body v-model="winDlg.visible" title="赢单" width="440px">
      <el-form label-width="90px">
        <el-form-item label="成交金额">
          <el-input-number v-model="winDlg.amount" :min="0" :step="10000" style="width: 100%" />
        </el-form-item>
        <el-form-item label="签约日期">
          <el-date-picker v-model="winDlg.expect_sign_date" type="date" value-format="YYYY-MM-DD" style="width: 100%" />
        </el-form-item>
        <el-form-item label="合同金额">
          <el-input-number v-model="winDlg.contract_amount" :min="0" :step="10000" style="width: 100%" />
        </el-form-item>
        <el-form-item label="订单号">
          <el-input v-model="winDlg.order_no" placeholder="留空自动生成" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="winDlg.visible = false">取消</el-button>
        <el-button type="success" @click="doWin">确认赢单</el-button>
      </template>
    </el-dialog>

    <!-- 丢单 -->
    <el-dialog append-to-body v-model="loseDlg.visible" title="丢单" width="440px">
      <el-form label-width="90px">
        <el-form-item label="丢单原因" required>
          <el-select v-model="loseDlg.lose_reason" style="width: 100%">
            <el-option v-for="r in enums.closeReason" :key="r.value" :label="r.label" :value="r.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="说明">
          <el-input v-model="loseDlg.close_remark" type="textarea" :rows="3" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="loseDlg.visible = false">取消</el-button>
        <el-button type="danger" @click="doLose">确认丢单</el-button>
      </template>
    </el-dialog>
  </div>

  <!-- 越界（403）与「真没有这条」必须分开说：都写成「不存在」，
       用户会以为数据被删了，转头去找管理员报障 -->
  <el-card v-else shadow="never" data-guide="opp-load-error">
    <el-result
      v-if="loadError && loadError.code === 403"
      icon="info"
      title="无权查看该商机"
      :sub-title="loadError.msg"
    >
      <template #extra>
        <el-button type="primary" @click="goList">返回商机列表</el-button>
      </template>
    </el-result>
    <el-empty v-else :description="(loadError && loadError.msg) || '商机不存在'">
      <el-button @click="goList">返回商机列表</el-button>
    </el-empty>
  </el-card>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { Back, Plus } from '@element-plus/icons-vue'
import Mock from '@/mock'
import { canCap } from '@/permissions'
import { enumLabel, fenToYuanText, taxRateText } from '@/quote-display'
import QuoteStatusTag from './components/QuoteStatusTag.vue'

const route = useRoute()
const router = useRouter()

/* 角色在挂载时取一次，与 ModuleShell / 其它页面同一口径 */
const meRole = (Mock.crmMe().data || {}).role
const can = (cap) => canCap(meRole, cap)

const enums = ref({ closeReason: [], oppStage: [] })
const opp = ref(null)
const loadError = ref(null)
const lead = ref(null)
const follows = ref([])

/* 报价记录：独立于商机主体加载 —— 报价查询失败不影响商机信息与阶段推进 */
const quotes = ref([])
const quotesLoading = ref(false)
const quotesError = ref('')
const quotesEmptyReason = ref('NO_DATA')
/* 报价的类型/状态中文名来自字典接口，不写死在前端；caliber 是金额口径（含税/默认税率） */
const quoteEnums = ref({ quoteTypes: [], statuses: [], caliber: null })

/** 金额列头小字：「含税价 · 6%」；caliber 没下发时只显示「含税价」 */
const amountCaliberText = computed(() => {
  const rate = taxRateText(quoteEnums.value.caliber)
  return rate ? `含税价 · ${rate}` : '含税价'
})

const normalStages = computed(() => (enums.value.oppStage || []).filter((s) => s.value !== 'LOSE'))
const stageIndex = computed(() => {
  if (!opp.value) return 0
  const i = normalStages.value.findIndex((s) => s.value === opp.value.stage)
  return i < 0 ? 0 : i
})
/** 只能往后推，不能跳回：阶段回退会让漏斗统计出现负增长 */
const nextStages = computed(() => {
  if (!opp.value) return []
  const cur = normalStages.value.findIndex((s) => s.value === opp.value.stage)
  return normalStages.value.slice(cur + 1)
})

const stageDlg = reactive({ visible: false, stage: '', amount: 0, expect_sign_date: '' })
const winDlg = reactive({ visible: false, amount: 0, expect_sign_date: '', contract_amount: 0, order_no: '' })
const loseDlg = reactive({ visible: false, lose_reason: '', close_remark: '' })

function reload() {
  const r = Mock.getOpportunity(Number(route.params.id))
  if (r.code !== 200) {
    /* 记下 code 与后端原文：403 是越界（权限提示），其它是「这条没了」（不存在） */
    loadError.value = { code: r.code, msg: r.msg }
    opp.value = null
    return
  }
  loadError.value = null
  opp.value = r.data.opp
  lead.value = r.data.lead
  follows.value = r.data.follows
  loadQuotes()
}

/** 该商机的报价单。与商机主体分开报错：报价挂了不该让整页变成「商机不存在」 */
function loadQuotes() {
  if (!opp.value || !can('quote.view')) return
  quotesLoading.value = true
  quotesError.value = ''
  quotesEmptyReason.value = 'NO_DATA'
  const r = Mock.listQuotesByOpportunity(opp.value.oppId)
  quotesLoading.value = false
  if (r.code !== 200) {
    quotes.value = []
    quotesError.value = r.msg
    return ElMessage.error(r.msg)
  }
  quotes.value = r.rows || []
  quotesEmptyReason.value = r.emptyReason || ''
}

function goNewQuote() {
  /* 客户编码/名称用商机上的派生字段（decorateOpp 给的 leadId / customerCode / customerName）。
     报价发生在建档之前，所以客户档案可能还不存在 —— 编码为空不是错误，
     不带编码、只带名称，让用户在报价表单里确认或手改（商机 9204 无关联线索就是这条路）。
     不要绕去 lead.customer_code：那是线索内部字段，线索侧改名这里就得跟着改。 */
  const query = { opportunityId: opp.value.oppId }
  if (opp.value.customerCode) query.customerCode = opp.value.customerCode
  if (opp.value.customerName) query.customerName = opp.value.customerName
  router.push({ path: '/quote/new', query })
}

function goQuote(row) {
  router.push({ name: 'quote-detail', params: { id: row.quoteNo } })
}

function openStage() {
  stageDlg.stage = nextStages.value.length ? nextStages.value[0].value : ''
  stageDlg.amount = opp.value.amount
  stageDlg.expect_sign_date = opp.value.expect_sign_date
  stageDlg.visible = true
}

function doStage() {
  const r = Mock.saveOpportunityStage(opp.value.oppId, {
    from_stage: opp.value.stage,
    stage: stageDlg.stage,
    amount: stageDlg.amount,
    expect_sign_date: stageDlg.expect_sign_date,
  })
  if (r.code !== 200) return ElMessage.warning(r.msg)
  ElMessage.success(r.msg)
  stageDlg.visible = false
  reload()
}

function openWin() {
  winDlg.amount = opp.value.amount
  winDlg.expect_sign_date = opp.value.sign_date || opp.value.expect_sign_date
  winDlg.contract_amount = opp.value.amount || 0
  winDlg.order_no = ''
  winDlg.visible = true
}

function doWin() {
  const r = Mock.winOpportunity(opp.value.oppId, {
    amount: winDlg.amount,
    expect_sign_date: winDlg.expect_sign_date,
    contract_amount: winDlg.contract_amount,
    order_no: winDlg.order_no,
  })
  if (r.code !== 200) return ElMessage.warning(r.msg)
  ElMessage.success(r.msg)
  winDlg.visible = false
  reload()
}

function openLose() {
  loseDlg.lose_reason = ''
  loseDlg.close_remark = ''
  loseDlg.visible = true
}

function doLose() {
  const r = Mock.loseOpportunity(opp.value.oppId, { lose_reason: loseDlg.lose_reason, close_remark: loseDlg.close_remark })
  if (r.code !== 200) return ElMessage.warning(r.msg)
  ElMessage.success(r.msg)
  loseDlg.visible = false
  reload()
}

function goList() {
  router.push('/opportunity')
}
function goLead() {
  router.push({ name: 'lead-detail', params: { id: lead.value.leadId } })
}

onMounted(() => {
  enums.value = Mock.enums().data
  /* 报价枚举只在能看到报价记录时取：没 quote.view 的角色调它必然 403，
     没必要为了「反正不显示」的数据弹一条报错 */
  if (can('quote.view')) {
    const qe = Mock.quoteEnums()
    if (qe.code !== 200) ElMessage.error(qe.msg)
    const qd = qe.data || {}
    quoteEnums.value = { quoteTypes: qd.quoteTypes || [], statuses: qd.statuses || [], caliber: qd.caliber || null }
  }
  reload()
})
</script>

<style scoped>
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.head__left {
  display: flex;
  align-items: center;
  gap: 10px;
}
.code {
  font-family: monospace;
  color: #909399;
}
.name {
  font-size: 16px;
  font-weight: 600;
}
.source {
  margin-top: 6px;
}
.actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.hint {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px dashed #ebeef5;
}
.tl__head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 4px;
}
/* 报价表空态：给一句「下一步做什么」，比默认的「暂无数据」有用 */
.quote-empty {
  padding: 22px 0 14px;
  color: var(--c-muted-2);
  font-size: 13px;
}
/* 「含税金额」列头两行：标题 + 口径小字（右对齐，跟列上的 align="right" 一致） */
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
