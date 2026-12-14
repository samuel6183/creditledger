// Development only: one fixed-policy lifetime cap per loan, cumulative high-water charge.
// Unpaid penalties are memorandum balances, cash income only upon receipt.
function penaltyTotals_(l){return (l.penaltyHistory||[]).reduce((t,x)=>{t[x.kind]+=x.amount;return t},{charge:0,payment:0,waiver:0});}
function penaltyBalance_(l){const t=penaltyTotals_(l);return t.charge-t.payment-t.waiver;}
function penaltyEstimate_(l,start,frequency,day,policy){
 let total=0;for(const r of l.schedule){const due=collectionDate_(start,r.period,frequency),days=Math.max(0,Math.round((Date.parse(day)-Date.parse(due))/86400000));total+=penaltyQuote_(r.principalCents-r.paidPrincipal,r.totalCents-r.paidPrincipal-r.paidInterest,days,policy);}
 return Math.min(policy.capCents,total);
}
function penaltyAction_(s,i,kind){
 const l=s.loans.find(x=>x.id===i.loanId);if(!l||!['ACTIVE','CLOSED'].includes(l.status)||l.writeOff)throw Error('Eligible loan required');
 if(i.confirm!==l.id||!Number.isSafeInteger(i.amount)||i.amount<=0||typeof i.reason!=='string'||i.reason.trim().length<5||i.reason.length>500)throw Error('Confirm loan ID, positive amount and reason');
 const t=penaltyTotals_(l),balance=t.charge-t.payment-t.waiver;
 if(kind==='charge'){
 if(l.status!=='ACTIVE'||l.restructurePending||l.writeOffPending||!i.policy||i.policy.enabled!==true||!i.start||!i.day)throw Error('Active overdue loan and authorized policy required');
 if(l.penaltyPolicy&&JSON.stringify(l.penaltyPolicy)!==JSON.stringify(i.policy))throw Error('Existing penalty policy cannot be changed');
 const estimate=penaltyEstimate_(l,i.start,i.frequency,i.day,i.policy);
 if(i.amount!==Math.max(0,estimate-t.charge))throw Error('Charge changed or already posted; refresh estimate');
 l.penaltyPolicy=i.policy;
 }else if(i.amount>balance)throw Error('Amount exceeds unpaid penalties');
 let receiptId=null;
 if(kind==='payment'){
 const ref=typeof i.reference==='string'?i.reference.trim():'';
 if(!/^[A-Za-z0-9][A-Za-z0-9 _-]{0,99}$/.test(ref)||[...s.payments,...(s.fees||[]),...(s.financeEntries||[])].some(x=>String(x.reference||'').toUpperCase()===ref.toUpperCase()))throw Error('Valid unique receipt reference required');
 receiptId='R'+(s.payments.length+1);s.payments.push({id:receiptId,loanId:l.id,reference:ref,amount:i.amount,principal:0,interest:0,kind:'penaltyPayment'});
 s.ledger.push({ref:receiptId,lines:[{account:'Cash',debit:i.amount,credit:0},{account:'Penalty income (sandbox cash basis)',debit:0,credit:i.amount}]});
 }
 const x={id:l.id+'-PN'+((l.penaltyHistory||[]).length+1),kind,amount:i.amount,reason:i.reason.trim(),day:i.day,receiptId};l.penaltyHistory=(l.penaltyHistory||[]).concat([x]);return x;
}
function testPenaltyManagement(){
 let s=newSandbox(),n=0;const act=(a,i)=>{const r=sandboxAction(s,a,i);s=r.state;return r.result},check=v=>{if(!v)throw Error('Penalty check '+(n+1));n++},deny=f=>{let b=false;try{f()}catch(e){b=true}check(b)};
 const c=act('customer',{name:'Synthetic'}),p=act('product',{name:'Demo',category:'microloan',rate:0,periods:1,frequency:12,method:'flat'}),a=act('apply',{customerId:c.id,productId:p.id,principal:100000});act('approve',{id:a.id});const l=act('disburse',{id:a.id});
 const i={loanId:l.id,confirm:l.id,amount:5000,reason:'Synthetic authorized charge',start:'2026-01-01',frequency:12,day:'2026-02-10',policy:{enabled:true,type:'fixed',basis:'principal',frequency:'daily',graceDays:2,capCents:5000,value:1000}};
 act('postPenalty',i);check(penaltyBalance_(s.loans[0])===5000);deny(()=>act('postPenalty',i));check(financialReport_(s).penaltyIncome===0);deny(()=>act('payPenalty',{...i,amount:5001,reference:'PEN1'}));act('payPenalty',{...i,amount:2000,reference:'PEN1'});check(penaltyBalance_(s.loans[0])===3000);check(financialReport_(s).penaltyIncome===2000);deny(()=>act('payPenalty',{...i,amount:1000,reference:'PEN1'}));act('waivePenalty',{...i,amount:3000});check(penaltyBalance_(s.loans[0])===0);deny(()=>act('postPenalty',i));check(financialReport_(s).principalDifference===0&&financialReport_(s).equityDifference===0);deny(()=>act('reverseRepayment',{paymentId:'R1',confirm:'R1',reason:'Test correction'}));check(s.loans[0].schedule[0].paidPrincipal===0);return n;
}
