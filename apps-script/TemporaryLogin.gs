// Temporary TEST-only login using randomly generated high-entropy passwords.
// No user-selected weak passwords, no plaintext credential storage.
function temporaryTestGate_(){
 const p=PropertiesService.getScriptProperties();
 if(storageEnvironment_().mode!=='TEST'||p.getProperty('TEMP_TEST_LOGIN')!=='true'||p.getProperty('EMPLOYEE_ACCESS_ENABLED')!=='true')throw Error('Temporary test login unavailable');
 return p;
}
function enableTemporaryEmployeeTesting(){
 requireOwner_();if(storageEnvironment_().mode!=='TEST')throw Error('TEST only');
 const lock=LockService.getScriptLock();lock.waitLock(30000);try{const p=PropertiesService.getScriptProperties();for(const k of p.getKeys())if(k.startsWith('EMPLOYEE_SESSION:'))p.deleteProperty(k);p.setProperties({TEMP_TEST_LOGIN:'true',EMPLOYEE_ACCESS_ENABLED:'true'});console.log('TEMPORARY EMPLOYEE TESTING ENABLED');}finally{lock.releaseLock();}
}
function generateTemporaryEmployeePassword(email){
 requireOwner_();const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{const p=temporaryTestGate_(),key=normalizeEmail_(email),users=JSON.parse(p.getProperty('ACCESS_USERS')||'{}');
 if(!users[key]||users[key].active!==true||key===normalizeEmail_(p.getProperty('SECURITY_OWNER_EMAIL')))throw Error('Select active registered employee');
 const password=oauthRandom_(),salt=oauthRandom_(),version=oauthRandom_();
 p.setProperty('TEMP_CREDENTIAL:'+key,JSON.stringify({salt,hash:oauthDigest_(salt+':'+password),version}));
 p.deleteProperty('EMPLOYEE_SESSION:'+key);p.deleteProperty('TEMP_FAILURE:'+key);p.deleteProperty('EMPLOYEE_INVITE:'+key);
 return {email:key,password};
 }finally{lock.releaseLock();}
}
function temporaryPasswordValid_(record,password,digest){
 return !!record&&typeof password==='string'&&/^[a-f0-9]{64}$/.test(password)&&digest(record.salt+':'+password)===record.hash;
}
function temporaryEmployeeLogin(email,password,kind){
 const key=normalizeEmail_(email);if(key.length>254||typeof password!=='string'||password.length>128)throw Error('Invalid login');
 const lock=LockService.getScriptLock();lock.waitLock(10000);
 try{const p=temporaryTestGate_(),owner=normalizeEmail_(p.getProperty('SECURITY_OWNER_EMAIL')),users=JSON.parse(p.getProperty('ACCESS_USERS')||'{}'),u=users[key];
 if(!owner||normalizeEmail_(Session.getEffectiveUser().getEmail())!==owner||!u||u.active!==true||key===owner)throw Error('Invalid login');
 const now=Date.now(),fk='TEMP_FAILURE:'+key,previous=JSON.parse(p.getProperty(fk)||'null'),failure=previous&&previous.until>now?previous:{count:0,until:now+15*60000};
 if(failure.count>=5)throw Error('Login temporarily locked');
 const credential=JSON.parse(p.getProperty('TEMP_CREDENTIAL:'+key)||'null');
 if(!credential||(credential.kdf==='pbkdf2-v1'?kind!=='pbkdf2-v1':kind==='pbkdf2-v1')||!temporaryPasswordValid_(credential,password,oauthDigest_)){failure.count++;p.setProperty(fk,JSON.stringify(failure));throw Error('Invalid login');}
 p.deleteProperty(fk);
 const token=oauthRandom_(),record={email:key,auth:'temporary',sub:credential.version,issued:now,expires:now+EMPLOYEE_SESSION_MS,hash:oauthDigest_(token)};
 p.setProperty('EMPLOYEE_SESSION:'+key,JSON.stringify(record));return {email:key,token,expires:record.expires};
 }finally{lock.releaseLock();}
}
function testTemporaryPassword(){
 let n=0;const check=x=>{if(!x)throw Error('Temporary login check '+(n+1));n++},pw='a'.repeat(64),digest=x=>'fixture:'+x,r={salt:'salt',hash:digest('salt:'+pw)};
 check(temporaryPasswordValid_(r,pw,digest));check(!temporaryPasswordValid_(r,'b'.repeat(64),digest));check(!temporaryPasswordValid_(r,'short',digest));check(!temporaryPasswordValid_(null,pw,digest));check(!temporaryPasswordValid_(r,null,digest));check(!temporaryPasswordValid_({...r,salt:'changed'},pw,digest));return n;
}

 // Owner-only onboarding dashboard. Never expose credential hashes, tokens or OAuth subjects.
 function employeeOnboardingSummary_(p,now){
 const users=JSON.parse(p.getProperty('ACCESS_USERS')||'{}');
 return Object.entries(users).map(([email,u])=>{const session=JSON.parse(p.getProperty('EMPLOYEE_SESSION:'+email)||'null'),credential=JSON.parse(p.getProperty('TEMP_CREDENTIAL:'+email)||'null');
 const enabled=p.getProperty('EMPLOYEE_ACCESS_ENABLED')==='true',temporary=p.getProperty('TEMP_TEST_LOGIN')==='true';
 const valid=!!(enabled&&u.active===true&&session&&session.email===email&&Number.isFinite(session.issued)&&session.issued<=now&&Number.isFinite(session.expires)&&session.expires>now&&session.expires-session.issued===EMPLOYEE_SESSION_MS&&(session.auth==='temporary'?temporary&&credential&&credential.version===session.sub:u.oauthSubject&&u.oauthSubject===session.sub));
 return {email,name:u.name||'',role:u.role,active:u.active===true,limitCents:u.limitCents,permissions:u.permissions,credentialConfigured:!!credential,oauthLinked:!!u.oauthSubject,sessionExpires:valid?session.expires:null};});
 }
 function getEmployeeOnboarding(){requireOwner_();if(storageEnvironment_().mode!=='TEST')throw Error('TEST only');const lock=LockService.getScriptLock();lock.waitLock(30000);try{const a=actor_();if(!a.owner)throw Error('Owner only');const p=PropertiesService.getScriptProperties();return {enabled:p.getProperty('EMPLOYEE_ACCESS_ENABLED')==='true',temporary:p.getProperty('TEMP_TEST_LOGIN')==='true',users:employeeOnboardingSummary_(p,Date.now()),sessionHours:EMPLOYEE_SESSION_MS/3600000};}finally{lock.releaseLock();}}
 function revokeEmployeeLogin(email,removeCredential){requireOwner_();if(storageEnvironment_().mode!=='TEST')throw Error('TEST only');const lock=LockService.getScriptLock();lock.waitLock(30000);try{const a=actor_();if(!a.owner)throw Error('Owner only');const p=PropertiesService.getScriptProperties(),key=normalizeEmail_(email),users=JSON.parse(p.getProperty('ACCESS_USERS')||'{}');if(!Object.prototype.hasOwnProperty.call(users,key)||typeof removeCredential!=='boolean')throw Error('Invalid employee selection');p.deleteProperty('EMPLOYEE_SESSION:'+key);if(removeCredential){p.deleteProperty('TEMP_CREDENTIAL:'+key);p.deleteProperty('TEMP_FAILURE:'+key);p.deleteProperty('EMPLOYEE_INVITE:'+key);}console.log(JSON.stringify({event:'EMPLOYEE_LOGIN_REVOKED',actor:a.email,employee:key,credentialRemoved:removeCredential,utc:new Date().toISOString()}));return true;}finally{lock.releaseLock();}}
 function testEmployeeOnboarding(){requireOwner_();let n=0;const check=x=>{if(!x)throw Error('Onboarding check '+(n+1));n++},email='staff@example.invalid',now=10000,base={ACCESS_USERS:JSON.stringify({[email]:{role:'Loan officer',active:true,limitCents:0,permissions:['customers.read'],oauthSubject:'secret-sub'}}),EMPLOYEE_ACCESS_ENABLED:'true',TEMP_TEST_LOGIN:'true',['TEMP_CREDENTIAL:'+email]:JSON.stringify({hash:'secret-hash',version:'v'}),['EMPLOYEE_SESSION:'+email]:JSON.stringify({email,auth:'temporary',sub:'v',issued:now-1,expires:now-1+EMPLOYEE_SESSION_MS,hash:'secret-token'})},run=x=>employeeOnboardingSummary_({getProperty:k=>x[k]||null},now)[0];const a=run(base);check(a.active&&a.credentialConfigured&&a.oauthLinked);check(a.sessionExpires===now-1+EMPLOYEE_SESSION_MS);check(!JSON.stringify(a).includes('secret'));check(run({...base,EMPLOYEE_ACCESS_ENABLED:'false'}).sessionExpires===null);check(run({...base,TEMP_TEST_LOGIN:'false'}).sessionExpires===null);check(run({...base,['TEMP_CREDENTIAL:'+email]:JSON.stringify({version:'different'})}).sessionExpires===null);check(run({...base,['EMPLOYEE_SESSION:'+email]:JSON.stringify({email,issued:0,expires:now,auth:'temporary',sub:'v'})}).sessionExpires===null);check(run({...base,ACCESS_USERS:JSON.stringify({[email]:{active:false,permissions:[]}})}).sessionExpires===null);console.log('EMPLOYEE ONBOARDING TESTS PASSED: '+n);return n;}

