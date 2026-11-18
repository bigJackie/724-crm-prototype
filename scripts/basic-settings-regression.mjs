import assert from 'node:assert/strict'
import { modelPartOf } from '../src/lib/quote/templates.js'
const memory = new Map()
globalThis.window = {localStorage:{getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)}}
const {default:Mock}=await import('../src/mock/index.js')
const {setCurrentUserId}=await import('../src/mock/engine.js')
setCurrentUserId(1009)
let count=0
function check(name,fn){fn();count++;console.log('PASS '+name)}
const key=`crm-mock:v${Mock.storageVersion}:crm`
const stored=()=>JSON.stringify(JSON.parse(memory.get(key)||'{}'))
const enums=()=>Mock.quoteEnums().data
check('B200 维修预览去除重复系列',()=>{
 assert.equal(modelPartOf(enums().allModels.find(m=>m.model_code==='B200')),'200')
 assert.equal(Mock.previewRepairCode({scope:'MODEL',modelCode:'B200'}).data.repairCode,'AXNV-B-200-001')
})
// 模拟旧版磁盘快照，下一次 Mock 写入会 reload；不修改业务内存集合。
assert.equal(Mock.saveQuotePolicy({defaultCoef:100,markupTiers:[110]}).code,200)
const fixture=JSON.parse(memory.get(key))
fixture.QUOTE_REPAIR_CODES.push({id:9999,repair_code:'AXNV-B-B200-0020',scope:'MODEL',model_code:'B200',status:'ENABLED',effective_at:'2026-01-01 00:00:00'})
memory.set(key,JSON.stringify(fixture))
assert.equal(Mock.saveQuotePolicy({defaultCoef:100,markupTiers:[110]}).code,200)
check('旧号段流水延续为示例 021',()=>assert.equal(Mock.previewRepairCode({scope:'MODEL',modelCode:'B200'}).data.repairCode,'AXNV-B-200-021'))
const created=Mock.saveQuoteModel({seriesFamily:'Z',modelPart:'900',modelName:'新型号回归',modelCode:'不能人工改成这个'})
check('新增型号码由系列型号生成',()=>{assert.equal(created.code,200);assert.equal(created.data.model_code,'Z900')})
check('启用型号禁止修改和删除且记录不变',()=>{
 const before=stored()
 assert.notEqual(Mock.saveQuoteModel({id:created.data.id,seriesFamily:'Z',modelPart:'900',modelName:'不该生效'}).code,200)
 assert.notEqual(Mock.deleteQuoteModel({id:created.data.id}).code,200)
 assert.equal(stored(),before)
})
check('停用后可修改名称',()=>{
 assert.equal(Mock.setQuoteModelStatus({id:created.data.id,status:'DISABLED'}).code,200)
 assert.equal(Mock.saveQuoteModel({id:created.data.id,seriesFamily:'Z',modelPart:'900',modelName:'停用后改名称'}).code,200)
})
const repaired=Mock.saveRepairCode({createNew:true,scope:'MODEL',modelCode:'B200',faultSymptom:'型号删除保护回归',workDaysMin:1,workDaysMax:3,stdPriceFen:100000,effectiveAt:'2026-01-01 00:00:00'})
assert.equal(repaired.code,200)
check('维修配置引用型号不能删除且记录不变',()=>{
 const b200=enums().allModels.find(m=>m.model_code==='B200')
 assert.equal(Mock.setQuoteModelStatus({id:b200.id,status:'DISABLED'}).code,200)
 const before=stored();assert.notEqual(Mock.deleteQuoteModel({id:b200.id}).code,200);assert.equal(stored(),before)
 assert.equal(enums().allModels.find(m=>m.id===b200.id).hasRepairCodes,true)
})
check('有关联的型号主键不可变更且数据不动',()=>{
 const model=enums().allModels.find(m=>m.model_code==='B200'),before=stored()
 const r=Mock.saveQuoteModel({id:model.id,seriesFamily:'B',modelPart:'201',modelName:model.model_name})
 assert.equal(r.field,'modelPart');assert.equal(stored(),before)
})
setCurrentUserId(1005)
check('销售无型号删除权限',()=>{const before=stored();assert.equal(Mock.deleteQuoteModel({id:created.data.id}).code,403);assert.equal(stored(),before)})
setCurrentUserId(1004)
check('负责人删除停用未引用型号',()=>{assert.equal(Mock.deleteQuoteModel({id:created.data.id}).code,200);assert.ok(!enums().allModels.some(m=>m.id===created.data.id))})
setCurrentUserId(1009)
check('删除后型号码仍保留且不可复用',()=>assert.notEqual(Mock.saveQuoteModel({seriesFamily:'Z',modelPart:'900',modelName:'不应复用'}).code,200))
check('年限区间可增加并出现在矩阵与枚举',()=>{
 const bands=enums().rateAxis.ageBands
 assert.equal(Mock.saveQuoteAgeBands({rows:[...bands,{min:6,max:8}]}).code,200)
 assert.ok(enums().rateAxis.ageBands.some(row=>row.code==='AGE_6_8'))
 assert.ok(Mock.listRateMatrix({}).data.cells.some(row=>row.ageBand==='AGE_6_8'))
})
check('新增年限自动继承默认费率并贯通实际取价',()=>{
 const cell=Mock.listRateMatrix({}).data.cells.find(c=>c.modelId===0&&c.ageBand==='AGE_6_8'&&c.levelCode==='STANDARD')
 assert.equal(cell.effective.rate_e6,15000)
 assert.equal(cell.effective.auto_default,true)
 const priced=Mock.priceQuoteLines({quoteType:'MAINT',lines:[{lineType:'MAINT_SERVICE',modelCode:'H100',levelCode:'STANDARD',serviceYears:6,quantity:1,coefficient:100}]})
 assert.equal(priced.code,200);assert.equal(priced.data.lines[0].ageBand,'AGE_6_8')
})
let d=enums(), services=structuredClone(d.serviceAppendix)
const standard=services.find(group=>group.levelCode==='STANDARD')
standard.title='自定义基础标题';standard.positioning='回归用服务定位';standard.columns[0].label='自定义项目';standard.columns[0].width=30
standard.columns.push({key:'extra',label:'自定义列',width:15});standard.items[0].extra='新增列内容'
check('档位与服务模板原子保存，可编辑列名宽度与定位',()=>{
 assert.equal(Mock.saveQuoteMaintenance({levels:d.rateAxis.levels,serviceContent:services}).code,200)
 const read=enums().serviceAppendix.find(group=>group.levelCode==='STANDARD')
 assert.equal(read.title,standard.title);assert.equal(read.columns[0].label,'自定义项目');assert.equal(read.items[0].extra,'新增列内容')
})
check('非法列宽不修改档位或模板',()=>{
 const before=stored(),bad=structuredClone(services);bad[0].columns[0].width=99
 assert.notEqual(Mock.saveQuoteMaintenance({levels:[...d.rateAxis.levels,{code:'BAD',name:'不该新增'}],serviceContent:bad}).code,200)
 assert.equal(stored(),before)
})
const inspection=structuredClone(enums().inspectionTemplate)
inspection.title='自定义验机标准';inspection.columns[2].label='自定义评测';inspection.columns[0].width=10
inspection.columns.push({key:'result',label:'测试结果',width:20});inspection.items[0].result='符合标准'
check('验机标题表头宽度与新增列内容落盘',()=>{
 assert.equal(Mock.saveQuoteAppendix({inspectionTemplate:inspection,inspectionStandard:inspection.items}).code,200)
 const read=enums().inspectionTemplate;assert.equal(read.title,inspection.title);assert.equal(read.columns[2].label,'自定义评测');assert.equal(read.items[0].result,'符合标准')
})
check('验机列宽超范围拒绝且不改原记录',()=>{
 const bad=structuredClone(inspection);bad.columns[0].width=4;const before=stored()
 assert.notEqual(Mock.saveQuoteAppendix({inspectionTemplate:bad,inspectionStandard:bad.items}).code,200);assert.equal(stored(),before)
})
const quote=Mock.saveQuote({opportunityId:9201,quoteType:'MAINT',customerName:'附页冻结回归',lines:[{lineType:'MAINT_SERVICE',modelCode:'H100',levelCode:'STANDARD',serviceYears:1,quantity:1,coefficient:100}]})
assert.equal(quote.code,200)
check('发出时冻结完整动态附页',()=>{
 assert.equal(Mock.issueQuote(quote.data.quoteNo).code,200)
 const snapshot=Mock.getQuote(quote.data.quoteNo).data.appendixSnapshot
 assert.equal(snapshot.inspectionTemplate.title,inspection.title);assert.equal(snapshot.serviceAppendix.find(g=>g.levelCode==='STANDARD').columns[0].label,'自定义项目')
})
const frozen=JSON.stringify(Mock.getQuote(quote.data.quoteNo).data.appendixSnapshot)
inspection.title='之后修改不回写';standard.title='之后的服务模板'
check('后续配置不改变已发附页和金额',()=>{
 assert.equal(Mock.saveQuoteAppendix({inspectionTemplate:inspection,inspectionStandard:inspection.items}).code,200)
 assert.equal(Mock.saveQuoteMaintenance({levels:enums().rateAxis.levels,serviceContent:services}).code,200)
 const read=Mock.getQuote(quote.data.quoteNo).data;assert.equal(JSON.stringify(read.appendixSnapshot),frozen);assert.equal(read.amountInclTaxFen,quote.data.amountInclTaxFen)
})
check('服务主体所有文本字段必填，失败不改记录',()=>{
 for(const field of ['id','name_cn','name_en','address','phone']){
  const input={id:'TEST',name_cn:'测试主体',name_en:'Test Company',address:'测试地址',phone:'400-123-1234',enabled:true,createNew:true};input[field]=''
  const before=stored();assert.equal(Mock.saveQuoteCompany(input).field,field);assert.equal(stored(),before)
 }
})
check('主体新增修改默认和删除逐记录保存',()=>{
 assert.equal(Mock.saveQuoteCompany({id:'TEST',name_cn:'测试主体',name_en:'Test Company',address:'测试地址',phone:'400-123-1234',enabled:true,createNew:true}).code,200)
 assert.equal(Mock.setDefaultQuoteCompany({id:'TEST'}).code,200)
 assert.notEqual(Mock.deleteQuoteCompany({id:'TEST'}).code,200)
 assert.notEqual(Mock.setQuoteCompanyStatus({id:'TEST',enabled:false}).code,200)
 assert.equal(Mock.setDefaultQuoteCompany({id:'BJ'}).code,200)
 assert.equal(Mock.setQuoteCompanyStatus({id:'TEST',enabled:false}).code,200)
 assert.equal(Mock.deleteQuoteCompany({id:'TEST'}).code,200)
})
setCurrentUserId(1005)
check('只读角色不能修改模板或主体',()=>{
 const before=stored();assert.equal(Mock.saveQuoteMaintenance({levels:[],serviceContent:[]}).code,403);assert.equal(Mock.saveQuoteCompany({id:'X'}).code,403);assert.equal(stored(),before)
})
console.log(`PASS ${count}/${count}：基础设置、型号、模板快照与服务主体`)
