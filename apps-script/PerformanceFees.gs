// V2 fees and performance helpers. Synthetic sandbox cash receipts only.
const FEE_POLICY_V1={registration:50000,processingBps:400};
function feePolicyInput_(action,input){return action==='customer'?{...input,feePolicy:1,profileVersion:1}:action==='apply'?{...input,feePolicy:1,partyPolicy:1,routingPolicy:1}:action==='disburse'?{...input,deductProcessing:1}:input;}
// V2 snapshots are immutable journal inputs. V1 and legacy replay remain unchanged.
function configuredFeeTerms_(props){
 const parse=(key,def,max)=>{const raw=props.getProperty(key);if(raw===null||raw===undefined||raw==='')return def;if(!/^\d+(?:\.\d{1,2})?$/.test(raw))throw Error('Invalid '+key);const n=Math.round(Number(raw)*100);if(!Number.isSafeInteger(n)||n<0||n>max)throw Error('Invalid '+key);return n;};
 return {registration:parse('REGISTRATION_FEE_KES',50000,10000000),processingBps:parse('PROCESSING_FEE_PERCENT',400,1000)};
}
function snapshotFeeInput_(action,input,terms){const base=feePolicyInput_(action,input);if(action==='customer'){const {registrationFeeCents,processingBps,...rest}=base;return {...rest,feePolicy:2,registrationFeeCents:terms.registration};}if(action==='apply'){const {registrationFeeCents,processingBps,...rest}=base;return {...rest,feePolicy:2,processingBps:terms.processingBps};}return base;}
function feeSnapshot_(input,kind){if(input.feePolicy!==2)return input.feePolicy===1?{feePolicy:1}:{};const key=kind==='registration'?'registrationFeeCents':'processingBps',max=kind==='registration'?10000000:1000,n=input[key];if(!Number.isSafeInteger(n)||n<0||n>max)throw Error('Invalid recorded fee terms');return {feePolicy:2,[key]:n};}
function sameFeeRequest_(action,input,recorded){if(!['customer','apply'].includes(action)||recorded.feePolicy!==2)return false;const terms=action==='customer'?{registration:recorded.registrationFeeCents}:{processingBps:recorded.processingBps};return JSON.stringify(snapshotFeeInput_(action,input,terms))===JSON.stringify(recorded);}
function feeDue_(state,kind,id){
 if(kind==='registration'){const c=state.customers.find(x=>x.id===id);if(!c||![1,2].includes(c.feePolicy))throw Error('No registration fee assessed');return {amount:c.feePolicy===2?feeSnapshot_(c,'registration').registrationFeeCents:FEE_POLICY_V1.registration,customerId:c.id};}
 if(kind==='processing'){const a=state.applications.find(x=>x.id===id);if(!a||![1,2].includes(a.feePolicy))throw Error('No processing fee assessed');return {amount:Math.round(a.principal*(a.feePolicy===2?feeSnapshot_(a,'processing').processingBps:FEE_POLICY_V1.processingBps)/10000),customerId:a.customerId};}
 throw Error('Unknown fee type');
}
function feeReceipt_(state,input){
 const due=feeDue_(state,input.kind,input.targetId);
 if(!due.amount)throw Error('Fee rounds to zero');
 if((state.fees||[]).some(x=>x.kind===input.kind&&x.targetId===input.targetId))throw Error('Fee already collected');
 if(typeof input.reference!=='string'||! /^[A-Za-z0-9][A-Za-z0-9 _-]{0,99}$/.test(input.reference))throw Error('Invalid receipt reference');
 if((state.fees||[]).some(x=>x.reference===input.reference)||state.payments.some(x=>x.reference===input.reference))throw Error('Duplicate receipt reference');
 return {id:'F'+((state.fees||[]).length+1),kind:input.kind,targetId:input.targetId,customerId:due.customerId,amount:due.amount,reference:input.reference};
}
function registrationGate_(state,customerId){
 const c=state.customers.find(x=>x.id===customerId);if(!c)throw Error('Customer not found');
 // Preserve grandfathered registrations predating fee introduction.
 if(![1,2].includes(c.feePolicy))return;
 const due=feeDue_(state,'registration',c.id).amount;if(due===0)return;
 if(!(state.fees||[]).some(f=>f.kind==='registration'&&f.targetId===c.id&&f.customerId===c.id&&f.amount===due))throw Error('Registration fee of KES '+(due/100).toFixed(2)+' must be paid before submitting a loan application.');
}
function testRegistrationGate(){
 requireOwner_();let s=newSandbox(),n=0;const act=(a,i)=>{const r=sandboxAction(s,a,i);s=r.state;return r.result},check=v=>{if(!v)throw Error('Registration check '+(n+1));n++},deny=f=>{let rejected=false;try{f()}catch(e){rejected=true}check(rejected)};
 const c=act('customer',{name:'Synthetic',feePolicy:1}),other=act('customer',{name:'Other synthetic',feePolicy:1}),old=act('customer',{name:'Legacy'});
 deny(()=>registrationGate_(s,c.id));deny(()=>registrationGate_(s,'missing'));
 act('fee',{kind:'registration',targetId:other.id,reference:'REG-OTHER'});deny(()=>registrationGate_(s,c.id));
 act('fee',{kind:'registration',targetId:c.id,reference:'REG-TEST'});registrationGate_(s,c.id);check(true);
 const p=act('product',{name:'Demo',category:'microloan',rate:12,periods:12,frequency:12,method:'flat'});
 for(let i=0;i<2;i++){registrationGate_(s,c.id);act('apply',{customerId:c.id,productId:p.id,principal:100000,feePolicy:1});}
 check(s.applications.length===2);check(s.fees.filter(f=>f.targetId===c.id&&f.kind==='registration').length===1);
 registrationGate_(s,old.id);check(true);
 console.log('REGISTRATION GATE TESTS PASSED: '+n);return n;
}
function processingDeduction_(state,a){
 if(![1,2].includes(a.feePolicy)||(state.fees||[]).some(f=>f.kind==='processing'&&f.targetId===a.id))return 0;
 return feeDue_(state,'processing',a.id).amount;
}
function workspaceState_(actor,rows){return scopedState_(actor,replayJournal_(rows));}
function loadWorkspace(){
 const start=Date.now(),actor=actor_(),lock=LockService.getScriptLock();lock.waitLock(30000);
 try{const rows=journalRows_(journalSheet_());return {profile:{...actor,roles:ACCESS_ROLES,availablePermissions:ACCESS_PERMISSIONS.filter(p=>p!=='users.manage')},state:workspaceState_(actor,rows),serverMs:Date.now()-start};}finally{lock.releaseLock();}
}
function resolvePendingRequest(requestId,action,input){
 const actor=actor_();if(!actor.owner)throw Error('Owner only');
 if(typeof requestId!=='string'||!/^[a-zA-Z0-9_][a-zA-Z0-9_-]{7,79}$/.test(requestId))throw Error('Invalid request ID');
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{const t=journalSheet_(),rows=journalRows_(t),old=rows.find(r=>r[0]===requestId);
 if(old){if(rActor_(old)!==actor.email)throw Error('Request owner mismatch');if(old[2]!=='cancelRequest'&&(old[2]!==action||(old[3]!==JSON.stringify(input)&&old[3]!==JSON.stringify(feePolicyInput_(action,input))&&!sameFeeRequest_(action,input,JSON.parse(old[3]))&&!(['returnCorrection','rejectApplication'].includes(action)&&JSON.parse(old[3]).applicationId===input.applicationId&&JSON.parse(old[3]).assignmentCreated===input.assignmentCreated&&JSON.parse(old[3]).reason===String(input.reason||'').trim())&&!(action==='assignApproval'&&JSON.parse(old[3]).applicationId===input.applicationId&&JSON.parse(old[3]).approver===normalizeEmail_(input.approver)))))throw Error('Request ID conflict');return {status:old[2]==='cancelRequest'?'cancelled':'saved',state:workspaceState_(actor,rows)};}
 // Reserve the request ID so a delayed original submission cannot commit later.
 t.appendRow([requestId,new Date().toISOString(),'cancelRequest','{}',actor.email]);SpreadsheetApp.flush();
 return {status:'cancelled',state:workspaceState_(actor,rows)};
 }finally{lock.releaseLock();}
}
function testFeesV2(){
 requireOwner_();let s=newSandbox(),n=0;const act=(a,i)=>{const r=sandboxAction(s,a,i);s=r.state;return r.result},check=v=>{if(!v)throw Error('V2 check '+(n+1));n++},deny=f=>{let rejected=false;try{f()}catch(e){rejected=true}check(rejected)};
 const c=act('customer',{name:'Synthetic',feePolicy:1}),old=act('customer',{name:'Legacy'});
 const p=act('product',{name:'Demo',category:'microloan',rate:12,periods:12,frequency:12,method:'flat'}),a=act('apply',{customerId:c.id,productId:p.id,principal:40000000,feePolicy:1});
 check(feeDue_(s,'registration',c.id).amount===50000);check(feeDue_(s,'processing',a.id).amount===1600000);deny(()=>feeDue_(s,'registration',old.id));
 const f=act('fee',{kind:'registration',targetId:c.id,reference:'DEMO-F1'});check(f.amount===50000);
 deny(()=>act('fee',{kind:'registration',targetId:c.id,reference:'DEMO-F2'}));deny(()=>act('fee',{kind:'processing',targetId:a.id,reference:'DEMO-F1'}));
 act('fee',{kind:'processing',targetId:a.id,reference:'DEMO-F2'});check(s.fees.length===2);check(s.ledger.every(j=>j.lines.reduce((v,l)=>v+l.debit-l.credit,0)===0));check(s.applications[0].principal===40000000);check(s.payments.length===0);
 const rows=[['cancel_01','DEMO','cancelRequest','{}','owner']];check(replayJournal_(rows).customers.length===0);deny(()=>journalCommand_(rows,'cancel_01','customer',{name:'Delayed'}));
 check(feePolicyInput_('customer',{name:'New',feePolicy:0}).feePolicy===1&&feePolicyInput_('apply',{principal:100}).feePolicy===1);
 console.log('V2 FEE AND RECOVERY TESTS PASSED: '+n);return n;
}

