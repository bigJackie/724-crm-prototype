/** Share one pending decision when several navigations are requested at once. */
export function createUnsavedLeaveGuard({isDirty,confirm,save}){
 let pending=null
 return async function confirmLeave(){
  if(!isDirty())return true
  if(pending)return pending
  pending=(async()=>{
   try{await confirm()}catch(action){return action==='cancel'}
   return Boolean(await save())
  })()
  try{return await pending}finally{pending=null}
 }
}
