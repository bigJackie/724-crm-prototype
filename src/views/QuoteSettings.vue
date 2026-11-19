<template>
  <div class="quote-settings">
    <el-alert v-if="!canConfig" type="info" :closable="false" show-icon title="当前角色只读：基础设置仅销售负责人和系统管理员可维护。" />
    <el-tabs v-model="group" class="settings-tabs">
      <el-tab-pane label="型号与系列" name="models">
        <el-card ref="modelCard" shadow="never">
          <template #header><div class="section-head"><b>型号与系列</b><el-button v-if="canConfig" type="primary" @click="openModel()">新增型号</el-button></div></template>
          <el-table highlight-current-row row-key="id" :data="pagedModels" :max-height="tableHeight" size="small">
            <el-table-column prop="series_family" label="系列" width="78" show-overflow-tooltip />
            <el-table-column prop="model_part" label="型号" min-width="100" show-overflow-tooltip />
            <el-table-column prop="model_code" label="型号码" min-width="110" show-overflow-tooltip />
            <el-table-column prop="model_name" label="型号名称" min-width="150" show-overflow-tooltip />
            <el-table-column label="启用" width="80"><template #default="{row}"><el-switch :model-value="row.status === 'ENABLED'" :disabled="!canConfig" :aria-label="`切换型号 ${row.model_code} 启用状态`" @change="toggleModel(row,$event)" /></template></el-table-column>
            <el-table-column v-if="canConfig" label="操作" width="140"><template #default="{row}">
              <el-button link type="primary" :disabled="row.status === 'ENABLED'" @click="openModel(row)">修改</el-button>
              <span :title="row.hasOpportunities ? '已被商机引用，不能删除' : row.hasRepairCodes ? '已设置维修报价代码，不能删除' : row.status === 'ENABLED' ? '请先停用型号' : ''"><el-button v-if="canDeleteModel" link type="danger" :disabled="row.status !== 'DISABLED' || row.hasRepairCodes || row.hasOpportunities" @click="removeModel(row)">删除</el-button></span>
            </template></el-table-column>
          </el-table>
          <el-pagination v-model:current-page="modelPage" :page-size="10" :total="models.length" layout="total, prev, pager, next" class="table-pager" />
        </el-card>
      </el-tab-pane>
      <el-tab-pane label="维保设置" name="maintenance">
        <div class="maintenance-cards">
          <el-card shadow="never">
            <template #header><div class="section-head"><b>使用年限区间</b><div><el-button :disabled="!canConfig" type="primary" plain @click="addBand">+ 添加区间</el-button><el-button :disabled="!canConfig" type="primary" @click="saveBands">保存区间</el-button></div></div></template>
            <el-table highlight-current-row :data="bands" size="small">
              <el-table-column label="起始年" min-width="140"><template #default="{row}"><el-input-number v-model="row.min" :min="1" :controls="true" controls-position="right" :disabled="!canConfig" /></template></el-table-column>
              <el-table-column label="结束年" min-width="140"><template #default="{row}"><el-input-number v-model="row.max" :min="row.min || 1" :controls="true" controls-position="right" :disabled="!canConfig" /></template></el-table-column>
              <el-table-column label="区间预览" min-width="110"><template #default="{row}">{{ row.min }}–{{ row.max }} 年</template></el-table-column>
              <el-table-column label="操作" width="70"><template #default="{$index}"><el-button link type="danger" :disabled="!canConfig || bands.length <= 1" @click="removeBand($index)">删除</el-button></template></el-table-column>
            </el-table>
          </el-card>
          <el-card shadow="never">
            <template #header><div class="section-head"><b>服务内容模板</b><div class="head-actions"><el-button :disabled="!canConfig" @click="openLevel()">新增档位</el-button><el-button type="primary" :disabled="!canConfig" @click="saveMaintenance">保存维保设置</el-button></div></div></template>
            <el-alert type="warning" show-icon :closable="false" class="template-warning"><template #title>内容会出现在<strong>维保</strong>报价单附页；按档位维护</template></el-alert>
            <div class="service-layout">
              <nav class="level-nav" aria-label="服务档位"><div v-for="level in levels" :key="level.code" class="level-nav-row" :class="{active:serviceLevel===level.code}"><button class="level-select" @click="serviceLevel=level.code">{{ level.name }} <small>{{ level.code }}</small></button><el-button :icon="Edit" link :disabled="!canConfig" :aria-label="`修改${level.name}档位`" @click="openLevel(level)" /></div></nav>
              <QuoteTemplateEditor v-if="activeLevel" :key="serviceLevel" :template="serviceGroup(serviceLevel)" :disabled="!canConfig" />
            </div>
          </el-card>
        </div>
      </el-tab-pane>
      <el-tab-pane label="维修设置" name="repair"><QuoteRepairSettings /></el-tab-pane>
      <el-tab-pane label="验机标准" name="inspection">
        <el-card shadow="never">
          <template #header><div class="section-head"><b>验机标准</b><el-button type="primary" :disabled="!canConfig" @click="saveInspection">保存验机标准</el-button></div></template>
          <el-alert type="warning" show-icon :closable="false" class="template-warning"><template #title>内容会附加在<strong>所有</strong>报价单附页</template></el-alert>
          <QuoteTemplateEditor :template="inspection" kind="inspection" :disabled="!canConfig" />
        </el-card>
      </el-tab-pane>
      <el-tab-pane label="服务主体" name="companies">
        <el-card ref="companyCard" shadow="never" class="companies-card">
          <template #header><div class="section-head"><b>服务主体</b><el-button type="primary" :disabled="!canConfig" @click="openCompany()">添加服务主体</el-button></div></template>
          <el-table highlight-current-row row-key="id" :data="pagedCompanies" :max-height="tableHeight" size="small" class="company-table">

            <el-table-column prop="id" label="编码" width="62" show-overflow-tooltip />
            <el-table-column prop="name_cn" label="中文名称" min-width="120" show-overflow-tooltip />
            <el-table-column prop="name_en" label="英文名称" min-width="130" show-overflow-tooltip />
            <el-table-column prop="address" label="地址" min-width="130" show-overflow-tooltip />
            <el-table-column prop="phone" label="客服电话" width="110" show-overflow-tooltip />
            <el-table-column label="启用" width="64"><template #default="{row}"><el-switch :model-value="row.enabled" :disabled="!canConfig || row.id === companies.defaultId" @change="toggleCompany(row,$event)" /></template></el-table-column>
            <el-table-column label="默认" width="64"><template #default="{row}"><el-switch :model-value="row.id === companies.defaultId" :disabled="!canConfig || !row.enabled || row.id === companies.defaultId" :aria-label="`设为默认主体 ${row.name_cn}`" @change="setDefaultCompany(row)" /></template></el-table-column>
            <el-table-column v-if="canConfig" label="操作" width="104"><template #default="{row}"><div class="company-actions"><el-button link type="primary" :disabled="row.enabled" @click="openCompany(row)">修改</el-button><el-button link type="danger" :disabled="row.enabled || row.id === companies.defaultId || companies.list.length <= 1" @click="removeCompany(row)">删除</el-button></div></template></el-table-column>
          </el-table>
          <el-pagination v-model:current-page="companyPage" :page-size="10" :total="companies.list.length" layout="total, prev, pager, next" class="table-pager" />
        </el-card>
      </el-tab-pane>
    </el-tabs>

    <el-dialog append-to-body v-model="modelDlg.visible" :title="modelDlg.id ? '修改型号' : '新增型号'" width="520px">
      <el-form label-width="90px">
        <el-form-item label="系列" required :error="modelErrors.seriesFamily"><el-input v-model="modelDlg.seriesFamily" maxlength="4" placeholder="仅英文和数字" :formatter="value=>String(value).replace(/[^A-Za-z0-9]/g,'').toUpperCase()" :parser="value=>String(value).replace(/[^A-Za-z0-9]/g,'').toUpperCase()" /></el-form-item>
        <el-form-item label="型号" required :error="modelErrors.modelPart"><el-input v-model="modelDlg.modelPart" placeholder="例如 200" /></el-form-item>
        <el-form-item label="型号名称" required :error="modelErrors.modelName"><el-input v-model="modelDlg.modelName" /></el-form-item>
        <el-form-item label="型号码"><el-input :model-value="generatedModelCode" readonly aria-readonly="true" class="readonly-field" aria-label="自动生成型号码" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="modelDlg.visible=false">取消</el-button><el-button type="primary" @click="submitModel">保存</el-button></template>
    </el-dialog>
    <el-dialog append-to-body v-model="levelDlg.visible" :title="levelDlg.originalCode ? '修改档位' : '新增档位'" width="480px">
      <el-form label-width="90px"><el-form-item label="档位编码" required :error="levelErrors.code"><el-input v-model="levelDlg.code" :disabled="!!levelDlg.originalCode" /></el-form-item><el-form-item label="档位名称" required :error="levelErrors.name"><el-input v-model="levelDlg.name" /></el-form-item></el-form>
      <template #footer><div class="level-dialog-footer"><el-button v-if="levelDlg.originalCode" type="danger" :disabled="levels.length <= 1" @click="removeLevel(levelDlg.originalCode)">删除档位</el-button><div class="footer-right"><el-button @click="levelDlg.visible=false">取消</el-button><el-button type="primary" @click="submitLevel">确定</el-button></div></div></template>
    </el-dialog>
    <el-dialog append-to-body v-model="companyDlg.visible" :title="companyDlg.originalId ? '修改服务主体' : '添加服务主体'" width="min(640px,94vw)">
      <el-form label-width="100px">
        <el-form-item v-for="field in companyFields" :key="field.key" :label="field.label" required :error="companyErrors[field.key]"><el-input v-model="companyDlg[field.key]" :readonly="field.key === 'id' && !!companyDlg.originalId" :type="field.key === 'address' ? 'textarea' : 'text'" /></el-form-item>
        <el-form-item label="启用" required><el-switch v-model="companyDlg.enabled" :disabled="!!companyDlg.originalId || companyDlg.id === companies.defaultId" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="companyDlg.visible=false">取消</el-button><el-button type="primary" @click="submitCompany">保存</el-button></template>
    </el-dialog>
  </div>
