<template>
  <!-- 客户新增 / 编辑共用弹窗。
       为什么单独抽一个组件：列表页「编辑」和详情页「编辑」改的是同一组字段，
       而客户字段以后还会随 MES 对齐而变（加字段/改校验）。抄两份的代价是
       「改了一个忘了另一个」，所以这里只留一份定义，两处引用。 -->
  <el-dialog
    :model-value="modelValue"
    :title="isEdit ? '编辑客户' : '新增客户'"
    width="680px"
    append-to-body
    :close-on-click-modal="false"
    @update:model-value="emit('update:modelValue', $event)"
    @closed="onClosed"
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-width="106px">
      <el-row :gutter="14">
        <el-col :span="24">
          <el-form-item label="客户名称" prop="customerName">
            <!-- 名称是这套档案在 MES 里的身份，改了会与合同、订单对不上，
                 所以编辑态只读，只允许首次创建时填 -->
            <el-input v-model="form.customerName" :readonly="isEdit" placeholder="工商全称，如：启元智能科技（深圳）有限公司" />
            <div v-if="isEdit" class="field-hint">以首次创建为准，不可修改</div>
          </el-form-item>
        </el-col>

        <el-col :xs="24" :sm="12">
          <el-form-item label="统一社会信用代码" prop="creditCode">
            <el-input v-model="form.creditCode" placeholder="18 位，查重依赖此字段" maxlength="18" @input="upperCredit" />
          </el-form-item>
        </el-col>
        <el-col :xs="24" :sm="12">
          <!-- 客户的「类型」是主体类型（企业/个人），与线索上的 customer_type
               （新客户/存量客户）不是一套枚举，别把 customerTypes 用到这里 -->
          <el-form-item label="客户类型" prop="customerType">
            <el-select v-model="form.customerType" clearable :placeholder="typePlaceholder('customerEntityTypes')" style="width: 100%">
              <el-option v-for="d in enums.customerEntityTypes || []" :key="d.value" :label="d.label" :value="d.value" />
            </el-select>
          </el-form-item>
        </el-col>

        <el-col :xs="24" :sm="12">
          <el-form-item label="联系人" prop="contactName">
            <el-input v-model="form.contactName" placeholder="主要对接人" />
          </el-form-item>
        </el-col>
        <el-col :xs="24" :sm="12">
          <el-form-item label="联系电话" prop="contactPhone">
            <el-input v-model="form.contactPhone" placeholder="手机或座机" maxlength="20" />
          </el-form-item>
        </el-col>

        <el-col :xs="24" :sm="12">
          <el-form-item label="联系邮箱" prop="contactEmail">
            <el-input v-model="form.contactEmail" placeholder="name@company.com" />
          </el-form-item>
        </el-col>
        <el-col :xs="24" :sm="12">
          <el-form-item label="客户等级" prop="customerLevel">
            <el-select v-model="form.customerLevel" clearable :placeholder="typePlaceholder('customerLevels')" style="width: 100%">
              <el-option v-for="d in enums.customerLevels || []" :key="d.value" :label="d.label" :value="d.value" />
            </el-select>
          </el-form-item>
        </el-col>

        <el-col :xs="24" :sm="12">
          <el-form-item label="客户来源" prop="source">
            <el-select v-model="form.source" clearable :placeholder="typePlaceholder('customerSources')" style="width: 100%">
              <el-option v-for="d in enums.customerSources || []" :key="d.value" :label="d.label" :value="d.value" />
            </el-select>
          </el-form-item>
        </el-col>

        <el-col :span="24">
          <el-form-item label="地址" prop="address">
            <el-input v-model="form.address" placeholder="省 / 市 / 区 / 详细地址" />
          </el-form-item>
        </el-col>
        <el-col :span="24">
          <el-form-item label="备注" prop="remark">
            <el-input v-model="form.remark" type="textarea" :rows="3" maxlength="300" show-word-limit />
          </el-form-item>
        </el-col>
      </el-row>
    </el-form>

    <template #footer>
      <el-button @click="emit('update:modelValue', false)">取消</el-button>
      <el-button type="primary" :loading="saving" @click="submit">保存</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import Mock from '@/mock'

const props = defineProps({
  /* 用 v-model 控制显隐，与其他页面的弹窗写法一致 */
  modelValue: { type: Boolean, default: false },
  mode: { type: String, default: 'edit' }, // create | edit
  /* 编辑时的原始客户对象（getCustomer 的 data 或列表行） */
  customer: { type: Object, default: null },
  /* 字典：只传页面已经取到的那一份，组件不自己再调 enums() */
  enums: { type: Object, default: () => ({}) },
})
const emit = defineEmits(['update:modelValue', 'saved'])

