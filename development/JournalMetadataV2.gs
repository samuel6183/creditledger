/**
 * CreditLedger journal metadata projection, v2.
 * Add alongside the existing sandbox engine and journal, not instead of them.
 * No live writes, no OAuth changes. Historical dates come only from persisted rows.
 * Internal helpers end in underscore to prevent direct Apps Script RPC calls.
 */
function clJournalDate_(value){
 if(value instanceof Date && Number.isFinite(value.getTime())) return value.toISOString();
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value))return null;
 const d=new Date(value);
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,19)===value.slice(0,19)?d.toISOString():null;
}
function clDueDate_(start,period,frequency){
 if(!start||!Number.isSafeInteger(period)||period<1||![12,52,365].includes(frequency))return null;
 // Kenya calendar date, independent of Apps Script project timezone.
 const local=new Date(new Date(start).getTime()+3*3600000);
 const y=local.getUTCFullYear(),m=local.getUTCMonth(),day=local.getUTCDate();
 if(frequency===12){
  const target=new Date(Date.UTC(y,m+period,1));
  const last=new Date(Date.UTC(target.getUTCFullYear(),target.getUTCMonth()+1,0)).getUTCDate();
  target.setUTCDate(Math.min(day,last));return target.toISOString().slice(0,10);
 }
 return new Date(Date.UTC(y,m,day+period*(frequency===52?7:1))).toISOString().slice(0,10);
}
function clReplayWithMetadata_(rows){
 let state=newSandbox();const seen=new Set();
 for(const row of rows){
  const [id,time,action,json,email]=row;
  if(!id||seen.has(id))throw Error('Invalid journal request ID');seen.add(id);
  const input=JSON.parse(json),date=clJournalDate_(time),actor=normalizeEmail_(email)||null;
  const next=sandboxAction(state,action,input);state=next.state;
  const result=next.result;
  if(action==='customer'){result.createdAt=date;result.createdBy=actor;}
  if(action==='apply'){result.initiatorId=actor;result.submittedAt=date;}
  if(action==='approve'){result.approverId=actor;result.approvedAt=date;}
  if(action==='disburse'){
   const a=state.applications.find(x=>x.id===result.applicationId);
   const p=state.products.find(x=>x.id===a.productId);
   result.productId=a.productId;result.initiatorId=a.initiatorId||null;result.approverId=a.approverId||null;
   result.disbursedAt=date;result.disbursedBy=actor;
   result.schedule.forEach(r=>r.dueDate=clDueDate_(date,r.period,p.frequency));
  }
  if(action==='repay'){
   result.paidAt=date;result.recordedBy=actor;
   const l=state.loans.find(x=>x.id===result.loanId);
   if(l.status==='CLOSED')l.closedAt=date;
  }
  const audit=state.audit[state.audit.length-1];
  audit.actor=actor;audit.timestamp=date;audit.requestId=id;
 }
 return state;
}
function clRiskReport_(loans,asOf){
 if(typeof asOf!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(asOf))throw Error('Invalid reporting date');
 const day=Date.parse(asOf+'T00:00:00Z');
 if(!Number.isFinite(day)||new Date(day).toISOString().slice(0,10)!==asOf)throw Error('Invalid reporting date');
 const thresholds=[1,7,14,30,60,90,180,365],groups=Object.create(null),details=[];
 const make=()=>({outstandingCents:0,unknownCents:0,loanCount:0,atRiskCents:Object.fromEntries(thresholds.map(t=>[t,0]))});
 const overall=make();
 for(const l of loans){
  if(!['ACTIVE','OVERDUE'].includes(l.status))continue;
  if(!Array.isArray(l.schedule)||!l.schedule.length)throw Error('Missing repayment schedule');
  let principal=0,dpd=0,unknown=false;
  for(const r of l.schedule){
   const vals=[r.principalCents,r.interestCents,r.paidPrincipal,r.paidInterest];
   if(!vals.every(v=>Number.isSafeInteger(v)&&v>=0)||r.paidPrincipal>r.principalCents||r.paidInterest>r.interestCents)throw Error('Invalid schedule balances');
   principal+=r.principalCents-r.paidPrincipal;
   if(r.principalCents+r.interestCents===r.paidPrincipal+r.paidInterest)continue;
   const due=typeof r.dueDate==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(r.dueDate)?Date.parse(r.dueDate+'T00:00:00Z'):NaN;
   if(!Number.isFinite(due)||new Date(due).toISOString().slice(0,10)!==r.dueDate){unknown=true;continue;}
   dpd=Math.max(dpd,Math.floor((day-due)/86400000));
  }
  if(!Number.isSafeInteger(principal))throw Error('Balance overflow');
  const key=l.initiatorId||'UNATTRIBUTED',g=groups[key]||(groups[key]=make());
  for(const target of [overall,g]){
   target.outstandingCents+=principal;target.loanCount++;
   if(!Number.isSafeInteger(target.outstandingCents))throw Error('Portfolio overflow');
   if(unknown)target.unknownCents+=principal;
   else for(const t of thresholds)if(dpd>=t)target.atRiskCents[t]+=principal;
  }
  details.push({loanId:l.id,initiatorId:key,outstandingCents:principal,dpd:unknown?null:dpd});
 }
 const finish=g=>({...g,complete:g.unknownCents===0,parPct:Object.fromEntries(thresholds.map(t=>[t,g.outstandingCents&&g.unknownCents===0?100*g.atRiskCents[t]/g.outstandingCents:null]))});
 return {asOf,overall:finish(overall),byInitiator:Object.entries(groups).map(([initiatorId,g])=>({initiatorId,...finish(g)})),loans:details};
}
