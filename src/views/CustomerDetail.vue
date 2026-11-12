<template>
  <div>
    <el-empty v-if="errorMsg" :description="errorMsg" :image-size="80">
      <el-button @click="$router.push('/customer')">返回客户列表</el-button>
    </el-empty>

    <template v-else-if="cust">
      <!-- 头部：身份 + 状态 + 动作 -->
      <el-card shadow="never" class="mb12" data-guide="customer-detail-head">
        <div class="head">
          <div class="head__left">
            <span class="head__name">{{ cust.customerName || '（未命名客户）' }}</span>
            <span class="head__code mono">{{ cust.customerCode }}</span>
            <el-tag size="small" :type="cust.valid === 0 ? 'info' : 'success'" effect="plain">
              {{ cust.validName || (cust.valid === 0 ? '已作废' : '有效') }}
            </el-tag>
          </div>
          <div class="head__right">
            <!-- 已作废客户的三个动作统一处理：
                 ① 编辑 → 禁用 + 提示（点下去必然 500 的假动作比禁用更糟）
                 ② 转移跟进 → 隐藏（后端对作废客户转交待会 500「客户已作废，不能转交」）
                 ③ 作废 → 隐藏（已经作废，再作废一次没有意义），改为显示「恢复有效」
                 tooltip 用 span 包一层 —— 禁用态的 button 不派发鼠标事件，直接挂 el-tooltip 不显示 -->
            <el-tooltip v-if="can('customer.edit')" :content="INVALID_EDIT_TIP" :disabled="cust.valid !== 0" placement="top">
              <span class="btn-wrap">
                <el-button size="small" type="primary" :disabled="cust.valid === 0" @click="openEdit">编辑</el-button>
              </span>
            </el-tooltip>
            <el-button v-if="can('customer.transfer') && cust.valid !== 0" size="small" @click="openTransfer">转移跟进</el-button>
            <el-button v-if="can('customer.invalidate') && cust.valid !== 0" size="small" @click="doInvalidate">作废</el-button>
            <!-- 作废的可逆出口：与「作废」同一权限，能作废的人才能恢复。
                 没有这个按钮时，上面编辑的 tooltip 就是一句空话（让人去恢复，却无路可走）。 -->
            <el-button v-if="can('customer.invalidate') && cust.valid === 0" size="small" @click="doRestore">
              恢复有效
            </el-button>
            <el-button size="small" :icon="Back" @click="goList">返回</el-button>
          </div>
        </div>
        <div v-if="cust.valid === 0" class="invalid-tip">
          该客户已作废。历史合同与跟进记录仍保留，但不再参与新线索建档，也不能转交跟进人。
        </div>
      </el-card>

      <el-row :gutter="12">
        <el-col :xs="24" :lg="14">
          <el-card shadow="never" class="mb12">
            <template #header><span class="card-head__title">客户信息</span></template>
            <el-descriptions :column="2" border size="small">
              <el-descriptions-item label="客户编码"><span class="mono">{{ cust.customerCode }}</span></el-descriptions-item>
              <el-descriptions-item label="客户名称">{{ cust.customerName || '—' }}</el-descriptions-item>
              <el-descriptions-item label="统一社会信用代码">
                <span v-if="cust.creditCode" class="mono">{{ cust.creditCode }}</span>
                <span v-else class="missing">待补全</span>
              </el-descriptions-item>
              <el-descriptions-item label="客户类型">
                {{ cust.customerTypeName || dictLabel('customerEntityTypes', cust.customerType) }}
              </el-descriptions-item>
              <el-descriptions-item label="联系人">{{ cust.contactName || '—' }}</el-descriptions-item>
              <el-descriptions-item label="联系电话">{{ cust.contactPhone || '—' }}</el-descriptions-item>
              <el-descriptions-item label="联系邮箱">{{ cust.contactEmail || '—' }}</el-descriptions-item>
              <el-descriptions-item label="客户等级">
                {{ cust.customerLevelName || dictLabel('customerLevels', cust.customerLevel) }}
              </el-descriptions-item>
              <el-descriptions-item label="地址" :span="2">{{ cust.address || '—' }}</el-descriptions-item>
              <el-descriptions-item label="客户来源">
                {{ cust.sourceName || dictLabel('customerSources', cust.source) }}
              </el-descriptions-item>
              <el-descriptions-item label="备注">{{ cust.remark || '—' }}</el-descriptions-item>
            </el-descriptions>
          </el-card>
        </el-col>

        <el-col :xs="24" :lg="10">
          <el-card shadow="never" class="mb12">
            <template #header><span class="card-head__title">归属与来源</span></template>
            <el-descriptions :column="1" border size="small">
              <el-descriptions-item label="当前跟进人">{{ cust.followOwnerName || '未分配' }}</el-descriptions-item>
              <el-descriptions-item label="签单归属">
                <span v-if="cust.signOwnerName">{{ cust.signOwnerName }}</span>
                <span v-else class="muted">—（未签单）</span>
              </el-descriptions-item>
              <el-descriptions-item label="创建人">{{ cust.createdByName || '—' }}</el-descriptions-item>
              <el-descriptions-item label="来源线索">
                <!-- 跳转只用后端给的 sourceLeadId：按编码反查命中率取决于搜索实现，
                     而这里是「有 id 就一定跳得到」，没有就老实显示编码 -->
                <el-button v-if="cust.sourceLeadId" link type="primary" @click="goSourceLead">
                  {{ cust.sourceLeadCode || 'LD' + cust.sourceLeadId }}
                </el-button>
                <span v-else-if="cust.sourceLeadCode" class="mono">{{ cust.sourceLeadCode }}</span>
                <span v-else class="muted">—（手工建档）</span>
              </el-descriptions-item>
            </el-descriptions>
          </el-card>
        </el-col>
      </el-row>
    </template>

    <!-- 编辑：与列表页同一个组件，字段口径只有一处 -->
    <CustomerForm
      v-model="editVisible"
      mode="edit"
      :customer="cust"
      :enums="enums"
      @saved="load"
    />

    <!-- 转移跟进 -->
    <el-dialog v-model="transfer.visible" title="转移跟进人" width="480px" append-to-body>
      <div class="transfer-tip">
        将「{{ cust && cust.customerName }}」的跟进人从
        <b>{{ (cust && cust.followOwnerName) || '未分配' }}</b> 转给其他人。签单归属不变，历史跟进记录保留。
      </div>
      <el-form label-width="90px">
        <el-form-item label="新跟进人" required>
          <el-select v-model="transfer.toUserId" filterable placeholder="选择人员" style="width: 100%">
            <el-option
              v-for="s in staffOptions"
              :key="s.userId"
              :label="`${s.name}（${s.roleName || s.role} · ${s.dept}）`"
              :value="s.userId"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="转移原因" required>
          <el-input v-model="transfer.reason" type="textarea" :rows="3" placeholder="如：客户已划归华东区，由区域销售接手" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="transfer.visible = false">取消</el-button>
        <el-button type="primary" :loading="transfer.loading" @click="doTransfer">确认转移</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Back } from '@element-plus/icons-vue'
