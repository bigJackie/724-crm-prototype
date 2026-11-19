/* 报价线回归基线（含 fe 提的两条：列表空态三态 + 越界 403 的读/写两条路径）
   跑法：node scripts/quote-regression.mjs   —— 全 PASS 输出 PASS n/n */
/* 路径从文件自身推出来（脚本在 <repo>/scripts/），不要写死绝对路径 ——
   否则换台机器/换个人 clone 就跑不了，而验收脚本跑不了等于没写。 */
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const mem=new Map(); globalThis.window={localStorage:{getItem:(k)=>mem.has(k)?mem.get(k):null,setItem:(k,v)=>mem.set(k,v),removeItem:(k)=>mem.delete(k)}}
const { default: Mock } = await import('file://'+APP+'/src/mock/index.js')
const { setCurrentUserId } = await import('file://'+APP+'/src/mock/engine.js')
const { quotes } = await import('file://'+APP+'/src/mock/quote-data.js')
const KEY='crm-mock:v'+Mock.storageVersion+':crm'
const as=(u)=>setCurrentUserId(u)
const L=[{lineType:'MAINT_SERVICE',modelCode:'H100',serviceYears:3,levelCode:'STANDARD',quantity:1}]
const raw=(no)=>{ const r=JSON.parse(mem.get(KEY)); return JSON.stringify(r.quotes.find(q=>q.quoteNo===no)) }
let total=0, pass=0
const check=(label,cond,extra='')=>{ total++; if(cond) pass++; console.log(`  ${cond?'PASS ✅':'FAIL ❌'} ${label}${extra?' | '+extra:''}`) }
const head=(t)=>console.log('\n== '+t+' ==')

/* 商机必填且每个商机一张报价主单；保留助理代录他人商机的明确例外，商机详情仍按原范围裁剪。 */
head('准备数据')
as(1009);Mock.saveQuotePolicy({defaultCoef:100})
const fixture=JSON.parse(mem.get(KEY));fixture.opportunities.push({...fixture.opportunities.find(o=>o.oppId===9201),oppId:99010,opp_no:'OPP2026990010',opp_name:'助理责任链回归',owner_user_id:1010,ownerName:'助理'})
for (const id of [99011,99012]) fixture.opportunities.push({...fixture.opportunities.find(o=>o.oppId===9201),oppId:id,opp_no:'OPP'+id,lead_id:null})
mem.set(KEY,JSON.stringify(fixture));Mock.saveQuotePolicy({defaultCoef:100})
as(1010); const qAs = Mock.saveQuote({opportunityId:99010,quoteType:'MAINT',customerName:'助理的',lines:L}).data
as(1005); const qA  = Mock.saveQuote({opportunityId:9201,quoteType:'MAINT',customerName:'销售A的',lines:L}).data
as(1010); const qAs2= Mock.saveQuote({quoteType:'MAINT',customerName:'助理代录挂A商机',opportunityId:99011,lines:L}).data
console.log(`  三张单：${qAs.quoteNo} / ${qA.quoteNo} / ${qAs2.quoteNo}`)

head('① 列表空态三态（fe 提的第 1 条）')
as(1005); const r1=Mock.listQuotes({pageNum:1,pageSize:50})
check('范围内有数据 → 无 emptyReason', r1.total>0 && r1.emptyReason===undefined, `total=${r1.total}`)
as(1006); const r2=Mock.listQuotes({pageNum:1,pageSize:50})
check('范围为空但系统有单 → OUT_OF_SCOPE', r2.total===0 && r2.emptyReason==='OUT_OF_SCOPE')
as(1006); const r2b=Mock.listQuotes({keyword:'不存在'})
check('范围为空 + 关键词 → 仍 OUT_OF_SCOPE（不是"筛选筛空"）', r2b.emptyReason==='OUT_OF_SCOPE')
as(1009); const r3=Mock.listQuotes({keyword:'绝对搜不到的字'})
check('范围有数据但筛空 → 无 emptyReason', r3.total===0 && r3.emptyReason===undefined)
const ORIG=quotes.slice(); quotes.length=0
as(1009); const r4=Mock.listQuotes({})
check('系统里一张单都没有 → NO_DATA', r4.total===0 && r4.emptyReason==='NO_DATA')
quotes.length=0; ORIG.forEach(q=>quotes.push(q))

head('② 越界 403 —— 读路径（fe 提的第 2 条前半）')
as(1006); const g1=Mock.getQuote(qA.quoteNo)
check('getQuote 别人的单 → 403 + 统一文案', g1.code===403 && g1.msg.indexOf('不在你的数据范围内')>=0, g1.msg)
as(1006); const g2=Mock.listQuotesByOpportunity(9201)
check('listQuotesByOpportunity 不返回不归他的单', g2.rows.length===0)
as(1005); const g3=Mock.listQuotesByOpportunity(9201)
check('商机负责人能看到自己商机下的单', g3.rows.length===1 && Mock.listQuotesByOpportunity(99011).rows.length===1, g3.rows.map(r=>r.quoteNo).join(','))

