import defaults from './repair-faults-20261110.json' with {type:'json'}
import {normalizeRepairFault} from '../lib/quote/repair-catalog.js'
const REVERTED_CATALOG='repair-20261110-v1'
/** Roll back only this turn's cancelled built-in import; retain edited or referenced business records. */
export function rollbackCancelledRepairCatalog({models,codes,policy,quotes,protectedModels=[]}){
 if(policy.repair_catalog_rollback_v1)return {removedCodes:0,removedModels:0}
 const allQuotes=quotes.flatMap(q=>[q,...(q.revisionHistory||[])]),usedCodes=new Set(allQuotes.flatMap(q=>(q.lines||[]).map(line=>line.repairCode)).filter(Boolean))
 const customCodes=new Set(codes.filter(row=>row.catalog_source_id?.startsWith(REVERTED_CATALOG)&&row.created_by!=='内置维修工期目录').map(row=>row.repair_code))
 let removedCodes=0,removedModels=0
 for(let i=codes.length-1;i>=0;i--){const row=codes[i];if(row.catalog_source_id?.startsWith(REVERTED_CATALOG)&&!usedCodes.has(row.repair_code)&&!customCodes.has(row.repair_code)){codes.splice(i,1);removedCodes++}}
 const usedModels=new Set([...protectedModels,...codes.map(row=>row.model_code),...allQuotes.flatMap(q=>(q.lines||[]).map(line=>line.modelCode))].filter(Boolean))
 for(let i=models.length-1;i>=0;i--)if(models[i].catalog_source===REVERTED_CATALOG&&!usedModels.has(models[i].model_code)){models.splice(i,1);removedModels++}
 if(policy.repair_catalog_versions){policy.repair_catalog_versions=policy.repair_catalog_versions.filter(version=>version!==REVERTED_CATALOG);if(!policy.repair_catalog_versions.length)delete policy.repair_catalog_versions}
 delete policy.repair_catalog_source_revision
 policy.repair_catalog_rollback_v1=true
 return {removedCodes,removedModels}
}
/** Fault dictionary only. Never add models, repair codes or prices. */
export function appendRepairFaultDefaults({codes,policy}){
 if(!policy.repair_fault_names_normalized){
  const canonical=new Map()
  for(const item of policy.repair_faults||[]){
   if(item.status==='DELETED')continue
   item.name=normalizeRepairFault(item.name)
   const kept=canonical.get(item.name)
   if(!kept){canonical.set(item.name,item);continue}
   // Preserve references through alias consolidation, without changing code prices or snapshots.
   for(const code of codes){
    if(code.fault_catalog_id===item.id)code.fault_catalog_id=kept.id
    if(code.fault_catalog_ids?.includes(item.id)){
     code.fault_catalog_ids=[...new Set(code.fault_catalog_ids.map(id=>id===item.id?kept.id:id))]
    }
   }
   item.status='DELETED';item.merged_into_id=kept.id
  }
  policy.repair_fault_names_normalized=true
 }
 if(policy.repair_fault_versions?.includes('faults-20261110-v1')){bindLegacyFaultReferences(codes,policy);return {added:0}}
 policy.repair_faults??=[];let added=0
 for(const name of new Set([...defaults.map(item=>item.name),...codes.filter(row=>row.status!=='DELETED'&&!row.fault_catalog_ids).map(row=>normalizeRepairFault(row.fault_symptom))].filter(Boolean))){
  if(policy.repair_faults.some(item=>item.name===name))continue
  policy.repair_faults.push({id:Math.max(0,...policy.repair_faults.map(item=>Number(item.id)||0))+1,name,status:'ENABLED'});added++
 }
 policy.repair_fault_versions=[...(policy.repair_fault_versions||[]),'faults-20261110-v1']
 bindLegacyFaultReferences(codes,policy)
 return {added}
}

function bindLegacyFaultReferences(codes,policy){
 const faults=policy.repair_faults||[]
 for(const code of codes){
  if(code.fault_catalog_id||code.fault_catalog_ids)continue
  const fault=faults.find(item=>item.status!=='DELETED'&&item.name===normalizeRepairFault(code.fault_symptom))
  if(fault)code.fault_catalog_id=fault.id
 }
}
