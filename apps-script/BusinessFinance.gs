// Development ledger: cash equity contributions and paid operating expenses only.
const EXPENSE_CATEGORIES=['Rent','Salaries','Utilities','Transport','Bank charges','Office supplies','Marketing','Professional fees','Other'];
function financeEntry_(state,input,kind){
 if(!['capital','expense'].includes(kind)||!Number.isSafeInteger(input.amount)||input.amount<=0||input.amount>100000000000)throw Error('Invalid financial entry');
 const reference=typeof input.reference==='string'?input.reference.trim():'',notes=typeof input.notes==='string'?input.notes.trim():'';
 if(!/^[A-Za-z0-9][A-Za-z0-9 _-]{0,99}$/.test(reference)||notes.length<5||notes.length>500)throw Error('Reference and description required');
 const key=reference.toUpperCase();
 if([...(state.financeEntries||[]),...state.payments,...(state.fees||[])].some(x=>String(x.reference||'').toUpperCase()===key))throw Error('Duplicate financial reference');
 if(kind==='expense'&&!EXPENSE_CATEGORIES.includes(input.category))throw Error('Invalid expense category');
 if(kind==='expense'&&financialReport_(state).cash<input.amount)throw Error('Insufficient recorded cash; reconcile opening funds first');
 return {id:'T'+((state.financeEntries||[]).length+1),kind,amount:input.amount,reference,notes,category:kind==='capital'?'Owner capital':input.category};
}
function testCapitalExpenses(){
 let s=newSandbox(),n=0;const act=(a,i)=>{const r=sandboxAction(s,a,i);s=r.state;return r.result},check=v=>{if(!v)throw Error('Finance check '+(n+1));n++},deny=f=>{let b=false;try{f()}catch(e){b=true}check(b)};
 const capital={amount:10000000,reference:'CAP1',notes:'Fictional capital contribution'},expense={amount:500000,reference:'EXP1',notes:'Fictional office rent',category:'Rent'};
 deny(()=>act('expense',expense));act('capital',capital);let r=financialReport_(s);check(r.cash===10000000&&r.capital===10000000);check(r.income===0&&r.profit===0);deny(()=>act('capital',capital));deny(()=>act('expense',{...expense,category:'Unknown'}));deny(()=>act('expense',{...expense,amount:10000001}));act('expense',expense);r=financialReport_(s);check(r.cash===9500000&&r.expenses===500000);check(r.profit===-500000);check(r.netAssets===r.capital+r.profit);check(r.debit===r.credit&&r.unbalanced===0&&r.unknownAccounts.length===0);deny(()=>act('expense',{...expense,reference:'cap1'}));check(s.financeEntries.length===2);return n;
}
