import assert from 'node:assert/strict'
import {createUnsavedLeaveGuard} from '../src/lib/quote/unsaved-changes.js'
let count=0
async function check(name,fn){await fn();count++;console.log('PASS '+name)}
await check('无修改不询问、不保存，点击关闭继续编辑且不写数据',async()=>{
 let dirty=false,asked=0,saved=0
 const guard=createUnsavedLeaveGuard({isDirty:()=>dirty,confirm:async()=>{asked++;throw 'close'},save:async()=>{saved++;return true}})
 assert.equal(await guard(),true);assert.equal(asked,0)
 dirty=true;assert.equal(await guard(),false);assert.equal(asked,1);assert.equal(saved,0)
})
await check('明确放弃允许离开但不保存，保存校验失败留在原页',async()=>{
 let saves=0
 const discard=createUnsavedLeaveGuard({isDirty:()=>true,confirm:async()=>{throw 'cancel'},save:async()=>{saves++;return true}})
 assert.equal(await discard(),true);assert.equal(saves,0)
 const invalid=createUnsavedLeaveGuard({isDirty:()=>true,confirm:async()=>{},save:async()=>{saves++;return false}})
 assert.equal(await invalid(),false);assert.equal(saves,1)
})
await check('并发离开只询问与保存一次，隔离存储保存成功后不再提醒',async()=>{
 // Isolated persistence callback: no browser's real localStorage is touched.
 const disk=new Map();let dirty=true,asked=0,saves=0,resolve
 const decision=new Promise(done=>{resolve=done})
 const guard=createUnsavedLeaveGuard({isDirty:()=>dirty,confirm:async()=>{asked++;await decision},save:async()=>{saves++;disk.set('draft',JSON.stringify({remark:'隔离测试'}));dirty=false;return true}})
 const first=guard(),second=guard();resolve();assert.deepEqual(await Promise.all([first,second]),[true,true]);assert.equal(asked,1);assert.equal(saves,1);assert.equal(JSON.parse(disk.get('draft')).remark,'隔离测试')
 assert.equal(await guard(),true);assert.equal(asked,1);assert.equal(saves,1)
})
console.log(`PASS ${count}/${count}：未保存离开决策与隔离持久化回调`)
