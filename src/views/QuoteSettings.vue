<template>
  <div class="quote-settings">
    <div class="page-head"><div><h2>设置</h2><p>维护型号、维保矩阵结构与报价附页内容</p></div></div>
    <el-alert v-if="!canConfig" type="info" :closable="false" show-icon class="mb12" title="当前角色只读：报价配置仅销售负责人和系统管理员可维护。" />
    <el-tabs v-model="group" class="settings-tabs">
      <el-tab-pane label="型号与系列" name="models">
        <el-card shadow="never" class="mb12">
          <template #header><div class="section-head"><b>型号与系列</b><span class="muted">型号编码用于取价与历史报价关联，保存后不可改编码</span></div></template>
          <div class="new-model">
            <el-input v-model="newModel.modelCode" placeholder="型号码，如 B300" :disabled="!canConfig" />
            <el-input v-model="newModel.modelName" placeholder="型号名称，如 B300 整机" :disabled="!canConfig" />
            <el-input v-model="newModel.seriesFamily" placeholder="系列，如 B" :disabled="!canConfig" />
            <el-button type="primary" :disabled="!canConfig" @click="addModel">新增型号</el-button>
          </div>
          <el-table :data="models" size="small" class="mt12">
            <el-table-column label="型号码" width="130"><template #default="{row}"><b>{{ row.model_code }}</b></template></el-table-column>
            <el-table-column label="型号名称" min-width="180"><template #default="{row}"><el-input v-model="row.model_name" :disabled="!canConfig" /></template></el-table-column>
            <el-table-column label="系列" width="110"><template #default="{row}"><el-input v-model="row.series_family" :disabled="!canConfig" /></template></el-table-column>
            <el-table-column label="状态" width="110"><template #default="{row}"><el-tag :type="row.status === 'ENABLED' ? 'success' : 'info'" effect="plain">{{ row.status === 'ENABLED' ? '启用' : '停用' }}</el-tag></template></el-table-column>
            <el-table-column label="操作" width="190" fixed="right"><template #default="{row}">
              <el-button link type="primary" :disabled="!canConfig" @click="saveModel(row)">保存</el-button>
              <el-button link :type="row.status === 'ENABLED' ? 'danger' : 'primary'" :disabled="!canConfig" @click="toggleModel(row)">{{ row.status === 'ENABLED' ? '停用' : '启用' }}</el-button>
            </template></el-table-column>
          </el-table>
          <div class="muted footnote">新增型号后还需添加整机市场价，并在费率矩阵中为该型号维护费率，才能用于新报价。</div>
        </el-card>
      </el-tab-pane>

      <el-tab-pane label="使用年限与服务档位" name="axis">
        <div class="axis-grid">
          <el-card shadow="never">
            <template #header><div class="section-head"><b>使用年限区间</b><el-button link type="primary" :disabled="!canConfig" @click="addBand">+ 添加区间</el-button></div></template>
            <el-table :data="bands" size="small">
              <el-table-column label="起始年" width="130"><template #default="{row}"><el-input-number v-model="row.min" :min="1" :max="50" :disabled="!canConfig" /></template></el-table-column>
              <el-table-column label="结束年" width="130"><template #default="{row}"><el-input-number v-model="row.max" :min="1" :max="50" :disabled="!canConfig" /></template></el-table-column>
              <el-table-column label="区间预览"><template #default="{row}">{{ row.min }}–{{ row.max }} 年</template></el-table-column>
              <el-table-column label="操作" width="80"><template #default="{$index}"><el-button link type="danger" :disabled="!canConfig || bands.length <= 1" @click="bands.splice($index,1)">删除</el-button></template></el-table-column>
            </el-table>
            <div class="card-foot"><el-button type="primary" :disabled="!canConfig" @click="saveBands">保存区间</el-button></div>
          </el-card>
          <el-card shadow="never">
            <template #header><div class="section-head"><b>服务档位</b><el-button link type="primary" :disabled="!canConfig" @click="levels.push({code:'',name:''})">+ 添加档位</el-button></div></template>
            <el-table :data="levels" size="small">
              <el-table-column label="编码" width="150"><template #default="{row}"><el-input v-model="row.code" :disabled="!canConfig || row.code === 'SPARE'" /></template></el-table-column>
              <el-table-column label="名称"><template #default="{row}"><el-input v-model="row.name" :disabled="!canConfig" /></template></el-table-column>
              <el-table-column label="操作" width="80"><template #default="{$index,row}"><el-button link type="danger" :disabled="!canConfig || levels.length <= 1 || row.code === 'SPARE'" @click="levels.splice($index,1)">删除</el-button></template></el-table-column>
            </el-table>
            <div class="card-foot"><el-button type="primary" :disabled="!canConfig" @click="saveLevels">保存档位</el-button></div>
          </el-card>
        </div>
      </el-tab-pane>

      <el-tab-pane label="服务内容模板" name="services">
        <el-card shadow="never">
          <template #header><div class="section-head"><b>服务内容模板</b><span class="muted">内容会出现在报价单附页；按档位维护</span></div></template>
          <el-tabs v-model="serviceLevel" tab-position="left" class="service-tabs">
            <el-tab-pane v-for="level in levels" :key="level.code" :label="level.name" :name="level.code">
              <div class="template-title">{{ level.name }}服务内容</div>
              <el-table :data="serviceGroup(level.code).items" size="small">
                <el-table-column label="服务项目" min-width="150"><template #default="{row}"><el-input v-model="row.serviceItem" :disabled="!canConfig" /></template></el-table-column>
                <el-table-column label="类别" min-width="140"><template #default="{row}"><el-input v-model="row.category" :disabled="!canConfig" /></template></el-table-column>
                <el-table-column label="时效" min-width="180"><template #default="{row}"><el-input v-model="row.timeliness" :disabled="!canConfig" /></template></el-table-column>
                <el-table-column label="服务内容" min-width="240"><template #default="{row}"><el-input v-model="row.content" type="textarea" :autosize="{minRows:1,maxRows:4}" :disabled="!canConfig" /></template></el-table-column>
                <el-table-column label="操作" width="70"><template #default="{$index}"><el-button link type="danger" :disabled="!canConfig" @click="serviceGroup(level.code).items.splice($index,1)">删除</el-button></template></el-table-column>
              </el-table>
              <div class="card-foot"><el-button :disabled="!canConfig" @click="serviceGroup(level.code).items.push({serviceItem:'',category:'',timeliness:'',content:''})">添加服务项</el-button><el-button type="primary" :disabled="!canConfig" @click="saveAppendix">保存服务内容</el-button></div>
            </el-tab-pane>
          </el-tabs>
        </el-card>
      </el-tab-pane>

      <el-tab-pane label="验机标准" name="inspection">
        <el-card shadow="never">
          <template #header><div class="section-head"><b>验机标准</b><span class="muted">全局一套，随报价附页输出</span></div></template>
          <el-table :data="inspection" size="small">
            <el-table-column label="检查类型" width="160"><template #default="{row}"><el-input v-model="row.checkType" :disabled="!canConfig" /></template></el-table-column>
            <el-table-column label="部件" width="150"><template #default="{row}"><el-input v-model="row.partName" :disabled="!canConfig" /></template></el-table-column>
            <el-table-column label="检查标准" min-width="360"><template #default="{row}"><el-input v-model="row.criteria" type="textarea" :autosize="{minRows:1,maxRows:4}" :disabled="!canConfig" /></template></el-table-column>
            <el-table-column label="操作" width="70"><template #default="{$index}"><el-button link type="danger" :disabled="!canConfig" @click="inspection.splice($index,1)">删除</el-button></template></el-table-column>
          </el-table>
          <div class="card-foot"><el-button :disabled="!canConfig" @click="inspection.push({checkType:'',partName:'',criteria:''})">添加检查项</el-button><el-button type="primary" :disabled="!canConfig" @click="saveAppendix">保存验机标准</el-button></div>
        </el-card>
      </el-tab-pane>

      <el-tab-pane label="服务主体" name="companies">
        <el-card shadow="never">
          <template #header><div class="section-head"><b>服务主体</b><span class="muted">报价单抬头；发出时会将名称、地址和电话冻结到报价快照</span></div></template>
          <el-table :data="companies.list" size="small">
            <el-table-column label="默认" width="80"><template #default="{row}"><el-radio v-model="companies.defaultId" :label="row.id" :disabled="!canConfig || !row.enabled" /></template></el-table-column>
            <el-table-column label="编码" width="100"><template #default="{row}"><el-input v-model="row.id" :disabled="!canConfig" /></template></el-table-column>
            <el-table-column label="中文名称" min-width="210"><template #default="{row}"><el-input v-model="row.name_cn" :disabled="!canConfig" /></template></el-table-column>
            <el-table-column label="英文名称" min-width="210"><template #default="{row}"><el-input v-model="row.name_en" :disabled="!canConfig" /></template></el-table-column>
            <el-table-column label="地址" min-width="240"><template #default="{row}"><el-input v-model="row.address" :disabled="!canConfig" /></template></el-table-column>
            <el-table-column label="客服电话" width="160"><template #default="{row}"><el-input v-model="row.phone" :disabled="!canConfig" /></template></el-table-column>
            <el-table-column label="启用" width="80"><template #default="{row}"><el-switch v-model="row.enabled" :disabled="!canConfig || row.id === companies.defaultId" /></template></el-table-column>
            <el-table-column label="操作" width="80"><template #default="{$index}"><el-button link type="danger" :disabled="!canConfig || companies.list.length <= 1" @click="companies.list.splice($index,1)">删除</el-button></template></el-table-column>
          </el-table>
          <div class="card-foot"><el-button :disabled="!canConfig" @click="companies.list.push({id:'',name_cn:'',name_en:'',address:'',phone:'',enabled:true})">添加服务主体</el-button><el-button type="primary" :disabled="!canConfig" @click="saveCompanies">保存服务主体</el-button></div>
        </el-card>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import Mock from '@/mock'
