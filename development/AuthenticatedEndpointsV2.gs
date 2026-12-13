/** Test-only RPC bridge. Install in a separate Apps Script project.
 * Do not enable until legacy financial RPCs are removed or disabled.
 * Initially only registration and read-only risk reporting are exposed.
 */
function clV2Register(token,requestId,input){
 const actor=clSessionActor_(token);
 requirePermission_(actor,'customers.write');
 const clean={};
 for(const key of ['firstName','middleName','surname','nationalId','dateOfBirth','kraPin','phone','county','residence','landmark','physicalAddress'])if(Object.prototype.hasOwnProperty.call(input,key))clean[key]=input[key];
 if(!Array.isArray(input.referees)||input.referees.length!==4)throw Error('Four referees required');
 clean.referees=input.referees.map(r=>({name:r.name,phone:r.phone,relationship:r.relationship,residence:r.residence,landmark:r.landmark}));
 return clV2Commit_(actor,requestId,'v2.customer',clean);
}
function clV2Risk(token){
 const actor=clSessionActor_(token);
 // Institution-wide and employee risk data restricted to owner initially.
 if(!actor.owner)throw Error('Owner risk reporting only');
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const state=clV2Replay_(journalRows_(journalSheet_()));
  const asOf=new Date(Date.now()+10800000).toISOString().slice(0,10);
  return clRiskReport_(state.loans,asOf);
 }finally{lock.releaseLock();}
}
function clV2MyCustomers(token){
 const actor=clSessionActor_(token);requirePermission_(actor,'customers.read');
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const state=clV2Replay_(journalRows_(journalSheet_()));
  return state.customers.filter(c=>actor.owner||c.createdBy===actor.email).map(c=>({id:c.id,name:c.name,registeredAt:c.createdAt||null}));
 }finally{lock.releaseLock();}
}
