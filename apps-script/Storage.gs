// Development-only append-only command journal. Keep deployment owner-only.
function journalSheet_(){
 const id=storageEnvironment_().db;
 if(!id)throw Error('Set DATABASE_ID in Script Properties');
 assertPrivateDatabase_(id);
 const s=SpreadsheetApp.openById(id);
 let t=s.getSheetByName('CommandJournal');
 if(!t){t=s.insertSheet('CommandJournal');t.appendRow(['request_id','utc_timestamp','action','input_json']);t.setFrozenRows(1);}
 return t;
}
function replayJournal_(rows,makers){
 let state=newSandbox();const seen=new Set();
 for(const row of rows){const [id,time,action,json]=row;if(!id||seen.has(id))throw Error('Invalid journal request ID');seen.add(id);const next=sandboxAction(state,action,JSON.parse(json),true);if(makers&&action==='apply'&&rActor_(row))makers[next.result.id]=rActor_(row);state=next.state;}
 return state;
}
function journalRows_(t){
 const count=t.getLastRow();if(count<1)throw Error('Journal schema missing');const all=t.getRange(1,1,count,5).getValues(),header=all.shift();if(JSON.stringify(header.slice(0,4))!==JSON.stringify(['request_id','utc_timestamp','action','input_json']))throw Error('Journal schema mismatch');if(header[4]&&header[4]!=='actor_email')throw Error('Actor column conflict');if(!header[4])t.getRange(1,5).setValue('actor_email');return all;
}
function journalCommand_(rows,requestId,action,input){
 if(typeof requestId!=='string'||!/^[a-zA-Z0-9_][a-zA-Z0-9_-]{7,79}$/.test(requestId))throw Error('Invalid request ID');
 const json=JSON.stringify(input);if(!json||json.length>10000)throw Error('Invalid input');
 const state=replayJournal_(rows);
 const existing=rows.find(r=>r[0]===requestId);
 if(existing){if(existing[2]!==action||existing[3]!==json)throw Error('Request ID conflict');return {duplicate:true,state};}
 const next=sandboxAction(state,action,input);
 return {duplicate:false,state:next.state,result:next.result,json};
}
function requireOwner_(){
 const caller=Session.getActiveUser().getEmail(),owner=Session.getEffectiveUser().getEmail();
 if(!ownerIdentityAllowed_(caller,owner,PropertiesService.getScriptProperties().getProperty('SECURITY_OWNER_EMAIL')))throw Error('Owner-only development access');
}
function saveSandboxAction(requestId,action,input){const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
 const actor=actor_(),t=journalSheet_(),rows=journalRows_(t),makers=Object.create(null),state=replayJournal_(rows,action==='approve'?makers:null);
 const perm=Object.prototype.hasOwnProperty.call(ACTION_PERMISSION,action)&&ACTION_PERMISSION[action];
 if(!perm)throw Error('Unknown action');requirePermission_(actor,perm);
 if(typeof requestId!=='string'||!/^[a-zA-Z0-9_][a-zA-Z0-9_-]{7,79}$/.test(requestId))throw Error('Invalid request ID');
 const existing=rows.find(r=>r[0]===requestId);
 if(existing){
 if(existing[2]==='cancelRequest')throw Error('Request cancelled; submit a new request');
 if(rActor_(existing)!==actor.email||existing[2]!==action||(existing[3]!==JSON.stringify(input)&&existing[3]!==JSON.stringify(feePolicyInput_(action,input))&&!sameFeeRequest_(action,input,JSON.parse(existing[3]))&&!(['returnCorrection','rejectApplication'].includes(action)&&JSON.parse(existing[3]).applicationId===input.applicationId&&JSON.parse(existing[3]).assignmentCreated===input.assignmentCreated&&JSON.parse(existing[3]).reason===String(input.reason||'').trim())&&!(action==='assignApproval'&&JSON.parse(existing[3]).applicationId===input.applicationId&&JSON.parse(existing[3]).approver===normalizeEmail_(input.approver))))throw Error('Request ID conflict');
 return {duplicate:true,result:null,state:scopedState_(actor,state)};
 }
 if(['capital','expense'].includes(action)&&!actor.owner)throw Error('Owner only');
 if(action==='fee'&&(state.financeEntries||[]).some(x=>x.reference.toUpperCase()===String(input.reference||'').trim().toUpperCase()))throw Error('Duplicate financial reference');
 if(['earlySettlement','reverseRepayment'].includes(action)&&!actor.owner)throw Error('Owner only');
 if(action==='voidTestApplication'&&!actor.owner)throw Error('Owner only');
 if(action==='fee'&&input.kind==='processing')throw Error('Processing fee is deducted at disbursement');
 if(action==='followUp'){if(!actor.owner)throw Error('Owner only');if(input.recordedDay!==collectionDay_(new Date().toISOString()))throw Error('Refresh collections before recording contact');}
 if(action==='applicationParties')requirePermission_(actor,'applications.write');
 if(action==='customerProfile')requirePermission_(actor,'customers.write');
 if(action==='customerStatus'){if(!actor.owner)throw Error('Owner only');const docs=t.getParent().getSheetByName('Documents');customerStatus_(JSON.parse(JSON.stringify(state)),input,docs?documentRows_(docs):[]);}
 if(action==='apply')registrationGate_(state,input.customerId);
 input=['customer','apply'].includes(action)?snapshotFeeInput_(action,input,configuredFeeTerms_(PropertiesService.getScriptProperties())):feePolicyInput_(action,input);
 if(['postPenalty','payPenalty','waivePenalty'].includes(action)){if(!actor.owner)throw Error('Owner only');const day=collectionDay_(new Date().toISOString());input={...input,day};if(action==='postPenalty'){const l=state.loans.find(x=>x.id===input.loanId),r=collectionSnapshot_(state,rows,day).loans.find(x=>x.id===input.loanId),a=l&&state.applications.find(x=>x.id===l.applicationId),p=a&&state.products.find(x=>x.id===a.productId);if(!r||r.dpd===null||!p)throw Error('Known overdue dates required');input.start=r.start;input.frequency=l.restructureFrequency||p.frequency;const q=input.policy||{};input.policy={enabled:q.enabled,type:q.type,basis:q.basis,frequency:q.frequency,graceDays:q.graceDays,capCents:q.capCents,value:q.value};}}
 if(action==='recoverWriteOff'&&!actor.owner)throw Error('Owner only');
 if(action==='decideWriteOff'&&input.decision==='approve'&&penaltyBalance_(state.loans.find(x=>x.id===input.loanId)||{})>0)throw Error('Resolve outstanding penalties before write-off');
 if(action==='requestWriteOff')input={loanId:input.loanId,expectedPrincipal:input.expectedPrincipal,expectedInterest:input.expectedInterest,reason:input.reason,evidence:input.evidence,actor:actor.email,created:requestId};
 if(action==='decideWriteOff')input={loanId:input.loanId,requestCreated:input.requestCreated,decision:input.decision,reason:input.reason,actor:actor.email,day:collectionDay_(new Date().toISOString())};
 if(action==='requestRestructure')input={loanId:input.loanId,expectedPrincipal:input.expectedPrincipal,expectedInterest:input.expectedInterest,waiveInterest:input.waiveInterest,rate:input.rate,periods:input.periods,frequency:input.frequency,method:input.method,reason:input.reason,actor:actor.email,created:requestId};
 if(action==='decideRestructure')input={loanId:input.loanId,requestCreated:input.requestCreated,decision:input.decision,reason:input.reason,actor:actor.email,day:collectionDay_(new Date().toISOString())};
 if(action==='assignApproval')input=assignmentInput_(actor,state,rows,input);
 if(action==='returnCorrection')input=correctionInput_(actor,state,input);
 if(action==='rejectApplication')input=rejectionInput_(actor,state,rows,input);
 if(action==='approve'||action==='disburse'){assessmentGate_(state,input.id,new Date().toISOString());requireApplicationParties_(state,input.id);}

 accessPolicy_(actor,action,input,state,makers);
 const json=JSON.stringify(input);if(!json||json.length>10000)throw Error('Invalid input');
 const next=sandboxAction(state,action,input,true);next.json=json;
 t.appendRow([requestId,new Date().toISOString(),action,next.json,actor.email]);SpreadsheetApp.flush();
 return {duplicate:false,result:{id:next.result.id},state:scopedState_(actor,next.state)};
 }finally{lock.releaseLock();}
}
function loadSandboxState(){const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{const actor=actor_();return scopedState_(actor,replayJournal_(journalRows_(journalSheet_())));}finally{lock.releaseLock();}
}
function testJournal(){
 const rows=[];const add=(id,action,input)=>{const r=journalCommand_(rows,id,action,input);if(!r.duplicate)rows.push([id,'DEMO',action,r.json]);return r;};
 const c=add('demo_001','customer',{name:'Fictional Customer'}).result;
 const p=add('demo_002','product',{name:'Demo loan',category:'microloan',rate:12,periods:12,frequency:12,method:'flat'}).result;
 const a=add('demo_003','apply',{customerId:c.id,productId:p.id,principal:100000}).result;
 add('demo_004','approve',{id:a.id});const l=add('demo_005','disburse',{id:a.id}).result;
 const payment={loanId:l.id,amount:112000,reference:'TEST-PAY'};
 add('demo_006','repay',payment);
 if(!add('demo_006','repay',payment).duplicate||rows.length!==6)throw Error('Idempotency failed');
 const state=replayJournal_(JSON.parse(JSON.stringify(rows)));
 if(sandboxStatement(state,l.id).contractOutstanding!==0||state.loans[0].status!=='CLOSED'||state.payments.length!==1)throw Error('Replay failed');
 let rejected=false;try{add('demo_006','repay',{...payment,amount:1});}catch(e){rejected=true;}if(!rejected)throw Error('Conflict not rejected');
 return {commands:rows.length,closedLoans:1,duplicatePrevented:true,conflictRejected:true};
}