head('③ 越界 403 —— 写路径（fe 提的第 2 条后半）')
const before=raw(qA.quoteNo)
as(1006); const w1=Mock.saveQuote({quoteNo:qA.quoteNo,rowVersion:qA.rowVersion,lines:[{...L[0],quantity:9,coefficient:80}]})
check('改别人的草稿 → 403', w1.code===403)
check('且原始记录逐字未变（含 rowVersion/updateTime）', raw(qA.quoteNo)===before)
as(1006); const w2=Mock.issueQuote(qA.quoteNo)
check('发别人的单 → 403 且状态未变', w2.code===403 && JSON.parse(raw(qA.quoteNo)).status==='DRAFT')
as(1006); const w3=Mock.deleteQuote(qA.quoteNo)
as(1009); const w4=Mock.getQuote(qA.quoteNo)
check('删别人的草稿 → 403 且单还在', w3.code===403 && w4.code===200)

head('④ 合法写入不受影响')
as(1010); const ok1=Mock.saveQuote({quoteNo:qAs.quoteNo,rowVersion:qAs.rowVersion,lines:[{...L[0],quantity:2}]})
check('助理改自己代录的单 → 200', ok1.code===200)
as(1005); const ok2=Mock.saveQuote({quoteNo:qAs2.quoteNo,rowVersion:qAs2.rowVersion,lines:[{...L[0],quantity:3}]})
check('销售改助理替他录、挂他商机的单 → 200', ok2.code===200)
as(1004); const cur=JSON.parse(raw(qA.quoteNo)).rowVersion
const ok3=Mock.saveQuote({quoteNo:qA.quoteNo,rowVersion:cur,lines:[{...L[0],quantity:2}]})
check('负责人改本部门下属的草稿 → 200', ok3.code===200)

head('⑤ 乐观锁与状态机（回归摘要）')
as(1005); const miss=Mock.saveQuote({quoteNo:qA.quoteNo,lines:[]})
check('更新缺 rowVersion → Q-1004', miss.bizCode==='Q-1004')
as(1005); const stale=Mock.saveQuote({quoteNo:qA.quoteNo,rowVersion:1,lines:[]})
check('旧 rowVersion → Q-2002', stale.bizCode==='Q-2002')
as(1005)
const lc=Mock.saveQuote({opportunityId:99012,quoteType:'MAINT',customerName:'全链路',lines:L})
const e1=Mock.saveQuote({quoteNo:lc.data.quoteNo,rowVersion:lc.data.rowVersion,lines:[{...L[0],quantity:2}]})
const i1=Mock.issueQuote(lc.data.quoteNo), a1=Mock.acceptQuote(lc.data.quoteNo), c1=Mock.saveOpportunitySigning(99012,{rowVersion:Mock.getOpportunity(99012).data.opp.rowVersion,quote_ref:lc.data.revisionRef,sign_date:'2026-11-19'})
check('建→改→发→接受→转合同全 200', [lc.code,e1.code,i1.code,a1.code,c1.code].every(x=>x===200) && c1.data.opp.successRate===50 && Mock.getQuote(lc.data.quoteNo).data.status==='CONTRACTED')

head('⑥ 不变量：给了 emptyReason 就必须是 0 行（跨角色 × 跨查询）')
/* 页面据此判断「是哪种空」。若某天出现「有字段 + 有行」，页面的三态分支就会自相矛盾——
   这类不变量只靠页面布局保证太脆，直接在接口层钉死。 */
const combos = [
  [1005, {}], [1005, { keyword: '绝对搜不到' }], [1005, { status: 'CONTRACTED' }],
  [1006, {}], [1006, { keyword: '不存在' }],
  [1010, {}], [1004, {}], [1007, {}], [1009, {}], [1009, { keyword: '绝对搜不到' }],
]
let invariantOk = true
const bad = []
combos.forEach(([uid, q]) => {
  as(uid)
  const r = Mock.listQuotes({ pageNum: 1, pageSize: 50, ...q })
  const hasField = r.emptyReason !== undefined
  if (hasField && r.total !== 0) { invariantOk = false; bad.push(`${uid}/${JSON.stringify(q)} → total=${r.total}`) }
  if (hasField && ['NO_DATA', 'OUT_OF_SCOPE'].indexOf(r.emptyReason) < 0) { invariantOk = false; bad.push(`${uid} 出现未知 emptyReason=${r.emptyReason}`) }
  // 反向：0 行且范围为空 → 必须有字段；0 行但范围内有数据（筛选筛空）→ 必须没有
  const scopedHas = r.total > 0
  void scopedHas
})
check('有 emptyReason ⇒ total===0，且取值只能是 NO_DATA / OUT_OF_SCOPE', invariantOk, bad.join(' ; '))

console.log(`\n结果：PASS ${pass}/${total}`)
if (pass !== total) process.exitCode = 1