import { canCap } from '@/permissions'

const role = (Mock.crmMe().data || {}).role
const canConfig = canCap(role, 'quote.config')
const group = ref('models')
const models = ref([])
const bands = ref([])
const levels = ref([])
const serviceContent = ref([])
const inspection = ref([])
const companies = ref({ defaultId: '', list: [] })
const serviceLevel = ref('')
const newModel = ref({ modelCode: '', modelName: '', seriesFamily: '' })

function load() {
  const r = Mock.quoteEnums()
  if (r.code !== 200) return ElMessage.error(r.msg)
  models.value = structuredClone(r.data.allModels || r.data.models || [])
  bands.value = structuredClone(r.data.rateAxis?.ageBands || [])
  levels.value = structuredClone(r.data.rateAxis?.levels || [])
  serviceContent.value = structuredClone(r.data.serviceAppendix || [])
  inspection.value = structuredClone(r.data.inspectionStandard || [])
  companies.value = structuredClone(r.data.companies || { defaultId: '', list: [] })
  if (!levels.value.some((x) => x.code === serviceLevel.value)) serviceLevel.value = levels.value[0]?.code || ''
}
function saveResult(r) { if (r.code !== 200) return ElMessage.error(r.msg); ElMessage.success(r.msg); load() }
function addModel() {
  const r = Mock.saveQuoteModel(newModel.value)
  if (r.code !== 200) return ElMessage.error(r.msg)
  newModel.value = { modelCode: '', modelName: '', seriesFamily: '' }
  saveResult(r)
}
function saveModel(row) { saveResult(Mock.saveQuoteModel({ id: row.id, modelCode: row.model_code, modelName: row.model_name, seriesFamily: row.series_family })) }
function toggleModel(row) {
  const next = row.status === 'ENABLED' ? 'DISABLED' : 'ENABLED'
  saveResult(Mock.setQuoteModelStatus({ id: row.id, status: next }))
}
function addBand() {
  const last = bands.value.slice().sort((a,b) => Number(a.max)-Number(b.max)).at(-1)
  const min = Number(last?.max || 0) + 1
  bands.value.push({ min, max: min + 2 })
}
function saveBands() { saveResult(Mock.saveQuoteAgeBands({ rows: bands.value })) }
function saveLevels() { saveResult(Mock.saveQuoteServiceLevels({ rows: levels.value })) }
function serviceGroup(code) {
  let group = serviceContent.value.find((x) => x.levelCode === code)
  if (!group) { group = { levelCode: code, items: [] }; serviceContent.value.push(group) }
  return group
}
function saveAppendix() { saveResult(Mock.saveQuoteAppendix({ serviceContent: serviceContent.value, inspectionStandard: inspection.value })) }
function saveCompanies() { saveResult(Mock.saveQuoteCompanies(companies.value)) }
onMounted(load)
</script>

<style scoped>
.quote-settings { display: flex; flex-direction: column; gap: 12px; }
.page-head { padding: 4px 0 8px; }
.page-head h2 { margin: 0; color: var(--c-ink); font-size: 24px; font-weight: 650; }
.page-head p { margin: 7px 0 0; color: var(--c-muted); font-size: 14px; }
.section-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.new-model { display: grid; grid-template-columns: 150px minmax(180px,1fr) 130px auto; gap: 10px; }
.axis-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.card-foot { display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px; }
.footnote { margin-top: 12px; font-size: 12px; }
.template-title { margin-bottom: 12px; color: var(--c-ink); font-size: 16px; font-weight: 600; }
.service-tabs { min-height: 340px; }
.service-tabs :deep(.el-tabs__content) { padding-left: 14px; }
.mb12 { margin-bottom: 12px; }
@media (max-width: 820px) { .axis-grid { grid-template-columns: 1fr; } .new-model { grid-template-columns: 1fr 1fr; } }
@media (max-width: 520px) { .new-model { grid-template-columns: 1fr; } }
</style>
