// Sandbox repayment corrections. Latest unreversed receipt only, preserving allocation order.
function reverseRepayment_(s,input){
 const p=s.payments.find(x=>x.id===input.paymentId),l=p&&s.loans.find(x=>x.id===p.loanId);
 if(l?.restructureHistory?.some(x=>x.decision==='approve'))throw Error('Restructured loan reversal requires dedicated workflow');
 if(p?.kind==='penaltyPayment')throw Error('Penalty correction requires dedicated workflow');
 if(l?.writeOff)throw Error('Written-off loan correction requires dedicated workflow');
 if(l?.settlement)throw Error('Settlement reversal requires dedicated workflow');
 if(!p||!l||p.reversed||!['ACTIVE','CLOSED'].includes(l.status))throw Error('Eligible repayment required');
 if(s.payments.filter(x=>x.loanId===l.id&&!x.reversed).slice(-1)[0]!==p)throw Error('Reverse later receipts first');
 if(typeof input.reason!=='string'||input.reason.trim().length<5||input.reason.length>500||input.confirm!==p.id)throw Error('Confirm receipt ID and enter reason');
 const entries=s.ledger.filter(x=>x.ref===p.id);if(entries.length!==1)throw Error('Original posting missing or ambiguous');
 const original=entries[0],remaining=s.payments.filter(x=>x.loanId===l.id&&!x.reversed&&x.id!==p.id);
 for(const r of l.schedule){r.paidPrincipal=0;r.paidInterest=0;}
 for(const receipt of remaining){let left=receipt.amount,principal=0,interest=0;for(const r of l.schedule){let v=Math.min(left,r.interestCents-r.paidInterest);r.paidInterest+=v;interest+=v;left-=v;v=Math.min(left,r.principalCents-r.paidPrincipal);r.paidPrincipal+=v;principal+=v;left-=v;}if(left!==0||principal!==receipt.principal||interest!==receipt.interest)throw Error('Allocation reconciliation failed');}
 const ref='REV-'+p.id;p.reversed=true;p.reversalReason=input.reason.trim();p.reversalRef=ref;l.status='ACTIVE';
 s.ledger.push({ref,lines:original.lines.map(x=>({account:x.account,debit:x.credit,credit:x.debit}))});
 return {id:ref};
}
function testPaymentReversal(){
 requireOwner_();let s=newSandbox(),n=0;const act=(a,i)=>{const r=sandboxAction(s,a,i);s=r.state;return r.result},check=v=>{if(!v)throw Error('Reversal check '+(n+1));n++},deny=f=>{let b=false;try{f()}catch(e){b=true}check(b)};
 const c=act('customer',{name:'Synthetic'}),p=act('product',{name:'Demo',category:'microloan',rate:12,periods:2,frequency:12,method:'flat'}),a=act('apply',{customerId:c.id,productId:p.id,principal:100000});act('approve',{id:a.id});const l=act('disburse',{id:a.id});
 const x=act('repay',{loanId:l.id,amount:51000,reference:'REVTEST1'}),y=act('repay',{loanId:l.id,amount:51000,reference:'REVTEST2'});check(s.loans[0].status==='CLOSED');
 const v={paymentId:y.id,confirm:y.id,reason:'Incorrect test receipt'};deny(()=>act('reverseRepayment',{...v,paymentId:x.id,confirm:x.id}));deny(()=>act('reverseRepayment',{...v,reason:''}));act('reverseRepayment',v);
 check(s.loans[0].status==='ACTIVE');check(sandboxStatement(s,l.id).contractOutstanding===51000);check(sandboxStatement(s,l.id).principalOutstanding===50000);check(s.payments.length===2&&s.payments[1].reversed);deny(()=>act('reverseRepayment',v));const r=financialReport_(s);check(r.principalDifference===0&&r.debit===r.credit&&r.interest===1000);deny(()=>act('repay',{loanId:l.id,amount:51000,reference:'REVTEST2'}));act('repay',{loanId:l.id,amount:51000,reference:'REVTEST3'});check(s.loans[0].status==='CLOSED');check(financialReport_(s).principalDifference===0);return n;
}