function testDeductedFees(){
 requireOwner_();let s=newSandbox(),n=0;const act=(a,i)=>{const r=sandboxAction(s,a,i);s=r.state;return r.result},check=v=>{if(!v)throw Error('Deduction check '+(n+1));n++};
 const c=act('customer',{name:'Synthetic',feePolicy:1}),p=act('product',{name:'Demo',category:'microloan',rate:12,periods:12,frequency:12,method:'flat'}),a=act('apply',{customerId:c.id,productId:p.id,principal:40000000,feePolicy:1});
 act('approve',{id:a.id});const l=act('disburse',{id:a.id,deductProcessing:1});
 check(l.principal===40000000);check(l.netDisbursement===38400000);check(l.processingFee===1600000);check(s.fees.length===1&&s.fees[0].amount===1600000);check(s.ledger[0].lines.reduce((v,x)=>v+x.debit-x.credit,0)===0);check(l.schedule.reduce((v,x)=>v+x.principalCents,0)===40000000);
 const b=act('apply',{customerId:c.id,productId:p.id,principal:100000,feePolicy:1});act('fee',{kind:'processing',targetId:b.id,reference:'OLD-FEE'});act('approve',{id:b.id});check(act('disburse',{id:b.id,deductProcessing:1}).netDisbursement===100000);
 const old=act('apply',{customerId:c.id,productId:p.id,principal:100000,feePolicy:1});act('approve',{id:old.id});check(act('disburse',{id:old.id}).netDisbursement===undefined);
 act('fee',{kind:'registration',targetId:c.id,reference:'REG-DEMO'});let denied=false;try{act('fee',{kind:'registration',targetId:c.id,reference:'REG-AGAIN'})}catch(e){denied=true}check(denied);
 console.log('DEDUCTED FEE TESTS PASSED: '+n);return n;
}

