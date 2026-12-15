// Approval routing for synthetic applications; identity pilot remains disabled.
function eligibleApprovers_(actor,a,maker,users,owner){
 const pool={...users,[owner]:{active:true,permissions:['loans.approve'],limitCents:100000000000}};
 return Object.entries(pool).filter(([email,u])=>email!==actor.email&&email!==maker&&u.active===true&&Array.isArray(u.permissions)&&u.permissions.includes('loans.approve')&&u.limitCents>=a.principal).map(([email])=>email).sort();
}
function approvalAssignment_(state,input){
 const a=state.applications.find(x=>x.id===input.applicationId);
 if(!a||a.status!=='PENDING'||!a.assessment)throw Error('Pending application with saved assessment required');
 if(!assessmentReady_(a.assessment)&&input.reviewOnly!==true)throw Error('Above-capacity application requires review-only routing');
 if(a.correction&&a.correction.appraiser!==input.sender)throw Error('Only the original appraiser may resubmit a returned application');
 if(!input.approver||!input.sender||input.approver===input.sender||input.assessmentHash!==a.assessment.hash||input.assessmentCreated!==a.assessment.created)throw Error('Invalid assignment or stale assessment');
 return {approver:input.approver,sender:input.sender,created:input.created,assessmentHash:input.assessmentHash,assessmentCreated:input.assessmentCreated,...(input.reviewOnly===true?{reviewOnly:true}:{})};
}
function approverGate_(actor,a){
 if(a.correction)throw Error('Returned for correction; resubmission required');
 const x=a.assignment;if(!x)throw Error('Assign an independent approver first');
 if(x.approver!==actor.email||x.sender===actor.email)throw Error('Only the assigned independent approver may approve');
 if(!a.assessment||x.assessmentHash!==a.assessment.hash||x.assessmentCreated!==a.assessment.created)throw Error('Assessment changed; submit for approval again');
}
function getApprovalCandidates(applicationId){
 const actor=actor_();requirePermission_(actor,'applications.write');
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{const rows=journalRows_(journalSheet_()),state=replayJournal_(rows),a=state.applications.find(x=>x.id===applicationId);if(!a||a.status!=='PENDING')throw Error('Pending application required');
 const p=PropertiesService.getScriptProperties(),maker=makerMap_(rows)[a.id];if(!maker)throw Error('Verified maker required');
 if(!actor.owner&&actor.email!==maker&&actor.email!==a.assignment?.sender&&actor.email!==a.correction?.appraiser)throw Error('Only appraiser or owner can route application');
 return eligibleApprovers_(actor,a,maker,JSON.parse(p.getProperty('ACCESS_USERS')||'{}'),normalizeEmail_(p.getProperty('SECURITY_OWNER_EMAIL')));
 }finally{lock.releaseLock();}
}
function assignmentInput_(actor,state,rows,input){
 const a=state.applications.find(x=>x.id===input.applicationId);if(!a||a.status!=='PENDING')throw Error('Pending application required');
 const maker=makerMap_(rows)[a.id];if(!maker)throw Error('Verified maker required');
 if(!actor.owner&&actor.email!==maker&&actor.email!==a.assignment?.sender&&actor.email!==a.correction?.appraiser)throw Error('Only appraiser or owner can route application');
 if(a.correction&&a.correction.appraiser!==actor.email)throw Error('Only the original appraiser may resubmit');
 const p=PropertiesService.getScriptProperties(),approver=normalizeEmail_(input.approver);
 if(!eligibleApprovers_(actor,a,maker,JSON.parse(p.getProperty('ACCESS_USERS')||'{}'),normalizeEmail_(p.getProperty('SECURITY_OWNER_EMAIL'))).includes(approver))throw Error('Approver not eligible');
 if(!a.assessment)throw Error('Save an external evidence review first');
 const reviewOnly=!assessmentReady_(a.assessment);
 if(!reviewOnly){assessmentGate_(state,a.id,new Date().toISOString());requireApplicationParties_(state,a.id);}
 return {applicationId:a.id,approver,sender:actor.email,created:new Date().toISOString(),assessmentHash:a.assessment.hash,assessmentCreated:a.assessment.created,...(reviewOnly?{reviewOnly:true}:{})};
}
function approvalQueue_(state,email){return state.applications.filter(a=>a.status==='PENDING'&&a.assignment?.approver===email);}
function testApprovalRouting(){
 requireOwner_();let n=0;const check=v=>{if(!v)throw Error('Routing check '+(n+1));n++},deny=f=>{let bad=false;try{f()}catch(e){bad=true}check(bad)};
 const a={id:'A1',status:'PENDING',principal:100000,assessment:{fits:true,hash:'H',created:'D'}},s={applications:[a]},actor={email:'maker@example.invalid'},other='approver@example.invalid',owner='owner@example.invalid';
 const users={[other]:{active:true,permissions:['loans.approve'],limitCents:100000},'small@example.invalid':{active:true,permissions:['loans.approve'],limitCents:99999},'inactive@example.invalid':{active:false,permissions:['loans.approve'],limitCents:100000}};
 const eligible=eligibleApprovers_(actor,a,actor.email,users,owner);check(eligible.includes(other));check(eligible.includes(owner));check(eligible.length===2);
 deny(()=>approverGate_({email:other},a));deny(()=>approvalAssignment_(s,{applicationId:a.id,approver:actor.email,sender:actor.email,assessmentHash:'H',assessmentCreated:'D'}));
 a.assignment=approvalAssignment_(s,{applicationId:a.id,approver:other,sender:actor.email,assessmentHash:'H',assessmentCreated:'D'});check(approvalQueue_(s,other).length===1);check(approvalQueue_(s,actor.email).length===0);
 deny(()=>approverGate_({email:owner},a));approverGate_({email:other},a);check(true);
 a.assessment.created='NEW';deny(()=>approverGate_({email:other},a));a.status='APPROVED';check(approvalQueue_(s,other).length===0);
 console.log('APPROVAL ROUTING TESTS PASSED: '+n);return n;
}

