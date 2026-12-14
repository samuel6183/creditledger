// Sandbox-only administration. Never removes source journal rows or reuses identifiers.
function voidTestApplication_(state,input){
 const a=state.applications.find(x=>x.id===input.applicationId);
 if(!a||!['PENDING','REJECTED','APPROVED'].includes(a.status))throw Error('Only undisbursed applications can be removed by this operation');
 if(state.loans.some(l=>l.applicationId===a.id)||(state.fees||[]).some(f=>f.kind==='processing'&&f.targetId===a.id))throw Error('Financial activity exists; reversal required');
 if(input.confirm!==a.id||typeof input.reason!=='string'||input.reason.trim().length<5||input.reason.length>500)throw Error('Confirm application ID and give a reason');
 a.status='VOID_TEST';a.voidReason=input.reason.trim();return {id:a.id};
}
function penaltyQuote_(principal,instalment,days,policy){
 if(!Number.isSafeInteger(principal)||principal<0||!Number.isSafeInteger(instalment)||instalment<principal||!Number.isSafeInteger(days)||days<0)throw Error('Invalid overdue balance');
 if(!policy||policy.enabled!==true)return 0;
 const {type,basis,frequency,graceDays,capCents,value}=policy;
 if(!['fixed','percentage'].includes(type)||!['principal','instalment'].includes(basis)||!['once','daily','weekly','monthly'].includes(frequency)||!Number.isSafeInteger(graceDays)||graceDays<0||!Number.isSafeInteger(capCents)||capCents<=0||!Number.isSafeInteger(value)||value<=0||(type==='percentage'&&value>10000))throw Error('Invalid penalty policy');
 if(days<=graceDays||!instalment)return 0;
 const elapsed=days-graceDays,periods=frequency==='once'?1:Math.ceil(elapsed/({daily:1,weekly:7,monthly:30}[frequency]));
 const base=basis==='principal'?principal:instalment;
 if(!base)return 0;
 const unit=type==='fixed'?value:Math.round(base*(value/10000));
 return Math.min(capCents,unit*periods);
}
function previewPenalty(loanId,policy){
 const actor=actor_();if(!actor.owner)throw Error('Owner only');
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{const rows=journalRows_(journalSheet_()),s=replayJournal_(rows),day=collectionDay_(new Date().toISOString()),r=collectionSnapshot_(s,rows,day).loans.find(x=>x.id===loanId);
 if(!r||r.dpd===null)throw Error('Active loan with known dates required');
 const l=s.loans.find(x=>x.id===loanId),a=s.applications.find(x=>x.id===l.applicationId),p=s.products.find(x=>x.id===a.productId);
 let total=0;for(const i of l.schedule){const due=collectionDate_(r.start,i.period,l.restructureFrequency||p.frequency),days=Math.max(0,Math.round((Date.parse(day)-Date.parse(due))/86400000)),principal=i.principalCents-i.paidPrincipal,instalment=i.totalCents-i.paidPrincipal-i.paidInterest;total+=penaltyQuote_(principal,instalment,days,policy);}
 const estimate=policy.enabled===true?Math.min(policy.capCents,total):0;return {loanId,asOf:day,estimate,additional:Math.max(0,estimate-penaltyTotals_(l).charge),arrears:r.arrears,dpd:r.dpd,posted:false};
 }finally{lock.releaseLock();}
}
function testReleaseControls(){
 requireOwner_();let n=0;const check=v=>{if(!v)throw Error('Release check '+(n+1));n++},deny=f=>{let bad=false;try{f()}catch(e){bad=true}check(bad)};
 const p={enabled:true,type:'percentage',basis:'principal',frequency:'daily',graceDays:2,capCents:5000,value:100};
 check(penaltyQuote_(100000,110000,2,p)===0);check(penaltyQuote_(100000,110000,3,p)===1000);check(penaltyQuote_(100000,110000,20,p)===5000);check(penaltyQuote_(100000,110000,3,{...p,enabled:false})===0);check(penaltyQuote_(100000,110000,3,{...p,basis:'instalment'})===1100);deny(()=>penaltyQuote_(100000,110000,3,{...p,capCents:0}));
 let s=newSandbox();const act=(a,i)=>{const r=sandboxAction(s,a,i);s=r.state;return r.result};const c=act('customer',{name:'Synthetic'}),prod=act('product',{name:'Demo',category:'microloan',rate:0,periods:1,frequency:12,method:'flat'}),a=act('apply',{customerId:c.id,productId:prod.id,principal:100000});
 deny(()=>act('voidTestApplication',{applicationId:a.id,confirm:'wrong',reason:'Test cleanup'}));act('voidTestApplication',{applicationId:a.id,confirm:a.id,reason:'Test cleanup'});check(s.applications[0].status==='VOID_TEST');deny(()=>act('approve',{id:a.id}));const b=act('apply',{customerId:c.id,productId:prod.id,principal:100000});check(b.id!==a.id);act('approve',{id:b.id});act('disburse',{id:b.id});deny(()=>act('voidTestApplication',{applicationId:b.id,confirm:b.id,reason:'Test cleanup'}));check(s.ledger.length===1);
 console.log('RELEASE CONTROL TESTS PASSED: '+n);return n;
}
