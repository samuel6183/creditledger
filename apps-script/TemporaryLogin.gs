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
 p.deleteProperty('EMPLOYEE_SESSION:'+key);p.deleteProperty('TEMP_FAILURE:'+key);
 return {email:key,password};
 }finally{lock.releaseLock();}
}
function temporaryPasswordValid_(record,password,digest){
 return !!record&&typeof password==='string'&&/^[a-f0-9]{64}$/.test(password)&&digest(record.salt+':'+password)===record.hash;
}
function temporaryEmployeeLogin(email,password){
 const key=normalizeEmail_(email);if(key.length>254||typeof password!=='string'||password.length>128)throw Error('Invalid login');
 const lock=LockService.getScriptLock();lock.waitLock(10000);
 try{const p=temporaryTestGate_(),owner=normalizeEmail_(p.getProperty('SECURITY_OWNER_EMAIL')),users=JSON.parse(p.getProperty('ACCESS_USERS')||'{}'),u=users[key];
 if(!owner||normalizeEmail_(Session.getEffectiveUser().getEmail())!==owner||!u||u.active!==true||key===owner)throw Error('Invalid login');
 const now=Date.now(),fk='TEMP_FAILURE:'+key,previous=JSON.parse(p.getProperty(fk)||'null'),failure=previous&&previous.until>now?previous:{count:0,until:now+15*60000};
 if(failure.count>=5)throw Error('Login temporarily locked');
 const credential=JSON.parse(p.getProperty('TEMP_CREDENTIAL:'+key)||'null');
 if(!temporaryPasswordValid_(credential,password,oauthDigest_)){failure.count++;p.setProperty(fk,JSON.stringify(failure));throw Error('Invalid login');}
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
 return {email,role:u.role,active:u.active===true,limitCents:u.limitCents,permissions:u.permissions,credentialConfigured:!!credential,oauthLinked:!!u.oauthSubject,sessionExpires:valid?session.expires:null};});
 }
 function getEmployeeOnboarding(){requireOwner_();if(storageEnvironment_().mode!=='TEST')throw Error('TEST only');const lock=LockService.getScriptLock();lock.waitLock(30000);try{const a=actor_();if(!a.owner)throw Error('Owner only');const p=PropertiesService.getScriptProperties();return {enabled:p.getProperty('EMPLOYEE_ACCESS_ENABLED')==='true',temporary:p.getProperty('TEMP_TEST_LOGIN')==='true',users:employeeOnboardingSummary_(p,Date.now()),sessionHours:EMPLOYEE_SESSION_MS/3600000};}finally{lock.releaseLock();}}
 function revokeEmployeeLogin(email,removeCredential){requireOwner_();if(storageEnvironment_().mode!=='TEST')throw Error('TEST only');const lock=LockService.getScriptLock();lock.waitLock(30000);try{const a=actor_();if(!a.owner)throw Error('Owner only');const p=PropertiesService.getScriptProperties(),key=normalizeEmail_(email),users=JSON.parse(p.getProperty('ACCESS_USERS')||'{}');if(!Object.prototype.hasOwnProperty.call(users,key)||typeof removeCredential!=='boolean')throw Error('Invalid employee selection');p.deleteProperty('EMPLOYEE_SESSION:'+key);if(removeCredential){p.deleteProperty('TEMP_CREDENTIAL:'+key);p.deleteProperty('TEMP_FAILURE:'+key);}console.log(JSON.stringify({event:'EMPLOYEE_LOGIN_REVOKED',actor:a.email,employee:key,credentialRemoved:removeCredential,utc:new Date().toISOString()}));return true;}finally{lock.releaseLock();}}
 function testEmployeeOnboarding(){requireOwner_();let n=0;const check=x=>{if(!x)throw Error('Onboarding check '+(n+1));n++},email='staff@example.invalid',now=10000,base={ACCESS_USERS:JSON.stringify({[email]:{role:'Loan officer',active:true,limitCents:0,permissions:['customers.read'],oauthSubject:'secret-sub'}}),EMPLOYEE_ACCESS_ENABLED:'true',TEMP_TEST_LOGIN:'true',['TEMP_CREDENTIAL:'+email]:JSON.stringify({hash:'secret-hash',version:'v'}),['EMPLOYEE_SESSION:'+email]:JSON.stringify({email,auth:'temporary',sub:'v',issued:now-1,expires:now-1+EMPLOYEE_SESSION_MS,hash:'secret-token'})},run=x=>employeeOnboardingSummary_({getProperty:k=>x[k]||null},now)[0];const a=run(base);check(a.active&&a.credentialConfigured&&a.oauthLinked);check(a.sessionExpires===now-1+EMPLOYEE_SESSION_MS);check(!JSON.stringify(a).includes('secret'));check(run({...base,EMPLOYEE_ACCESS_ENABLED:'false'}).sessionExpires===null);check(run({...base,TEMP_TEST_LOGIN:'false'}).sessionExpires===null);check(run({...base,['TEMP_CREDENTIAL:'+email]:JSON.stringify({version:'different'})}).sessionExpires===null);check(run({...base,['EMPLOYEE_SESSION:'+email]:JSON.stringify({email,issued:0,expires:now,auth:'temporary',sub:'v'})}).sessionExpires===null);check(run({...base,ACCESS_USERS:JSON.stringify({[email]:{active:false,permissions:[]}})}).sessionExpires===null);console.log('EMPLOYEE ONBOARDING TESTS PASSED: '+n);return n;}
