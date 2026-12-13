/**
 * Versioned journal adapter. Install alongside original functions.
 * Uses separate v2 actions; legacy journal rows retain original semantics.
 * Development only. Do not expose old write endpoint to v2 employees.
 */
function clV2Replay_(rows){
 let s=newSandbox();const seen=new Set();
 for(const row of rows){
  const [id,time,action,json,email]=row;
  if(!id||seen.has(id))throw Error('Invalid journal ID');seen.add(id);
  const input=JSON.parse(json);
  if(!action.startsWith('v2.')){
   const next=sandboxAction(s,action,input);s=next.state;
   if(action==='apply')next.result.initiatorId=normalizeEmail_(email)||null;
   if(action==='approve')next.result.approverId=normalizeEmail_(email)||null;
   if(action==='disburse'){
    const a=s.applications.find(x=>x.id===next.result.applicationId);
    const p=s.products.find(x=>x.id===a.productId);
    next.result.initiatorId=a.initiatorId||null;next.result.approverId=a.approverId||null;
    next.result.productId=p.id;next.result.schedule.forEach(r=>r.dueDate=clDueDate_(clJournalDate_(time),r.period,p.frequency));
   }
   continue;
  }
  s=clV2Reduce_(s,action,input,normalizeEmail_(email),clJournalDate_(time)).state;
 }
 return s;
}
function clV2Reduce_(s,action,input,email,time){
 s=JSON.parse(JSON.stringify(s));
 if(!email||!time)throw Error('Missing authenticated command metadata');
 let result;
 const get=(rows,id)=>{const r=rows.find(x=>x.id===id);if(!r)throw Error('Record not found');return r;};
 if(action==='v2.customer'){
  const validated=clValidateRegistration_(input,s.customers,clDueDate_(time,1,365)===null?null:new Date(Date.parse(time)+10800000).toISOString().slice(0,10));
  result={id:'C'+(s.customers.length+1),...validated,createdBy:email,createdAt:time};s.customers.push(result);
 }else if(action==='v2.apply'){
  const c=get(s.customers,input.customerId),p=get(s.products,input.productId);
  const id='A'+(s.applications.length+1);
  if(!input.evidence||!input.policy)throw Error('Missing server evidence');
  result={id,customerId:c.id,productId:p.id,principal:input.principal,status:'PENDING',initiatorId:email,submittedAt:time,version:2};
  result.assessment=clValidateApplication_(result,c,p,input.evidence.assessment,input.evidence.documents,input.policy,new Date(Date.parse(time)+10800000).toISOString().slice(0,10));
  s.applications.push(result);
 }else if(action==='v2.decision'){
  const a=get(s.applications,input.id);
  if(a.version!==2)throw Error('Version mismatch');
  const d=clValidateDecision_({email,permissions:['loans.approve'],limitCents:input.authorizedLimitCents},a,input.decision,input.reason);
  Object.assign(a,{status:d.decision,approverId:email,decisionReason:d.reason,approvedAt:time});result=a;
 }else if(action==='v2.disburse'){
  const a=get(s.applications,input.id);
  if(a.version!==2||a.status!=='APPROVED'||!a.approverId||a.approverId===a.initiatorId)throw Error('Independent approval required');
  const next=sandboxAction(s,'disburse',{id:a.id});s=next.state;result=next.result;
  const p=get(s.products,a.productId);
  Object.assign(result,{initiatorId:a.initiatorId,approverId:a.approverId,productId:p.id,disbursedAt:time});
  result.schedule.forEach(r=>r.dueDate=clDueDate_(time,r.period,p.frequency));
 }else if(action==='v2.repay'){
  const next=sandboxAction(s,'repay',input);s=next.state;result=next.result;
  result.paidAt=time;const l=get(s.loans,result.loanId);if(l.status==='CLOSED')l.closedAt=time;
 }else throw Error('Unknown v2 action');
 if(!['v2.disburse','v2.repay'].includes(action))s.audit.push({action,reference:result.id});
 Object.assign(s.audit[s.audit.length-1],{actor:email,timestamp:time});
 return {state:s,result};
}
/** Internal write boundary: session actor and trusted evidence must be resolved server-side.
 * No public RPC wrapper is provided until employee session and evidence stores are installed.
 */
function clV2Commit_(actor,requestId,action,clientInput,resolveEvidence){
 const permissions={'v2.customer':'customers.write','v2.apply':'applications.write','v2.decision':'loans.approve','v2.disburse':'loans.disburse','v2.repay':'payments.write'};
 if(!Object.prototype.hasOwnProperty.call(permissions,action))throw Error('Unknown action');
 requirePermission_(actor,permissions[action]);
 if(!/^[a-zA-Z0-9_][a-zA-Z0-9_-]{7,79}$/.test(requestId))throw Error('Invalid request ID');
 const props=PropertiesService.getScriptProperties();
 if(!props.getProperty('DATABASE_ID')||props.getProperty('DATABASE_ID')!==props.getProperty('CL_TEST_SPREADSHEET_ID'))throw Error('Test database required');
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const t=journalSheet_(),rows=journalRows_(t),state=clV2Replay_(rows);
  const raw=JSON.stringify(clientInput);
  if(!raw||raw.length>10000)throw Error('Invalid input');
  const existing=rows.find(r=>r[0]===requestId);
  if(existing){
   const prev=JSON.parse(existing[3]);
   if(existing[2]!==action||normalizeEmail_(existing[4])!==actor.email||prev.clientRequest!==raw)throw Error('Request conflict');
   return {duplicate:true};
  }
  let input=JSON.parse(raw);
  if(action==='v2.apply'){
   if(typeof resolveEvidence!=='function')throw Error('Trusted assessment and document service unavailable');
   const evidence=resolveEvidence(state,input,actor);
   input={customerId:input.customerId,productId:input.productId,principal:input.principal,evidence:evidence.evidence,policy:evidence.policy};
  }
  if(action==='v2.decision')input={id:input.id,decision:input.decision,reason:input.reason,authorizedLimitCents:actor.limitCents};
  input.clientRequest=raw;
  const now=new Date().toISOString(),next=clV2Reduce_(state,action,input,actor.email,now),json=JSON.stringify(input);
  if(json.length>40000)throw Error('Journal payload too large');
  t.appendRow([requestId,now,action,json,actor.email]);SpreadsheetApp.flush();
  return {duplicate:false,result:{id:next.result.id}};
 }finally{lock.releaseLock();}
}
