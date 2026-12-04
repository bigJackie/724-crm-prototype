<template>
 <el-dialog append-to-body v-model="visible" :title="record?'编辑商机':'新建商机'" width="min(980px,94vw)" :close-on-click-modal="false">
  <el-form label-position="top" :model="form" class="opportunity-form">
   <div class="form-section">项目与客户</div>
   <el-form-item label="项目名称" required :error="errors.opp_name"><el-input v-model="form.opp_name" :readonly="identityLocked" maxlength="200"/></el-form-item><el-form-item label="客户名称" required :error="errors.customer_name"><el-input v-if="identityLocked" v-model="form.customer_name" readonly/><el-autocomplete v-else v-model="form.customer_name" :fetch-suggestions="searchCustomers" value-key="value" clearable maxlength="200" @input="form.customer_code=''" @select="pickCustomer"/></el-form-item>
   <el-form-item label="服务主体" required :error="errors.service_company_id"><el-select v-model="form.service_company_id" filterable><el-option v-for="company in enums.companies" :key="company.id" :value="company.id" :label="company.name"/></el-select></el-form-item>
   <el-form-item label="项目类别" required :error="errors.project_type"><el-select v-model="form.project_type" :disabled="Boolean(record?.main_quote_no)"><el-option v-for="value in enums.types" :key="value" :value="value"/></el-select></el-form-item>
   <el-form-item label="客户类别" required :error="errors.customer_category"><el-select v-model="form.customer_category"><el-option v-for="item in enums.customerCategories" :key="item.value" :value="item.value" :label="item.label"/></el-select></el-form-item>
   <el-form-item label="销售" required :error="errors.owner_user_id"><el-select v-model="form.owner_user_id" filterable><el-option v-for="item in enums.owners" :key="item.userId" :value="item.userId" :label="item.name"/></el-select></el-form-item>
   <el-form-item label="项目来源" required :error="errors.project_source"><el-select v-model="form.project_source"><el-option v-for="value in enums.sources" :key="value" :value="value"/></el-select></el-form-item><el-form-item v-if="form.project_source==='业务合伙人'" label="合伙人名称" required :error="errors.partner_name"><el-input v-model="form.partner_name"/></el-form-item>
   <div class="form-section">产品需求</div>
   <el-form-item label="型号与数量" required :error="errors.model || errors.quantity || errors.products" class="product-items">
    <div class="product-rows">
     <div v-for="(item,index) in form.products" :key="index" class="product-row">
      <el-select v-model="item.model" filterable default-first-option clearable :aria-label="'型号 '+(index+1)" placeholder="型号">
       <el-option v-if="item.model && !(enums.models||[]).some(m=>m.modelCode===item.model)" :value="item.model" :label="item.model+'（历史型号）'"/>
       <el-option v-for="model in enums.models" :key="model.modelCode" :value="model.modelCode" :label="model.modelCode+' · '+model.modelName"/>
      </el-select>
      <el-input-number v-model="item.quantity" :min="1" :precision="0" :controls="false" :aria-label="'数量 '+(index+1)" placeholder="数量"/>
      <el-button link type="danger" :disabled="form.products.length===1" @click="form.products.splice(index,1)">移除</el-button>
     </div>
     <el-button @click="form.products.push({model:'',quantity:null})">添加型号</el-button>
    </div>
   </el-form-item>
   <div class="form-section">金额与时间</div>
   <el-form-item label="预计签约金额" required :error="errors.expected_amount"><OpportunityMoneyInput v-model="form.expected_amount"/></el-form-item>
   <el-form-item label="税率" required :error="errors.tax_rate_bp"><el-select v-model="form.tax_rate_bp"><el-option :value="600" label="6%"/><el-option :value="1300" label="13%"/></el-select></el-form-item>
   <el-form-item label="预计签约月份" required :error="errors.expected_month"><el-date-picker v-model="form.expected_month" type="month" value-format="YYYY-MM" format="YYYY年MM月"/></el-form-item>
   <el-form-item label="预计签约周" required :error="errors.expected_week"><el-select v-model="form.expected_week"><el-option v-for="week in enums.weeks" :key="week" :value="week"/></el-select></el-form-item>
   <div class="form-section">协作信息</div>
   <el-form-item label="交付负责人"><el-select v-model="form.delivery_owner_id" clearable filterable><el-option v-for="person in enums.people" :key="person.userId" :value="String(person.userId)" :label="person.name"/></el-select></el-form-item>
   <el-form-item label="内部商务接口人" :error="errors.business_owner_id"><el-select v-model="form.business_owner_id" clearable filterable><el-option v-for="person in enums.businessPeople" :key="person.userId" :value="String(person.userId)" :label="person.name"/></el-select></el-form-item>
   <el-form-item v-if="canGrant" label="报价经办授权" :error="errors.quote_collaborator_ids"><el-select v-model="form.quote_collaborator_ids" multiple filterable clearable><el-option v-for="person in enums.quoteStaff" :key="person.userId" :value="person.userId" :label="person.name"/></el-select></el-form-item>

   <el-form-item label="预计回款日期"><el-date-picker v-model="form.expected_payment_date" value-format="YYYY-MM-DD"/></el-form-item><el-form-item label="备注"><el-input v-model="form.remark" maxlength="1000"/></el-form-item>
  </el-form>
  <template #footer><el-button @click="visible=false">取消</el-button><el-button v-if="!record||record.isDraft" @click="save(true)">存草稿</el-button><el-button type="primary" @click="save(false)">保存商机</el-button></template>
 </el-dialog>
