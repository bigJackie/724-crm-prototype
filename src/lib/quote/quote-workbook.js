import * as XLSX from 'xlsx/xlsx.mjs'
const label=(rows,value)=>rows?.find(row=>row.value===value)?.label || value || '-'
const text=value=>value==null||value===''?'-':String(value)
const HEAD=['报价单号','修订版本','报价类型','项目名称','客户名称','报价负责人','创建人','状态','含税合计（元）','关联商机','服务工单号','创建时间','有效期']
/** 基础信息导出：每张报价一行，不展开明细和价格依据。 */
export function quoteWorkbook(quotes,enums={}){
 const rows=quotes.map(q=>[
  q.quoteNo,`v${q.revisionNo||1}`,label(enums.quoteTypes,q.quoteType),text(q.projectName),text(q.customerName),text(q.salesOwnerName),text(q.createByName),label(enums.statuses,q.status),
  q.amountInclTaxFen==null?'':Number(q.amountInclTaxFen)/100,
  q.opportunityId?text(q.oppNo):'-',text(q.workOrderNo || [...new Set((q.lines || []).map(line=>line.workOrderNo).filter(Boolean))].join('、')),text(q.createTime),`${text(q.validFrom)} 至 ${text(q.validTo)}`
 ])
 const ws=XLSX.utils.aoa_to_sheet([HEAD,...rows])
 ws['!cols']=[20,10,10,30,36,14,14,18,20,22,28,22,28].map(wch=>({wch}))
 ws['!autofilter']={ref:ws['!ref']}
 for(let row=1;row<=rows.length;row++){const cell=ws[XLSX.utils.encode_cell({r:row,c:8})];if(cell?.t==='n')cell.z='#,##0.00'}
 const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'报价基础信息');return wb
}
export function serializeQuoteWorkbook(workbook){
 return new Uint8Array(XLSX.write(workbook,{type:'array',bookType:'xlsx',compression:true}))
}
