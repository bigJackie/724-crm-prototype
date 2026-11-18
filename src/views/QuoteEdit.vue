<template>
  <div>
    <!-- 载入失败：403（不在数据范围）与「单子没了」（Q-4001）必须分开说。
         都写成「不存在」会让人以为数据被删，跑去找管理员。 -->
    <el-card v-if="loadError" shadow="never" data-guide="quote-load-error">
      <el-result
        v-if="loadError.code === 403 || loadError.code === 401"
        icon="info"
        title="无权查看该报价单"
        :sub-title="loadError.msg"
      >
        <template #extra>
          <el-button type="primary" @click="goBack">返回报价单列表</el-button>
        </template>
      </el-result>
      <el-empty v-else :description="loadError.msg">
        <el-button @click="goBack">返回报价单列表</el-button>
      </el-empty>
    </el-card>

    <template v-else>
    <!-- ============ 头部：单号 + 状态 + 只读说明 ============ -->
    <el-card shadow="never" class="mb12" data-guide="quote-head">
      <div class="head">
        <div class="head__left">
          <span class="head__no mono">{{ isNew ? '新建报价单' : form.quoteNo }}</span>
          <QuoteStatusTag v-if="!isNew" :status="status" :label="statusLabel" />
          <el-tag v-else size="small" type="info" effect="plain">未保存</el-tag>
          <el-tag v-if="!isNew && form.oppNo" size="small" effect="plain">商机 {{ form.oppNo }}</el-tag>
        </div>
        <div class="head__right">
          <!-- 预览是客户拿到手的那张纸，草稿也要能看（发出去之前先自己看一眼） -->
          <el-button v-if="!isNew" size="small" :icon="View" @click="goPreview">预览 / 打印</el-button>
        </div>
      </div>

      <!-- 非草稿：全部只读。文案按状态区分 —— 「已发出」还能作废重开，
           终态（拒绝/转合同/过期/作废）说「不能修改」就够，不必再提作废 -->
      <el-alert
        v-if="!editable"
        class="readonly"
        :type="status === 'ISSUED' ? 'warning' : 'info'"
        :closable="false"
        show-icon
        :title="readonlyTitle"
      />
    </el-card>

    <!-- ============ ① 报价单信息 ============ -->
    <el-card shadow="never" class="mb12">
      <template #header><span class="card-head__title">报价单信息</span></template>

      <!-- 未关联商机：不拦保存（客户打电话问价时往往还没商机），但要让人知道后果 ——
           报价单的可见范围跟着商机走，不挂商机就只有创建人自己能看见 -->
      <el-alert
        v-if="editable && !form.opportunityId"
        class="mb12"
        type="info"
        :closable="false"
        title="未关联商机：保存后只有你本人能看到，销售要在自己列表看到需先关联商机"
        data-guide="quote-no-opp-tip"
      />
      <el-form ref="formRef" :model="form" :rules="rules" label-width="96px" data-guide="quote-form">
        <el-row :gutter="16">
          <el-col :xs="24" :sm="12" :md="6">
            <el-form-item label="报价类型" prop="quoteType">
              <el-select v-model="form.quoteType" :disabled="ro" style="width: 100%" @change="onTypeChange">
                <el-option v-for="t in enums.quoteTypes" :key="t.value" :label="t.label" :value="t.value" />
              </el-select>
            </el-form-item>
          </el-col>

          <el-col :xs="24" :sm="12" :md="6">
            <el-form-item label="服务主体" prop="companyId">
              <el-select v-model="form.companyId" :disabled="ro" style="width:100%" placeholder="选择报价抬头">
                <el-option v-for="c in companyOptions" :key="c.id" :label="c.name_cn" :value="c.id" />
              </el-select>
            </el-form-item>
          </el-col>

          <el-col :xs="24" :sm="12" :md="10">
            <el-form-item label="客户档案">
              <el-select
                v-model="form.customerCode"
                :disabled="ro"
                filterable
                remote
                clearable
                reserve-keyword
                :remote-method="searchCustomers"
                :loading="custLoading"
                placeholder="搜索客户名 / 编码（可留空，直接手输名称）"
                style="width: 100%"
                @change="onCustomerPick"
              >
                <el-option
                  v-for="c in custOptions"
                  :key="c.customerCode"
                  :label="`${c.customerName} · ${c.customerCode}`"
                  :value="c.customerCode"
                />
              </el-select>
            </el-form-item>
          </el-col>

          <el-col :xs="24" :sm="12" :md="8">
            <el-form-item label="客户名称" prop="customerName">
              <!-- 选了档案就锁名称：后端一律以档案名为准，允许两边不一致只会让人以为改成功了 -->
              <el-input
                v-model="form.customerName"
                :disabled="ro || !!form.customerCode"
                placeholder="客户未建档时手输（至少 2 字）"
              />
            </el-form-item>
          </el-col>

          <el-col :xs="24" :sm="12" :md="6">
            <el-form-item label="关联商机">
              <el-input :model-value="form.oppNo" readonly placeholder="从商机进来时自动带出" />
            </el-form-item>
          </el-col>

          <el-col :xs="24" :sm="12" :md="6">
            <el-form-item label="联系人">
              <el-input v-model="form.contactName" :disabled="ro" placeholder="选客户档案后自动带出，可改" />
            </el-form-item>
          </el-col>

          <el-col :xs="24" :sm="12" :md="6">
            <el-form-item label="联系电话">
              <el-input v-model="form.contactPhone" :disabled="ro" placeholder="可改" />
            </el-form-item>
          </el-col>

          <el-col :xs="24" :sm="12" :md="8">
            <el-form-item label="有效期">
              <!-- 一个区间控件，不是两个：半宽列里塞两个 date picker，每个只剩 90px，
                   实测只能显示到「2026」，用户根本看不出选的是哪天。
                   区间控件还自带「止期不早于起期」的约束，不用自己写比较 -->
              <el-date-picker
                v-model="validRange"
                type="daterange"
                value-format="YYYY-MM-DD"
                :disabled="ro"
                start-placeholder="起始"
                end-placeholder="截止"
                style="width: 100%"
              />
            </el-form-item>
          </el-col>

          <el-col :xs="24" :sm="12" :md="6">
            <el-form-item label="税率" prop="taxRateBp">
              <div class="rate">
                <el-input-number
                  v-model="taxPercent"
                  :disabled="ro"
                  :min="0"
                  :max="100"
                  :step="0.5"
                  :precision="2"
                  controls-position="right"
                  style="width: 100%"
                />
                <span class="rate__unit">%</span>
              </div>
            </el-form-item>
          </el-col>

          <el-col :xs="24" :sm="24" :md="10">
            <el-form-item label="备注">
              <el-input v-model="form.remark" :disabled="ro" type="textarea" :rows="1" maxlength="200" show-word-limit />
            </el-form-item>
          </el-col>
        </el-row>
      </el-form>
    </el-card>

    <!-- ============ ② 明细行 ============ -->
    <el-card shadow="never" class="mb12" data-guide="quote-lines">
      <template #header>
        <div class="card-head">
          <span class="card-head__title">明细</span>
          <div class="head-tools">
            <span class="muted">{{ form.lines.length }} 行 · 金额由取价引擎回填，不可手改</span>
            <span class="muted">整单系数</span>
            <el-input-number v-model="batchCoef" :min="10" :max="200" :step="5" :controls="false" :disabled="ro || !can('quote.price')" size="small" />
            <el-button size="small" :disabled="ro || !can('quote.price')" @click="applyBatchCoef">应用到所有行</el-button>
          </div>
        </div>
      </template>

      <!-- 行内错误条：算价失败不弹红字刷屏，就地说明是哪一行、哪个字段 -->
      <el-alert
        v-if="priceError"
        class="mb12"
        type="error"
        :closable="false"
        show-icon
        :title="priceError"
        data-guide="price-error"
      />
      <el-alert v-else-if="priceNotice" class="mb12" type="info" :closable="false" :title="priceNotice" />

      <!-- 没有改折扣权、但单子里已经有折扣：保存必然 403。
           与其让人点了才吃报错，不如一开始就把保存/发出禁掉并说清楚该找谁 -->
      <el-alert
        v-if="discountLocked"
        class="mb12"
        type="warning"
        :closable="false"
        show-icon
        title="该单包含折扣，需由销售或负责人保存；你仍可查看或删除"
        data-guide="discount-lock"
      />

      <el-table highlight-current-row
        :data="form.lines"
        size="small"
        border
        :row-key="(r) => r.uid"
        :row-class-name="lineRowClass"
      >
        <!-- —— 维保行 —— -->
        <template v-if="form.quoteType === 'MAINT'">
          <!-- 行类型：维保服务 / 备件。选项与配对表都来自后端 enums，
               页面不写「SPARE 只能配 SPARE」这种映射（写一份就是第二份字典） -->
          <el-table-column label="行类型" width="108">
            <template #default="{ row, $index }">
              <el-select
                :model-value="row.lineType"
                :disabled="ro"
                size="small"
                @change="(v) => onLineTypeChange(row, v, $index)"
              >
                <el-option v-for="t in maintLineTypes" :key="t.value" :label="t.label" :value="t.value" />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="型号" width="100">
            <template #default="{ row }">
              <!-- 格子里只放编码：列宽 100px，放「编码 · 名称」会被截成「H100 · Hoppe…」；
                   名称放在下拉项里，选的时候看得见，选完不需要它占位 -->
              <el-select v-model="row.modelCode" :disabled="ro" filterable placeholder="选择型号" size="small">
                <el-option
                  v-for="m in enums.models"
                  :key="m.modelCode"
                  :label="m.modelCode"
                  :value="m.modelCode"
                >
                  <span>{{ m.modelCode }}</span>
                  <span class="opt-extra">{{ m.modelName }}</span>
                </el-option>
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="使用年限" width="84">
            <template #default="{ row }">
              <el-input-number
                v-model="row.serviceYears"
                :disabled="ro"
                :min="1"
                :max="10"
                :step="1"
                :precision="0"
                size="small"
                controls-position="right"
                style="width: 100%"
              />
            </template>
          </el-table-column>
          <el-table-column label="档位" width="112">
            <template #default="{ row }">
              <el-select v-model="row.levelCode" :disabled="ro" placeholder="档位" size="small">
                <el-option v-for="l in levelsFor(row.lineType)" :key="l.code" :label="l.name" :value="l.code" />
              </el-select>
            </template>
          </el-table-column>
          <!-- 两列只读派生值：都由取价引擎算，页面不推 -->
          <el-table-column label="年限区间" width="80">
            <template #default="{ row }">
              <span class="derived">{{ ageBandLabel(pricedOf(row).ageBand) || '—' }}</span>
            </template>
          </el-table-column>
          <el-table-column label="适用费率" width="132">
            <template #default="{ row }">
              <span class="derived">{{ pricedOf(row).rateText || '—' }}</span>
            </template>
          </el-table-column>
        </template>

        <!-- —— 维修行 —— -->
        <template v-else>
          <el-table-column label="维修代码" min-width="240">
            <template #default="{ row }">
              <el-select v-model="row.repairCode" :disabled="ro" filterable placeholder="选择维修代码" size="small">
                <el-option
                  v-for="c in repairCodesFor(row)"
                  :key="c.repairCode"
                  :label="`${c.repairCode} · ${c.faultSymptom}`"
                  :value="c.repairCode"
                >
                  <span>{{ c.repairCode }} · {{ c.faultSymptom }}</span>
                  <span class="opt-extra">{{ fenToYuanText(c.stdPriceFen) }}</span>
                  <span v-if="c.demoValue" class="opt-demo">演示值</span>
                </el-option>
              </el-select>
              <span v-if="pricedOf(row).demoValue" class="demo-inline">演示值</span>
            </template>
          </el-table-column>
        </template>

        <el-table-column label="数量" width="80">
          <template #default="{ row }">
            <el-input-number
              v-model="row.quantity"
              :disabled="ro"
              :min="1"
              :max="9999"
              :step="1"
              :precision="0"
              size="small"
              controls-position="right"
              style="width: 100%"
            />
          </template>
        </el-table-column>
        <el-table-column label="折扣 %" width="96">
          <template #default="{ row }">
            <!-- 没有 quote.price 的角色只能按原价（100）：后端会直接 403，这里先禁掉，
                 不让助理对着一个必然失败的输入框反复试 -->
            <el-input-number
              v-model="row.coefficient"
              :disabled="ro || !can('quote.price')"
                :min="10"
                :max="200"
              :step="1"
              :precision="0"
              size="small"
              controls-position="right"
              style="width: 100%"
            />
            <el-popover v-if="!ro && can('quote.price')" placement="top" trigger="click" :width="250">
              <template #reference><el-button link type="primary" size="small">快捷系数</el-button></template>
              <div class="coef-shortcuts">
                <el-button size="small" @click="row.coefficient = defaultCoefficient">{{ defaultCoefficient }}%</el-button>
                <el-button v-for="tier in markupTiers" :key="tier" size="small" @click="row.coefficient = tier">+{{ tier - 100 }}%</el-button>
                <el-button v-for="value in [90,85,70]" :key="value" size="small" @click="row.coefficient = value">{{ value }}%</el-button>
              </div>
            </el-popover>
          </template>
        </el-table-column>
        <el-table-column label="议价理由" min-width="170">
          <template #default="{ row }">
            <el-input v-if="Number(row.coefficient) < 100" v-model="row.discountReason" :disabled="ro" size="small" maxlength="200" placeholder="折扣低于 100% 必填" />
            <span v-else class="muted">可选</span>
          </template>
        </el-table-column>
        <el-table-column label="行金额" width="112" align="right">
          <template #default="{ row }">
            <span :class="{ muted: !pricedOf(row).lineAmountFen }">{{ fenToYuanText(pricedOf(row).lineAmountFen) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="备注" min-width="88">
          <template #default="{ row }">
            <el-input v-model="row.remark" :disabled="ro" size="small" maxlength="60" placeholder="选填" />
          </template>
        </el-table-column>
        <!-- 只读态不出现这一列：留一列全是禁用按钮的「删除」比没有更让人困惑。
             可编辑时固定到右侧 —— 列一多就要横向滚动，删除按钮滚出去就找不到了 -->
        <el-table-column v-if="!ro" label="操作" width="64" align="center" fixed="right">
          <template #default="{ $index }">
            <el-button link type="danger" @click="removeLine($index)">删除</el-button>
          </template>
        </el-table-column>

        <!-- 表格最后一行就是「＋ 添加明细行」，不用另起一个工具栏 -->
        <template #append>
          <div v-if="!ro" class="add-row">
            <el-button link type="primary" :icon="Plus" @click="addLine">＋ 添加明细行</el-button>
            <span v-if="!can('quote.price')" class="muted add-row__tip">折扣需由销售或负责人录入</span>
          </div>
        </template>

        <template #empty>
          <div v-if="!ro" class="empty-lines">还没有明细行，点下方「＋ 添加明细行」开始录入。</div>
          <div v-else class="empty-lines">这张报价单没有明细行。</div>
        </template>
      </el-table>

      <div v-if="incompleteCount" class="muted incomplete">
        还有 {{ incompleteCount }} 行没填全（型号 / 档位 / 年限或维修代码），这几行暂不参与算价。
      </div>
    </el-card>

    <!-- ============ ③ 合计 ============ -->
    <el-card shadow="never" class="mb12" data-guide="quote-summary">
      <template #header>
        <div class="card-head">
          <span class="card-head__title">合计</span>
          <span class="muted">{{ caliberText }}</span>
        </div>
      </template>
      <div class="sum" :class="{ 'sum--stale': stale }">
        <div class="sum__row">
          <span class="sum__label">标准合计（折扣前）</span>
          <span class="sum__value">{{ fenToYuanText(summary.standardAmountTotalFen) }}</span>
        </div>
        <div class="sum__row">
          <span class="sum__label">优惠金额</span>
          <span class="sum__value">{{ fenToYuanText(summary.discountAmountFen) }}</span>
        </div>
        <div class="sum__row">
          <span class="sum__label">未税金额</span>
          <span class="sum__value">{{ fenToYuanText(summary.amountExclTaxFen) }}</span>
        </div>
        <div class="sum__row">
          <span class="sum__label">税额（{{ ratePercentText }}）</span>
          <span class="sum__value">{{ fenToYuanText(summary.taxFen) }}</span>
        </div>
        <div class="sum__row sum__row--total">
          <span class="sum__label">含税合计</span>
          <span class="sum__value sum__value--total">{{ fenToYuanText(summary.amountInclTaxFen) }}</span>
        </div>
        <div v-if="stale" class="sum__note">当前明细算价失败，上面是上次成功的结果。</div>
      </div>
    </el-card>

    <!-- ============ ④ 操作 ============ -->
    <el-card shadow="never" class="mb12">
      <div class="actions">
        <el-button @click="goBack">返回</el-button>
        <span class="actions__gap" />
        <template v-if="editable">
          <el-button v-if="!isNew && can('quote.delete')" type="danger" plain @click="doDelete">删除</el-button>
          <el-button :loading="saving" :disabled="!canPersist" @click="doSaveDraft">保存草稿</el-button>
          <el-button
            type="primary"
            :loading="issuing"
            :disabled="!can('quote.issue') || !canPersist || saving"
            @click="doIssue"
          >发出报价</el-button>
        </template>
      </div>
    </el-card>
    </template>
  </div>
</template>

<script setup>
/* 报价单编辑页 —— /quote/new（新建）与 /quote/:id（草稿编辑 / 只读查看）共用。
 *
 * 三条口径，改代码前先看：
 *  1. **金额一律来自后端**：行金额、合计、派生文案（年限区间 / 适用费率）全部读
 *     Mock.priceQuoteLines / getQuote 的返回值，页面只做 /100 与格式化。
 *     前端自己乘一遍的后果是「页面显示一个数、保存后库里另一个数」，这种 bug 极难查。
 *  2. **状态口径来自后端**：能不能改读 Mock.quoteActions(status).canEdit，再与 canCap 取与 ——
 *     状态机在 mock 层，页面不自己写 if (status === 'DRAFT')。
 *  3. **客户档案不是必填**：报价早于建档。有编码带编码，纯手输只带名称（后端会校验名称 ≥2 字）。
 */
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus, View } from '@element-plus/icons-vue'
import Mock from '@/mock'
import { canCap } from '@/permissions'
import { fenToYuanText, taxRateText } from '@/quote-display'
import QuoteStatusTag from './components/QuoteStatusTag.vue'

const route = useRoute()
const router = useRouter()

/* 角色在挂载时取一次，与其它页面同一口径 */
const meRole = (Mock.crmMe().data || {}).role
const can = (cap) => canCap(meRole, cap)

const isNew = computed(() => String(route.params.id || '') === 'new')

const enums = ref({ quoteTypes: [], lineTypes: [], levels: [], lineTypeLevels: null, quoteTypeLineTypes: null, models: [], repairCodes: [], statuses: [], rateAxis: null, caliber: null, policy: null })
const form = reactive({
  quoteNo: '',
  quoteType: 'MAINT',
  companyId: '',
  customerCode: '',
  customerName: '',
  opportunityId: null,
  oppNo: '',
  contactName: '',
  contactPhone: '',
  validFrom: '',
  validTo: '',
  taxRateBp: 600,
  remark: '',
  lines: [],
})
const status = ref('DRAFT')
const defaultCoefficient = computed(() => Number(enums.value.caliber?.defaultCoefficient || 100))
const companyOptions = computed(() => (enums.value.companies?.list || []).filter((x) => x.enabled !== false))
const markupTiers = computed(() => (enums.value.policy?.markup_tiers || []).filter((x) => Number(x) > 100).map(Number))
const batchCoef = ref(100)
const rowVersion = ref(null)
const formRef = ref(null)
const saving = ref(false)
const issuing = ref(false)
const loadError = ref(null)

/* 取价结果：行金额/派生文案按行 uid 存，汇总单放一份 —— 行数组本身不掺计算结果，
   否则「用户改输入」与「后端回填」会互相覆盖 */
const pricedMap = ref({})
const summary = ref({})
const priceError = ref('')
const priceNotice = ref('')
const stale = ref(false)
/* 后端 fail() 会带回 lineNo（结构化定位），据此把出错那行标红，不用去解析中文 msg */
const errorUid = ref('')

let uidSeq = 0
const nextUid = () => ++uidSeq

/* ---------- 日期 ---------- */
const todayStr = () => {
  const d = new Date()
  const p = (x) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
const addDays = (dateStr, n) => {
  const [y, m, d] = String(dateStr).split('-').map(Number)
  const dt = new Date(y, m - 1, d + n)
  const p = (x) => String(x).padStart(2, '0')
  return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`
}
/* 默认有效期天数只从后端取（quoteEnums().caliber.validDays），页面不再存第二份 30 天。
   取不到就不预填止期 —— 后端 saveQuote 会用同一个常量补齐，宁可让用户选，
   也不要页面先猜一个数、和后端算出来的不一致。 */
const defaultValidDays = () => {
  const d = Number(enums.value.caliber && enums.value.caliber.validDays)
  return Number.isInteger(d) && d > 0 ? d : 0
}

/* ---------- 权限与可编辑性 ---------- */
const act = computed(() => Mock.quoteActions(isNew.value ? 'DRAFT' : status.value))
const editable = computed(() => (isNew.value ? can('quote.create') : act.value.canEdit && can('quote.edit')))
const ro = computed(() => !editable.value)

/* 折扣死锁：没有 quote.price、但单子里已有折扣 → 保存/发出必然被后端 403。
   与其让人点了才吃报错，不如一开始就禁掉并说明该找谁（提示条见模板 data-guide="discount-lock"）。 */
const discountLocked = computed(() => {
  if (can('quote.price')) return false
  return form.lines.some((l) => Number(l.coefficient || 100) !== 100)
})
const canPersist = computed(() => editable.value && !discountLocked.value)

const statusLabel = computed(() => {
  const hit = (enums.value.statuses || []).find((s) => s.value === status.value)
  return hit ? hit.label : status.value
})
const readonlyTitle = computed(() =>
  status.value === 'ISSUED'
    ? '已发出的报价单不能修改，需要改请先作废后重开。'
    : `这张报价单当前是「${statusLabel.value}」，不能修改。`
)

/* ---------- 税率：bps ⇄ 百分数 ---------- */
/* 只做单位换算（1% = 100bp），不是业务计算；金额一律走后端 */
const taxPercent = computed({
  get: () => Number((Number(form.taxRateBp || 0) / 100).toFixed(2)),
  set: (v) => { form.taxRateBp = Math.round(Number(v || 0) * 100) },
})
const ratePercentText = computed(() => `${Number((Number(form.taxRateBp || 0) / 100).toFixed(2))}%`)
const caliberText = computed(() => {
  const rate = taxRateText(enums.value.caliber)
  return rate ? `行金额为含税价，税额按 ${rate} 从含税价倒拆` : '行金额为含税价，税额从含税价倒拆'
})

/* ---------- 枚举派生 ---------- */
/* 档位按「行类型 → 允许档位」过滤：配对表由后端 quoteEnums().lineTypeLevels 给出
   （维保行 STANDARD/PRO/MAX、备件行只能 SPARE、维修行没有档位）。
   页面读同一份数据，就不存在「页面允许、后端必拒」的组合。
   lineTypeLevels 缺失（老接口）时退化成「排除 SPARE」，不让下拉变成空。 */
/** 维保单可选的行类型：由后端 quoteTypeLineTypes 决定，页面不写死（维修单只有 REPAIR_ITEM，
 *  那一列整列不渲染，所以这里只服务维保单） */
const maintLineTypes = computed(() => {
  const allow = (enums.value.quoteTypeLineTypes || {})[form.quoteType] || []
  return (enums.value.lineTypes || []).filter((t) => allow.indexOf(t.value) >= 0)
})

/**
 * 切换某一行的行类型。
 * 关键点：**不静默改档位**。档位与行类型是配对关系（维保服务 STANDARD/PRO/MAX、备件只能 SPARE），
 * 切换后原档位若不合法，就清空它并明说「为什么清了、该重新选什么」——
 * 悄悄替用户换成合法值，会让金额跟着变而他不知道发生了什么。
 */
function onLineTypeChange(row, next, index) {
  if (!next || row.lineType === next) return
  row.lineType = next
  const allow = (enums.value.lineTypeLevels || {})[next] || []
  if (row.levelCode && allow.indexOf(row.levelCode) < 0) {
    const names = (enums.value.levels || [])
      .filter((l) => allow.indexOf(l.code) >= 0)
      .map((l) => l.name)
    const typeName = (enums.value.lineTypes || []).filter((t) => t.value === next).map((t) => t.label)[0] || next
    row.levelCode = ''
    ElMessage.warning(
      `第 ${index + 1} 行已切成「${typeName}」，原档位不适用，已清空；`
      + `请重新选择档位（${names.join(' / ') || '无可用档位'}）`
    )
  }
}

function levelsFor(lineType) {
  const allow = (enums.value.lineTypeLevels || {})[lineType]
  if (allow) return (enums.value.levels || []).filter((l) => allow.indexOf(l.code) >= 0)
  return (enums.value.levels || []).filter((l) => l.code !== 'SPARE')
}

function repairCodesFor(row) {
  return (enums.value.repairCodes || []).filter((code) => code.scope !== 'MODEL' || code.modelCode === row.modelCode)
}

/* 取价引擎回的 ageBand 是 AGE_1_3 这种 code，中文名从字典 rateAxis.ageBands 取 ——
   在页面里写一张 code→「1–3 年」的表就是第二份字典，加区间时会漏 */
const ageBandLabel = (code) => {
  if (!code) return ''
  const hit = ((enums.value.rateAxis && enums.value.rateAxis.ageBands) || []).find((b) => b.code === code)
  return hit ? hit.label : code
}

/* ---------- 客户档案：远程搜索 + 回填 ---------- */
const custOptions = ref([])
const custLoading = ref(false)
const custCache = new Map()

async function searchCustomers(keyword) {
  custLoading.value = true
  const r = Mock.listCustomers({ keyword: keyword || '', pageNum: 1, pageSize: 20 })
  custLoading.value = false
  if (r.code !== 200) {
    custOptions.value = []
    return ElMessage.error(r.msg)
  }
  custOptions.value = r.rows || []
  custOptions.value.forEach((c) => custCache.set(c.customerCode, c))
}

function onCustomerPick(code) {
  if (!code) return
  const c = custCache.get(code)
  if (!c) return
  form.customerName = c.customerName || ''
  /* 联系人/电话只在空着时回填：用户已经手填的不要被覆盖 */
  if (!form.contactName) form.contactName = c.contactName || ''
  if (!form.contactPhone) form.contactPhone = c.contactPhone || ''
}

/* ---------- 明细行 ---------- */
const defaultLineType = () => (form.quoteType === 'REPAIR' ? 'REPAIR_ITEM' : 'MAINT_SERVICE')

function newLine() {
  const repair = form.quoteType === 'REPAIR'
  return {
    uid: nextUid(),
    lineType: defaultLineType(),
    modelCode: '',
    serviceYears: repair ? null : 1,
    /* 档位给个默认值：STANDARD 是基础档，多半人就用它；留空会让人以为忘了选 */
    levelCode: repair ? '' : 'STANDARD',
    repairCode: '',
    quantity: 1,
    coefficient: defaultCoefficient.value,
    discountReason: '',
    remark: '',
  }
}

function addLine() {
  form.lines.push(newLine())
}

function applyBatchCoef() {
  const value = Number(batchCoef.value)
  if (!Number.isFinite(value) || value < 10 || value > 200) return ElMessage.error('系数须在 10%–200% 之间')
  form.lines.forEach((line) => { line.coefficient = value })
  ElMessage.success(`已将整单系数填充为 ${value}%`)
}

async function removeLine(index) {
  try {
    await ElMessageBox.confirm('确认删除这条报价明细？', '删除报价明细', { type: 'warning', confirmButtonText: '确认删除', confirmButtonClass: 'el-button--danger', cancelButtonText: '取消' })
    form.lines.splice(index, 1)
  } catch {}
}

/* 行「齐没齐」：没齐的行不发去算价（后端会按行号报错，一个空行就让整单算不出钱）。
   这不是业务校验，只是为了不在用户还没选型号时就弹「第 1 行必须给 modelCode」。 */
const isRowReady = (row) => (form.quoteType === 'REPAIR'
  ? !!row.repairCode
  : !!row.modelCode && !!row.levelCode && Number.isInteger(Number(row.serviceYears)))

const incompleteCount = computed(() => form.lines.filter((r) => !isRowReady(r)).length)

const toPayloadLine = (row) => {
  const base = {
    lineType: row.lineType || defaultLineType(),
    quantity: row.quantity,
    coefficient: row.coefficient,
    discountReason: row.discountReason || '',
    remark: row.remark,
  }
  if (form.quoteType === 'REPAIR') return { ...base, repairCode: row.repairCode }
  return { ...base, modelCode: row.modelCode, serviceYears: row.serviceYears, levelCode: row.levelCode }
}

const pricedOf = (row) => pricedMap.value[row.uid] || {}
const lineRowClass = ({ row }) => (row.uid === errorUid.value ? 'row--error' : '')

/* ---------- 实时算价：debounce 300ms ---------- */
let priceTimer = null
let priceSeq = 0

function schedulePrice() {
  if (priceTimer) clearTimeout(priceTimer)
  priceTimer = setTimeout(runPrice, 300)
}

function runPrice() {
  const sent = form.lines.filter(isRowReady)
  const seq = ++priceSeq
  let r
  try {
    r = Mock.priceQuoteLines({
      quoteType: form.quoteType,
      taxRateBp: form.taxRateBp,
      lines: sent.map(toPayloadLine),
    })
  } catch (e) {
    /* 接口没上线是开发期问题，不该让整页白屏：退化成行内提示，其余功能照常 */
    priceError.value = `算价服务不可用：${e && e.message ? e.message : e}`
    stale.value = true
    return
  }
  if (seq !== priceSeq) return

  if (r.code !== 200) {
    /* 行内一条就够，不弹 toast：用户正在连续改行，弹窗会糊满屏 */
    priceError.value = r.msg
    pricedMap.value = {}
    stale.value = true
    const bad = r.lineNo ? sent[Number(r.lineNo) - 1] : null
    errorUid.value = bad ? bad.uid : ''
    return
  }
  priceError.value = ''
  errorUid.value = ''
  stale.value = false
  const data = r.data || {}
  const map = {}
  ;(data.lines || []).forEach((l, i) => {
    const row = sent[i]
    if (row) map[row.uid] = l
  })
  pricedMap.value = map
  summary.value = data.summary || {}
  priceNotice.value = data.priceNotice || ''
}

/* 明细结构变化（增删行）要立刻重算；字段变化走 debounce */
watch(() => form.lines.length, () => schedulePrice())
watch(
  () => form.lines.map((l) => [l.lineType, l.modelCode, l.serviceYears, l.levelCode, l.repairCode, l.quantity, l.coefficient, l.discountReason].join('|')).join('~'),
  () => schedulePrice()
)
watch(() => form.taxRateBp, () => schedulePrice())

/* ---------- 类型切换：会清空明细，先确认 ---------- */
/* el-select 的 @change 是在 v-model 已经改成新值之后才触发的 ——
   所以「上一个值」不能从 form.quoteType 取（那时候它已经是新值了，回滚等于没回滚）。
   单独记一个「已确认生效的类型」，取消时回滚到它。 */
const settledType = ref('MAINT')

function onTypeChange(next) {
  if (!form.lines.length) {
    applyType(next)
    return
  }
  ElMessageBox.confirm('切换报价类型会清空现有明细行，是否继续？', '切换报价类型', {
    type: 'warning',
    confirmButtonClass: 'el-button--danger', confirmButtonText: '继续切换',
    cancelButtonText: '取消',
  })
    .then(() => applyType(next))
    .catch(() => {
      form.quoteType = settledType.value
    })
}

function applyType(next) {
  form.quoteType = next
  settledType.value = next
  form.lines = []
  pricedMap.value = {}
  priceError.value = ''
  schedulePrice()
}

/* ---------- 校验 ---------- */
const rules = {
  quoteType: [{ required: true, message: '请选择报价类型', trigger: 'change' }],
  customerName: [
    {
      validator: (_rule, value, cb) => {
        /* 有档案就不看手输名（后端以档案名为准）；没有档案则名称必填 ≥2 字 */
        if (form.customerCode) return cb()
        if (String(value || '').trim().length < 2) return cb(new Error('客户名称必填（至少 2 个字），也可从客户档案选择'))
        return cb()
      },
      trigger: 'blur',
    },
  ],
  taxRateBp: [
    {
      validator: (_rule, value, cb) => {
        const v = Number(value)
        if (!Number.isInteger(v) || v < 0 || v > 10000) return cb(new Error('税率必须是 0–100% 之间'))
        return cb()
      },
      trigger: 'change',
    },
  ],
}

/* 有效期控件 ⇄ 单据字段：控件收一个数组，单据存起止两个字段（后端契约是 validFrom/validTo） */
const validRange = computed({
  get: () => (form.validFrom && form.validTo ? [form.validFrom, form.validTo] : []),
  set: (v) => {
    form.validFrom = (v && v[0]) || ''
    form.validTo = (v && v[1]) || ''
  },
})

/* ---------- 载入 ---------- */
function loadEnums() {
  const r = Mock.quoteEnums()
  if (r.code !== 200) {
    loadError.value = { code: r.code, msg: r.msg }
    return ElMessage.error(r.msg)
  }
  const d = r.data || {}
  enums.value = {
    quoteTypes: d.quoteTypes || [],
    lineTypes: d.lineTypes || [],
    levels: d.levels || [],
    lineTypeLevels: d.lineTypeLevels || null,
    quoteTypeLineTypes: d.quoteTypeLineTypes || null,
    models: d.models || [],
    repairCodes: d.repairCodes || [],
    statuses: d.statuses || [],
    rateAxis: d.rateAxis || null,
    caliber: d.caliber || null,
    companies: d.companies || { list: [], defaultId: '' },
  }
  if (!form.companyId) form.companyId = d.companies?.defaultId || ''
  /* 税率默认值只能来自后端 caliber，页面写死 600 就是第二个事实来源 */
  form.taxRateBp = Number((d.caliber && d.caliber.defaultTaxRateBp) || 600)
}

/** 重新读一次单据：保存/发出之后必须走这里。
 *  原因：router-view 的 key 是 path，同一张单保存前后 path 不变，组件不会重建，
 *  不主动同步就会出现「发出成功但页面还显示可编辑」和「第二次保存撞乐观锁」。 */
function loadQuote(quoteNo) {
  const no = String(quoteNo || route.params.id || '')
  const r = Mock.getQuote(no)
  if (r.code !== 200) {
    /* 记 code：403 是权限（不在数据范围），其它是「没了 / 已删」，页面要分开渲染 */
    loadError.value = { code: r.code, msg: r.msg }
    return ElMessage.error(r.msg)
  }
  loadError.value = null
  fillForm(r.data || {})
  runPrice()
}

function showQuoteMutationError(result) {
  if (result.bizCode === 'Q-4002' || result.bizCode === 'Q-4003') {
    form.customerCode = ''
    custOptions.value = []
    return ElMessage.warning(`${result.msg}；请重新选择有效客户，客户名称快照已保留。`)
  }
  if (result.bizCode === 'Q-4004' || result.bizCode === 'Q-4005') {
    if (form.quoteNo) loadQuote(form.quoteNo)
    return ElMessage.warning(`${result.msg}；已刷新报价单状态。`)
  }
  return ElMessage.error(result.msg)
}

function fillForm(q) {
  form.quoteNo = q.quoteNo
  form.quoteType = q.quoteType
  form.companyId = q.companyId || q.companySnapshot?.id || enums.value.companies?.defaultId || ''
  settledType.value = q.quoteType
  form.customerCode = q.customerCode || ''
  form.customerName = q.customerName || ''
  form.opportunityId = q.opportunityId || null
  form.oppNo = q.oppNo || ''
  form.contactName = q.contactName || ''
  form.contactPhone = q.contactPhone || ''
  form.validFrom = q.validFrom || todayStr()
  form.validTo = q.validTo || (defaultValidDays() ? addDays(form.validFrom, defaultValidDays()) : '')
  form.taxRateBp = Number(q.taxRateBp || 600)
  form.remark = q.remark || ''
  status.value = q.status
  rowVersion.value = q.rowVersion
  form.lines = (q.lines || []).map((l) => ({
    uid: nextUid(),
    lineType: l.lineType,
    modelCode: l.modelCode || '',
    serviceYears: l.serviceYears == null ? null : l.serviceYears,
    levelCode: l.levelCode || '',
    repairCode: l.repairCode || '',
    quantity: l.quantity,
    coefficient: Number(l.coefficient || 100),
    discountReason: l.discountReason || '',
    remark: l.remark || '',
  }))
  /* 老单据的客户若不在当前选项里，补一条占位选项，否则下拉显示成空编码 */
  if (form.customerCode) {
    custCache.set(form.customerCode, {
      customerCode: form.customerCode,
      customerName: form.customerName,
      contactName: form.contactName,
      contactPhone: form.contactPhone,
    })
    custOptions.value = [{ customerCode: form.customerCode, customerName: form.customerName }]
  }
}

/** 新建态：从商机进来时带出商机号与客户，其余留空 */
function applyQueryPrefill() {
  const oppId = route.query.opportunityId
  if (!oppId) {
    /* 没有商机也能建单（客户可能还没建档、也没有商机），不是错误 */
    if (route.query.customerName) form.customerName = String(route.query.customerName)
    if (route.query.customerCode) {
      form.customerCode = String(route.query.customerCode)
      onCustomerPick(form.customerCode)
    }
    return
  }
  const r = Mock.getOpportunity(Number(oppId))
  if (r.code !== 200) {
    ElMessage.error(r.msg)
    return
  }
  const opp = r.data.opp
  form.opportunityId = opp.oppId
  form.oppNo = opp.opp_no
  /* 商机上的客户是派生字段（可能为空串：这条商机没有关联线索）。
     编码为空不算错误 —— 只带名称，让用户在这里确认或手改 */
  form.customerCode = String(route.query.customerCode || opp.customerCode || '')
  form.customerName = String(route.query.customerName || opp.customerName || '')
  if (form.customerCode) onCustomerPick(form.customerCode)
}

/* ---------- 保存 / 发出 / 删除 ---------- */
/**
 * 组装 saveQuote 的入参。
 *
 * ★★ `rowVersion` 那两行**不能删**：更新（有 quoteNo）时后端要求必带版本号，
 *    缺了直接 500 Q-1004「更新必须携带 rowVersion」。版本号由 getQuote 给，
 *    且每次保存成功后要重新取（见 loadQuote 的注释），否则下次保存就是旧号、撞乐观锁 Q-2002。
 *    重构这个函数时「顺手删掉一行」是最容易犯的错。
 *
 * 金额类字段一律不传：后端按明细重算，传了也不认（页面显示的钱与落库的钱同源）。
 */
function buildPayload() {
  const payload = {
    quoteType: form.quoteType,
    companyId: form.companyId,
    taxRateBp: form.taxRateBp,
    validFrom: form.validFrom,
    validTo: form.validTo,
    contactName: form.contactName,
    contactPhone: form.contactPhone,
    remark: form.remark,
    /* 客户：有编码传编码（后端以档案为准），没有编码只传名称 */
    customerName: form.customerName,
    lines: form.lines.map(toPayloadLine),
  }
  if (form.customerCode) payload.customerCode = form.customerCode
  if (!isNew.value) {
    payload.quoteNo = form.quoteNo
    /* 乐观锁：不带 → Q-1004；带旧号 → Q-2002。见函数头注释，别删 */
    if (rowVersion.value != null) payload.rowVersion = rowVersion.value
  }
  if (form.opportunityId) payload.opportunityId = form.opportunityId
  return payload
}

async function validateAll() {
  if (!formRef.value) return true
  try {
    await formRef.value.validate()
    return true
  } catch (e) {
    return false
  }
}

async function doSaveDraft() {
  if (!(await validateAll())) return
  saving.value = true
  const r = Mock.saveQuote(buildPayload())
  saving.value = false
  if (r.code !== 200) return showQuoteMutationError(r)
  ElMessage.success(r.msg)
  if (isNew.value) {
    /* 新建成功后切到该单的编辑地址：不切的话再点一次保存会又建一张新单。
       路径变化 → 组件重建 → 从服务端读到刚存的结果 */
    router.replace(`/quote/${r.data.quoteNo}`)
  } else {
    /* 同一路径不会重建：手动重载，否则 rowVersion 停在旧值，下次保存会被乐观锁拦下 */
    loadQuote(r.data.quoteNo)
  }
}

async function doIssue() {
  if (!form.lines.length) return ElMessage.warning('还没有明细行，不能发出')
  if (!(await validateAll())) return
  try {
    await ElMessageBox.confirm(
      '发出后不可修改（需要修改只能作废后重开），客户看到的金额以本次发出为准。确认发出？',
      '发出报价',
      { type: 'warning', confirmButtonText: '确认发出', cancelButtonText: '取消' }
    )
  } catch (e) {
    return
  }
  issuing.value = true
  /* 先保存再发出：草稿上的改动不发一次保存就会丢，用户以为发的是最新版 */
  const saved = Mock.saveQuote(buildPayload())
  if (saved.code !== 200) {
    issuing.value = false
    return showQuoteMutationError(saved)
  }
  const r = Mock.issueQuote(saved.data.quoteNo)
  if (r.code !== 200) {
    issuing.value = false
    return showQuoteMutationError(r)
  }
  ElMessage.success(r.msg)
  if (isNew.value) {
    router.replace(`/quote/${saved.data.quoteNo}`)
  } else {
    /* 发出后必须立刻转只读：路径没变、组件不重建，只能主动重载 */
    loadQuote(saved.data.quoteNo)
  }
  issuing.value = false
}

function doDelete() {
  ElMessageBox.confirm(
    `删除后这张报价单不再出现在列表里。确认删除 ${form.quoteNo}？`,
    '删除报价单',
    { type: 'warning', confirmButtonClass: 'el-button--danger', confirmButtonText: '确认删除', cancelButtonText: '取消' }
  )
    .then(() => {
      const r = Mock.deleteQuote(form.quoteNo)
      if (r.code !== 200) return showQuoteMutationError(r)
      ElMessage.success(r.msg)
      router.push('/opportunity?tab=quotes')
    })
    .catch(() => {})
}

function goPreview() {
  router.push(`/quote/${form.quoteNo}/preview`)
}

function goBack() {
  router.push('/opportunity?tab=quotes')
}

onMounted(() => {
  loadEnums()
  if (isNew.value) {
    form.validFrom = todayStr()
    form.validTo = defaultValidDays() ? addDays(form.validFrom, defaultValidDays()) : ''
    applyQueryPrefill()
    searchCustomers('')
    /* 新建页一进来就算一次：合计区显示 ¥0.00 也是后端返回的（不靠前端拼 0） */
    runPrice()
  } else {
    loadQuote()
  }
})
</script>

<style scoped>
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.head__left {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.head__no {
  font-size: 16px;
  font-weight: 600;
  letter-spacing: -0.01em;
}
.head__right {
  font-size: 12px;
}
.readonly {
  margin-top: 12px;
}
.rate {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
}
.rate__unit {
  color: var(--c-muted);
  font-size: 12.5px;
}
.derived {
  color: var(--c-muted);
  font-size: 12px;
}
/* 取价失败的那一行：左边一条红标 + 淡红底，滚到哪里都能一眼找到 */
:deep(.row--error) td {
  background: var(--c-danger-50);
}
:deep(.row--error) td:first-child {
  box-shadow: inset 3px 0 0 var(--c-danger);
}
.demo-inline {
  margin-left: 6px;
  font-size: 11px;
  color: var(--c-muted-2);
}
.opt-extra {
  float: right;
  color: var(--c-muted-2);
  font-size: 12px;
}
.opt-demo {
  margin-left: 6px;
  color: var(--c-muted-2);
  font-size: 11px;
}
/* 「＋ 添加明细行」占满整行，视觉上就是表格最后一行 */
.add-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 12px;
}
.add-row__tip {
  font-size: 12px;
}
.empty-lines {
  padding: 18px 0;
  color: var(--c-muted-2);
  font-size: 13px;
}
.incomplete {
  margin-top: 10px;
}
/* 合计：右侧数字列对齐，含税合计大字压轴 */
.sum {
  max-width: 420px;
  margin-left: auto;
}
.sum__row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding: 5px 0;
}
.sum__label {
  color: var(--c-muted);
  font-size: 12.5px;
}
.sum__value {
  font-variant-numeric: tabular-nums;
  color: var(--c-ink);
  font-size: 13.5px;
}
.sum__row--total {
  margin-top: 6px;
  padding-top: 10px;
  border-top: 1px solid var(--c-line-2);
}
.sum__value--total {
  font-size: 22px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--c-ink);
}
/* 算价失败时整块标灰：数字还在，但明示「这不是当前明细的结果」 */
.sum--stale .sum__value,
.sum--stale .sum__label {
  color: var(--c-muted-2);
}
.sum__note {
  margin-top: 8px;
  font-size: 11.5px;
  color: var(--c-warn-text);
  text-align: right;
}
.actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.actions__gap {
  flex: 1;
}
.head-tools { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.head-tools :deep(.el-input-number) { width: 82px; }
.coef-shortcuts { display: flex; flex-wrap: wrap; gap: 6px; }
</style>
