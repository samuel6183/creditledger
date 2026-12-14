// Approval routing for synthetic applications; identity pilot remains disabled.
function eligibleApprovers_(actor,a,maker,users,owner){
 const pool={...users,[owner]:{active:true,permissions:['loans.approve'],limitCents:100000000000}};
 return Object.entries(pool).filter(([email,u])=>email!==actor.email&&email!==maker&&u.active===true&&Array.isArray(u.permissions)&&u.permissions.includes('loans.approve')&&u.limitCents>=a.principal).map(([email])=>email).sort();
}
function approvalAssignment_(state,input){
 const a=state.applications.find(x=>x.id===input.applicationId);
 if(!a||a.status!=='PENDING'||!a.assessment||!a.assessment.fits)throw Error('Pending application with passing assessment required');
 if(!input.approver||!input.sender||input.approver===input.sender||input.assessmentHash!==a.assessment.hash||input.assessmentCreated!==a.assessment.created)throw Error('Invalid assignment or stale assessment');
 return {approver:input.approver,sender:input.sender,created:input.created,assessmentHash:input.assessmentHash,assessmentCreated:input.assessmentCreated};
}
function approverGate_(actor,a){
 const x=a.assignment;if(!x)throw Error('Assign an independent approver first');
 if(x.approver!==actor.email||x.sender===actor.email)throw Error('Only the assigned independent approver may approve');
 if(!a.assessment||x.assessmentHash!==a.assessment.hash||x.assessmentCreated!==a.assessment.created)throw Error('Assessment changed; submit for approval again');
}
function getApprovalCandidates(applicationId){
 const actor=actor_();requirePermission_(actor,'applications.write');
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{const rows=journalRows_(journalSheet_()),state=replayJournal_(rows),a=state.applications.find(x=>x.id===applicationId);if(!a||a.status!=='PENDING')throw Error('Pending application required');
 const p=PropertiesService.getScriptProperties(),maker=makerMap_(rows)[a.id];if(!maker)throw Error('Verified maker required');
 if(!actor.owner&&actor.email!==maker&&actor.email!==a.assignment?.sender)throw Error('Only appraiser or owner can route application');
 return eligibleApprovers_(actor,a,maker,JSON.parse(p.getProperty('ACCESS_USERS')||'{}'),normalizeEmail_(p.getProperty('SECURITY_OWNER_EMAIL')));
 }finally{lock.releaseLock();}
}
function assignmentInput_(actor,state,rows,input){
 const a=state.applications.find(x=>x.id===input.applicationId);if(!a||a.status!=='PENDING')throw Error('Pending application required');
 const maker=makerMap_(rows)[a.id];if(!maker)throw Error('Verified maker required');
 if(!actor.owner&&actor.email!==maker&&actor.email!==a.assignment?.sender)throw Error('Only appraiser or owner can route application');
 const p=PropertiesService.getScriptProperties(),approver=normalizeEmail_(input.approver);
 if(!eligibleApprovers_(actor,a,maker,JSON.parse(p.getProperty('ACCESS_USERS')||'{}'),normalizeEmail_(p.getProperty('SECURITY_OWNER_EMAIL'))).includes(approver))throw Error('Approver not eligible');
 assessmentGate_(state,a.id,new Date().toISOString());
 requireApplicationParties_(state,a.id);
 return {applicationId:a.id,approver,sender:actor.email,created:new Date().toISOString(),assessmentHash:a.assessment.hash,assessmentCreated:a.assessment.created};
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
