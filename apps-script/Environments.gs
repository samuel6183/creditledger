// Use separate Apps Script projects for test and live. No destructive deletion.
// Existing DATABASE_ID and DOCUMENTS_FOLDER_ID are never replaced automatically.
function environmentConfig_(p){
 const mode=p.getProperty('ENVIRONMENT'),db=p.getProperty('DATABASE_ID'),folder=p.getProperty('DOCUMENTS_FOLDER_ID');
 if(!['TEST','LIVE'].includes(mode)||!db||!folder)throw Error('Configure ENVIRONMENT, DATABASE_ID and DOCUMENTS_FOLDER_ID');
 const testDb=p.getProperty('TEST_DATABASE_ID'),testFolder=p.getProperty('TEST_DOCUMENTS_FOLDER_ID'),liveDb=p.getProperty('LIVE_DATABASE_ID'),liveFolder=p.getProperty('LIVE_DOCUMENTS_FOLDER_ID');
 if(testDb&&liveDb&&testDb===liveDb||testFolder&&liveFolder&&testFolder===liveFolder)throw Error('Test and live storage must be distinct');
 if(mode==='TEST'&&(db!==testDb||folder!==testFolder||db===liveDb||folder===liveFolder))throw Error('Test storage identity mismatch');
 if(mode==='LIVE'&&(db!==liveDb||folder!==liveFolder||db===testDb||folder===testFolder))throw Error('Live storage identity mismatch');
 return {mode,db,folder};
}
function storageEnvironment_(){return environmentConfig_(PropertiesService.getScriptProperties());}
function inspectEnvironment(){requireOwner_();const c=storageEnvironment_();const db=SpreadsheetApp.openById(c.db),folder=DriveApp.getFolderById(c.folder);console.log('ENVIRONMENT: '+c.mode+' | DATABASE: '+db.getName()+' | DOCUMENTS: '+folder.getName());return {mode:c.mode,database:db.getName(),documents:folder.getName()};}
function provisionCleanTestStorage(){
 requireOwner_();const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{const p=PropertiesService.getScriptProperties();if(p.getProperty('ENVIRONMENT')!=='TEST')throw Error('Only explicitly configured TEST projects may provision test storage');
 if(p.getProperty('EMPLOYEE_ACCESS_ENABLED')==='true')throw Error('Disable employee access first');
 // New resources only. Existing resources remain unchanged and available for audit.
 const stamp=new Date().toISOString(),db=SpreadsheetApp.create('CreditLedger TEST '+stamp),folder=DriveApp.createFolder('CreditLedger TEST documents '+stamp);
 const old={database:p.getProperty('DATABASE_ID'),documents:p.getProperty('DOCUMENTS_FOLDER_ID')};
 p.setProperties({DATABASE_ID:db.getId(),DOCUMENTS_FOLDER_ID:folder.getId(),TEST_DATABASE_ID:db.getId(),TEST_DOCUMENTS_FOLDER_ID:folder.getId()});
 console.log('Clean TEST storage created. Previous resources retained: '+JSON.stringify(old));return {mode:'TEST',database:db.getId(),documents:folder.getId(),previous:old};
 }finally{lock.releaseLock();}
}
function testEnvironmentIsolation(){
 let n=0;const check=x=>{if(!x)throw Error('Environment check '+(n+1));n++},deny=f=>{let b=false;try{f()}catch(e){b=true}check(b)};
 const base={ENVIRONMENT:'TEST',DATABASE_ID:'T',DOCUMENTS_FOLDER_ID:'TF',TEST_DATABASE_ID:'T',TEST_DOCUMENTS_FOLDER_ID:'TF',LIVE_DATABASE_ID:'L',LIVE_DOCUMENTS_FOLDER_ID:'LF'},cfg=x=>environmentConfig_({getProperty:k=>x[k]||null});
 check(cfg(base).mode==='TEST');check(cfg({...base,ENVIRONMENT:'LIVE',DATABASE_ID:'L',DOCUMENTS_FOLDER_ID:'LF'}).mode==='LIVE');deny(()=>cfg({...base,ENVIRONMENT:''}));deny(()=>cfg({...base,DATABASE_ID:'L'}));deny(()=>cfg({...base,DOCUMENTS_FOLDER_ID:'LF'}));deny(()=>cfg({...base,LIVE_DATABASE_ID:'T'}));deny(()=>cfg({...base,LIVE_DOCUMENTS_FOLDER_ID:'TF'}));deny(()=>cfg({...base,ENVIRONMENT:'LIVE'}));deny(()=>cfg({...base,TEST_DATABASE_ID:''}));deny(()=>cfg({...base,TEST_DOCUMENTS_FOLDER_ID:''}));console.log('ENVIRONMENT ISOLATION CHECKS PASSED: '+n);return n;
}