function returnCorrection_(state,input){
 const a=state.applications.find(x=>x.id===input.applicationId);
 if(!a||a.status!=='PENDING'||!a.assignment||a.correction)throw Error('Assigned pending application required');
 if(input.actor!==a.assignment.approver||input.actor===a.assignment.sender||input.assignmentCreated!==a.assignment.created)throw Error('Only the currently assigned independent approver may return this application');
 const reason=typeof input.reason==='string'?input.reason.trim():'';
 if(reason.length<5||reason.length>1000)throw Error('Correction reason must be 5–1000 characters');
 return {appraiser:a.assignment.sender,approver:input.actor,reason,created:input.created,assignmentCreated:a.assignment.created};
}
function correctionInput_(actor,state,input){
 const a=state.applications.find(x=>x.id===input.applicationId);
 if(!a||!a.assignment||a.assignment.created!==input.assignmentCreated)throw Error('Assignment changed; refresh the queue');
 const v={applicationId:a.id,assignmentCreated:input.assignmentCreated,reason:String(input.reason||'').trim(),actor:actor.email,created:new Date().toISOString()};
 returnCorrection_(state,v);return v;
}
function testApprovalCorrections(){
 requireOwner_();let n=0;const check=v=>{if(!v)throw Error('Correction check '+(n+1));n++},deny=f=>{let bad=false;try{f()}catch(e){bad=true}check(bad)};
 const sender='appraiser@example.invalid',approver='approver@example.invalid',a={id:'A1',status:'PENDING',assessment:{fits:true,hash:'H',created:'D'},assignment:{sender,approver,created:'T',assessmentHash:'H',assessmentCreated:'D'}};
 let s={...newSandbox(),applications:[a]};
 const v={applicationId:a.id,assignmentCreated:'T',actor:approver,reason:'Verify stated income',created:'R'};
 deny(()=>returnCorrection_(s,{...v,actor:sender}));deny(()=>returnCorrection_(s,{...v,reason:''}));deny(()=>returnCorrection_(s,{...v,assignmentCreated:'STALE'}));
 s=sandboxAction(s,'returnCorrection',v).state;let b=s.applications[0];check(b.status==='PENDING'&&!b.assignment&&b.correction.appraiser===sender);check(b.correctionHistory.length===1);check(approvalQueue_(s,approver).length===0);deny(()=>approverGate_({email:approver},b));deny(()=>returnCorrection_(s,v));
 const assignment={applicationId:a.id,sender,approver,created:'T2',assessmentHash:'H',assessmentCreated:'D'};
 deny(()=>approvalAssignment_(s,{...assignment,sender:'other@example.invalid'}));
 s=sandboxAction(s,'assignApproval',assignment).state;b=s.applications[0];check(!b.correction&&b.correctionHistory.length===1);check(approvalQueue_(s,approver).length===1);approverGate_({email:approver},b);check(true);
 check(s.ledger.length===0);console.log('APPROVAL CORRECTION TESTS PASSED: '+n);return n;
}

