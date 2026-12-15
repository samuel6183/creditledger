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
