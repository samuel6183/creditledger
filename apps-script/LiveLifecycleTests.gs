// Fictional development transactions only. Safe to rerun with the same journal.
function testLiveLifecycle(){
 requireOwner_();
 const check=(ok,msg)=>{if(!ok)throw Error(msg);};
 const find=(rows,fn)=>{const a=rows.filter(fn);check(a.length===1,'Expected exactly one test record');return a[0];};
 const run=(key,action,input)=>{
  const id='lifecycle-v1-'+key;
  const r=saveSandboxAction(id,action,input);
  const state=loadSandboxState();
  const row=journalRows_(journalSheet_()).find(x=>x[0]===id);
  check(row&&row[2]===action&&row[3]===JSON.stringify(input),'Journal readback failed: '+key);
  return {state,duplicate:r.duplicate};
 };
 const report=[];
 for(const item of [
 {key:'micro',category:'microloan',principal:1000000,total:1120000,first:90000,interest:10000},
 {key:'asset',category:'asset',principal:12500000,total:14000000,first:1000000,interest:125000}
 ]){
 const k=item.key, name='TEST V1 '+k;
 let s=run(k+'-customer','customer',{name:name+' borrower'}).state;
 const c=find(s.customers,x=>x.name===name+' borrower');
 s=run(k+'-product','product',{name,category:item.category,rate:12,periods:12,frequency:12,method:'flat'}).state;
 const p=find(s.products,x=>x.name===name);
 const input={customerId:c.id,productId:p.id,principal:item.principal};
 if(k==='asset')Object.assign(input,{cost:15000000,deposit:2500000,description:'TEST Motorcycle V1'});
 s=run(k+'-apply','apply',input).state;
 const a=find(s.applications,x=>x.customerId===c.id&&x.productId===p.id);
 run(k+'-approve','approve',{id:a.id});
 s=run(k+'-disburse','disburse',{id:a.id}).state;
 const l=find(s.loans,x=>x.applicationId===a.id);
 check(l.schedule.reduce((v,r)=>v+r.totalCents,0)===item.total,'Wrong total');
 const payment={loanId:l.id,amount:item.first,reference:'TEST-V1-'+k+'-01'};
 s=run(k+'-first','repay',payment).state;
 const receipt=find(s.payments,x=>x.reference===payment.reference);
 check(receipt.interest===item.interest&&receipt.principal===item.first-item.interest,'Incorrect allocation');
 check(run(k+'-first','repay',payment).duplicate===true,'Retry not recognised');
 s=run(k+'-final','repay',{loanId:l.id,amount:item.total-item.first,reference:'TEST-V1-'+k+'-02'}).state;
 const st=sandboxStatement(s,l.id);
 check(st.status==='CLOSED'&&st.contractOutstanding===0&&st.principalOutstanding===0&&st.payments.length===2,'Closure failed');
 check(s.ledger.every(j=>j.lines.reduce((v,r)=>v+r.debit-r.credit,0)===0),'Journal imbalance');
 if(k==='asset')check(s.assets.filter(x=>x.loanId===l.id&&x.cost===15000000&&x.deposit===2500000).length===1,'Asset mismatch');
 report.push({product:k,loanId:l.id,principalKES:item.principal/100,totalKES:item.total/100,firstPaymentKES:item.first/100,finalPaymentKES:(item.total-item.first)/100,balanceKES:0,status:st.status});
 }
 console.log('LIVE LENDING LIFECYCLE PASSED');
 console.log(JSON.stringify(report));
 return report;
}
