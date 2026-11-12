<template>
  <!-- 报表统一筛选：时间 / 来源 / 活动 / 行业 / 区域 / 责任人（+ 客户类型）
       四张报表共用同一份组件，避免各页筛选项不一致导致「同一问题看出两个答案」 -->
  <el-card shadow="never" class="mb12" data-guide="report-filter">
    <el-form :inline="true" size="default" class="rf">
      <el-form-item label="统计区间">
        <el-date-picker
          v-model="range"
          type="daterange"
          value-format="YYYY-MM-DD"
          start-placeholder="开始"
          end-placeholder="结束"
          style="width: 238px"
        />
      </el-form-item>
      <el-form-item label="一级来源">
        <el-select v-model="q.source_l1" clearable placeholder="全部" style="width: 148px">
          <el-option v-for="s in enums.sourceL1 || []" :key="s.value" :label="s.label" :value="s.value" />
        </el-select>
      </el-form-item>
      <el-form-item v-if="showActivity" label="关联活动">
        <el-select v-model="q.activity_id" clearable placeholder="全部" style="width: 176px">
          <el-option v-for="a in enums.activities || []" :key="a.value" :label="a.label" :value="a.value" />
        </el-select>
      </el-form-item>
      <el-form-item label="行业">
        <el-select v-model="q.industry" clearable placeholder="全部" style="width: 138px">
          <el-option v-for="s in enums.industry || []" :key="s.value" :label="s.label" :value="s.value" />
        </el-select>
      </el-form-item>
      <el-form-item label="区域">
        <el-select v-model="q.province_code" clearable placeholder="全部" style="width: 126px">
          <el-option v-for="p in enums.regions || []" :key="p.value" :label="p.label" :value="p.value" />
        </el-select>
      </el-form-item>
      <el-form-item v-if="showOwner" label="责任人">
        <el-select v-model="q.owner_user_id" clearable placeholder="全部" style="width: 132px">
          <el-option v-for="s in enums.staff || []" :key="s.userId" :label="s.name" :value="s.userId" />
        </el-select>
      </el-form-item>
      <el-form-item v-if="showCustomerType" label="客户类型">
        <el-select v-model="q.customer_type" clearable placeholder="全部" style="width: 132px">
          <el-option v-for="c in enums.customerTypes || []" :key="c.value" :label="c.label" :value="c.value" />
        </el-select>
      </el-form-item>
      <el-form-item>
        <el-button type="primary" :icon="Search" @click="emit('search')">查询</el-button>
        <el-button :icon="Refresh" @click="doReset">重置</el-button>
      </el-form-item>
    </el-form>
  </el-card>
</template>

<script setup>
/* q 由父组件传入并直接修改（reactive 对象，子组件改字段是允许的）；
 * 日期区间用 defineModel 双向绑定，因为它是独立的 ref 而不是 q 的字段。 */
import { Search, Refresh } from '@element-plus/icons-vue'

const props = defineProps({
  q: { type: Object, required: true },
  enums: { type: Object, default: () => ({}) },
  showActivity: { type: Boolean, default: true },
  showOwner: { type: Boolean, default: true },
  showCustomerType: { type: Boolean, default: false },
})

const range = defineModel('range', { type: Array, default: () => [] })
const emit = defineEmits(['search', 'reset'])

function doReset() {
  Object.keys(props.q).forEach((k) => {
    if (typeof props.q[k] === 'boolean') props.q[k] = false
    else if (typeof props.q[k] === 'number') props.q[k] = null
    else props.q[k] = ''
  })
  range.value = []
  emit('reset')
}
</script>

<style scoped>
.rf {
  display: flex;
  flex-wrap: wrap;
  gap: 0 10px;
}
.rf :deep(.el-form-item) {
  margin-bottom: 8px;
  margin-right: 0;
}
</style>