function rActor_(row){return normalizeEmail_(row[4]);}
function makerMap_(rows){
 let s=newSandbox();const map=Object.create(null);
 for(const r of rows){const next=sandboxAction(s,r[2],JSON.parse(r[3]),true);if(r[2]==='apply'&&rActor_(r))map[next.result.id]=rActor_(r);s=next.state;}
 return map;
}

 // Single authenticated workspace response; no additional profile RPC.
 function loadWorkspaceFast(){
 const began=Date.now(),lock=LockService.getScriptLock();lock.waitLock(30000);
 try{const profile=getAccessProfile(),rows=journalRows_(journalSheet_()),state=scopedState_(profile,replayJournal_(rows));return {profile,state,serverMs:Date.now()-began,journalRows:rows.length};}
 finally{lock.releaseLock();}
 }

function ownerIdentityAllowed_(active,effective,configured){const a=normalizeEmail_(active),e=normalizeEmail_(effective),c=normalizeEmail_(configured);return !!a&&a===e&&(!c||c===a);}
function testOwnerIdentityBoundary(){requireOwner_();const a='owner@example.invalid',b='staff@example.invalid',cases=[[a,a,a,true],[b,a,a,false],['',a,a,false],[a,b,a,false],[b,b,a,false],[a,a,'',true],['','',a,false],[' OWNER@example.invalid ',a,a,true]];for(const [x,y,z,w] of cases)if(ownerIdentityAllowed_(x,y,z)!==w)throw Error('Owner identity boundary failed');console.log('OWNER IDENTITY BOUNDARY TESTS PASSED: '+cases.length);return cases.length;}
