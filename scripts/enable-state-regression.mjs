import assert from 'node:assert/strict'
const mem=new Map()
globalThis.window={localStorage:{getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,v),removeItem:k=>mem.delete(k)}}
const {default:Mock}=await import('../src/mock/index.js')
const {setCurrentUserId}=await import('../src/mock/engine.js')
setCurrentUserId(1009)
let total=0
const check=(label,fn)=>{fn();total++;console.log('PASS '+label)}
const base={createNew:true,scope:'ALL',faultSymptom:'启停状态回归',workDaysMin:1,workDaysMax:2,stdPriceFen:100000,effectiveAt:'2026-01-01 00:00:00'}
const a=Mock.saveRepairCode(base).data,b=Mock.saveRepairCode(base).data
const rawCode=code=>JSON.stringify(Mock.listRepairCodes({includeHistory:true}).rows.filter(row=>row.repair_code===code))
const all=()=>JSON.stringify(Mock.listRepairCodes({includeHistory:true}).rows)
check('启用中修改和删除均拒绝且数据不变',()=>{
 const before=all()
 assert.notEqual(Mock.saveRepairCode({...base,createNew:false,repairCode:a.repair_code,effectiveAt:'2026-02-01 00:00:00'}).code,200)
 assert.notEqual(Mock.deleteRepairCode({repairCode:a.repair_code}).code,200)
 assert.equal(all(),before)
})
const neighbor=rawCode(b.repair_code)
const versionCount=Mock.listRepairCodes({includeHistory:true}).rows.length
check('停用再启用只影响目标代码，不追加版本',()=>{
 assert.equal(Mock.setRepairCodeStatus({repairCode:a.repair_code,status:'DISABLED',reason:'状态回归停用'}).code,200)
 assert.equal(Mock.setRepairCodeStatus({repairCode:a.repair_code,status:'ENABLED'}).code,200)
 assert.equal(rawCode(b.repair_code),neighbor)
 assert.equal(Mock.listRepairCodes({includeHistory:true}).rows.length,versionCount)
 assert.equal(Mock.listRepairCodes().rows.find(row=>row.repair_code===a.repair_code).status,'ENABLED')
})
check('停用后改价追加版本且保持停用',()=>{
 assert.equal(Mock.setRepairCodeStatus({repairCode:a.repair_code,status:'DISABLED',reason:'改价前停用'}).code,200)
 const changed=Mock.saveRepairCode({...base,createNew:false,repairCode:a.repair_code,stdPriceFen:150000,effectiveAt:'2026-02-01 00:00:00'})
 assert.equal(changed.code,200);assert.equal(changed.data.status,'DISABLED')
 assert.equal(Mock.listRepairCodes().rows.filter(row=>row.repair_code===a.repair_code).length,1)
 assert.equal(Mock.listRepairCodes({includeHistory:true}).rows.filter(row=>row.repair_code===a.repair_code).length,2)
})
check('启用最新版本不影响相邻代码，旧版本不被重新启用',()=>{
 assert.equal(Mock.setRepairCodeStatus({repairCode:a.repair_code,status:'ENABLED'}).code,200)
 const history=Mock.listRepairCodes({includeHistory:true}).rows.filter(row=>row.repair_code===a.repair_code)
 assert.equal(history.filter(row=>row.status==='ENABLED').length,1)
 assert.equal(history.find(row=>row.status==='ENABLED').std_price_fen,150000)
 assert.equal(rawCode(b.repair_code),neighbor)
})
check('停用后删除全部版本',()=>{
 assert.equal(Mock.setRepairCodeStatus({repairCode:a.repair_code,status:'DISABLED',reason:'删除前停用'}).code,200)
 assert.equal(Mock.deleteRepairCode({repairCode:a.repair_code}).code,200)
 assert.ok(!Mock.listRepairCodes().rows.some(row=>row.repair_code===a.repair_code))
 assert.equal(rawCode(b.repair_code),neighbor)
})
check('启用主体禁止修改删除，旧批量入口也不可绕过',()=>{
 const companies=Mock.quoteEnums().data.companies
 const before=JSON.stringify(companies)
 assert.notEqual(Mock.saveQuoteCompany({...companies.list.find(row=>row.id==='SZ'),name_cn:'不该修改',originalId:'SZ'}).code,200)
 assert.notEqual(Mock.deleteQuoteCompany({id:'SZ'}).code,200)
 assert.notEqual(Mock.saveQuoteCompanies({defaultId:'BJ',rows:companies.list.filter(row=>row.id!=='SZ')}).code,200)
 assert.equal(JSON.stringify(Mock.quoteEnums().data.companies),before)
})
check('默认主体仅能选启用项，切换后旧默认可停用',()=>{
 assert.equal(Mock.setQuoteCompanyStatus({id:'SZ',enabled:false}).code,200)
 assert.notEqual(Mock.setDefaultQuoteCompany({id:'SZ'}).code,200)
 const disabled=Mock.quoteEnums().data.companies.list.find(row=>row.id==='SZ')
 assert.notEqual(Mock.saveQuoteCompany({...disabled,originalId:'SZ',enabled:true,name_en:'不能合并启用'}).code,200)
 assert.equal(Mock.quoteEnums().data.companies.list.find(row=>row.id==='SZ').enabled,false)
 assert.equal(Mock.setQuoteCompanyStatus({id:'SZ',enabled:true}).code,200)
 assert.equal(Mock.setDefaultQuoteCompany({id:'SZ'}).code,200)
 assert.equal(Mock.setQuoteCompanyStatus({id:'BJ',enabled:false}).code,200)
 assert.equal(Mock.quoteEnums().data.companies.defaultId,'SZ')
})
check('停用主体可修改，之后可启用',()=>{
 const row=Mock.quoteEnums().data.companies.list.find(row=>row.id==='BJ')
 assert.equal(Mock.saveQuoteCompany({...row,name_en:'Updated Company',originalId:'BJ'}).code,200)
 assert.equal(Mock.setQuoteCompanyStatus({id:'BJ',enabled:true}).code,200)
})
check('上浮档增删立即落盘且不改默认系数',()=>{
 assert.equal(Mock.saveQuotePolicy({defaultCoef:105,markupTiers:[110]}).code,200)
 assert.equal(Mock.addQuoteMarkupTier({coefficient:125}).code,200)
 const raw=JSON.parse(mem.get(`crm-mock:v${Mock.storageVersion}:crm`)).QUOTE_POLICY
 assert.deepEqual(raw.markup_tiers,[110,125]);assert.equal(raw.default_coef,105)
 assert.equal(Mock.deleteQuoteMarkupTier({coefficient:125}).code,200)
 assert.deepEqual(Mock.quoteEnums().data.policy.markup_tiers,[110])
})
check('只保存默认系数不覆盖上浮档，重复档位拒绝',()=>{
 assert.equal(Mock.addQuoteMarkupTier({coefficient:125}).code,200)
 assert.equal(Mock.saveQuotePolicy({defaultCoef:115}).code,200)
 assert.deepEqual(Mock.quoteEnums().data.policy.markup_tiers,[110,125])
 assert.notEqual(Mock.addQuoteMarkupTier({coefficient:125}).code,200)
})
setCurrentUserId(1005)
check('只读角色不能切换状态或修改上浮档',()=>{
 assert.equal(Mock.setRepairCodeStatus({repairCode:b.repair_code,status:'DISABLED',reason:'不得写入'}).code,403)
 assert.equal(Mock.addQuoteMarkupTier({coefficient:130}).code,403)
 assert.equal(Mock.deleteQuoteMarkupTier({coefficient:110}).code,403)
})
console.log(`PASS ${total}/${total}：启停用、相邻行隔离和上浮档自动保存`)
