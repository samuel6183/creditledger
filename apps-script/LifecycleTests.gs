function testLifecycle(){
 const check=(v,msg)=>{if(!v)throw Error(msg);};
 let state=newSandbox(), checks=0;
 const act=(action,input)=>{const r=sandboxAction(state,action,input);state=r.state;return r.result;};
 const reject=(action,input)=>{const before=JSON.stringify(state);let failed=false;try{act(action,input);}catch(e){failed=true;}check(failed&&JSON.stringify(state)===before,'Rejected action mutated state');checks++;};
 const c=act('customer',{name:'Fictional Borrower'});
 for(const category of ['microloan','asset']){
 const p=act('product',{name:'Demo '+category,category,rate:12,periods:12,frequency:12,method:'flat'});
 const params={customerId:c.id,productId:p.id,principal:12500000,cost:15000000,deposit:2500000,description:'Demo motorcycle'};
 if(category==='asset')reject('apply',{...params,deposit:1});
 const a=act('apply',params);reject('disburse',{id:a.id});act('approve',{id:a.id});const l=act('disburse',{id:a.id});reject('disburse',{id:a.id});
 const payment={loanId:l.id,amount:1000000,reference:category+'-001'};
 act('repay',payment);const stmt=sandboxStatement(state,l.id);
 check(stmt.principalOutstanding===11625000&&stmt.contractOutstanding===13000000,'Allocation failed');checks++;
 reject('repay',payment);reject('repay',{...payment,amount:14000000,reference:category+'-002'});
 act('repay',{...payment,amount:stmt.contractOutstanding,reference:category+'-003'});
 const closed=sandboxStatement(state,l.id);check(closed.status==='CLOSED'&&closed.principalOutstanding===0&&closed.contractOutstanding===0,'Closure failed');checks++;
 }
 check(state.assets.length===1,'Asset count');checks++;
 check(state.ledger.every(j=>j.lines.reduce((v,r)=>v+r.debit-r.credit,0)===0),'Unbalanced journal');checks++;
 return {checks,loans:state.loans.length,journals:state.ledger.length};
}
