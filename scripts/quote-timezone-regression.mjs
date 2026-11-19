import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
const scenario=`
import assert from 'node:assert/strict';
const NativeDate=Date;globalThis.Date=class extends NativeDate{constructor(...args){super(...(args.length?args:['2026-11-19T04:00:00Z']))}static now(){return NativeDate.parse('2026-11-19T04:00:00Z')}};
const disk=new Map();globalThis.window={localStorage:{getItem:k=>disk.get(k)??null,setItem:(k,v)=>disk.set(k,v),removeItem:k=>disk.delete(k)}};
const {default:Mock}=await import('./src/mock/index.js');const {setCurrentUserId}=await import('./src/mock/engine.js');setCurrentUserId(1009);
const created=Mock.saveRepairCode({createNew:true,scope:'ALL',faultSymptom:'GPU更换',workDaysMin:1,workDaysMax:3,stdPriceFen:123456,effectiveAt:'2026-11-19 11:59:00'});assert.equal(created.code,200);
const line={lineType:'REPAIR_ITEM',modelCode:'H100',repairCode:created.data.repair_code,quantity:1,coefficient:100};
const preview=Mock.priceQuoteLines({quoteType:'REPAIR',lines:[line]});assert.equal(preview.code,200,preview.msg);assert.equal(preview.data.lines[0].pricedAt,'2026-11-19 12:00:00');
const saved=Mock.saveQuote({opportunityId:9204,quoteType:'REPAIR',projectName:'北京时间检查',customerName:'时区验证客户',lines:[line]});assert.equal(saved.code,200,saved.msg);assert.equal(saved.data.lines[0].unitPriceStdFen,123456);
assert.equal(Mock.issueQuote(saved.data.revisionRef).code,200);const current=Mock.getQuote(saved.data.revisionRef).data;const next=Mock.createQuoteRevision(current.quoteNo,{reason:'时区修订',rowVersion:current.rowVersion});assert.equal(next.code,200);assert.equal(next.data.needsPricingRefresh,false);assert.equal(next.data.lines[0].pricedAt,'2026-11-19 12:00:00');
const invalid=Mock.priceQuoteLines({quoteType:'MAINT',lines:[{lineType:'MAINT_SERVICE',quantity:1,modelCode:'MISSING',levelCode:'STANDARD',serviceYears:1,coefficient:100}]});assert.equal(invalid.code,500);assert.equal((invalid.msg.match(/第 1 行/g)||[]).length,1,invalid.msg);
`
for(const timezone of ['UTC','Asia/Shanghai','America/New_York']){
 const result=spawnSync(process.execPath,['--input-type=module','-e',scenario],{cwd:new URL('..',import.meta.url),env:{...process.env,TZ:timezone},encoding:'utf8'})
 assert.equal(result.status,0,`${timezone}: ${result.stderr||result.stdout}`);console.log('PASS '+timezone+' 下试算、保存、修订均按北京时间取价且错误不重复')
}
console.log('PASS 3/3：跨时区取价与错误定位')