function testConfigurableFees(){requireOwner_();let n=0;const check=x=>{if(!x)throw Error('Configurable fee check '+(n+1));n++},deny=fn=>{let b=false;try{fn()}catch(e){b=true}check(b)},cfg=x=>configuredFeeTerms_({getProperty:k=>x[k]??null});
const defaults=cfg({}),newTerms=cfg({REGISTRATION_FEE_KES:'750.25',PROCESSING_FEE_PERCENT:'2.5'});check(defaults.registration===50000&&defaults.processingBps===400);check(newTerms.registration===75025&&newTerms.processingBps===250);deny(()=>cfg({PROCESSING_FEE_PERCENT:'11'}));deny(()=>cfg({REGISTRATION_FEE_KES:'-1'}));deny(()=>cfg({REGISTRATION_FEE_KES:'1.001'}));
const c={id:'C1',...feeSnapshot_(snapshotFeeInput_('customer',{name:'Test',registrationFeeCents:1},newTerms),'registration')},legacy={id:'C2',feePolicy:1},zero={id:'C3',feePolicy:2,registrationFeeCents:0},a={id:'A1',customerId:'C1',principal:4000000,...feeSnapshot_(snapshotFeeInput_('apply',{principal:4000000,processingBps:999},newTerms),'processing')},state={customers:[c,legacy,zero],applications:[a],fees:[],payments:[]};
check(feeDue_(state,'registration','C1').amount===75025);check(feeDue_(state,'registration','C2').amount===50000);check(feeDue_(state,'processing','A1').amount===100000);deny(()=>registrationGate_(state,'C1'));registrationGate_(state,'C3');check(true);state.fees.push(feeReceipt_(state,{kind:'registration',targetId:'C1',reference:'NEW-FEE'}));registrationGate_(state,'C1');check(true);check(processingDeduction_(state,a)===100000);const input={name:'Test',feePolicy:1};const recorded=snapshotFeeInput_('customer',input,newTerms);check(sameFeeRequest_('customer',input,recorded));check(!sameFeeRequest_('customer',{name:'Changed',feePolicy:1},recorded));deny(()=>feeSnapshot_({feePolicy:2,processingBps:1001},'processing'));check(feeDue_(state,'registration','C1').amount===75025);console.log('CONFIGURABLE FEE TESTS PASSED: '+n);return n;}
