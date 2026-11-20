/** MES 工单只读演示目录。原型使用固定选项；未来替换该边界即可，不在 CRM 新建或修改工单。 */
import { operatorNow, clone, paginate } from './engine.js'
import { canCap } from '../permissions.js'
import { getMesCustomer } from './mes-customer.js'
const WORK_ORDERS = [
  {workOrderNo:'QY-B-20261118-01-C-1',customerCode:'XN-A',projectName:'A 智算中心一期',modelCode:'H100',serialNo:'GPU-2401-0017',repairCode:'AXNV-H-SXMS-0001',faultSymptom:'GPU 加速卡 / 连接问题',status:'已结案'},
  {workOrderNo:'HS-M-20261117-01-A-1',customerCode:'XN-A',projectName:'启元智能 B300 集群维修',modelCode:'B300',serialNo:'B300-20260091',repairCode:'AXNV-B-SXMS-0001',faultSymptom:'整机无法上电',status:'处理中'},
  {workOrderNo:'YK-A-20261117-01-C-1',customerCode:'XN-B',projectName:'深智算力中心 GPU 维修',modelCode:'H200',serialNo:'GPU-20260098',repairCode:'AXNV-H-SXMS-0005',faultSymptom:'GPU 掉卡',status:'待报价'},
  {workOrderNo:'QY-B-20261118-02-C-1',customerCode:'XN-E',projectName:'中科智算 96 台集群维修',modelCode:'H100',serialNo:'HGX-20260102',repairCode:'AXNV-H-SXMS-0004',faultSymptom:'NVLink 降速',status:'待报价'},
  {workOrderNo:'HS-M-20261118-01-A-1',customerCode:'XN-F',projectName:'西部数据中心整机维修',modelCode:'B200',serialNo:'B200-20260106',repairCode:'AXNV-B-SXMS-0002',faultSymptom:'PCBA 更换',status:'处理中'},
]
const DEMO_CUSTOMERS = ['XN-A','XN-B','XN-C','XN-D','XN-E','XN-F']
const DEMO_DEVICES = [
  {modelCode:'H100',repairCode:'AXNV-H-SXMS-0001',faultSymptom:'GPU 更换'},
  {modelCode:'H200',repairCode:'AXNV-H-SXMS-0005',faultSymptom:'显卡不识别'},
  {modelCode:'B200',repairCode:'AXNV-B-SXMS-0002',faultSymptom:'PCBA 更换'},
  {modelCode:'B300',repairCode:'AXNV-B-SXMS-0001',faultSymptom:'GPU 更换'},
]
const DEMO_ORDERS = [...WORK_ORDERS, ...DEMO_CUSTOMERS.flatMap(customerCode => DEMO_DEVICES
  .filter(device => !WORK_ORDERS.some(order => order.customerCode === customerCode && order.modelCode === device.modelCode))
  .map(device => ({
    ...device, customerCode, workOrderNo:`DEMO-${customerCode}-${device.modelCode}-01`,
    projectName:`${device.modelCode} 维修演示`,serialNo:`SN-${customerCode}-${device.modelCode}-01`,status:'待报价',
  })))]
function permission(){return canCap(operatorNow().role,'quote.view')?null:{code:403,cap:'quote.view',msg:'当前角色无权查询报价关联工单'}}
function project(row){return {...clone(row),customerName:getMesCustomer(row.customerCode).data?.customerName||'演示客户',source:'MES_DEMO'}}
export function sameWorkOrderCustomer(order,customerCode,customerName){
  return customerCode ? order.customerCode===customerCode : Boolean(customerName && customerName===order.customerName)
}
export function listMesWorkOrders(query={}){
  const denied=permission();if(denied)return denied
  const keyword=String(query.keyword||'').trim().toLowerCase()
  const rows=DEMO_ORDERS.filter(row=>(!query.customerCode||row.customerCode===query.customerCode)&&(!query.modelCode||row.modelCode===query.modelCode)&&(!keyword||[row.workOrderNo,row.projectName,row.faultSymptom,row.modelCode,row.serialNo].some(value=>String(value).toLowerCase().includes(keyword)))).map(project)
  return {...paginate(rows,query),source:'MES_DEMO'}
}
export function getMesWorkOrder(workOrderNo){
  const denied=permission();if(denied)return denied
  const row=DEMO_ORDERS.find(row=>row.workOrderNo===String(workOrderNo||'').trim().toUpperCase())
  return row?{code:200,data:project(row)}:{code:500,msg:'关联工单不存在，请从工单搜索结果中选择',field:'workOrderNo'}
}
