// Development-only full principal write-off and subsequent principal recovery.
// Accounting write-off does not forgive the legal debt. No external transfers.
function writeOffRequest_(s,i){
 const l=s.loans.find(x=>x.id===i.loanId);if(!l||l.status!=='ACTIVE'||l.writeOffPending||l.restructurePending)throw Error('Eligible active loan required');
 const principal=l.schedule.reduce((a,r)=>a+r.principalCents-r.paidPrincipal,0),interest=l.schedule.reduce((a,r)=>a+r.interestCents-r.paidInterest,0);
 if(principal<=0||i.expectedPrincipal!==principal||i.expectedInterest!==interest)throw Error('Refresh loan balance');
 if(typeof i.reason!=='string'||i.reason.trim().length<10||i.reason.length>500||typeof i.evidence!=='string'||i.evidence.trim().length<5||i.evidence.length>500||!i.actor||!i.created)throw Error('Reason, evidence reference and authenticated maker required');
 return {id:l.id,principal,interest,actor:i.actor,created:i.created,reason:i.reason.trim(),evidence:i.evidence.trim(),paymentCount:s.payments.filter(p=>p.loanId===l.id).length};
}
function writeOffDecision_(s,i){
 const l=s.loans.find(x=>x.id===i.loanId),r=l?.writeOffPending;
 if(!r||!i.actor||i.actor===r.actor||i.requestCreated!==r.created||!['approve','reject'].includes(i.decision)||typeof i.reason!=='string'||i.reason.trim().length<5||i.reason.length>500)throw Error('Independent decision on current request required');
 if(i.decision==='approve'){
 const principal=l.schedule.reduce((a,x)=>a+x.principalCents-x.paidPrincipal,0),interest=l.schedule.reduce((a,x)=>a+x.interestCents-x.paidInterest,0);
 if(l.status!=='ACTIVE'||l.restructurePending||principal!==r.principal||interest!==r.interest||s.payments.filter(p=>p.loanId===l.id).length!==r.paymentCount)throw Error('Loan changed; reject and submit again');
 l.writeOff={principal,uncollectedInterest:interest,recovered:0,originalSchedule:JSON.parse(JSON.stringify(l.schedule)),request:r,actor:i.actor,reason:i.reason.trim(),day:i.day};
 l.status='WRITTEN_OFF';s.ledger.push({ref:'WO-'+l.id,lines:[{account:'Loan write-off expense',debit:principal,credit:0},{account:'Loan principal receivable',debit:0,credit:principal}]});
 }
 l.writeOffHistory=(l.writeOffHistory||[]).concat([{request:r,decision:i.decision,actor:i.actor,reason:i.reason.trim(),day:i.day}]);delete l.writeOffPending;return {id:l.id};
}
function recoverWrittenOff_(s,i){
 const l=s.loans.find(x=>x.id===i.loanId),w=l?.writeOff,ref=typeof i.reference==='string'?i.reference.trim():'';
 if(!w||l.status!=='WRITTEN_OFF'||!Number.isSafeInteger(i.amount)||i.amount<=0||i.amount>w.principal-w.recovered||i.confirm!==l.id||! /^[A-Za-z0-9][A-Za-z0-9 _-]{0,99}$/.test(ref))throw Error('Invalid recovery amount or confirmation');
 if([...s.payments,...(s.fees||[]),...(s.financeEntries||[])].some(x=>String(x.reference||'').toUpperCase()===ref.toUpperCase()))throw Error('Duplicate reference');
 const p={id:'R'+(s.payments.length+1),loanId:l.id,reference:ref,amount:i.amount,principal:0,interest:0,kind:'writeOffRecovery'};s.payments.push(p);w.recovered+=i.amount;
 s.ledger.push({ref:p.id,lines:[{account:'Cash',debit:p.amount,credit:0},{account:'Written-off loan recovery income',debit:0,credit:p.amount}]});return p;
}
function testWriteOff(){
 let s=newSandbox(),n=0;const act=(a,i)=>{const r=sandboxAction(s,a,i);s=r.state;return r.result},check=v=>{if(!v)throw Error('Write-off check '+(n+1));n++},deny=f=>{let b=false;try{f()}catch(e){b=true}check(b)};
 const c=act('customer',{name:'Synthetic'}),p=act('product',{name:'Demo',category:'microloan',rate:12,periods:2,frequency:12,method:'flat'}),a=act('apply',{customerId:c.id,productId:p.id,principal:100000});act('approve',{id:a.id});const l=act('disburse',{id:a.id});act('repay',{loanId:l.id,amount:51000,reference:'WO-FIRST'});
 const r={loanId:l.id,expectedPrincipal:50000,expectedInterest:1000,actor:'maker',created:'REQ1',reason:'Synthetic uncollectible principal',evidence:'DEMO-EVIDENCE'};
 deny(()=>act('requestWriteOff',{...r,expectedPrincipal:1}));act('requestWriteOff',r);check(s.loans[0].status==='ACTIVE');const d={loanId:l.id,requestCreated:'REQ1',actor:'checker',decision:'approve',reason:'Independent test approval',day:'2026-12-15'};deny(()=>act('decideWriteOff',{...d,actor:'maker'}));act('decideWriteOff',d);check(s.loans[0].status==='WRITTEN_OFF');check(s.loans[0].writeOff.originalSchedule.length===2);let f=financialReport_(s);check(f.principalDifference===0&&f.writeOffExpense===50000&&f.equityDifference===0);deny(()=>act('decideWriteOff',d));const v={loanId:l.id,amount:20000,reference:'WO-RECOVERY',confirm:l.id};act('recoverWriteOff',v);check(s.loans[0].writeOff.recovered===20000);f=financialReport_(s);check(f.recoveryIncome===20000&&f.debit===f.credit&&f.equityDifference===0);deny(()=>act('recoverWriteOff',v));deny(()=>act('recoverWriteOff',{...v,reference:'WO-EXCESS',amount:30001}));deny(()=>act('reverseRepayment',{paymentId:'R2',confirm:'R2',reason:'Test reversal'}));return n;
}