</template>
<script setup>
import QuoteRepairSettings from './QuoteRepairSettings.vue'
import { computed, nextTick, onMounted, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import Mock from '@/mock'
import { canCap } from '@/permissions'
import { Edit } from '@element-plus/icons-vue'
import { serviceTemplate, inspectionTemplate } from '@/lib/quote/templates'
import QuoteTemplateEditor from './QuoteTemplateEditor.vue'
const role = (Mock.crmMe().data || {}).role
const canConfig = canCap(role,'quote.config'), canDeleteModel = canCap(role,'quote.model.delete')
const group=ref('models'), models=ref([]), bands=ref([]), levels=ref([]), serviceContent=ref([]), serviceLevel=ref('')
const inspection=ref(inspectionTemplate()), companies=ref({defaultId:'',list:[]})
const modelCard=ref(null), companyCard=ref(null), tableHeight=ref(360), modelPage=ref(1), companyPage=ref(1)
const pagedModels=computed(()=>models.value.slice((modelPage.value-1)*10,modelPage.value*10))
const pagedCompanies=computed(()=>companies.value.list.slice((companyPage.value-1)*10,companyPage.value*10))
const activeLevel=computed(()=>levels.value.find(level=>level.code===serviceLevel.value))
const modelDlg=reactive({visible:false,id:null,seriesFamily:'',modelPart:'',modelName:'',original:null}), modelErrors=ref({})
const levelDlg=reactive({visible:false,code:'',name:'',originalCode:''}), levelErrors=ref({})
const companyFields=[{key:'id',label:'编码'},{key:'name_cn',label:'中文名称'},{key:'name_en',label:'英文名称'},{key:'address',label:'地址'},{key:'phone',label:'客服电话'}]
const companyDlg=reactive({visible:false,originalId:'',id:'',name_cn:'',name_en:'',address:'',phone:'',enabled:true}), companyErrors=ref({})
const generatedModelCode=computed(()=>{
 const series=String(modelDlg.seriesFamily||'').trim().toUpperCase(), part=String(modelDlg.modelPart||'').trim().toUpperCase()
 return modelDlg.original && series===modelDlg.original.series_family && part===modelDlg.original.model_part ? modelDlg.original.model_code : series+part
})
function enums(){const r=Mock.quoteEnums();if(r.code!==200){ElMessage.error(r.msg);return null}return r.data}
function load(){const d=enums();if(!d)return;models.value=d.allModels||[];bands.value=d.rateAxis.ageBands;levels.value=d.rateAxis.levels;serviceContent.value=d.serviceAppendix;inspection.value=d.inspectionTemplate;companies.value=d.companies;serviceLevel.value=levels.value[0]?.code||'';nextTick(sizeTable)}
function notify(r){if(r.code!==200){ElMessage.error(r.msg);return false}ElMessage.success(r.msg);return true}
async function confirmRemove(message){try{await ElMessageBox.confirm(message,'确认操作',{type:'warning',confirmButtonText:'确认操作',confirmButtonClass:'el-button--danger',cancelButtonText:'取消'});return true}catch{return false}}
function openModel(row){if(row?.status==='ENABLED')return ElMessage.warning('请先停用型号，再修改');modelErrors.value={};Object.assign(modelDlg,{visible:true,id:row?.id||null,seriesFamily:row?.series_family||'',modelPart:row?.model_part||'',modelName:row?.model_name||'',original:row?{...row}:null})}
function submitModel(){const r=Mock.saveQuoteModel({id:modelDlg.id,seriesFamily:modelDlg.seriesFamily,modelPart:modelDlg.modelPart,modelName:modelDlg.modelName});if(r.code!==200){if(r.field)modelErrors.value={[r.field]:r.msg};else ElMessage.error(r.msg);return}modelDlg.visible=false;notify(r);models.value=enums().allModels;nextTick(sizeTable)}
async function toggleModel(row,enabled){if(!enabled&&!await confirmRemove(`确认停用型号 ${row.model_code}？停用后新报价不可选择。`))return;if(notify(Mock.setQuoteModelStatus({id:row.id,status:enabled?'ENABLED':'DISABLED'})))models.value=enums().allModels}
async function removeModel(row){if(!await confirmRemove(`确认删除已停用型号 ${row.model_code}？已有报价快照保留。`))return;if(notify(Mock.deleteQuoteModel({id:row.id}))){models.value=enums().allModels;modelPage.value=Math.min(modelPage.value,Math.max(1,Math.ceil(models.value.length/10)))}}
function addBand(){const max=Math.max(0,...bands.value.map(band=>Number(band.max)||0));bands.value.push({min:max+1,max:max+3})}
async function removeBand(index){if(await confirmRemove('确认删除此年限区间？保存后将影响维保配置。'))bands.value.splice(index,1)}
function saveBands(){const r=Mock.saveQuoteAgeBands({rows:bands.value});if(notify(r))bands.value=r.rows}
function serviceGroup(code){let value=serviceContent.value.find(item=>item.levelCode===code);if(!value){value=serviceTemplate({levelCode:code},levels.value.find(level=>level.code===code)?.name);serviceContent.value.push(value)}return value}
function openLevel(row){levelErrors.value={};Object.assign(levelDlg,{visible:true,code:row?.code||'',name:row?.name||'',originalCode:row?.code||''})}
function submitLevel(){const code=levelDlg.code.trim().toUpperCase(),name=levelDlg.name.trim();const errors={};if(!/^[A-Z0-9_]{2,16}$/.test(code))errors.code='请输入 2–16 位大写字母、数字或下划线';if(!name)errors.name='请输入档位名称';if(!levelDlg.originalCode&&levels.value.some(level=>level.code===code))errors.code='档位编码已存在';levelErrors.value=errors;if(Object.keys(errors).length)return;const row=levels.value.find(level=>level.code===levelDlg.originalCode);if(row)row.name=name;else{levels.value.push({code,name});serviceGroup(code)}serviceLevel.value=code;levelDlg.visible=false}
async function removeLevel(code){if(levels.value.length<=1)return;if(!await confirmRemove('确认删除该服务档位及其内容模板？保存维保设置后生效。'))return;levels.value=levels.value.filter(level=>level.code!==code);serviceContent.value=serviceContent.value.filter(item=>item.levelCode!==code);if(serviceLevel.value===code)serviceLevel.value=levels.value[0]?.code||'';levelDlg.visible=false}
function saveMaintenance(){const empty=levels.value.find(level=>!String(serviceGroup(level.code).title||'').trim());if(empty){serviceLevel.value=empty.code;return ElMessage.warning('请填写服务内容模板标题')}for(const level of levels.value)serviceGroup(level.code);if(notify(Mock.saveQuoteMaintenance({levels:levels.value,serviceContent:serviceContent.value}))){const d=enums();levels.value=d.rateAxis.levels;serviceContent.value=d.serviceAppendix}}
function saveInspection(){if(!String(inspection.value.title||'').trim())return ElMessage.warning('请填写验机标准标题');if(notify(Mock.saveQuoteAppendix({inspectionTemplate:{title:inspection.value.title,columns:inspection.value.columns},inspectionStandard:inspection.value.items})))inspection.value=enums().inspectionTemplate}
function openCompany(row){if(row?.enabled)return ElMessage.warning('请先停用服务主体，再修改');companyErrors.value={};Object.assign(companyDlg,{visible:true,originalId:row?.id||'',id:row?.id||'',name_cn:row?.name_cn||'',name_en:row?.name_en||'',address:row?.address||'',phone:row?.phone||'',enabled:row?.enabled??true})}
function refreshCompanies(){companies.value=enums().companies;companyPage.value=Math.min(companyPage.value,Math.max(1,Math.ceil(companies.value.list.length/10)));nextTick(sizeTable)}
function submitCompany(){const errors={};for(const field of companyFields)if(!String(companyDlg[field.key]||'').trim())errors[field.key]=field.label+'必填';companyErrors.value=errors;if(Object.keys(errors).length)return;const r=Mock.saveQuoteCompany({...companyDlg,createNew:!companyDlg.originalId});if(r.code!==200){if(r.field)companyErrors.value[r.field]=r.msg;else ElMessage.error(r.msg);return}companyDlg.visible=false;notify(r);refreshCompanies()}
function setDefaultCompany(row){if(notify(Mock.setDefaultQuoteCompany({id:row.id})))refreshCompanies()}
async function toggleCompany(row,enabled){if(!enabled&&!await confirmRemove(`确认停用服务主体 ${row.name_cn}？`))return;if(notify(Mock.setQuoteCompanyStatus({id:row.id,enabled})))refreshCompanies()}
async function removeCompany(row){if(row.enabled)return ElMessage.warning('请先停用服务主体，再删除');if(!await confirmRemove(`确认删除服务主体 ${row.name_cn}？已发报价快照保留。`))return;if(notify(Mock.deleteQuoteCompany({id:row.id})))refreshCompanies()}
function sizeTable(){const card=(group.value==='models'?modelCard.value:group.value==='companies'?companyCard.value:null)?.$el;const table=card?.querySelector('.el-table'),content=card?.closest('.content');if(!table||!content)return;const bottom=content.getBoundingClientRect().bottom-parseFloat(getComputedStyle(content).paddingBottom);const top=table.getBoundingClientRect().top+content.scrollTop;tableHeight.value=Math.max(150,Math.floor(bottom-top-68))}
watch(group,()=>nextTick(sizeTable))
let observer
onMounted(()=>{load();observer=new ResizeObserver(sizeTable);const content=modelCard.value?.$el.closest('.content');if(content)observer.observe(content);window.addEventListener('resize',sizeTable)})
onBeforeUnmount(()=>{observer?.disconnect();window.removeEventListener('resize',sizeTable)})
</script>
<style scoped>
.quote-settings,.maintenance-cards { display:flex; flex-direction:column; gap:16px; min-width:0; }
.section-head { display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; }
.head-actions { display:flex; gap:8px; flex-wrap:wrap; }
.head-actions :deep(.el-button+.el-button) { margin-left:0; }
.table-pager { margin-top:12px; }
.template-warning { margin-bottom:18px; }
.service-layout { display:grid; grid-template-columns:180px minmax(0,1fr); gap:20px; }
.level-nav { border-right:1px solid var(--c-line); padding-right:12px; }
.level-nav-row { display:flex; align-items:center; border-radius:10px; }
.level-nav-row.active { background:var(--el-color-primary-light-9); color:var(--c-primary); }
.level-select { flex:1; min-width:0; border:0; background:transparent; color:inherit; text-align:left; padding:14px 8px; cursor:pointer; }
.level-nav-row.active .level-select { font-weight:600; }
.level-nav-row :deep(.el-button) { flex:none; width:28px; height:28px; padding:0; margin:0 4px 0 0; }
.level-nav small { color:var(--c-muted); white-space:nowrap; font-size:11px; }
.level-dialog-footer { display:flex; align-items:center; gap:12px; }
.footer-right { margin-left:auto; }
.readonly-field :deep(.el-input__wrapper) { background:var(--c-fill); box-shadow:0 0 0 1px var(--c-line) inset; }
.readonly-field :deep(.el-input__inner) { cursor:default; color:var(--c-muted); }
.company-table { width:100%; }
.company-actions { display:flex; gap:8px; white-space:nowrap; }
.company-actions :deep(.el-button+.el-button){margin-left:0;}
@media(max-width:900px){.service-layout{grid-template-columns:1fr;}.level-nav{display:flex;overflow:auto;border:0;padding:0;}.level-nav-row{flex:0 0 auto;min-width:150px;}.company-table{min-width:800px;}.companies-card :deep(.el-card__body){overflow-x:auto;}}
</style>
