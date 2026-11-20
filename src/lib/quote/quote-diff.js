import {fenToYuanText} from '../../quote-display.js'
const text=value=>value==null||value===''?'-':String(value)
const json=value=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.entries(item).sort(([a],[b])=>a.localeCompare(b))):item)
const money=value=>value==null?'-':fenToYuanText(value)
const percent=value=>value==null?'-':`${Number(value)/100}%`
const fields=[['modelCode','型号'],['lineType','明细类型'],['levelCode','服务档位'],['repairCode','维修代码'],['quantity','数量'],['serviceYears','服务年限'],['unitPriceStdFen','标准单价',money],['unitPriceFinalFen','含税单价',money],['coefficient','报价系数',v=>v==null?'-':`${v}%`],['taxRateBp','税率',percent],['taxFen','税额',money],['lineAmountFen','含税金额',money],['serialNo','序列号'],['discountReason','议价理由'],['remark','备注']]
function appendixOf(quote,enums){
 if(!quote.appendixSnapshot&&(quote.isHistorical||quote.status!=='DRAFT'))return null
 const source=quote.appendixSnapshot||enums
 const levels=new Set((quote.lines||[]).map(line=>line.levelCode))
 return {services:quote.quoteType==='MAINT'?(source.serviceAppendix||[]).filter(group=>levels.has(group.levelCode)):[],inspection:source.inspectionTemplate||{items:source.inspectionStandard||[]}}
}
function templateText(template){
 if(!template)return '-'
 const columns=template.columns||[]
 return [template.title,template.positioning,columns.length?columns.map(c=>`${c.label}（宽度${c.width}）`).join(' / '):'',...(template.items||[]).map((row,i)=>`${i+1}. `+(columns.length?columns.map(c=>text(row[c.key])).join(' / '):Object.values(row).join(' / ')))].filter(Boolean).join('\n')||'-'
}
/** 只比较已保存的版本快照，不调用取价，不修改历史。明细按行号对照。 */
export function quoteVersionChanges(before,after,enums={}){
 const changes=[]
 function add(section,item,left,right,format=text){if(json(left??null)===json(right??null))return;changes.push({id:`diff-${changes.length+1}`,section,item,before:format(left),after:format(right),kind:left==null||left===''?'新增':right==null||right===''?'删除':'修改'})}
 const basic=[['quoteType','报价类型'],['projectName','项目'],['customerName','客户'],['contactName','联系人'],['contactPhone','电话'],['salesOwnerName','报价负责人'],['workOrderNo','服务工单号'],['companyName','服务主体'],['validFrom','有效期开始'],['validTo','有效期结束'],['remark','报价备注'],['amountInclTaxFen','含税合计',money],['amountExclTaxFen','未税合计',money],['taxFen','税额合计',money]]
 for(const [key,name,format] of basic)add('基本信息',name,before[key],after[key],key==='quoteType'?value=>enums.quoteTypes?.find(type=>type.value===value)?.label||text(value):format)
 const left=new Map((before.lines||[]).map(line=>[line.lineNo,line])),right=new Map((after.lines||[]).map(line=>[line.lineNo,line]))
 for(const no of [...new Set([...left.keys(),...right.keys()])].sort((a,b)=>a-b)){
  const a=left.get(no),b=right.get(no)
  for(const [key,name,format] of fields){
   const value=(line)=>key==='taxRateBp'&&line?line[key]??(line===a?before.taxRateBp:after.taxRateBp)??600:line?.[key]
   const formatter=key==='lineType'?value=>enums.lineTypes?.find(type=>type.value===value)?.label||text(value):key==='levelCode'?value=>enums.levels?.find(level=>level.code===value)?.name||text(value):format
   add(`第 ${no} 行`,name,value(a),value(b),formatter)
  }
 }
 const a=appendixOf(before,enums),b=appendixOf(after,enums)
 if(!a||!b)changes.push({id:`diff-${changes.length+1}`,section:'附页',item:'附页快照',before:a?'已保存附页':'历史附页快照缺失，无法准确对比',after:b?'已保存附页':'历史附页快照缺失，无法准确对比',kind:'无法对比'})
 else{
  const groupsA=new Map(a.services.map(group=>[group.levelCode,group])),groupsB=new Map(b.services.map(group=>[group.levelCode,group]))
  for(const code of new Set([...groupsA.keys(),...groupsB.keys()]))add('服务附页',enums.levels?.find(level=>level.code===code)?.name||code,groupsA.get(code),groupsB.get(code),templateText)
  add('验机附页','验机标准',a.inspection,b.inspection,templateText)
 }
 return changes
}

/** One comparison entry per quote section / detail line, preserving every atomic difference. */
export function groupQuoteVersionChanges(changes,before,after,enums={}){
 const buckets=new Map()
 for(const change of changes){
  const total=change.section==='基本信息'&&['含税合计','未税合计','税额合计'].includes(change.item)
  const key=total?'报价合计':change.section
  if(!buckets.has(key)){
   const match=/^第 (\d+) 行$/.exec(key),line=match?(after.lines||[]).find(row=>row.lineNo===Number(match[1]))||(before.lines||[]).find(row=>row.lineNo===Number(match[1])):null
   const name=line?.repairCode||line?.levelName||enums.levels?.find(level=>level.code===line?.levelCode)?.name||line?.levelCode
   buckets.set(key,{id:`group:${key}`,label:match?`第 ${match[1]} 条明细`:key,context:line?[line.modelCode,name].filter(Boolean).join(' · '):'',appendix:['附页','服务附页','验机附页'].includes(key),changes:[]})
  }
  buckets.get(key).changes.push(change)
 }
 return [...buckets.values()].sort((a,b)=>(a.label==='报价合计'?-1:b.label==='报价合计'?1:0))
}
