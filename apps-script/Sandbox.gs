// Pure sandbox lifecycle; no external payments or production records.
function newSandbox(){return {customers:[],products:[],applications:[],loans:[],assets:[],payments:[],fees:[],ledger:[],audit:[]};}
function sandboxAction(state,action,input,internalReplay){
 const s=internalReplay===true?state:JSON.parse(JSON.stringify(state));
 const get=(rows,id)=>{const x=rows.find(r=>r.id===id);if(!x)throw Error('Record not found: '+id);return x;};
 const id=(rows,p)=>p+(rows.length+1);
 const money=n=>{if(!Number.isSafeInteger(n)||n<=0||n>100000000000)throw Error('Invalid amount');return n;};
 const name=n=>{if(typeof n!=='string'||!n.trim()||n.length>100||/^[=+@-]/.test(n.trim()))throw Error('Invalid label');return n.trim();};
 const post=(ref,lines)=>{if(lines.reduce((a,x)=>a+x.debit-x.credit,0)!==0)throw Error('Unbalanced journal');s.ledger.push({ref,lines});};
 let result;
 switch(action){
 case 'capital':
 case 'expense':{result=financeEntry_(s,input,action);s.financeEntries=(s.financeEntries||[]).concat([result]);const amount=result.amount;post(result.id,action==='capital'?[{account:'Cash',debit:amount,credit:0},{account:'Owner capital',debit:0,credit:amount}]:[{account:'Operating expense: '+result.category,debit:amount,credit:0},{account:'Cash',debit:0,credit:amount}]);break;}
 case 'customer': result={id:id(s.customers,'C'),name:name(input.name),...(input.profileVersion===1?customerProfile_(s,input):{}),...feeSnapshot_(input,'registration')};s.customers.push(result);break;
 case 'customerStatus':{result=customerStatus_(s,input);break;}
 case 'customerProfile':{const c=get(s.customers,input.id);if(c.customerStatus==='DELETED')throw Error('Restore customer before editing');Object.assign(c,customerProfile_(s,input));result=c;break;}
 case 'product':
 if(!['microloan','asset'].includes(input.category))throw Error('Invalid category');
 quoteLoan(100000,input.rate,input.periods,input.frequency,input.method);
 result={id:id(s.products,'P'),name:name(input.name),category:input.category,rate:input.rate,periods:input.periods,frequency:input.frequency,method:input.method};s.products.push(result);break;
 case 'apply':{
 requireActiveCustomer_(s,input.customerId);const p=get(s.products,input.productId);const principal=money(input.principal);
 let asset=null;if(p.category==='asset'){const cost=money(input.cost);const deposit=input.deposit;if(!Number.isSafeInteger(deposit)||deposit<0||cost-deposit!==principal)throw Error('Asset cost less deposit must equal financing');asset={description:name(input.description),cost,deposit};}
 result={id:id(s.applications,'A'),customerId:input.customerId,productId:p.id,principal,asset,status:'PENDING',...(input.routingPolicy===1?{routingPolicy:1}:{}),...(input.partyPolicy===1?{partyPolicy:1}:{}),...feeSnapshot_(input,'processing')};s.applications.push(result);break;}
 case 'applicationParties':{const a=get(s.applications,input.applicationId);a.parties=applicationParties_(s,input);result={id:a.id};break;}
 case 'assessment':{const a=get(s.applications,input.applicationId);if(a.status!=='PENDING'||a.customerId!==input.customerId||a.productId!==input.productId||a.principal!==input.requested)throw Error('Assessment application mismatch');a.assessmentHistory=(a.assessmentHistory||[]).concat([input]);a.assessment=input;result={id:a.id};break;}
 case 'creditReview':{const a=get(s.applications,input.applicationId);if(a.status!=='PENDING'||!a.assessment||a.assessment.hash!==input.assessmentHash||a.assessment.created!==input.assessmentCreated)throw Error('Review assessment mismatch');a.creditReviews=(a.creditReviews||[]).concat([input]);result={id:a.id};break;}
 case 'collateral':{const a=get(s.applications,input.applicationId);if(!a.asset)throw Error('Asset application required');a.collateralHistory=(a.collateralHistory||[]).concat([input]);result={id:a.id};break;}
 case 'voidTestApplication':{result=voidTestApplication_(s,input);break;}
 case 'rejectApplication':{const a=get(s.applications,input.applicationId);a.rejection=rejectionRecord_(s,input);a.status='REJECTED';result={id:a.id};break;}
 case 'returnCorrection':{const a=get(s.applications,input.applicationId);a.correction=returnCorrection_(s,input);a.correctionHistory=(a.correctionHistory||[]).concat([a.correction]);delete a.assignment;result={id:a.id};break;}
 case 'assignApproval':{const a=get(s.applications,input.applicationId);a.assignment=approvalAssignment_(s,input);a.assignmentHistory=(a.assignmentHistory||[]).concat([a.assignment]);delete a.correction;result={id:a.id};break;}
 case 'approve':{const a=get(s.applications,input.id);if(a.status!=='PENDING')throw Error('Not pending');if(a.assignment?.reviewOnly)throw Error('Review-only assignment cannot approve');a.status='APPROVED';result=a;break;}
 case 'disburse':{const a=get(s.applications,input.id);if(a.status!=='APPROVED')throw Error('Not approved');const p=get(s.products,a.productId);
 const schedule=quoteLoan(a.principal,p.rate,p.periods,p.frequency,p.method).map(r=>({...r,paidPrincipal:0,paidInterest:0}));
 result={id:id(s.loans,'L'),customerId:a.customerId,applicationId:a.id,principal:a.principal,schedule,status:'ACTIVE'};s.loans.push(result);if(a.asset)s.assets.push({id:id(s.assets,'B'),loanId:result.id,...a.asset});a.status='DISBURSED';
 const deduction=input.deductProcessing===1?processingDeduction_(s,a):0;
 if(input.deductProcessing===1){result.processingFee=deduction;result.netDisbursement=a.principal-deduction;}
 const lines=[{account:'Loan principal receivable',debit:a.principal,credit:0},{account:'Cash',debit:0,credit:a.principal-deduction}];
 if(deduction){const ref='AUTO-PROCESSING:'+a.id;const f={id:'F'+(s.fees.length+1),kind:'processing',targetId:a.id,customerId:a.customerId,amount:deduction,reference:ref,method:'deducted',loanId:result.id};s.fees.push(f);lines.push({account:'Processing fee income (sandbox cash basis)',debit:0,credit:deduction});}
 post(result.id,lines);break;}
 case 'followUp':{result=followUpRecord_(s,input);s.followUps=(s.followUps||[]).concat([result]);break;}
 case 'cancelRequest':return {state:s,result:{id:'cancelled'}};
 case 'fee':{if(input.kind==='registration')requireActiveCustomer_(s,input.targetId);result=feeReceipt_(s,input);s.fees=(s.fees||[]).concat([result]);post(result.id,[{account:'Cash',debit:result.amount,credit:0},{account:result.kind==='registration'?'Registration fee income (sandbox cash basis)':'Processing fee income (sandbox cash basis)',debit:0,credit:result.amount}]);break;}
 case 'requestRestructure':{result=restructureRequest_(s,input);get(s.loans,input.loanId).restructurePending=result;break;}
 case 'decideRestructure':{result=restructureDecision_(s,input);break;}
 case 'requestWriteOff':{result=writeOffRequest_(s,input);get(s.loans,input.loanId).writeOffPending=result;break;}
 case 'decideWriteOff':{result=writeOffDecision_(s,input);break;}
 case 'recoverWriteOff':{result=recoverWrittenOff_(s,input);break;}
 case 'postPenalty':{result=penaltyAction_(s,input,'charge');break;}
 case 'payPenalty':{result=penaltyAction_(s,input,'payment');break;}
 case 'waivePenalty':{result=penaltyAction_(s,input,'waiver');break;}
 case 'earlySettlement':{result=earlySettlement_(s,input);break;}
 case 'reverseRepayment':{result=reverseRepayment_(s,input);break;}
 case 'repay':{const l=get(s.loans,input.loanId);const amount=money(input.amount);const ref=name(input.reference);if((s.financeEntries||[]).some(p=>p.reference.toUpperCase()===ref.toUpperCase())||s.payments.some(p=>p.reference===ref)||(s.fees||[]).some(f=>f.reference===ref))throw Error('Duplicate payment reference');if(l.status!=='ACTIVE')throw Error('Loan not active');
 const due=l.schedule.reduce((v,r)=>v+r.totalCents-r.paidPrincipal-r.paidInterest,0);if(amount>due)throw Error('Overpayment not supported');
 let left=amount,principal=0,interest=0;for(const r of l.schedule){let v=Math.min(left,r.interestCents-r.paidInterest);r.paidInterest+=v;interest+=v;left-=v;v=Math.min(left,r.principalCents-r.paidPrincipal);r.paidPrincipal+=v;principal+=v;left-=v;}
 result={id:id(s.payments,'R'),loanId:l.id,reference:ref,amount,principal,interest};s.payments.push(result);if(amount===due)l.status='CLOSED';
 post(result.id,[{account:'Cash',debit:amount,credit:0},{account:'Loan principal receivable',debit:0,credit:principal},{account:'Interest income (sandbox cash basis)',debit:0,credit:interest}]);break;}
 default:throw Error('Unknown action');
 }
 s.audit.push({action,reference:result.id});return {state:s,result};
}
function sandboxStatement(state,loanId){const l=state.loans.find(x=>x.id===loanId);if(!l)throw Error('Loan not found');const payments=state.payments.filter(x=>x.loanId===loanId);return {loanId,status:l.status,principal:l.principal,principalOutstanding:l.writeOff?0:l.principal-payments.filter(x=>!x.reversed).reduce((a,x)=>a+x.principal,0),contractOutstanding:l.writeOff?0:l.schedule.reduce((a,r)=>a+r.totalCents-r.paidPrincipal-r.paidInterest,0),penaltyOutstanding:penaltyBalance_(l),writtenOffPrincipalRemaining:l.writeOff?l.writeOff.principal-l.writeOff.recovered:0,uncollectedWrittenOffInterest:l.writeOff?.uncollectedInterest||0,payments};}
