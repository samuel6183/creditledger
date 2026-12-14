// Sandbox early settlement: explicit owner-approved waiver of uncollected interest.
// No accrued-interest calculation or payment execution.
function earlySettlement_(s,input){
 const l=s.loans.find(x=>x.id===input.loanId);if(!l||l.status!=='ACTIVE'||l.settlement)throw Error('Active unsettled loan required');
 const principal=l.schedule.reduce((v,r)=>v+r.principalCents-r.paidPrincipal,0),interest=l.schedule.reduce((v,r)=>v+r.interestCents-r.paidInterest,0);
 const rebate=input.rebate,ref=typeof input.reference==='string'?input.reference.trim():'',reason=typeof input.reason==='string'?input.reason.trim():'';
 if(!Number.isSafeInteger(rebate)||rebate<0||rebate>interest||input.expectedPrincipal!==principal||input.expectedInterest!==interest)throw Error('Invalid rebate or balance changed; refresh quote');
 const amount=principal+interest-rebate;
 if(!Number.isSafeInteger(amount)||amount<=0||input.amount!==amount||input.confirm!==l.id||reason.length<5||reason.length>500||! /^[A-Za-z0-9][A-Za-z0-9 _-]{0,99}$/.test(ref))throw Error('Confirm exact amount, loan ID and settlement reason');
 if([...s.payments,...(s.fees||[]),...(s.financeEntries||[])].some(p=>String(p.reference||'').toUpperCase()===ref.toUpperCase()))throw Error('Duplicate receipt reference');
 let left=rebate;const originalSchedule=JSON.parse(JSON.stringify(l.schedule));
 for(let i=l.schedule.length-1;i>=0;i--){const r=l.schedule[i],w=Math.min(left,r.interestCents-r.paidInterest);r.waivedInterest=w;r.interestCents-=w;r.totalCents-=w;left-=w;r.paidPrincipal=r.principalCents;r.paidInterest=r.interestCents;}
 const receipt={id:'R'+(s.payments.length+1),loanId:l.id,reference:ref,amount,principal,interest:interest-rebate,kind:'earlySettlement',rebate};
 s.payments.push(receipt);l.status='CLOSED';l.settlement={receiptId:receipt.id,rebate,reason,originalSchedule};
 s.ledger.push({ref:receipt.id,lines:[{account:'Cash',debit:amount,credit:0},{account:'Loan principal receivable',debit:0,credit:principal},{account:'Interest income (sandbox cash basis)',debit:0,credit:interest-rebate}]});return receipt;
}
function testEarlySettlement(){
 let s=newSandbox(),n=0;const act=(a,i)=>{const r=sandboxAction(s,a,i);s=r.state;return r.result},check=v=>{if(!v)throw Error('Settlement check '+(n+1));n++},deny=f=>{let bad=false;try{f()}catch(e){bad=true}check(bad)};
 const c=act('customer',{name:'Synthetic'}),p=act('product',{name:'Demo',category:'microloan',rate:12,periods:3,frequency:12,method:'flat'}),a=act('apply',{customerId:c.id,productId:p.id,principal:300000});act('approve',{id:a.id});const l=act('disburse',{id:a.id});act('repay',{loanId:l.id,amount:103000,reference:'SET-FIRST'});
 const v={loanId:l.id,expectedPrincipal:200000,expectedInterest:6000,rebate:4000,amount:202000,reference:'SET-FINAL',confirm:l.id,reason:'Authorized fictional interest rebate'};
 deny(()=>act('earlySettlement',{...v,rebate:6001}));deny(()=>act('earlySettlement',{...v,expectedPrincipal:1}));deny(()=>act('earlySettlement',{...v,amount:1}));deny(()=>act('earlySettlement',{...v,reference:'SET-FIRST'}));const r=act('earlySettlement',v);check(r.principal===200000&&r.interest===2000);check(s.loans[0].status==='CLOSED');check(sandboxStatement(s,l.id).contractOutstanding===0);check(s.loans[0].settlement.originalSchedule[2].interestCents===3000);const f=financialReport_(s);check(f.debit===f.credit&&f.principalDifference===0&&f.equityDifference===0);check(f.interest===5000);deny(()=>act('earlySettlement',v));deny(()=>act('reverseRepayment',{paymentId:r.id,confirm:r.id,reason:'Test reversal'}));return n;
}
