// Synthetic restructuring: preserve principal, explicitly waive old unpaid interest,
// retain original schedules, independent approval, no cash or ledger posting.
function restructureRequest_(s,input){
 const l=s.loans.find(x=>x.id===input.loanId);
 if(!l||l.status!=='ACTIVE'||l.restructurePending||l.writeOffPending||l.settlement)throw Error('Eligible active loan required');
 const principal=l.schedule.reduce((v,r)=>v+r.principalCents-r.paidPrincipal,0),interest=l.schedule.reduce((v,r)=>v+r.interestCents-r.paidInterest,0);
 if(principal<=0||input.expectedPrincipal!==principal||input.expectedInterest!==interest||input.waiveInterest!==interest)throw Error('Refresh balances and explicitly authorize all old unpaid interest to be waived');
 if(typeof input.actor!=='string'||!input.actor||typeof input.reason!=='string'||input.reason.trim().length<5||input.reason.length>500)throw Error('Maker and reason required');
 const terms={rate:input.rate,periods:input.periods,frequency:input.frequency,method:input.method};
 quoteLoan(principal,terms.rate,terms.periods,terms.frequency,terms.method);
 return {id:l.id,principal,interest,terms,actor:input.actor,created:input.created,reason:input.reason.trim(),paymentCount:s.payments.filter(p=>p.loanId===l.id).length};
}
function restructureDecision_(s,input){
 const l=s.loans.find(x=>x.id===input.loanId),r=l?.restructurePending;
 if(!l||!r||input.actor===r.actor||!input.actor||input.requestCreated!==r.created)throw Error('Independent decision on current request required');
 if(!['approve','reject'].includes(input.decision)||typeof input.reason!=='string'||input.reason.trim().length<5||input.reason.length>500)throw Error('Decision and reason required');
 const originalSchedule=JSON.parse(JSON.stringify(l.schedule));
 if(input.decision==='approve'){
 if(l.status!=='ACTIVE')throw Error('Active loan required');
 const principal=l.schedule.reduce((v,x)=>v+x.principalCents-x.paidPrincipal,0),interest=l.schedule.reduce((v,x)=>v+x.interestCents-x.paidInterest,0);
 if(principal!==r.principal||interest!==r.interest||s.payments.filter(p=>p.loanId===l.id).length!==r.paymentCount)throw Error('Balances changed; reject and submit new request');
 if(typeof input.day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(input.day)||!Number.isFinite(Date.parse(input.day)))throw Error('Invalid effective date');
 const t=r.terms;l.schedule=quoteLoan(principal,t.rate,t.periods,t.frequency,t.method).map(x=>({...x,paidPrincipal:0,paidInterest:0}));
 l.restructureStart=input.day;l.restructureFrequency=t.frequency;
 }
 l.restructureHistory=(l.restructureHistory||[]).concat([{request:r,decision:input.decision,actor:input.actor,reason:input.reason.trim(),day:input.day,...(input.decision==='approve'?{originalSchedule}: {})}]);delete l.restructurePending;return {id:l.id};
}
function testRestructuring(){
 let s=newSandbox(),n=0;const act=(a,i)=>{const x=sandboxAction(s,a,i);s=x.state;return x.result},check=v=>{if(!v)throw Error('Restructure check '+(n+1));n++},deny=f=>{let b=false;try{f()}catch(e){b=true}check(b)};
 const c=act('customer',{name:'Synthetic'}),p=act('product',{name:'Test',category:'microloan',rate:12,periods:3,frequency:12,method:'flat'}),a=act('apply',{customerId:c.id,productId:p.id,principal:300000});act('approve',{id:a.id});const l=act('disburse',{id:a.id});act('repay',{loanId:l.id,amount:103000,reference:'RESTRUCTURE-1'});
 const r={loanId:l.id,expectedPrincipal:200000,expectedInterest:6000,waiveInterest:6000,rate:12,periods:6,frequency:12,method:'flat',actor:'maker',created:'T',reason:'Fictional repayment extension'};
 deny(()=>act('requestRestructure',{...r,waiveInterest:0}));act('requestRestructure',r);check(s.loans[0].schedule.length===3);const d={loanId:l.id,requestCreated:'T',actor:'checker',decision:'approve',reason:'Independent fictional approval',day:'2026-12-15'};
 deny(()=>act('decideRestructure',{...d,actor:'maker'}));act('decideRestructure',d);check(s.loans[0].schedule.length===6);check(s.loans[0].id===l.id&&s.payments.length===1);check(sandboxStatement(s,l.id).principalOutstanding===200000);check(financialReport_(s).principalDifference===0);check(s.loans[0].restructureHistory[0].originalSchedule.length===3);deny(()=>act('decideRestructure',d));deny(()=>act('reverseRepayment',{paymentId:'R1',confirm:'R1',reason:'Test reverse'}));return n;
}
