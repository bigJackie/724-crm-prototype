import * as XLSX from 'xlsx/xlsx.mjs'
export function normalizeRepairFault(value){
 const normalized=String(value||'').trim().replace(/\s+/g,'').replace(/NVLINK/ig,'NVLink').replace(/PCIE/ig,'PCIe')
 return ({'更换GPU':'GPU更换','更换PCB板':'PCB板更换'})[normalized]||normalized
}
/** Interpret only vertical merged names; headings/blank formatted tails are not records. */
export function inspectRepairWorkbook(workbook){
 const rows=[],sheets=[]
 for(const sheet of workbook.SheetNames){
  const ws=workbook.Sheets[sheet],data=XLSX.utils.sheet_to_json(ws,{header:1,range:0,defval:'',blankrows:true})
  for(const merge of ws['!merges']||[])if(merge.s.c===merge.e.c)for(let r=merge.s.r+1;r<=merge.e.r;r++){data[r]??=[];data[r][merge.s.c]=data[merge.s.r]?.[merge.s.c]??''}
  let headers=null,section='',count=0,missingCodes=0
  for(let i=0;i<data.length;i++){
   const values=data[i].map(v=>String(v??'').trim())
   if(values.includes('故障现象')){headers=Object.fromEntries(values.map((v,c)=>[v,c]));continue}
   if(!headers)continue
   const fault=values[headers['故障现象']]||'',rawDays=values[headers['维修时限(天)']]||''
   if(!fault&&!rawDays){if(values[0])section=values[0];continue}
   if(!fault||!rawDays)continue
   const normalized=rawDays.replace(/[\s天]/g,'').replace(/[～~–—]/g,'-'),match=/^(\d+)(?:-(\d+))?$/.exec(normalized)
   const sourceCode=values[headers['报价代码']]||''
   rows.push({sheet,row:i+1,section,sourceCode,itemName:values[headers['名称']]||'',faultSymptom:fault,rawDays,daysMin:match?Number(match[1]):null,daysMax:match?Number(match[2]||match[1]):null})
   count++;if(!sourceCode)missingCodes++
  }
  sheets.push({sheet,rows:count,missingCodes,mergeCount:(ws['!merges']||[]).length})
 }
 const codes=new Map();rows.forEach(row=>{if(row.sourceCode){if(!codes.has(row.sourceCode))codes.set(row.sourceCode,[]);codes.get(row.sourceCode).push(`${row.sheet}!${row.row}`)}})
 return {rows,sheets,total:rows.length,missingCodes:rows.filter(r=>!r.sourceCode).length,invalidDays:rows.filter(r=>r.daysMin==null||r.daysMin<1||r.daysMax<r.daysMin||r.daysMax>365).length,duplicateCodes:Object.fromEntries([...codes].filter(([,refs])=>refs.length>1))}
}