// Invitation-based password enrollment/reset for fictional TEST accounts only.
// Browser derives a 256-bit password-equivalent using PBKDF2-SHA256 (600,000 rounds).
// Server stores only a second salted digest. This prototype is not a production identity provider.
const EMPLOYEE_INVITE_MS=30*60000;
function employeeInviteValid_(r,code,now,digest){return !!r&&Number.isFinite(r.expires)&&r.expires>now&&Number.isInteger(r.attempts)&&r.attempts<5&&typeof code==='string'&&/^[a-f0-9]{64}$/.test(code)&&digest(r.salt+':'+code)===r.hash;}
function issueEmployeeInvitation(email){
 requireOwner_();const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{const p=temporaryTestGate_(),a=actor_(),key=normalizeEmail_(email),users=JSON.parse(p.getProperty('ACCESS_USERS')||'{}');
 if(!a.owner||!Object.prototype.hasOwnProperty.call(users,key)||users[key].active!==true||key===a.email)throw Error('Select an active registered employee');
 const code=oauthRandom_(),salt=oauthRandom_(),kdfSalt=oauthRandom_(),expires=Date.now()+EMPLOYEE_INVITE_MS;
 p.setProperty('EMPLOYEE_INVITE:'+key,JSON.stringify({salt,hash:oauthDigest_(salt+':'+code),kdfSalt,expires,attempts:0}));
 p.deleteProperty('TEMP_CREDENTIAL:'+key);p.deleteProperty('EMPLOYEE_SESSION:'+key);p.deleteProperty('TEMP_FAILURE:'+key);
 console.log(JSON.stringify({event:'EMPLOYEE_INVITE_ISSUED',employee:key,actor:a.email,utc:new Date().toISOString()}));return {email:key,code,expires};
 }finally{lock.releaseLock();}
}
function employeePasswordParams(email,mode){
 const p=temporaryTestGate_(),key=normalizeEmail_(email);
 if(key.length>254||!['activate','login'].includes(mode))throw Error('Invalid request');
 const users=JSON.parse(p.getProperty('ACCESS_USERS')||'{}'),u=Object.prototype.hasOwnProperty.call(users,key)?users[key]:null;
 const r=u&&u.active===true?JSON.parse(p.getProperty((mode==='activate'?'EMPLOYEE_INVITE:':'TEMP_CREDENTIAL:')+key)||'null'):null;
 // Always return a derivation salt; no credential hash or invitation secret is returned.
 return {salt:r&&r.kdfSalt?r.kdfSalt:oauthDigest_('unavailable:'+ScriptApp.getScriptId()+':'+key),iterations:600000};
}
function activateEmployeePassword(input){
 const lock=LockService.getScriptLock();lock.waitLock(10000);
 try{const p=temporaryTestGate_(),owner=normalizeEmail_(p.getProperty('SECURITY_OWNER_EMAIL')),key=normalizeEmail_(input&&input.email),users=JSON.parse(p.getProperty('ACCESS_USERS')||'{}'),u=Object.prototype.hasOwnProperty.call(users,key)?users[key]:null;
 if(!u||!u.active||key===owner||normalizeEmail_(Session.getEffectiveUser().getEmail())!==owner)throw Error('Invalid or expired invitation');
 const ik='EMPLOYEE_INVITE:'+key,r=JSON.parse(p.getProperty(ik)||'null'),now=Date.now();
 if(!employeeInviteValid_(r,input.code,now,oauthDigest_)){if(r&&r.expires>now&&r.attempts<5){r.attempts++;p.setProperty(ik,JSON.stringify(r));}throw Error('Invalid or expired invitation');}
 const name=String(input.name||'').trim();
 if(name.length<2||name.length>100||/[\x00-\x1f]/.test(name)||typeof input.verifier!=='string'||!/^[a-f0-9]{64}$/.test(input.verifier)||input.kdfSalt!==r.kdfSalt)throw Error('Invalid account details');
 const salt=oauthRandom_(),version=oauthRandom_();u.name=name;const json=JSON.stringify(users);if(json.length>8000)throw Error('Employee registry capacity exceeded');
 // Consume first: partial failure requires a fresh invitation, never reuses the old code.
 p.deleteProperty(ik);p.setProperty('ACCESS_USERS',json);p.setProperty('TEMP_CREDENTIAL:'+key,JSON.stringify({salt,hash:oauthDigest_(salt+':'+input.verifier),version,kdf:'pbkdf2-v1',kdfSalt:r.kdfSalt}));p.deleteProperty('EMPLOYEE_SESSION:'+key);p.deleteProperty('TEMP_FAILURE:'+key);
 console.log(JSON.stringify({event:'EMPLOYEE_PASSWORD_ACTIVATED',employee:key,utc:new Date().toISOString()}));return true;
 }finally{lock.releaseLock();}
}
function testEmployeeInvitationControls(){requireOwner_();let n=0;const check=x=>{if(!x)throw Error('Invitation check '+(n+1));n++},code='a'.repeat(64),d=x=>'fixture:'+x,r={salt:'s',hash:d('s:'+code),expires:2000,attempts:0};check(employeeInviteValid_(r,code,1000,d));check(!employeeInviteValid_(r,code,2000,d));check(!employeeInviteValid_({...r,attempts:5},code,1000,d));check(!employeeInviteValid_(r,'b'.repeat(64),1000,d));check(!employeeInviteValid_(null,code,1000,d));check(!employeeInviteValid_(r,'short',1000,d));check(EMPLOYEE_INVITE_MS===1800000);console.log('EMPLOYEE INVITATION TESTS PASSED: '+n);return n;}