</template>
<script setup>
import {computed,reactive,ref,watch} from 'vue';import {ElMessage,ElMessageBox} from 'element-plus';import Mock from '@/mock';import {canCap} from '@/permissions';import OpportunityMoneyInput from './OpportunityMoneyInput.vue'
const props=defineProps({modelValue:Boolean,record:Object}),emit=defineEmits(['update:modelValue','saved']),visible=computed({get:()=>props.modelValue,set:v=>emit('update:modelValue',v)}),enums=ref({}),errors=ref({}),form=reactive({})
const canGrant=canCap(Mock.crmMe().data.role,'opportunity.grantQuote')
const identityLocked=computed(()=>Boolean(props.record?.commercial_identity_locked || (props.record && !props.record.isDraft && props.record.service_company_id)))
function searchCustomers(keyword,callback){const r=Mock.listCustomers({keyword,pageNum:1,pageSize:20});callback((r.rows||[]).map(c=>({...c,value:c.customerName})))}
function pickCustomer(customer){form.customer_code=customer.customerCode;form.customer_name=customer.customerName}
watch(()=>props.modelValue,value=>{if(!value)return;enums.value=Mock.opportunityPipelineEnums().data;errors.value={};const r=props.record||{},me=Mock.crmMe().data;Object.assign(form,{opp_name:r.opp_name||'',customer_name:r.customerName||'',customer_code:r.customerCode||'',service_company_id:r.service_company_id||'',quote_collaborator_ids:[...(r.quote_collaborator_ids||[])],project_type:r.project_type||'',customer_category:r.customer_category||'',owner_user_id:r.owner_user_id||(me.role==='SALES'?me.userId:null),project_source:r.project_source||'',partner_name:r.partner_name||'',expected_amount:r.expectedAmount??null,expected_month:r.expected_month||'',expected_week:r.expected_week||'',tax_rate_bp:r.tax_rate_bp??600,delivery_owner_id:String(r.delivery_owner_id||''),business_owner_id:String(r.business_owner_id||''),expected_payment_date:r.expected_payment_date||'',remark:r.remark||'',products:r.products?.length?r.products.map(item=>({...item})):[{model:r.model||'',quantity:r.quantity??null}]})})
async function save(draft){
 const payload={...form,is_draft:draft}
 if(!canGrant)delete payload.quote_collaborator_ids
 if(props.record)Object.assign(payload,{oppId:props.record.oppId,rowVersion:props.record.rowVersion})
 let result=Mock.saveOpportunity(payload)
 if(result.confirmQuoteChange){
  try{await ElMessageBox.confirm(result.msg,'确认商机需求变更',{type:'warning',confirmButtonText:'确认保存',cancelButtonText:'取消'})}catch{return}
  result=Mock.saveOpportunity({...payload,confirm_quote_change:true})
 }
 if(result.code!==200){errors.value=result.fields||{[result.field]:result.msg};ElMessage.error(result.msg);return}
 visible.value=false;emit('saved',result.data.opp);ElMessage.success('已保存商机')
}
</script>
<style scoped>.opportunity-form{display:grid;grid-template-columns:1fr 1fr;gap:0 20px}.opportunity-form :deep(.el-autocomplete),.opportunity-form :deep(.el-input-number),.opportunity-form :deep(.el-select),.opportunity-form :deep(.el-date-editor){width:100%}.form-section{grid-column:1/-1;font-weight:600;font-size:14px;margin:8px 0 18px;padding-bottom:10px;border-bottom:1px solid var(--c-line)}@media(max-width:650px){.opportunity-form{grid-template-columns:1fr}}.product-items{grid-column:1/-1}.product-rows{width:100%}.product-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(70px,120px) auto;align-items:center;gap:8px;margin-bottom:8px}</style>
