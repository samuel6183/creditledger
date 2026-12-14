// Synthetic incoming-receipt reconciliation; no ledger mutations.
function reconcileReceipts_(state,input){
 if(!input||!['Bank','M-Pesa'].includes(input.channel)||typeof input.tsv!=='string'||input.tsv.length>500000)throw Error('Select a channel and paste a normalized statement');
 const lines=input.tsv.trim().split(/\r?\n/);if(lines.shift()!=='reference\tamount')throw Error('Expected header: reference TAB amount');
 if(!lines.length||lines.length>5000)throw Error('1–5000 statement rows required');
 const key=v=>String(v).trim().toUpperCase(),book=new Map(),external=new Map();
 for(const p of [...state.payments,...(state.fees||[]).filter(f=>f.kind==='registration')]){
 if(!p.reference||p.reversed)continue;const k=key(p.reference);if(!book.has(k))book.set(k,[]);book.get(k).push(p);}
 for(const line of lines){const v=line.split('\t');if(v.length!==2||! /^[A-Za-z0-9][A-Za-z0-9 _-]{0,99}$/.test(v[0].trim())||! /^\d{1,10}(\.\d{1,2})?$/.test(v[1].trim()))throw Error('Invalid statement row');const amount=Math.round(Number(v[1])*100);if(!Number.isSafeInteger(amount)||amount<=0||amount>100000000000)throw Error('Invalid receipt amount');const k=key(v[0]);if(!external.has(k))external.set(k,[]);external.get(k).push({reference:v[0].trim(),amount});}
 const results=[];for(const [k,entries] of external){const matches=book.get(k)||[];const e=entries[0],p=matches[0],status=entries.length>1?'Duplicate statement reference':matches.length>1?'Ambiguous internal reference':!p?'Not recorded internally':p.amount!==e.amount?'Amount mismatch':'Candidate match';results.push({reference:e.reference,externalAmount:entries.reduce((a,x)=>a+x.amount,0),internalAmount:matches.reduce((a,x)=>a+x.amount,0),receiptId:p?.id||'',loanId:p?.loanId||'',status});}
 const absent=[];for(const [k,entries] of book)if(!external.has(k))for(const p of entries)absent.push({receiptId:p.id,reference:p.reference,amount:p.amount,loanId:p.loanId||''});
 return {channel:input.channel,results,absent,matched:results.filter(r=>r.status==='Candidate match').length,exceptions:results.filter(r=>r.status!=='Candidate match').length,externalTotal:results.reduce((v,r)=>v+r.externalAmount,0),candidateTotal:results.filter(r=>r.status==='Candidate match').reduce((v,r)=>v+r.externalAmount,0)};
}
function previewReceiptReconciliation(input){
 const actor=actor_();if(!actor.owner)throw Error('Owner only');
 const lock=LockService.getScriptLock();lock.waitLock(30000);try{return reconcileReceipts_(replayJournal_(journalRows_(journalSheet_())),input)}finally{lock.releaseLock();}
}
function testReceiptReconciliation(){
 let n=0;const check=v=>{if(!v)throw Error('Reconciliation check '+(n+1));n++},deny=f=>{let b=false;try{f()}catch(e){b=true}check(b)};
 const s={payments:[{id:'R1',reference:'ABC',amount:10000,loanId:'L1'},{id:'R2',reference:'DEF',amount:20000},{id:'R3',reference:'OLD',amount:30000,reversed:true},{id:'R4',reference:'ABSENT',amount:1000}],fees:[{id:'F1',kind:'registration',reference:'REG',amount:50000},{id:'F2',kind:'processing',reference:'AUTO',amount:4000}]};
 const run=tsv=>reconcileReceipts_(s,{channel:'M-Pesa',tsv:'reference\tamount\n'+tsv});
 const r=run('abc\t100\nDEF\t199\nUNKNOWN\t10\nOLD\t300\nREG\t500\nAUTO\t40');check(r.matched===2);check(r.exceptions===4);check(r.candidateTotal===60000);check(r.results[1].status==='Amount mismatch');check(r.results[3].status==='Not recorded internally');check(r.results[5].status==='Not recorded internally');check(r.absent.length===1&&r.absent[0].reference==='ABSENT');check(run('ABC\t100\nabc\t100').results[0].status==='Duplicate statement reference');deny(()=>run('ABC\t-1'));deny(()=>run('ABC\t1.001'));deny(()=>run('ABC\t0'));check(s.payments[0].amount===10000);return n;
}
