// Owner-only development analysis. Synthetic statements only; no lending decisions.
const MPESA_VERSION='1.2.0';
function mpesaMoney_(v){
 if(typeof v!=='string'||! /^-?\d{1,12}(\.\d{1,2})?$/.test(v))throw Error('Invalid KES amount');
 const n=Math.round(Number(v)*100);if(!Number.isSafeInteger(n))throw Error('Amount out of range');return n;
}
function mpesaDate_(v){
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))throw Error('Use YYYY-MM-DD');
 const d=new Date(v+'T00:00:00Z');if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==v)throw Error('Invalid date');return v;
}
// Strict normalized TSV: no guessing original PDF columns or transaction categories.
function mpesaAnalyze_(input){
 if(!input||typeof input.tsv!=='string'||input.tsv.length>1000000)throw Error('Invalid statement input');
 const start=mpesaDate_(input.start),end=mpesaDate_(input.end);
 if(start>end||(+new Date(end)-+new Date(start))/86400000>366)throw Error('Statement period must be at most 367 days');
 const lines=input.tsv.trim().split(/\r?\n/);
 const header=lines.shift(),base='receipt\tdate\tpaid_in\twithdrawn\tbalance\tcategory',multi=header===base+'\taccount';if(header!==base&&!multi)throw Error('Expected normalized TSV header');
 if(!lines.length||lines.length>10000)throw Error('Invalid transaction count');
 const accounts=new Map();let previous=mpesaMoney_(input.opening),lastDate=start,seen=new Set(),receipts=new Map(),months={},totals={inflow:0,outflow:0,income:0,loanProceeds:0,loanRepayments:0,unclassifiedIn:0,unclassifiedOut:0,transfersIn:0,transfersOut:0,expenses:0};
 const empty=()=>Object.fromEntries(Object.keys(totals).map(k=>[k,0]));
 for(let d=new Date(start.slice(0,7)+'-01T00:00:00Z');d<=new Date(end+'T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+1)){months[d.toISOString().slice(0,7)]=empty();}
 for(const [i,line] of lines.entries()){
 const fields=line.split('\t');if(fields.length!==(multi?7:6))throw Error('Invalid columns at row '+(i+2));
 const [receipt,date,paid,withdrawn,balance,category,account]=fields;mpesaDate_(date);
 if(!/^[A-Za-z0-9_-]{1,40}$/.test(receipt))throw Error('Invalid receipt at row '+(i+2));
 if(date<lastDate||date<start||date>end)throw Error('Date outside period or unsorted');
 lastDate=date;
 const a=mpesaMoney_(paid),b=mpesaMoney_(withdrawn),c=mpesaMoney_(balance);
 const keyRow=JSON.stringify([receipt.toUpperCase(),date,a,b,c]);if(seen.has(keyRow))throw Error('Identical financial entry at row '+(i+2));seen.add(keyRow);const ref=receipt.toUpperCase();receipts.set(ref,(receipts.get(ref)||0)+1);
 if(a<0||b<0||(a>0)===(b>0))throw Error('Invalid amount direction at row '+(i+2));
 if(multi){if(!['A','B','C','D'].includes(account))throw Error('Select verified account at row '+(i+2));let q=accounts.get(account);if(!q){q={account,opening:c-a+b,closing:c-a+b,transactions:0};accounts.set(account,q)}if(q.closing+a-b!==c)throw Error('Account '+account+' balance reconciliation failed at row '+(i+2));q.closing=c;q.transactions++;}else{if(previous+a-b!==c)throw Error('Balance reconciliation failed at row '+(i+2));previous=c;}
 const key=a?({income:'income',loan:'loanProceeds',transfer:'transfersIn',unknown:'unclassifiedIn'}[category]):({expense:'expenses',loan:'loanRepayments',transfer:'transfersOut',unknown:'unclassifiedOut'}[category]);
 if(!key||!Object.prototype.hasOwnProperty.call(totals,key))throw Error('Invalid category or direction at row '+(i+2));
 const m=months[date.slice(0,7)]||(months[date.slice(0,7)]=empty());
 for(const t of [m,totals]){t.inflow+=a;t.outflow+=b;t[key]+=a+b;}
 }
 if(multi){const list=[...accounts.values()];if(list.length<2)throw Error('Multi-account input requires at least two verified accounts');if(list.reduce((n,q)=>n+q.opening,0)!==mpesaMoney_(input.opening))throw Error('Combined opening balance mismatch');previous=list.reduce((n,q)=>n+q.closing,0);if(mpesaMoney_(input.summaryPaid)!==totals.inflow||mpesaMoney_(input.summaryOut)!==totals.outflow)throw Error('Original summary totals mismatch');}
 if(previous!==mpesaMoney_(input.closing))throw Error('Closing balance mismatch');
 const monthly=Object.keys(months).sort().map(month=>({month,...months[month],net:months[month].inflow-months[month].outflow}));
 return {version:MPESA_VERSION,start,end,transactions:seen.size,repeatedReceipts:[...receipts.values()].filter(n=>n>1).length,opening:mpesaMoney_(input.opening),closing:previous,accounts:multi?[...accounts.values()]:[],totals:{...totals,net:totals.inflow-totals.outflow},monthly,classification:'Operator-supplied; unverified',status:'REVIEW_REQUIRED',warnings:[...(multi?['Account allocation and inferred opening/closing balances are operator-supplied; verify against separate account records.']:[]),...([...receipts.values()].some(n=>n>1)?['Repeated receipt references retained; verify related entries against original statement']:[]),'Synthetic development only','Reconciliation checks arithmetic, not authenticity or completeness','Categories require manual verification; transfers and loan proceeds are not income','No automated lending decision or affordability recommendation']};
}
function analyzeMpesaStatement(input){
 const actor=actor_();requirePermission_(actor,'applications.write');
 if(!input||input.synthetic!==true)throw Error('Synthetic statements only');
 if(!loadSandboxState().customers.some(c=>c.id===input.customerId))throw Error('Customer not found');
 return {...mpesaAnalyze_(input),customerId:input.customerId};
}
function testMpesaAnalysis(){
 requireOwner_();
 const x={start:'2026-01-01',end:'2026-02-28',opening:'100',closing:'160',tsv:'receipt\tdate\tpaid_in\twithdrawn\tbalance\tcategory\nA1\t2026-01-01\t100\t0\t200\tincome\nA2\t2026-02-01\t0\t40\t160\texpense'};
 let count=0;const check=v=>{if(!v)throw Error('Assertion failed');count++};
 const r=mpesaAnalyze_(x);check(r.totals.income===10000);check(r.totals.outflow===4000);check(r.monthly.length===2);check(r.totals.net===6000);
 for(const bad of [{...x,closing:'161'},{...x,tsv:x.tsv.replace('160\texpense','161\texpense')},{...x,tsv:x.tsv.replace('income','expense')},{...x,start:'2026-02-30'}]){let rejected=false;try{mpesaAnalyze_(bad)}catch(e){rejected=true}check(rejected);}
 check(mpesaAnalyze_({...x,tsv:x.tsv.replace('income','loan')}).totals.income===0);
 check(mpesaAnalyze_({...x,tsv:x.tsv.replace('income','unknown')}).totals.unclassifiedIn===10000);
 const repeated=mpesaAnalyze_({...x,tsv:x.tsv.replace('A2','A1')});check(repeated.transactions===2);check(repeated.repeatedReceipts===1);check(repeated.totals.net===6000);
 let denied=false;try{mpesaAnalyze_({...x,tsv:x.tsv+'\nA2\t2026-02-01\t0\t40\t160\texpense'})}catch(e){denied=/Identical financial entry/.test(e.message)}check(denied);
 console.log('MPESA ANALYSIS TESTS PASSED: '+count);return count;
}

function testMpesaMultiAccount(){
 requireOwner_();const header='receipt\tdate\tpaid_in\twithdrawn\tbalance\tcategory\taccount',x={start:'2026-01-01',end:'2026-01-31',opening:'100',closing:'100',summaryPaid:'40',summaryOut:'40',tsv:header+'\nT1\t2026-01-01\t0\t40\t60\ttransfer\tA\nT1\t2026-01-01\t40\t0\t40\ttransfer\tB'};
 let n=0;const check=v=>{if(!v)throw Error('Multi-account check '+n);n++},deny=f=>{let b=false;try{f()}catch(e){b=true}check(b)};
 const r=mpesaAnalyze_(x);check(r.accounts.length===2);check(r.totals.income===0);check(r.totals.expenses===0);check(r.closing===10000);check(r.transactions===2);
 deny(()=>mpesaAnalyze_({...x,summaryPaid:'41'}));deny(()=>mpesaAnalyze_({...x,opening:'99'}));deny(()=>mpesaAnalyze_({...x,closing:'99'}));deny(()=>mpesaAnalyze_({...x,tsv:x.tsv.replace('transfer\tB','transfer\tA')}));deny(()=>mpesaAnalyze_({...x,tsv:x.tsv.replace('transfer\tB','transfer\tZ')}));
 console.log('MULTI ACCOUNT TESTS PASSED: '+n);return n;
}