import Mock from '@/mock'
import { canCap } from '@/permissions'
import CustomerForm from './components/CustomerForm.vue'

const route = useRoute()
const router = useRouter()
const meRole = (Mock.crmMe().data || {}).role
const can = (cap) => canCap(meRole, cap)

/* 路由参数名沿用 :id（App.vue 靠它判断详情页面包屑），值实际是客户编码 */
const code = String(route.params.id || '')
const cust = ref(null)
const errorMsg = ref('')
const editVisible = ref(false)
const enums = ref({ customerEntityTypes: [], customerLevels: [], customerSources: [] })
const staffOptions = ref([])

const transfer = reactive({ visible: false, toUserId: null, reason: '', loading: false })

/** 已作废客户的编辑入口禁用文案（与 CustomerList.vue 保持一致） */
const INVALID_EDIT_TIP = '已作废，如需修改请先恢复有效'

/* 跟进人候选只放「真正去联系客户的人」。
   后端接口不按角色限制（接口不该硬编码岗位），所以这道拦在入口：
   转给工程师或管理层，客户就没人跟了，归属记录里还会留下一个假责任人。 */
const FOLLOW_ROLES = ['SALES', 'ASSISTANT', 'SALES_DIRECTOR']

/* 字典码 → 中文；字典里没有的码原样显示并标注，避免「空着看不出是漏配还是没填」 */
function dictLabel(key, v) {
  if (!v) return '—'
  const hit = (enums.value[key] || []).find((d) => d.value === v)
  return hit ? hit.label : `${v}（字典未配置）`
}

function load() {
  errorMsg.value = ''
  const r = Mock.getCustomer(code)
  if (r.code !== 200) {
    cust.value = null
    errorMsg.value = r.msg || '客户不存在'
    ElMessage.error(r.msg || '客户不存在')
    return
  }
  cust.value = r.data || null
}