const isEdit = computed(() => props.mode === 'edit')
const formRef = ref(null)
const saving = ref(false)

/* 字段集合严格等于契约里可写的客户字段（customerCode / sourceLeadCode / valid 是只读，不在这里） */
const form = reactive({
  customerName: '',
  creditCode: '',
  contactName: '',
  contactPhone: '',
  contactEmail: '',
  address: '',
  customerType: '',
  customerLevel: '',
  source: '',
  remark: '',
})

const typePlaceholder = (key) => ((props.enums[key] || []).length ? '可选' : '字典未配置')

/* 前端校验只为体验，后端照样会校验 —— 所以这里只拦「明显填错」的形态，
   不替后端判断业务规则（信用代码是否真实存在、电话是否可达都不在这里判）。 */
const rules = computed(() => ({
  customerName: [{ required: true, message: '请填写客户名称', trigger: 'blur' }],
  creditCode: [{ validator: creditValidator, trigger: 'blur' }],
  contactPhone: [{ validator: phoneValidator, trigger: 'blur' }],
  contactEmail: [{ validator: emailValidator, trigger: 'blur' }],
}))

function creditValidator(rule, value, cb) {
  const v = String(value || '').trim()
  if (!v) return cb()
  return /^[0-9A-Z]{18}$/.test(v) ? cb() : cb(new Error('统一社会信用代码应为 18 位数字或大写字母'))
}
function phoneValidator(rule, value, cb) {
  const v = String(value || '').trim()
  if (!v) return cb()
  return /^[0-9+\-() ]{6,20}$/.test(v) ? cb() : cb(new Error('电话只能包含数字、空格、+ - ( )'))
}
function emailValidator(rule, value, cb) {
  const v = String(value || '').trim()
  if (!v) return cb()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? cb() : cb(new Error('邮箱格式不正确'))
}

/* 信用代码统一转大写：小写输入是常见手误，大小写在查重里会被当成两个客户 */
function upperCredit(v) {
  form.creditCode = String(v || '').toUpperCase()
}

function fill(src) {
  const s = src || {}
  form.customerName = s.customerName || ''
  form.creditCode = s.creditCode || ''
  form.contactName = s.contactName || ''
  form.contactPhone = s.contactPhone || ''
  form.contactEmail = s.contactEmail || ''
  form.address = s.address || ''
  form.customerType = s.customerType || ''
  form.customerLevel = s.customerLevel || ''
  form.source = s.source || ''
  form.remark = s.remark || ''
}

/* 打开时灌数据 + 清旧校验：不清的话上一次的红字会挂在这一次的字段上 */
watch(
  () => props.modelValue,
  (open) => {
    if (!open) return
    fill(isEdit.value ? props.customer : null)
    if (formRef.value) formRef.value.clearValidate()
  },
  { immediate: true }
)

function onClosed() {
  fill(null)
  if (formRef.value) formRef.value.clearValidate()
}

function submit() {
  if (!formRef.value) return
  formRef.value.validate((ok) => {
    /* 校验失败必须说话：红字可能滚出视野（弹窗一屏放不下），
       不给提示的话按钮看起来就是「点了没反应」 */
    if (!ok) return ElMessage.warning('请先补齐带 * 的必填项')
    const payload = {
      creditCode: String(form.creditCode || '').trim(),
      contactName: String(form.contactName || '').trim(),
      contactPhone: String(form.contactPhone || '').trim(),
      contactEmail: String(form.contactEmail || '').trim(),
      address: String(form.address || '').trim(),
      customerType: form.customerType || '',
      customerLevel: form.customerLevel || '',
      source: form.source || '',
      remark: String(form.remark || '').trim(),
    }
    saving.value = true
    let r
    if (isEdit.value) {
      /* 编辑不传 customerName：接口侧也不该改名称，这里不发就不会误改 */
      r = Mock.updateCustomer({ ...payload, customerCode: (props.customer || {}).customerCode })
    } else {
      r = Mock.createCustomer({ ...payload, customerName: String(form.customerName || '').trim() })
    }
    saving.value = false
    if (r.code !== 200) return ElMessage.error(r.msg)
    ElMessage.success(r.msg)
    emit('update:modelValue', false)
    emit('saved', r.data || null)
  })
}
</script>

<style scoped>
.field-hint {
  margin-top: 2px;
  font-size: 12px;
  line-height: 16px;
  color: var(--c-muted-2);
}
</style>
