<template>
 <div>
  <el-card shadow="never" class="mb12"><div class="report-filters"><el-date-picker v-if="isTrend" v-model="trendRange" type="monthrange" value-format="YYYY-MM" start-placeholder="签约开始月份" end-placeholder="签约结束月份"/><el-date-picker v-else v-model="range" type="daterange" value-format="YYYY-MM-DD" start-placeholder="创建开始日期" end-placeholder="结束日期"/><el-select v-model="q.owner_user_id" clearable filterable placeholder="销售"><el-option v-for="p in enums.owners" :key="p.userId" :value="p.userId" :label="p.name"/></el-select><el-select v-model="q.service_company_id" clearable placeholder="服务主体"><el-option v-for="company in enums.companies" :key="company.id" :value="company.id" :label="company.name"/></el-select><el-select v-model="q.project_type" clearable placeholder="项目类别"><el-option v-for="r in enums.types" :key="r" :value="r"/></el-select><el-select v-model="q.customer_category" clearable placeholder="客户类别"><el-option v-for="r in enums.customerCategories" :key="r.value" :value="r.value" :label="r.label"/></el-select><el-date-picker v-if="!isTrend" v-model="q.expected_month" type="month" value-format="YYYY-MM" placeholder="预计签约月份"/><el-select v-if="!isTrend" v-model="q.expected_week" clearable placeholder="预计签约周"><el-option v-for="w in enums.weeks" :key="w" :value="w"/></el-select><el-button @click="reset">重置</el-button></div></el-card>
  <div v-if="!isTrend" class="report-kpis"><el-card v-for="c in cards" :key="c.label" shadow="never"><div class="muted" :title="c.title">{{ c.label }}</div><OpportunityMoney v-if="c.money" :amount="c.value"/><b v-else>{{ c.value }}</b></el-card></div>
  <el-alert v-if="!isTrend && data.financeIncomplete" :title="`${data.financeIncomplete} 个已签约项目的款票数据未填齐，款票汇总仅计已登记部分。`" type="warning" :closable="false" class="mb12"/>
  <el-card shadow="never" class="dimension-card" data-guide="opp-analysis"><template #header><div class="dimension-header"><el-tabs v-model="dimension" class="dimension-tabs"><el-tab-pane v-for="item in dimensions" :key="item.value" :name="item.value" :label="item.label"/></el-tabs><el-segmented v-model="displayMode" :options="['图表','数据']" aria-label="分析展示方式"/></div></template>
    <template v-if="isTrend">
      <MonthlyTrend v-if="displayMode==='图表'" :rows="data.trend || []" :series="trendSeries" :format-axis="formatTrendAxis" :format-value="fenToYuanText" />
      <el-table v-else highlight-current-row row-key="month" :data="data.trend" max-height="420">
        <el-table-column prop="month" label="实际签约月份" min-width="125"/>
        <el-table-column label="实际签约金额（含税）" min-width="185" align="right">
          <template #default="{row}"><OpportunityMoney :amount="row.signedAmountFen / 100"/></template>
        </el-table-column>
      </el-table>
    </template>
    <OpportunityCharts v-else-if="displayMode==='图表'" :rows="chartRows" :count-title="isForecast ? '未签商机数' : undefined"
      :second-amount-label="isForecast ? '' : undefined" @select="openGroup"/>
    <el-table v-else highlight-current-row row-key="value" :data="groups" max-height="420">
      <el-table-column label="维度" min-width="160" show-overflow-tooltip><template #default="{row}">{{ label(row) }}</template></el-table-column>
      <el-table-column prop="count" :label="isForecast ? '未签商机数' : '正式商机数'" width="110" align="right"/>
      <el-table-column label="未签预计金额（含税）" min-width="180" align="right"><template #default="{row}"><OpportunityMoney :amount="row.expectedAmount"/></template></el-table-column>
      <el-table-column v-if="!isForecast" label="实际签约金额（含税）" min-width="180" align="right"><template #default="{row}"><OpportunityMoney :amount="row.actualAmount"/></template></el-table-column>
    </el-table>
  </el-card>
 </div>
