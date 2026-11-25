<template>
  <div>
    <el-dialog append-to-body :model-value="true" title="新增线索" width="min(920px, 92vw)"
      class="lead-create-dialog" :close-on-click-modal="false"
      :close-on-press-escape="!dupVisible && !custDup.visible && !discarding" :before-close="requestClose">
      <el-form ref="formRef" :model="form" :rules="rules" label-position="top" class="create-form" data-guide="create-form">
        <!-- ① 基本信息 -->
        <el-divider content-position="left">基本信息</el-divider>
        <el-row :gutter="16">
          <el-col :xs="24" :sm="12" :md="8">
            <el-form-item label="客户/公司名称" prop="customerName">
              <el-input v-model="form.customerName" placeholder="工商全称或常用简称" @blur="checkDup" />
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12" :md="8">
            <el-form-item label="联系人" prop="contactName">
              <el-input v-model="form.contactName" />
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12" :md="8">
            <!-- 联系方式：先选类型再填值。
                 文档 5.1 的必填项是「联系方式（电话/邮箱/微信至少一项）」，是一个字段而不是三个，
                 拆三个输入框会让「填了哪个算数」变得含糊，也容易只填一半。 -->
            <el-form-item label="联系方式" required data-field="contact-value" :error="contactError">
              <div class="contact-row">
                <el-select v-model="form.contactType" class="contact-row__type" @change="onContactTypeChange">
                  <el-option v-for="c in contactTypes" :key="c.value" :label="c.label" :value="c.value" />
                </el-select>
                <el-input
                  v-model="form.contactValue"
                  class="contact-row__value"
                  :placeholder="contactPlaceholder"
                  @blur="onContactBlur"
                />
              </div>
              <!-- 查客户的结果要一直看得见：只在弹窗里选过、表单上没痕迹，
                   下一个人回头看不知道这条线索关联了哪家客户 -->
              <div v-if="custChoice" class="cust-choice">
                <el-tag v-if="custChoice === 'SAME'" size="small" type="success" effect="plain">
                  已关联客户 {{ linkedCustomerCode }}
                </el-tag>
                <el-tag v-else size="small" type="info" effect="plain">已确认为不同客户</el-tag>
                <el-button link type="primary" size="small" @click="custDup.visible = true">重新确认</el-button>
              </div>
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12" :md="8">
            <el-form-item label="统一社会信用代码">
              <el-input v-model="form.credit_code" placeholder="用于查重（选填）" />
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12" :md="8">
            <el-form-item label="来访方式">
              <el-select v-model="form.visitType" style="width: 100%">
                <el-option v-for="v in visitTypes" :key="v.value" :label="v.label" :value="v.value" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12" :md="8">
            <el-form-item label="意向业务">
              <el-input v-model="form.businessType" placeholder="如：整机维保 / 单卡维修" />
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12" :md="8">
            <el-form-item label="意向度">
              <el-select v-model="form.intent_level" clearable placeholder="可选" style="width: 100%">
                <el-option v-for="i in enums.intentLevels" :key="i.value" :label="i.label" :value="i.value" />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>

        <!-- ② 来源与活动 -->
        <el-divider content-position="left">来源与活动</el-divider>
        <el-row :gutter="16">
          <!-- 一级 → 二级 → 活动 做成一个级联：字典里二级有 parent、活动挂二级，
               并排三个下拉能选出不存在的组合，级联从交互上杜绝 -->
          <el-col :xs="24" :sm="24" :md="16">
            <el-form-item label="来源渠道" prop="source_l1">
              <SourceCascader
                class="source-field"
                v-model="sourcePath"
                :l1="enums.sourceL1"
                :l2="enums.sourceL2"
                :activities="activityList"
                placeholder="请选择来源渠道"
              />
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12" :md="8">
            <el-form-item label="获取时间" prop="acquisition_time">
              <el-date-picker
                v-model="form.acquisition_time"
                type="datetime"
                value-format="YYYY-MM-DD HH:mm:ss"
                style="width: 100%"
                placeholder="可早于录入时间"
              />
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12" :md="8">
            <el-form-item label="接待单号">
              <el-input v-model="form.reception_no" placeholder="400 来电与 1.0 接待大厅对账用（选填）" />
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12" :md="8">
            <el-form-item label="所属行业" prop="industry">
              <el-select v-model="form.industry" style="width: 100%">
                <el-option v-for="i in enums.industry" :key="i.value" :label="i.label" :value="i.value" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12" :md="8">
            <el-form-item label="省 / 市" prop="province_code">
              <div class="region-row">
                <el-select v-model="form.province_code" placeholder="省" style="flex: 1" @change="form.city_code = ''">
                  <el-option v-for="p in enums.regions" :key="p.value" :label="p.label" :value="p.value" />
                </el-select>
                <el-select v-model="form.city_code" placeholder="市" clearable style="flex: 1">
                  <el-option v-for="c in cityOptions" :key="c.value" :label="c.label" :value="c.value" />
                </el-select>
              </div>
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12" :md="8">
            <el-form-item label="详细地址">
              <el-input v-model="form.area" placeholder="区/街道" />
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12" :md="8">
            <el-form-item label="客户类型">
              <el-select
                v-model="form.customer_type"
                clearable
                :placeholder="enums.customerTypes.length ? '可选' : '字典未配置'"
                style="width: 100%"
              >
                <el-option v-for="c in enums.customerTypes" :key="c.value" :label="c.label" :value="c.value" />
              </el-select>
              <router-link v-if="!enums.customerTypes.length" to="/settings" class="cfg-link">去维护</router-link>
            </el-form-item>
          </el-col>
        </el-row>

        <!-- ③ 需求描述 -->
        <el-divider content-position="left">需求描述</el-divider>
        <el-row :gutter="16">
          <el-col :span="24">
            <el-form-item label="客户需求" prop="demand_desc">
              <el-input
                v-model="form.demand_desc"
                type="textarea"
                :rows="4"
                maxlength="500"
                show-word-limit
                placeholder="需求、规模和期望时间"
              />
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12" :md="8" data-guide="create-extra">
            <el-form-item label="设备类型">
              <el-input v-model="form.device_type" placeholder="如：H800 整机 / A100 服务器" />
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12" :md="8">
            <el-form-item label="客户规模">
              <el-input v-model="form.customer_scale" placeholder="如：100-500 人 / 年营收 1-5 亿" />
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12" :md="8">
            <el-form-item label="需求紧迫度">
              <el-select v-model="form.urgency" clearable placeholder="可选" style="width: 100%">
                <el-option v-for="u in urgencyOptions" :key="u.value" :label="u.label" :value="u.value" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12" :md="8">
            <el-form-item label="预计采购时间">
              <el-date-picker v-model="form.expect_purchase_time" type="date" value-format="YYYY-MM-DD" style="width: 100%" />
            </el-form-item>
          </el-col>
          <el-col :span="24">
            <el-form-item label="备注">
              <el-input v-model="form.remark" type="textarea" :rows="2" />
            </el-form-item>
          </el-col>
        </el-row>

        <!-- ④ 待补全（仅缺项时出现） -->
        <template v-if="missing.length">
          <el-divider content-position="left">待补全安排</el-divider>
          <el-row :gutter="16">
            <el-col :xs="24" :sm="12" :md="8">
              <el-form-item label="补全责任人" required data-field="incomplete-owner">
                <el-select v-model="form.incomplete_owner_id" style="width: 100%">
                  <el-option v-for="s in marketStaff" :key="s.userId" :label="`${s.name}（${s.dept}）`" :value="s.userId" />
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :xs="24" :sm="12" :md="8">
              <!-- 补全时限选填：只定责任人、不定时间是常见的（「先让人去问，问到再定时间」），
                   强制填时间只会逼人随手填一个假的 -->
              <el-form-item label="补全时限">
                <el-date-picker
                  v-model="form.incomplete_deadline"
                  type="datetime"
                  value-format="YYYY-MM-DD HH:mm:ss"
                  style="width: 100%"
                  placeholder="选填"
                />
              </el-form-item>
            </el-col>
          </el-row>
        </template>

      </el-form>
      <template #footer>
        <el-button @click="requestClose">取消</el-button>
        <el-button :loading="saving" @click="submit(true)">保存并继续登记</el-button>
        <el-button type="primary" :loading="saving" data-guide="create-submit" @click="submit(false)">保存</el-button>
      </template>
    </el-dialog>

    <!-- 查重命中：只提示，不拦截 -->
    <el-dialog append-to-body v-model="dupVisible" title="疑似重复线索" width="min(620px, 92vw)">
      <el-table highlight-current-row :data="dupList" size="small" border>
        <el-table-column prop="leadCode" label="线索编号" width="100" />
        <el-table-column label="客户名称" min-width="180" show-overflow-tooltip>
          <template #default="{ row }"><LeadNameCell :row="row" /></template>
        </el-table-column>
        <el-table-column prop="ownerName" label="负责人" width="90" />
        <el-table-column prop="statusName" label="状态" width="90" />
        <el-table-column prop="lastFollowTime" label="最近跟进" width="150" />
      </el-table>
      <template #footer>
        <el-button @click="dupVisible = false">返回修改</el-button>
        <el-button type="primary" @click="dupVisible = false; submit(false)">仍然保存</el-button>
      </template>
    </el-dialog>

    <!-- 手机号命中已有客户：必须二选一
         与上面「线索查重」的区别：查重只是提醒（线索层面可能重复），
         这里是「客户已经在别人手上」，选错了会让两个销售同时跟一家客户，
         所以不允许关掉弹窗了事 —— 只有两个出口（同一客户 / 不同客户+理由）。 -->
    <el-dialog append-to-body
      v-model="custDup.visible"
      title="疑似已有客户"
      width="min(740px, 92vw)"
      :close-on-click-modal="false"
      :close-on-press-escape="false"
    >
      <div v-if="custDup.mode === 'PICK'">
        <div class="cust-dup__tip">
          该客户已有跟进人，请核对客户信息。
        </div>
        <el-table highlight-current-row :data="custDup.rows" size="small" border>
          <el-table-column width="44" align="center">
            <template #default="{ row }">
              <el-radio v-model="custDup.pickedCode" :value="row.customerCode" :aria-label="`选择 ${row.customerCode}`" />
            </template>
          </el-table-column>
          <el-table-column prop="customerCode" label="客户编码" width="104" />
          <el-table-column label="客户名称" min-width="150" show-overflow-tooltip>
            <template #default="{ row }">{{ row.customerName || '—' }}</template>
          </el-table-column>
          <el-table-column label="统一社会信用代码" width="164">
            <template #default="{ row }">
              <span v-if="row.creditCode" class="mono">{{ row.creditCode }}</span>
              <span v-else class="muted">待补全</span>
            </template>
          </el-table-column>
          <el-table-column label="当前跟进人" width="94">
            <template #default="{ row }">{{ row.followOwnerName || '未分配' }}</template>
          </el-table-column>
          <el-table-column label="签单归属" width="88">
            <template #default="{ row }">{{ row.signOwnerName || '—' }}</template>
          </el-table-column>
        </el-table>
      </div>

      <!-- 判为不同客户必须留下理由：下一批人再查重时，这条理由就是判断依据 -->
      <div v-else>
        <div class="cust-dup__tip">
          不同客户的判断理由（至少 4 个字）
        </div>
        <el-input
          v-model="custDup.reason"
          type="textarea"
          :rows="3"
          maxlength="120"
          show-word-limit
          placeholder="如：同名但注册地不同，是两家独立公司"
        />
      </div>

      <template #footer>
        <template v-if="custDup.mode === 'PICK'">
          <el-button @click="pickDifferent">不是同一客户</el-button>
          <el-button type="primary" @click="pickSame">确实是同一客户</el-button>
        </template>
        <template v-else>
          <el-button @click="custDup.mode = 'PICK'">返回</el-button>
          <el-button type="primary" :disabled="custDup.reason.trim().length < 4" @click="confirmIgnore">
            确认并保存理由
          </el-button>
        </template>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import Mock from '@/mock'
