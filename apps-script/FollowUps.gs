// Owner-only fictional follow-up log. No external contact or money movement.
function followUpRecord_(state,input){
 const l=state.loans.find(x=>x.id===input.loanId);if(!l||l.status!=='ACTIVE')throw Error('Active loan required');
 if(!['Call','SMS','Email','Visit','Other'].includes(input.channel)||!['Reached','No response','Promise to pay','Dispute','Other'].includes(input.outcome))throw Error('Invalid contact outcome');
 if(typeof input.notes!=='string'||input.notes.length>500)throw Error('Notes maximum 500 characters');
 const today=input.recordedDay;if(!validCollectionDay_(today))throw Error('Invalid recorded date');
 let promise=null;
 if(input.outcome==='Promise to pay'){
 const amount=input.amount,remaining=l.schedule.reduce((v,r)=>v+r.totalCents-r.paidPrincipal-r.paidInterest,0);
 if(!Number.isSafeInteger(amount)||amount<=0||amount>remaining||!validCollectionDay_(input.promiseDate)||input.promiseDate<today)throw Error('Invalid promise amount or date');
 promise={amount,date:input.promiseDate,paidBaseline:state.payments.filter(p=>p.loanId===l.id&&!p.reversed).reduce((v,p)=>v+p.amount,0)};
 }
 return {id:'FU'+((state.followUps||[]).length+1),loanId:l.id,channel:input.channel,outcome:input.outcome,notes:input.notes.trim(),recordedDay:today,promise};
}
function validCollectionDay_(s){if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const t=Date.parse(s+'T00:00:00Z');return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===s;}
function followUpStatus_(state,asOf,rows){
 const list=state.followUps||[],paymentDates=new Map(),latest=new Map();
 let paymentIndex=0;for(const r of rows){if(r[2]==='repay'){paymentIndex++;paymentDates.set('R'+paymentIndex,collectionDay_(r[1] instanceof Date?r[1].toISOString():r[1]));}}
 for(const f of list)if(f.promise)latest.set(f.loanId,f.id);
 return list.map(f=>{if(!f.promise)return {...f,status:'Contact logged'};if(latest.get(f.loanId)!==f.id)return {...f,status:'Superseded'};
 let total=0,unknown=false;for(const p of state.payments.filter(p=>p.loanId===f.loanId&&!p.reversed)){const previous=total;total+=p.amount;const eligible=Math.max(0,total-Math.max(previous,f.promise.paidBaseline));if(!eligible)continue;const day=paymentDates.get(p.id);if(!day)unknown=true;}
 const paid= Math.max(0,total-f.promise.paidBaseline);
 let onTime=0,running=0;for(const p of state.payments.filter(p=>p.loanId===f.loanId&&!p.reversed)){const prev=running;running+=p.amount;const eligible=Math.max(0,running-Math.max(prev,f.promise.paidBaseline));const day=paymentDates.get(p.id);if(day&&day<=f.promise.date)onTime+=eligible;}
 const status=unknown?'Payment date unverified':onTime>=f.promise.amount?'Kept':asOf>f.promise.date?(paid>=f.promise.amount?'Paid late':'Missed'):'Open';
 return {...f,status,paid};
 }).reverse();
}
function testFollowUps(){
 requireOwner_();let s=newSandbox(),n=0;const act=(a,i)=>{const r=sandboxAction(s,a,i);s=r.state;return r.result},check=v=>{if(!v)throw Error('Follow-up check '+(n+1));n++},deny=f=>{let bad=false;try{f()}catch(e){bad=true}check(bad)};
 const c=act('customer',{name:'Synthetic'}),p=act('product',{name:'Demo',category:'microloan',rate:0,periods:3,frequency:12,method:'flat'}),a=act('apply',{customerId:c.id,productId:p.id,principal:300000});act('approve',{id:a.id});const l=act('disburse',{id:a.id});
 const v={loanId:l.id,channel:'Call',outcome:'Promise to pay',notes:'Synthetic',recordedDay:'2026-12-01',promiseDate:'2026-12-05',amount:100000};
 deny(()=>act('followUp',{...v,amount:400000}));deny(()=>act('followUp',{...v,promiseDate:'2026-12-00'}));deny(()=>act('followUp',{...v,loanId:'missing'}));
 act('followUp',v);check(followUpStatus_(s,'2026-12-05',[])[0].status==='Open');check(followUpStatus_(s,'2026-12-06',[])[0].status==='Missed');
 act('repay',{loanId:l.id,amount:100000,reference:'SYNTH-PAY'});const rows=[['demo','2026-12-06T10:00:00Z','repay','{}']];check(followUpStatus_(s,'2026-12-06',rows)[0].status==='Paid late');check(followUpStatus_(s,'2026-12-06',[['demo','2026-12-05T10:00:00Z','repay','{}']])[0].status==='Kept');
 act('followUp',{...v,recordedDay:'2026-12-06',promiseDate:'2026-12-10'});check(followUpStatus_(s,'2026-12-06',rows)[0].paid===0);check(followUpStatus_(s,'2026-12-06',rows)[1].status==='Superseded');check(s.ledger.length===2);
 console.log('FOLLOW-UP TESTS PASSED: '+n);return n;
}