</template>
<script setup>
import {computed,onMounted,reactive,ref,watch} from 'vue'
import Mock from '@/mock'
import {canModule} from '@/permissions'
import {useRouter} from 'vue-router'
import OpportunityCharts from './components/OpportunityCharts.vue'
import OpportunityMoney from './components/OpportunityMoney.vue'
import MonthlyTrend from './components/MonthlyTrend.vue'
import { moneyPair } from '@/lib/opportunity/pipeline'
import { fenToYuanText } from '@/quote-display'
const trendSeries = [{key:'signedAmountFen', label:'实际签约金额（含税）'}]
const formatTrendAxis = fen => moneyPair(fen / 100).wan
const router=useRouter(),range=ref([]),trendRange=ref([]),q=reactive({owner_user_id:null,service_company_id:'',project_type:'',customer_category:'',expected_month:'',expected_week:''}),enums=ref({}),data=ref({}),dimension=ref('byProjectStage'),displayMode=ref('图表')
const dimensions=[{value:'byProjectStage',label:'项目阶段'},{value:'byOwner',label:'销售'},{value:'byMonth',label:'预计签约月份'},{value:'byCompany',label:'服务主体'},{value:'byType',label:'项目类别'},{value:'byCustomerCategory',label:'客户类别'},{value:'trend',label:'月度趋势'}],groups=computed(()=>data.value[dimension.value]||[])
const isTrend = computed(() => dimension.value==='trend')
const isForecast = computed(() => dimension.value==='byMonth')
const cards=computed(()=>[{label:'正式商机',value:data.value.total||0},{label:'已签约',value:data.value.win||0},{label:'丢单',value:data.value.lose||0},{label:'成单率',value:(data.value.winRate||0)+'%',title:'已签约数 ÷（已签约数 + 丢单数）'},{label:'待回款闭环',value:data.value.pendingPaymentClosure||0,title:'已验收/出库但未结清回款的签约项目数'},{label:'未签预计金额（含税）',value:data.value.openAmount||0,money:true},{label:'实际签约金额（含税）',value:data.value.contractAmount||0,money:true},{label:'累计已回款',value:data.value.receivedAmount??null,money:true},{label:'累计已开票',value:data.value.invoicedAmount??null,money:true},{label:'未回款（已登记）',value:data.value.unreceivedAmount??null,money:true}])
const chartRows=computed(()=>groups.value.map(row=>({...row,label:label(row)})))
const canOpenOpportunity=canModule(Mock.crmMe().data?.role,'opportunity')
function openGroup(row){if(!canOpenOpportunity)return;const field={byProjectStage:'project_stage',byOwner:'owner_user_id',byMonth:'expected_month',byCompany:'service_company_id',byType:'project_type',byCustomerCategory:'customer_category'}[dimension.value];if(field&&row.value!=='-')openList({[field]:row.value,...(isForecast.value ? {status:'OPEN'} : {})})}
function openList(filter){router.push({path:'/opportunity',query:{tab:'list',...Object.fromEntries(Object.entries({...q,startDate:range.value?.[0],endDate:range.value?.[1]}).filter(([,value])=>value)),...filter}})}
function label(row){if(dimension.value==='byOwner')return enums.value.staff?.find(p=>Number(p.userId)===Number(row.value))?.name||'—';if(dimension.value==='byCustomerCategory')return enums.value.customerCategories?.find(c=>c.value===row.value)?.label||'—';return row.label==='-'?'—':row.label}
function load() {
 const {expected_month, expected_week, ...common} = q
 const [monthFrom, monthTo] = trendRange.value || []
 const query = isTrend.value
   ? {...common, trend:true, monthFrom, monthTo}
   : {...q, startDate:range.value?.[0], endDate:range.value?.[1]}
 data.value = Mock.reportPipeline(query).data || {}
}
function reset(){
 if(isTrend.value)trendRange.value=[]
 else range.value=[]
 Object.keys(q).forEach(key=>q[key]='')
}
watch([q,range,trendRange,isTrend],load)
onMounted(()=>{enums.value=Mock.opportunityPipelineEnums().data;load()})
</script>
<style scoped>.report-filters{display:flex;flex-wrap:wrap;gap:10px}.report-filters>.el-select{width:145px}.report-filters :deep(.el-date-editor){width:260px;flex-grow:0}.report-filters :deep(.el-date-editor.el-date-editor--month){width:165px}.report-kpis{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px;margin-bottom:12px}.report-kpis .muted{font-size:12px;margin-bottom:10px}.report-kpis b{font-size:24px}@media(max-width:1000px){.report-kpis{grid-template-columns:repeat(3,minmax(0,1fr))}}@media(max-width:650px){.report-kpis{grid-template-columns:1fr 1fr}}</style>

<style scoped>.dimension-header{display:flex;align-items:center;gap:20px;flex-wrap:wrap}.dimension-tabs{flex:1;min-width:0}.dimension-tabs :deep(.el-tabs__header){margin:0}.dimension-tabs :deep(.el-tabs__content){display:none}.dimension-header>.el-segmented{flex:none}.dimension-card :deep(.el-card__header){padding-bottom:12px}@media(max-width:650px){.dimension-tabs{flex-basis:100%}}</style>
