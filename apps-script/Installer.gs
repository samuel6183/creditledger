
 // Fresh-project installer. TEST only. Never run against an existing installation.
 function installationName_(name){name=String(name||'').trim();if(!/^[A-Za-z0-9][A-Za-z0-9 .&_-]{2,79}$/.test(name))throw Error('Set COMPANY_NAME to a valid 3–80 character business name');return name;}
 function installationGuard_(props){const keys=Object.keys(props);if(keys.some(k=>k!=='COMPANY_NAME'))throw Error('Installer requires a fresh Apps Script project with only COMPANY_NAME configured. Existing properties are protected.');return installationName_(props.COMPANY_NAME);}
 function installCreditLedger(){
 requireOwner_();const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
 const p=PropertiesService.getScriptProperties(),name=installationGuard_(p.getProperties()),owner=normalizeEmail_(Session.getActiveUser().getEmail());if(!owner)throw Error('Owner identity unavailable');
 if(ScriptApp.getProjectTriggers().length)throw Error('Fresh project must have no existing triggers');
 const stamp=new Date().toISOString(),installationId=Utilities.getUuid();
 const db=SpreadsheetApp.create(name+' — CreditLedger TEST database'),docs=DriveApp.createFolder(name+' — CreditLedger TEST documents'),backups=DriveApp.createFolder(name+' — CreditLedger TEST backups');
 assertPrivateDatabase_(db.getId());assertPrivateDocumentFolder_(docs);assertPrivateDocumentFolder_(backups);
 const headers={...TABLES,CommandJournal:['request_id','utc_timestamp','action','input_json','actor_email'],Documents:DOCUMENT_HEADERS};
 for(const [key,columns] of Object.entries(headers)){const t=db.getSheetByName(key)||db.insertSheet(key);t.getRange(1,1,1,columns.length).setValues([columns]);t.setFrozenRows(1);}
 const blank=db.getSheetByName('Sheet1');if(blank&&blank.getLastRow()===0&&db.getSheets().length>1)db.deleteSheet(blank);
 SpreadsheetApp.flush();
 const settings={COMPANY_NAME:name,INSTALLATION_ID:installationId,INSTALLATION_CREATED:stamp,ENVIRONMENT:'TEST',DATABASE_ID:db.getId(),TEST_DATABASE_ID:db.getId(),DOCUMENTS_FOLDER_ID:docs.getId(),TEST_DOCUMENTS_FOLDER_ID:docs.getId(),BACKUP_FOLDER_ID:backups.getId(),BACKUP_ENVIRONMENT:'TEST',SECURITY_OWNER_EMAIL:owner,ACCESS_USERS:'{}',EMPLOYEE_ACCESS_ENABLED:'false',TEMP_TEST_LOGIN:'false'};
 environmentConfig_({getProperty:k=>settings[k]||null});
 p.setProperties(settings);
 const result={company:name,installationId,environment:'TEST',database:db.getId(),documents:docs.getId(),backups:backups.getId(),employeeAccess:false,dailyBackupInstalled:false};
 console.log('NEW INSTALLATION: '+JSON.stringify(result));return result;
 }finally{lock.releaseLock();}
 }
 function inspectCreditLedgerInstallation(){requireOwner_();const actor=actor_();if(!actor.owner)throw Error('Owner only');const p=PropertiesService.getScriptProperties(),env=storageEnvironment_();assertPrivateDatabase_(env.db);assertPrivateDocumentFolder_(DriveApp.getFolderById(env.folder));backupVault_();const lock=LockService.getScriptLock();lock.waitLock(30000);try{const db=SpreadsheetApp.openById(env.db),rows=journalRows_(db.getSheetByName('CommandJournal')),documents=backupRegister_(db.getSheetByName('Documents')),summary=backupIntegrity_(replayJournal_(rows));const result={company:p.getProperty('COMPANY_NAME')||'CreditLedger',installationId:p.getProperty('INSTALLATION_ID'),environment:env.mode,journalRows:rows.length,documents:documents.length,summary,employeeAccess:p.getProperty('EMPLOYEE_ACCESS_ENABLED')==='true',dailyBackupInstalled:ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='runDailyBackup_')};console.log('INSTALLATION STATUS: '+JSON.stringify(result));return result;}finally{lock.releaseLock();}}
 function testInstallationControls(){requireOwner_();let n=0;const check=x=>{if(!x)throw Error('Installation test '+(n+1));n++},deny=f=>{let b=false;try{f()}catch(e){b=true}check(b)};check(installationGuard_({COMPANY_NAME:'Example Finance'})==='Example Finance');deny(()=>installationGuard_({}));deny(()=>installationGuard_({COMPANY_NAME:'=bad'}));deny(()=>installationGuard_({COMPANY_NAME:'Example Finance',DATABASE_ID:'existing'}));deny(()=>installationGuard_({COMPANY_NAME:'Example Finance',SECURITY_OWNER_EMAIL:'existing'}));deny(()=>installationGuard_({COMPANY_NAME:'Example Finance',INSTALLATION_ID:'existing'}));deny(()=>installationGuard_({COMPANY_NAME:'Example Finance',OAUTH_CLIENT_SECRET:'existing'}));check(installationName_('  Example Finance  ')==='Example Finance');console.log('INSTALLATION CONTROL TESTS PASSED: '+n);return n;}
