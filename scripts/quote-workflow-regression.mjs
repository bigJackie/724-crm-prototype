import assert from 'node:assert/strict'
const memory=new Map()
globalThis.window={localStorage:{getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)}}
const {default:Mock}=await import('../src/mock/index.js')
const {setCurrentUserId}=await import('../src/mock/engine.js')
const {MODULES,DETAIL_ROUTES}=await import('../src/menu.js')
const {canModule,canCap}=await import('../src/permissions.js')
setCurrentUserId(1009)
let count=0
function check(name,fn){fn();count++;console.log('PASS '+name)}
const key=`crm-mock:v${Mock.storageVersion}:crm`,stored=()=>memory.get(key)
const enums=()=>Mock.quoteEnums().data
const line={lineType:'MAINT_SERVICE',modelCode:'H100',levelCode:'STANDARD',serviceYears:1,quantity:1,coefficient:100}
const original=Mock.saveQuote({opportunityId:9204,quoteType:'MAINT',customerName:'冻结验证客户',projectName:'原始项目',lines:[line]})
assert.equal(original.code,200);assert.equal(Mock.issueQuote(original.data.quoteNo).code,200)
const frozen=Mock.getQuote(original.data.quoteNo).data
check('新增年限默认继承最近区间，已有费率和已发单不变',()=>{
 const before=Mock.listRateMatrix({}).data.cells.find(c=>c.modelId===0&&c.ageBand==='AGE_1_3'&&c.levelCode==='STANDARD')
 const r=Mock.saveQuoteAgeBands({rows:[...enums().rateAxis.ageBands,{min:6,max:9}]});assert.equal(r.code,200);assert.equal(r.defaultsAdded,4)
 const added=Mock.listRateMatrix({}).data.cells.filter(c=>c.modelId===0&&c.ageBand==='AGE_6_9');assert.equal(added.length,4);assert.ok(added.every(c=>c.effective?.rate_e6>0))
 assert.equal(added.find(c=>c.levelCode==='STANDARD').effective.rate_e6,15000)
 assert.equal(Mock.priceQuoteLines({quoteType:'MAINT',lines:[{...line,serviceYears:8}]}).code,200)
 assert.deepEqual(Mock.listRateMatrix({}).data.cells.find(c=>c.modelId===0&&c.ageBand==='AGE_1_3'&&c.levelCode==='STANDARD'),before)
 assert.deepEqual(Mock.getQuote(frozen.quoteNo).data,frozen)
})
check('新增档位继承每个区间基础费率，重复保存不追加默认版本',()=>{
 const d=enums(),levels=[...d.rateAxis.levels,{code:'NEW',name:'新增档位'}]
 const r=Mock.saveQuoteMaintenance({levels,serviceContent:[...d.serviceAppendix,{levelCode:'NEW',title:'新增档位服务内容',items:[]}]});assert.equal(r.code,200);assert.equal(r.defaultsAdded,3)
 const rates=Mock.listRateMatrix({}).data.cells.filter(c=>c.modelId===0&&c.levelCode==='NEW');assert.deepEqual(rates.map(c=>c.effective.rate_e6),[10000,15000,15000])
 assert.equal(Mock.priceQuoteLines({quoteType:'MAINT',lines:[{...line,levelCode:'NEW',serviceYears:7}]}).code,200)
 assert.equal(Mock.saveQuoteMaintenance({levels,serviceContent:enums().serviceAppendix}).defaultsAdded,0)
})
check('模板标题空白拒绝，档位、费率和模板原子不变',()=>{
 const d=enums(),before=stored(),groups=structuredClone(d.serviceAppendix);groups[0].title='  '
 assert.notEqual(Mock.saveQuoteMaintenance({levels:[...d.rateAxis.levels,{code:'BAD',name:'不应保存'}],serviceContent:groups}).code,200);assert.equal(stored(),before)
 const inspection=structuredClone(d.inspectionTemplate);inspection.title=' '
 assert.notEqual(Mock.saveQuoteAppendix({inspectionTemplate:inspection,inspectionStandard:inspection.items}).code,200);assert.equal(stored(),before)
})
check('备件档位允许删除，不再提供新备件行且已发快照不变',()=>{
 const d=enums();assert.equal(Mock.saveQuoteMaintenance({levels:d.rateAxis.levels.filter(l=>l.code!=='SPARE'),serviceContent:d.serviceAppendix.filter(s=>s.levelCode!=='SPARE')}).code,200)
 assert.deepEqual(enums().lineTypeLevels.SPARE,[])
 assert.notEqual(Mock.priceQuoteLines({quoteType:'MAINT',lines:[{...line,lineType:'SPARE',levelCode:'SPARE'}]}).code,200)
 assert.deepEqual(Mock.getQuote(frozen.quoteNo).data,frozen)
})
check('项目名称、序列号和维修内容在单据中保存并冻结',()=>{
 const code=enums().repairCodes[0]
 const r=Mock.saveQuote({opportunityId:9204,quoteType:'REPAIR',customerName:'维修回归客户',projectName:'序列号报价',workOrderNo:'QY-B-20261118-01-C-1',contactPhone:'138-0000-0000',lines:[{lineType:'REPAIR_ITEM',modelCode:'H100',repairCode:code.repairCode,serialNo:'SN-XYZ',quantity:2,coefficient:100}]})
 assert.equal(r.code,200);assert.equal(r.data.lines[0].serialNo,'SN-XYZ');assert.equal(r.data.lines[0].faultSymptom,code.faultSymptom);assert.equal(r.data.projectName,'序列号报价');assert.equal(r.data.workOrderNo,'QY-B-20261118-01-C-1')
 assert.equal(Mock.issueQuote(r.data.quoteNo).code,200);assert.ok(Mock.getQuote(r.data.quoteNo).data.appendixSnapshot.inspectionTemplate.title)
})
check('项目与电话校验失败不改变数据',()=>{
 const before=stored();assert.notEqual(Mock.saveQuote({opportunityId:9204,quoteType:'MAINT',customerName:'测试客户',projectName:'',lines:[line]}).code,200);assert.equal(stored(),before)
 assert.notEqual(Mock.saveQuote({opportunityId:9204,quoteType:'MAINT',customerName:'测试客户',projectName:'电话测试',contactPhone:'abc',lines:[line]}).code,200);assert.equal(stored(),before)
})
check('列表按客户项目日期筛选，统计不随筛选变化',()=>{
 const all=Mock.listQuotes({pageSize:1000}),r=Mock.listQuotes({keyword:'序列号报价'});assert.equal(r.total,1);assert.equal(r.rows[0].projectName,'序列号报价');assert.deepEqual(r.stats,all.stats)
 assert.equal(Mock.listQuotes({customer:'维修回归'}).total,1);assert.equal(Mock.listQuotes({createdFrom:'2099-01-01'}).total,0)
 assert.equal(Mock.listQuotes({keyword:'原始项目'}).rows[0].minCoefficientLineNo,1)
})
check('报价独立菜单与详情归属，模块可见性等同报价查看能力',()=>{
 assert.equal(MODULES.find(m=>m.key==='opportunity').tabs.some(t=>t.view==='QuoteList'),false)
 assert.equal(MODULES.find(m=>m.key==='quotes').tabs[0].view,'QuoteList')
 assert.ok(DETAIL_ROUTES.filter(r=>r.key.startsWith('quote-')).every(r=>r.moduleKey==='quotes'))
 for(const role of ['SUPER_ADMIN','SALES_DIRECTOR','SALES','ASSISTANT','MARKET_ADMIN','BIZ_MANAGER','MARKET_STAFF','ENGINEER','BOSS'])assert.equal(canModule(role,'quotes'),canCap(role,'quote.view'))
})
check('筛选和统计仍按角色裁剪，越界不泄漏金额和项目',()=>{
 setCurrentUserId(1005);const r=Mock.listQuotes({keyword:'原始项目'});assert.equal(r.total,0);assert.equal(r.stats.total,0);assert.equal(r.stats.inFlightAmountFen,0);assert.equal(r.emptyReason,'OUT_OF_SCOPE')
})
console.log(`PASS ${count}/${count}：默认费率、标题校验、档位删除与独立报价工作流`)