function rejectionRecord_(state,input){
 const a=state.applications.find(x=>x.id===input.applicationId);
 if(!a||a.status!=='PENDING'||!a.assignment||a.correction)throw Error('Assigned pending application required');
 if(input.actor!==a.assignment.approver||input.actor===a.assignment.sender||input.assignmentCreated!==a.assignment.created)throw Error('Only the assigned independent approver can reject');
 approverGate_({email:input.actor},a);
 const reason=typeof input.reason==='string'?input.reason.trim():'';
 if(reason.length<5||reason.length>1000)throw Error('Rejection reason must be 5–1000 characters');
 return {reason,approver:input.actor,appraiser:a.assignment.sender,created:input.created,assignmentCreated:input.assignmentCreated};
}
function rejectionInput_(actor,state,rows,input){
 const maker=makerMap_(rows)[input.applicationId],a=state.applications.find(x=>x.id===input.applicationId);
 if(!maker||maker===actor.email||!a||a.principal>actor.limitCents)throw Error('Independent decision within approval limit required');
 const v={applicationId:input.applicationId,assignmentCreated:input.assignmentCreated,reason:String(input.reason||'').trim(),actor:actor.email,created:new Date().toISOString()};
 rejectionRecord_(state,v);return v;
}
function testLoanRejection(){
 requireOwner_();let n=0;const check=v=>{if(!v)throw Error('Rejection check '+(n+1));n++},deny=f=>{let bad=false;try{f()}catch(e){bad=true}check(bad)};
 const a={id:'A1',status:'PENDING',principal:100000,assessment:{fits:true,hash:'H',created:'D'},assignment:{sender:'appraiser@example.invalid',approver:'approver@example.invalid',created:'T',assessmentHash:'H',assessmentCreated:'D'}},s={...newSandbox(),applications:[a]},v={applicationId:a.id,actor:a.assignment.approver,assignmentCreated:'T',reason:'Insufficient verified evidence',created:'R'};
 deny(()=>rejectionRecord_(s,{...v,actor:a.assignment.sender}));deny(()=>rejectionRecord_(s,{...v,reason:''}));deny(()=>rejectionRecord_(s,{...v,assignmentCreated:'OLD'}));
 const next=sandboxAction(s,'rejectApplication',v).state,b=next.applications[0];check(b.status==='REJECTED');check(b.rejection.reason===v.reason&&b.rejection.appraiser===a.assignment.sender);check(approvalQueue_(next,v.actor).length===0);check(next.ledger.length===0&&next.loans.length===0);check(next.audit[0].action==='rejectApplication');
 deny(()=>sandboxAction(next,'approve',{id:a.id}));deny(()=>sandboxAction(next,'disburse',{id:a.id}));deny(()=>sandboxAction(next,'rejectApplication',v));deny(()=>approvalAssignment_(next,{}));check(s.applications[0].status==='PENDING');
 console.log('LOAN REJECTION TESTS PASSED: '+n);return n;
}

function testReviewOnlyRouting(){
 requireOwner_();let n=0;const check=v=>{if(!v)throw Error('Review-only check '+(n+1));n++},deny=f=>{let b=false;try{f()}catch(e){b=true}check(b)};
 const sender='maker@example.invalid',approver='reviewer@example.invalid',a={id:'A1',status:'PENDING',principal:100000,assessment:{fits:false,hash:'H',created:'D'}},s={...newSandbox(),applications:[a]};
 const x={applicationId:a.id,sender,approver,created:'T',assessmentHash:'H',assessmentCreated:'D',reviewOnly:true};
 deny(()=>approvalAssignment_(s,{...x,reviewOnly:false}));deny(()=>approvalAssignment_(s,{...x,approver:sender}));deny(()=>approvalAssignment_(s,{...x,assessmentHash:'wrong'}));
 a.assignment=approvalAssignment_(s,x);check(a.assignment.reviewOnly===true);check(approvalQueue_(s,approver).length===1);
 deny(()=>assessmentGate_(s,a.id,'2026-12-15T00:00:00Z'));deny(()=>sandboxAction(s,'approve',{id:a.id}));deny(()=>sandboxAction(s,'disburse',{id:a.id}));
 const v={applicationId:a.id,actor:approver,assignmentCreated:'T',reason:'Above repayment capacity',created:'R'};
 deny(()=>rejectionRecord_(s,{...v,actor:sender}));check(returnCorrection_(s,v).reason===v.reason);
 const next=sandboxAction(s,'rejectApplication',v).state;check(next.applications[0].status==='REJECTED');check(next.ledger.length===0&&next.loans.length===0);check(s.applications[0].status==='PENDING');
 console.log('REVIEW ONLY ROUTING TESTS PASSED: '+n);return n;
}