import { leadMobileError } from '@/lib/lead-mobile.js'
import SourceCascader from './components/SourceCascader.vue'
import LeadNameCell from './components/LeadNameCell.vue'

const emit = defineEmits(['close', 'saved'])
const formRef = ref(null)
const saving = ref(false)
const discarding = ref(false)
const dupVisible = ref(false)
const dupList = ref([])

/* 字典容器：只放本页真正读到的键。
   审核环节删除后 review_enabled 不再需要；closeReason / leadStatus / followModes /
   followResults / actionLabel 也都只出现在声明处、无引用（关闭线索与状态筛选用的是
   LeadDetail / LeadPool 里各自独立的声明），一并清掉避免误判依赖。 */
const enums = ref({
  sourceL1: [], sourceL2: [], industry: [], customerTypes: [], intentLevels: [],
  regions: [], staff: [],
})
const activityList = ref([])

const visitTypes = [
  { value: 'PHONE', label: '电话' },
  { value: 'EMAIL', label: '邮件' },
  { value: 'WECHAT', label: '微信' },
  { value: 'ONSITE', label: '现场' },
]

const nowStr = () => {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

const form = reactive({
  customerName: '', contactName: '',
  /* 联系方式：类型 + 值，保存时映射回 contactMobile / contactEmail / wechatId 三个字段，
     数据模型不变（导入模板、查重、报表都还按那三个字段取值） */
  contactType: 'MOBILE', contactValue: '',
  contactMobile: '', contactEmail: '', wechatId: '',
  credit_code: '', visitType: 'PHONE', businessType: '', intent_level: null,
  source_l1: '', source_l2: '', activity_id: null,
  acquisition_time: nowStr(), reception_no: '',
  industry: '', province_code: '', city_code: '', area: '', customer_type: '',
  demand_desc: '', remark: '',
  device_type: '', customer_scale: '', expect_purchase_time: '', urgency: '',
  incomplete_owner_id: null, incomplete_deadline: '',
})
let cleanForm = JSON.stringify(form)

const rules = {
  /* 客户/公司名称不做前端必填：现场常有「只知道联系人、公司名回头再问」的登记场景，
     强制必填只会逼人填「未知」。留空即进「待补全」，由后端 missingFields 判定并安排补全。 */
  contactName: [{ required: true, message: '请输入联系人', trigger: 'blur' }],
  source_l1: [{ required: true, message: '请选择来源', trigger: 'change' }],
  acquisition_time: [{ required: true, message: '请选择获取时间', trigger: 'change' }],
  industry: [{ required: true, message: '请选择所属行业', trigger: 'change' }],
  province_code: [{ required: true, message: '请选择所在区域', trigger: 'change' }],
  demand_desc: [{ required: true, message: '请填写客户需求', trigger: 'blur' }],
}

const urgencyOptions = [
  { value: 'HIGH', label: '紧急（1 个月内）' },
  { value: 'MEDIUM', label: '一般（3 个月内）' },
  { value: 'LOW', label: '不急（半年以上）' },
]

/* 级联值与三个存储字段互转：界面上是一棵树，存储仍是 l1 / l2 / activity_id。
   活动项带 ACT: 前缀，避免和字典码同形。 */
const sourcePath = computed({
  get() {
    const v = []
    if (form.source_l1) v.push(form.source_l1)
    if (form.source_l2) v.push(form.source_l2)
    if (form.activity_id) v.push('ACT:' + form.activity_id)
    return v
  },
  set(path) {
    const arr = Array.isArray(path) ? path : []
    const actIdx = arr.findIndex((x) => String(x).indexOf('ACT:') === 0)
    const codes = actIdx >= 0 ? arr.slice(0, actIdx) : arr
    form.source_l1 = codes[0] || ''
    form.source_l2 = codes[1] || ''
    form.activity_id = actIdx >= 0 ? Number(String(arr[actIdx]).slice(4)) : null
  },
})
const cityOptions = computed(() => {
  const p = enums.value.regions.find((x) => x.value === form.province_code)
  return p ? p.children : []
})
const marketStaff = computed(() => enums.value.staff.filter((s) => String(s.role).indexOf('MARKET_') === 0))

/** 与后端 missingFields 保持同一套规则，前端只做提示，最终以保存时后端判定为准。
 *  客户/公司名称由后端判空（可能为空，进「待补全」），所以这里不再计入缺项。 */
const missing = computed(() => {
  const m = []
  if (!form.contactName.trim()) m.push('联系人')
  if (!String(form.contactValue || '').trim()) m.push('联系方式')
  if (!form.source_l1 || form.source_l1 === 'UNKNOWN') m.push('来源渠道')
  if (!form.acquisition_time) m.push('获取时间')
  if (!form.industry) m.push('所属行业')
  if (!form.province_code) m.push('所在区域')
  if (!form.demand_desc.trim()) m.push('需求描述')
  return m
})

const contactTypes = [
  { value: 'MOBILE', label: '电话' },
  { value: 'EMAIL', label: '邮箱' },
  { value: 'WECHAT', label: '微信' },
]
const contactPlaceholder = computed(() => ({
  MOBILE: '11 位手机号',
  EMAIL: 'name@company.com',
  WECHAT: '微信号',
}[form.contactType] || ''))
const contactTouched = ref(false)
const mobileError = computed(() => form.contactType === 'MOBILE' ? leadMobileError(form.contactValue.trim()) : '')
const contactError = computed(() => contactTouched.value ? mobileError.value : '')

/* 切换类型时清空已填的值：留着会把手机号提交成邮箱 */
function onContactTypeChange() {
  contactTouched.value = false
  form.contactValue = ''
}

function checkDup() {
  const kw = form.customerName || form.contactValue
  if (!kw || String(kw).trim().length < 3) return
  const r = Mock.matchSubject(kw)
  const list = (r.data && r.data.leads) || []
  if (!list.length) return
  dupList.value = list
  dupVisible.value = true
}

/* ---------------- 按手机号查客户（客户档案，来自 MES） ----------------
 *
 * 与上面的线索查重是两件事，都得留：
 *   线索查重（matchSubject）问「这条线索是不是已经录过」，命中只提醒，不拦。
 *   客户查客户（findCustomerByPhone）问「这家客户是不是已经有人在跟」，
 *   命中必须二选一 —— 因为后果不同：重复线索只是脏数据，重复跟进是两个人
 *   在同一家客户上各说各话，客户体验直接受伤。
 */
const custDup = reactive({ visible: false, rows: [], pickedCode: '', mode: 'PICK', reason: '' })
/** '' | 'SAME'（同一客户，带 customerCode）| 'DIFF'（不同客户，带理由） */
const custChoice = ref('')
const linkedCustomerCode = ref('')
const dupIgnoreReason = ref('')
/** 已查过的号码：同一个号反复失焦不该反复弹，换号才重新查 */
const lastCheckedPhone = ref('')

/** 手机号失焦：先查客户档案；命中就只弹「疑似已有客户」，不再叠一个线索查重弹窗。
 *  两个弹窗同屏会互相遮挡，而且同一个号码同时命中线索与客户时，
 *  「是不是同一家客户」是必须先回答的那个（决定要不要建线索）。
 *  线索查重在填客户名称时失焦仍会触发，不会漏。 */
function onContactBlur() {
  contactTouched.value = true
  if (mobileError.value) return
  const hitCustomer = checkCustomer()
  if (!hitCustomer) checkDup()
}

/** @returns {boolean} 是否弹出了「疑似已有客户」 */
function checkCustomer() {
  /* 只有手机号能查。邮箱/微信号没有客户侧的唯一索引，硬查只会误命中 */
  if (form.contactType !== 'MOBILE') return false
  const phone = String(form.contactValue || '').trim()
  if (!/^\d{11}$/.test(phone)) return false
  if (phone === lastCheckedPhone.value) return false
  lastCheckedPhone.value = phone

  /* 换了号码，之前的选择不再成立：留着会把 A 客户的 code 挂到 B 客户的线索上 */
  resetCustomerChoice()

  const r = Mock.findCustomerByPhone(phone)
  if (r.code !== 200) {
    ElMessage.error(r.msg)
    return false
  }
  const list = r.rows || []
  if (!list.length) return false
  custDup.rows = list
  /* 只有一条命中就直接选中，减少一次点击；多条时必须自己挑，猜不得 */
  custDup.pickedCode = list.length === 1 ? list[0].customerCode : ''
  custDup.mode = 'PICK'
  custDup.reason = ''
  custDup.visible = true
  return true
}

function resetCustomerChoice() {
  custChoice.value = ''
  linkedCustomerCode.value = ''
  dupIgnoreReason.value = ''
  custDup.rows = []
  custDup.pickedCode = ''
  custDup.mode = 'PICK'
  custDup.reason = ''
}

function pickSame() {
  if (!custDup.pickedCode) return ElMessage.warning('请先选择是哪一家客户')
  custChoice.value = 'SAME'
  linkedCustomerCode.value = custDup.pickedCode
  dupIgnoreReason.value = ''
  custDup.visible = false
  ElMessage.success(`已关联客户 ${custDup.pickedCode}，线索将挂在对方的客户档案下`)
}

/* 「不是同一客户」不是终点：必须写一句理由才能落库 */
function pickDifferent() {
  custDup.mode = 'REASON'
}

function confirmIgnore() {
  const reason = String(custDup.reason || '').trim()
  if (reason.length < 4) return ElMessage.warning('请填写至少 4 个字的理由')
  custChoice.value = 'DIFF'
  dupIgnoreReason.value = reason
  linkedCustomerCode.value = ''
  custDup.visible = false
}

function submit(again) {
  if (JSON.stringify(form) === cleanForm) return ElMessage.warning('请填写线索资料')
  contactTouched.value = true
  if (mobileError.value) {
    formRef.value?.$el.querySelector('[data-field="contact-value"] input:not([readonly])')?.focus()
    return
  }
  /* 粘贴手机号后直接点保存不会触发 blur，查客户就漏了，等于把门槛绕过去了。
     提交前补查一次（同一号码靠 lastCheckedPhone 去重，不会重复弹）。
     命中就停在这里：这一次提交必须等用户回答完「是不是同一客户」。 */
  if (checkCustomer()) return ElMessage.warning('请先确认「疑似已有客户」：是同一客户还是不同客户')
  /* 命中过客户却没选：即便用户点过右上角 ✕ 也要拦住。
     提交时把它重新弹出来，而不是弹一句「请先选择」让人自己找入口。 */
  if (custDup.rows.length && !custChoice.value) {
    custDup.visible = true
    return ElMessage.warning('请先确认「疑似已有客户」：是同一客户还是不同客户')
  }
  if (missing.value.length) {
    if (!form.incomplete_owner_id) {
      formRef.value?.$el.querySelector('[data-field="incomplete-owner"]')?.scrollIntoView({ block: 'center' })
      return ElMessage.warning('存在缺项时必须指定补全责任人')
    }
    doSave(again)
    return
  }
  formRef.value.validate((ok) => {
    /* 校验失败时把用户带到第一个出错的字段：
       长表单底部点保存，红字全在视野外，看起来就像「按钮没反应」 */
    if (!ok) {
      ElMessage.warning('请先补齐带 * 的必填项')
      nextTick(() => {
        const first = formRef.value?.$el.querySelector('.el-form-item.is-error')
        if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' })
      })
      return
    }
    doSave(again)
  })
}

/* 类型 + 值 → 三个存储字段，只写当前选中的那个，其余清空。
   这样「至少一项」永远成立，也不会出现改了手机号但旧邮箱还留着的情况。 */
function contactPatch() {
  const v = String(form.contactValue || '').trim()
  return {
    contactMobile: form.contactType === 'MOBILE' ? v : '',
    contactEmail: form.contactType === 'EMAIL' ? v : '',
    wechatId: form.contactType === 'WECHAT' ? v : '',
  }
}

function doSave(again) {
  saving.value = true
  /* 客户查重的结果随线索一起提交：命中同一客户给 customerCode，
     判为不同客户给 dupIgnoreReason。都没命中就两个键都不传（不传空串占位）。 */
  const payload = { ...form, ...contactPatch() }
  if (custChoice.value === 'SAME' && linkedCustomerCode.value) payload.customerCode = linkedCustomerCode.value
  if (custChoice.value === 'DIFF' && dupIgnoreReason.value) payload.dupIgnoreReason = dupIgnoreReason.value
  const r = Mock.saveLead(payload)
  saving.value = false
  if (r.code !== 200) return ElMessage.warning(r.msg)
  if (!again) {
    ElMessage.success(r.msg)
    emit('saved')
    emit('close')
    return
  }

  /* 连续登记：保存成功后清空客户信息，只保留「同批次不变」的字段。
     清空本身是对的（下一条是另一个客户），但必须让人看得见 ——
     只弹一句「登记成功」然后表单变空，会被当成数据丢了。 */
  const savedCode = (r.data && r.data.leadCode) || ''
  const keep = {
    /* 来源（含活动）与补全安排属于批次属性：同一场活动登记的线索通常同源、同责任人、同时限 */
    source_l1: form.source_l1,
    source_l2: form.source_l2,
    activity_id: form.activity_id,
    incomplete_owner_id: form.incomplete_owner_id,
    incomplete_deadline: form.incomplete_deadline,
    acquisition_time: nowStr(),
    contactType: form.contactType,
  }
  Object.keys(form).forEach((k) => {
    if (typeof form[k] === 'string') form[k] = ''
    else if (typeof form[k] === 'number') form[k] = null
  })
  Object.assign(form, { visitType: 'PHONE', ...keep })
  contactTouched.value = false
  /* 客户查重的结论属于「上一条线索」，连续登记时必须一起清掉，
     否则下一条会被上一条的 customerCode 顶上（batchTip 已提示用户表单被清空） */
  resetCustomerChoice()
  lastCheckedPhone.value = ''
  cleanForm = JSON.stringify(form)
  emit('saved')
  ElMessage.success(savedCode ? `已保存 ${savedCode}` : r.msg)
  /* clearValidate 必须等 DOM 同步完再调，否则旧的红字会挂在清空后的字段上；
     清空是程序改值，el-select 会把 change 再抛一次触发异步校验，
     校验结果落在微任务之后，所以再兜一次，避免「已保存却还红着」 */
  nextTick(() => {
    if (formRef.value) formRef.value.clearValidate()
    setTimeout(() => {
      if (formRef.value) formRef.value.clearValidate()
    }, 0)
    const formElement = formRef.value?.$el
    formElement?.closest('.el-dialog__body')?.scrollTo({ top: 0 })
    const first = formElement?.querySelector('input')
    if (first) first.focus()
  })
}

async function requestClose() {
  if (saving.value || discarding.value || dupVisible.value || custDup.visible) return
  if (JSON.stringify(form) === cleanForm) {
    emit('close')
    return
  }
  discarding.value = true
  try {
    await ElMessageBox.confirm('未保存的线索内容将丢失。', '放弃新增线索？', {
      type: 'warning', confirmButtonText: '放弃', cancelButtonText: '继续编辑',
    })
    emit('close')
  } catch {
    return
  } finally {
    discarding.value = false
  }
}

onMounted(() => {
  enums.value = Mock.enums().data
  activityList.value = Mock.listActivities({ pageSize: 100 }).rows
})
</script>

<style scoped>
/* 联系方式：类型下拉固定宽度，输入框吃掉剩余空间 */
.create-form > .el-divider:first-child {
  margin-top: 12px;
}
.create-form :deep(.el-form-item__label) {
  margin-bottom: 4px;
}
.source-field {
  width: 100%;
}
.contact-row {
  display: flex;
  gap: 8px;
  width: 100%;
}
[data-field="contact-value"] :deep(.el-form-item__error) {
  position: static;
  flex: 0 0 100%;
  width: 100%;
  line-height: 1.4;
  white-space: normal;
  word-break: break-word;
}
.contact-row__type {
  flex: 0 0 92px;
  width: 92px;
}
.contact-row__value {
  flex: 1;
  min-width: 0;
}

.region-row {
  display: flex;
  gap: 6px;
  width: 100%;
}
/* 联系方式下方的「已关联客户 / 已确认为不同客户」状态条 */
.cust-choice {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
  line-height: 1;
}
.cust-dup__tip {
  margin-bottom: 12px;
  padding: 9px 12px;
  border-radius: var(--c-radius-xs);
  background: var(--c-warn-50);
  color: var(--c-warn-text);
  font-size: 13px;
  line-height: 20px;
}
.cfg-link {
  margin-left: 6px;
  font-size: 12px;
  color: #409eff;
  text-decoration: none;
}
</style>