function goList() {
  router.push('/customer')
}

/* 来源线索：后端直接给 sourceLeadId，一跳到位。
   sourceLeadCode 只在有编码、没 id 的情况下作为纯文本展示（不假装可点）。 */
function goSourceLead() {
  const id = cust.value && cust.value.sourceLeadId
  if (!id) return
  router.push({ name: 'lead-detail', params: { id } })
}

function openEdit() {
  /* 双保险：按钮已禁用，这里再挡一次，防止别处（如键盘/脚本）绕过 */
  if (cust.value && cust.value.valid === 0) return ElMessage.warning(INVALID_EDIT_TIP)
  editVisible.value = true
}

function openTransfer() {
  transfer.toUserId = null
  transfer.reason = ''
  transfer.loading = false
  /* 候选在打开时算：当前跟进人会被剔掉（转给自己接口必报「无需转交」），
     停用账号也不进候选 —— 转给已离职的人等于把客户转进黑洞。 */
  const ownerId = cust.value && cust.value.followOwnerId
  staffOptions.value = (Mock.listStaff() || []).filter(
    (s) =>
      s.active !== 0 &&
      Number(s.userId) !== Number(ownerId) &&
      FOLLOW_ROLES.indexOf(String(s.role)) >= 0
  )
  transfer.visible = true
}

function doTransfer() {
  if (!transfer.toUserId) return ElMessage.warning('请选择新跟进人')
  const reason = String(transfer.reason || '').trim()
  if (!reason) return ElMessage.warning('请填写转移原因')
  transfer.loading = true
  const r = Mock.transferCustomer(code, transfer.toUserId, reason)
  transfer.loading = false
  if (r.code !== 200) return ElMessage.error(r.msg)
  ElMessage.success(r.msg)
  transfer.visible = false
  load()
}

function doRestore() {
  ElMessageBox.confirm(
    `恢复后「${cust.value.customerName || code}」重新出现在默认列表，可继续挂新线索、可按客户查重命中。`,
    '恢复为有效客户',
    { type: 'info', confirmButtonText: '确认恢复', cancelButtonText: '取消' }
  )
    .then(() => {
      const r = Mock.restoreCustomer(code)
      if (r.code !== 200) return ElMessage.error(r.msg)
      ElMessage.success(r.msg)
      load()
    })
    .catch(() => {})
}

function doInvalidate() {
  ElMessageBox.prompt(
    `作废后「${cust.value.customerName || code}」不再出现在默认列表，也不能再挂新线索。历史合同与跟进记录不受影响。请填写作废原因：`,
    '作废客户',
    {
      type: 'warning',
      confirmButtonText: '确认作废',
      cancelButtonText: '取消',
      inputType: 'textarea',
      inputPlaceholder: '如：该客户已注销 / 与现有客户重复',
      inputValidator: (v) => (String(v || '').trim().length >= 2 ? true : '请填写原因（至少 2 个字）'),
    }
  )
    .then(({ value }) => {
      const r = Mock.invalidateCustomer(code, String(value || '').trim())
      if (r.code !== 200) return ElMessage.error(r.msg)
      ElMessage.success(r.msg)
      load()
    })
    .catch(() => {})
}

onMounted(() => {
  const e = Mock.enums().data || {}
  enums.value = {
    customerEntityTypes: e.customerEntityTypes || [],
    customerLevels: e.customerLevels || [],
    customerSources: e.customerSources || [],
  }
  load()
})
</script>

<style scoped>
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}
.head__left {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.head__name {
  font-size: 18px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--c-ink);
}
.head__code {
  color: var(--c-muted-2);
}
.head__right {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}
.head__right :deep(.el-button + .el-button) {
  margin-left: 0;
}
/* 包住禁用按钮，让 tooltip 有可 hover 的目标（禁用态 button 不派发鼠标事件） */
.btn-wrap {
  display: inline-flex;
}
.invalid-tip {
  margin-top: 12px;
  padding: 9px 12px;
  border-radius: var(--c-radius-xs);
  background: var(--c-fill);
  color: var(--c-muted);
  font-size: 12px;
  line-height: 18px;
}
.missing {
  color: var(--c-danger);
  font-weight: 500;
}
.transfer-tip {
  margin-bottom: 14px;
  font-size: 13px;
  line-height: 20px;
  color: var(--c-ink-2);
}
</style>
