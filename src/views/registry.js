import ApprovalProgress from './ApprovalProgress.vue'
/* 视图注册表 —— key 与 menu.js 里 tab 的 view 字段一致。
 *
 * 未登记的 view 自动回落 Placeholder，所以 P2 页面（日志/进线）不用写文件，
 * 点开看到的是「本轮未实现 + 为什么」的说明页，而不是白屏。
 */
import Workbench from './Workbench.vue'
import LeadPool from './LeadPool.vue'
import LeadCreate from './LeadCreate.vue'
import LeadImport from './LeadImport.vue'
import OpLogList from './OpLogList.vue'
import InboundConfig from './InboundConfig.vue'
import LeadDetail from './LeadDetail.vue'
import AssignDesk from './AssignDesk.vue'
import MyLead from './MyLead.vue'
import OpportunityList from './OpportunityList.vue'
import OpportunityDetail from './OpportunityDetail.vue'
import QuoteList from './QuoteList.vue'
import QuoteEdit from './QuoteEdit.vue'
import QuotePreview from './QuotePreview.vue'
import QuoteRateMatrix from './QuoteRateMatrix.vue'
import QuoteRepairCode from './QuoteRepairCode.vue'
import QuoteSettings from './QuoteSettings.vue'
import QuotePolicy from './QuotePolicy.vue'
import CustomerList from './CustomerList.vue'
import CustomerDetail from './CustomerDetail.vue'
import Dashboard from './Dashboard.vue'
import ReportChannel from './ReportChannel.vue'
import ReportFollow from './ReportFollow.vue'
import ReportFunnel from './ReportFunnel.vue'
import ReportOpportunity from './ReportOpportunity.vue'
import ReportQuote from './ReportQuote.vue'
import ActivityList from './ActivityList.vue'
import Settings from './Settings.vue'
import StaffManage from './StaffManage.vue'

export default {
  Workbench,
  LeadPool,
  LeadCreate,
  LeadImport,
  OpLogList,
  InboundConfig,
  LeadDetail,
  AssignDesk,
  MyLead,
  OpportunityList,
  OpportunityDetail,
  QuoteList,
  ApprovalProgress,
  QuoteEdit,
  QuotePreview,
  QuoteRateMatrix,
  QuoteRepairCode,
  QuoteSettings,
  QuotePolicy,
  CustomerList,
  CustomerDetail,
  Dashboard,
  ReportChannel,
  ReportFollow,
  ReportFunnel,
  ReportOpportunity,
  ReportQuote,
  ActivityList,
  Settings,
  StaffManage,
}
