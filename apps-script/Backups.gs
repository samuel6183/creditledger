// Owner-only backup vault. Trigger runs as its installing owner.
// Backups are immutable by convention, not tamper-proof or off-site.
function backupOwner_(){
 const owner=PropertiesService.getScriptProperties().getProperty('SECURITY_OWNER_EMAIL');
 if(!owner||normalizeEmail_(Session.getEffectiveUser().getEmail())!==normalizeEmail_(owner))throw Error('Backup execution owner mismatch');
}
function backupDigest_(bytes){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,bytes).map(x=>('0'+(x&255).toString(16)).slice(-2)).join('');}
function backupRowsHash_(rows){return backupDigest_(Utilities.newBlob(JSON.stringify(rows)).getBytes());}
function backupVault_(){
 const env=storageEnvironment_(),p=PropertiesService.getScriptProperties(),id=p.getProperty('BACKUP_FOLDER_ID');
 if(!id||id===env.folder||id===p.getProperty('TEST_DOCUMENTS_FOLDER_ID')||id===p.getProperty('LIVE_DOCUMENTS_FOLDER_ID')||p.getProperty('BACKUP_ENVIRONMENT')!==env.mode)throw Error('Configure separate backup vault');
 const f=DriveApp.getFolderById(id);assertPrivateDocumentFolder_(f);return f;
}
function setupBackupVault(){
 requireOwner_();const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{const p=PropertiesService.getScriptProperties(),env=storageEnvironment_();if(p.getProperty('BACKUP_FOLDER_ID')){backupVault_();return 'Existing vault verified';}
 const f=DriveApp.createFolder('CreditLedger '+env.mode+' PRIVATE backups');assertPrivateDocumentFolder_(f);p.setProperties({BACKUP_FOLDER_ID:f.getId(),BACKUP_ENVIRONMENT:env.mode});return 'Backup vault created';}finally{lock.releaseLock();}
}
function backupIntegrity_(state){
 const r=financialReport_(state);if(r.debit!==r.credit||r.unbalanced||r.principalDifference||r.equityDifference||r.feeDifference||r.unknownAccounts.length)throw Error('Journal accounting integrity failure');
 return {customers:state.customers.length,loans:state.loans.length,payments:state.payments.length,debit:r.debit,credit:r.credit,principal:r.principal,cash:r.cash};
}
function backupChild_(item,parentId){const parents=item.getParents();while(parents.hasNext())if(parents.next().getId()===parentId)return true;return false;}
function backupRegister_(t){if(!t)throw Error('Initialize Documents first');if(JSON.stringify(t.getRange(1,1,1,10).getValues()[0])!==JSON.stringify(DOCUMENT_HEADERS))throw Error('Document register schema mismatch');return documentRows_(t);}
function backupMappingValid_(docs,mapping){if(!Array.isArray(mapping)||docs.length!==mapping.length)throw Error('Document mapping count mismatch');const ids=new Set(),copies=new Set(),originals=new Set();for(let j=0;j<docs.length;j++){const d=docs[j],x=mapping[j];if(!x||x.documentId!==d[0]||x.originalId!==d[7]||x.sha256!==d[9]||x.bytes!==Number(d[6])||!x.copyId||ids.has(x.documentId)||copies.has(x.copyId)||originals.has(x.originalId))throw Error('Document mapping mismatch');ids.add(x.documentId);copies.add(x.copyId);originals.add(x.originalId);}return true;}
function backupAgeStatus_(last,now){const time=Date.parse(last||'');return !Number.isFinite(time)||time>now?'MISSING':now-time>36*60*60*1000?'STALE':'CURRENT';}
function backupSnapshot_(){
 const env=storageEnvironment_(),vault=backupVault_(),source=SpreadsheetApp.openById(env.db),root=DriveApp.getFolderById(env.folder);assertPrivateDocumentFolder_(root);
 const rows=journalRows_(journalSheet_()),summary=backupIntegrity_(replayJournal_(rows)),docs=source.getSheetByName('Documents');if(!docs)throw Error('Initialize Documents first');
 const entries=backupRegister_(docs),stamp=new Date().toISOString(),dest=vault.createFolder('INCOMPLETE '+env.mode+' '+stamp+' '+Utilities.getUuid());
 assertPrivateDocumentFolder_(dest);SpreadsheetApp.flush();const copy=DriveApp.getFileById(env.db).makeCopy('Database',dest),db=SpreadsheetApp.openById(copy.getId()),files=dest.createFolder('Documents');assertPrivateDatabase_(copy.getId());assertPrivateDocumentFolder_(files);
 const mapping=[],seen=new Set(),folders=new Map();
 for(const r of entries){
 if(seen.has(r[0])||seen.has(r[7]))throw Error('Duplicate document ID or file ID');seen.add(r[0]);seen.add(r[7]);
 const original=DriveApp.getFileById(r[7]);assertPrivateDatabase_(r[7]);const parents=original.getParents();let valid=false;
 while(parents.hasNext()){const parent=parents.next(),ancestors=parent.getParents();while(ancestors.hasNext())if(ancestors.next().getId()===root.getId()&&parent.getName()===String(r[1]))valid=true;}
 if(!valid)throw Error('Document outside expected customer vault: '+r[0]);
 const blob=original.getBlob(),hash=backupDigest_(blob.getBytes());if(hash!==r[9]||blob.getBytes().length!==Number(r[6]))throw Error('Source document integrity failure: '+r[0]);
 if(!folders.has(r[1]))folders.set(r[1],files.createFolder(String(r[1])));
 const f=original.makeCopy(original.getName(),folders.get(r[1]));assertPrivateDatabase_(f.getId());if(backupDigest_(f.getBlob().getBytes())!==hash)throw Error('Copied document hash mismatch');
 mapping.push({documentId:r[0],originalId:r[7],copyId:f.getId(),sha256:hash,bytes:Number(r[6])});
 }
 const copiedRows=journalRows_(db.getSheetByName('CommandJournal')),hash=backupRowsHash_(rows);if(backupRowsHash_(copiedRows)!==hash)throw Error('Copied journal hash mismatch');if(backupRowsHash_(backupRegister_(db.getSheetByName('Documents')))!==backupRowsHash_(entries))throw Error('Copied document register mismatch');backupMappingValid_(entries,mapping);
 const manifest={version:1,environment:env.mode,created:stamp,sourceDatabase:env.db,sourceDocuments:env.folder,databaseCopy:copy.getId(),documentFolder:files.getId(),journalHash:hash,journalRows:rows.length,documentsHash:backupRowsHash_(entries),documents:mapping,summary};
 dest.createFile('manifest.json',JSON.stringify(manifest),MimeType.PLAIN_TEXT);dest.setName('COMPLETE '+env.mode+' '+stamp);try{verifyBackup_(dest.getId());}catch(e){dest.setName('FAILED VERIFICATION '+env.mode+' '+stamp);throw e;}
 PropertiesService.getScriptProperties().setProperties({LAST_BACKUP_ID:dest.getId(),LAST_BACKUP_SUCCESS:stamp});return {id:dest.getId(),created:stamp,rows:rows.length,documents:mapping.length};
}
function runDailyBackup_(){
 backupOwner_();const lock=LockService.getScriptLock();lock.waitLock(30000);const p=PropertiesService.getScriptProperties();
 try{const result=backupSnapshot_();p.deleteProperty('LAST_BACKUP_ERROR');console.log(JSON.stringify(result));return result;}catch(e){p.setProperty('LAST_BACKUP_ERROR',new Date().toISOString()+' '+String(e.message).slice(0,500));try{MailApp.sendEmail(p.getProperty('SECURITY_OWNER_EMAIL'),'CreditLedger backup failed','A scheduled or manual backup failed. Open Apps Script execution logs and inspectBackupStatus. No database restoration was attempted.');}catch(alertError){console.log('Backup failure notification unavailable: '+String(alertError.message).slice(0,200));}throw e;}finally{lock.releaseLock();}
}
function runDailyBackup(){requireOwner_();return runDailyBackup_();}
function runManualBackup(){requireOwner_();return runDailyBackup_();}
function installDailyBackup(){
 requireOwner_();backupVault_();for(const t of ScriptApp.getProjectTriggers())if(['runDailyBackup','runDailyBackup_'].includes(t.getHandlerFunction()))ScriptApp.deleteTrigger(t);
 ScriptApp.newTrigger('runDailyBackup_').timeBased().atHour(23).everyDays(1).inTimezone('Africa/Nairobi').create();console.log('Daily backup installed: approximately 23:00 EAT');
}
function inspectBackupStatus(){requireOwner_();backupVault_();const p=PropertiesService.getScriptProperties(),r={lastSuccess:p.getProperty('LAST_BACKUP_SUCCESS'),lastBackupId:p.getProperty('LAST_BACKUP_ID'),lastError:p.getProperty('LAST_BACKUP_ERROR'),freshness:backupAgeStatus_(p.getProperty('LAST_BACKUP_SUCCESS'),Date.now()),dailyTrigger:ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='runDailyBackup_')};console.log(JSON.stringify(r));return r;}
function verifyBackup_(id){
 const env=storageEnvironment_(),vault=backupVault_(),folder=DriveApp.getFolderById(id);assertPrivateDocumentFolder_(folder);
 const parents=folder.getParents();let inside=false;while(parents.hasNext())if(parents.next().getId()===vault.getId())inside=true;
 if(!inside||!folder.getName().startsWith('COMPLETE '+env.mode+' '))throw Error('Not a completed backup in this environment');
 const ms=folder.getFilesByName('manifest.json');if(!ms.hasNext())throw Error('Manifest missing');const m=JSON.parse(ms.next().getBlob().getDataAsString());if(ms.hasNext()||m.version!==1||m.environment!==env.mode)throw Error('Manifest mismatch');
 const dbFile=DriveApp.getFileById(m.databaseCopy),documentFolder=DriveApp.getFolderById(m.documentFolder);assertPrivateDatabase_(m.databaseCopy);assertPrivateDocumentFolder_(documentFolder);if(!backupChild_(dbFile,folder.getId())||!backupChild_(documentFolder,folder.getId()))throw Error('Backup assets outside snapshot');const db=SpreadsheetApp.openById(m.databaseCopy),rows=journalRows_(db.getSheetByName('CommandJournal')),docs=backupRegister_(db.getSheetByName('Documents'));backupMappingValid_(docs,m.documents);
 if(rows.length!==m.journalRows||backupRowsHash_(rows)!==m.journalHash||backupRowsHash_(docs)!==m.documentsHash||docs.length!==m.documents.length)throw Error('Backup register hash mismatch');
 if(JSON.stringify(backupIntegrity_(replayJournal_(rows)))!==JSON.stringify(m.summary))throw Error('Backup accounting mismatch');
 for(let j=0;j<docs.length;j++){const d=docs[j],x=m.documents[j];if(x.documentId!==d[0]||x.originalId!==d[7]||x.sha256!==d[9])throw Error('Document mapping mismatch');const file=DriveApp.getFileById(x.copyId);assertPrivateDatabase_(x.copyId);const parents=file.getParents();let within=false;while(parents.hasNext()){const parent=parents.next();if(parent.getName()===String(d[1])&&backupChild_(parent,documentFolder.getId()))within=true;}if(!within)throw Error('Backup document outside snapshot');const b=file.getBlob().getBytes();if(b.length!==x.bytes||backupDigest_(b)!==x.sha256)throw Error('Backup file hash mismatch');}
 return m;
}
function verifyLatestBackup(){requireOwner_();const lock=LockService.getScriptLock();lock.waitLock(30000);try{const id=PropertiesService.getScriptProperties().getProperty('LAST_BACKUP_ID');if(!id)throw Error('Run manual backup first');const m=verifyBackup_(id);console.log('VERIFIED: '+m.journalRows+' journal rows, '+m.documents.length+' documents');return m.summary;}finally{lock.releaseLock();}}
function restoreLatestBackupToDrill(){
 requireOwner_();const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{const p=PropertiesService.getScriptProperties(),m=verifyBackup_(p.getProperty('LAST_BACKUP_ID')),stamp=new Date().toISOString(),dest=backupVault_().createFolder('RECOVERY DRILL '+m.environment+' '+stamp),f=DriveApp.getFileById(m.databaseCopy).makeCopy('Recovered database',dest),db=SpreadsheetApp.openById(f.getId()),root=dest.createFolder('Recovered documents'),t=db.getSheetByName('Documents'),rows=backupRegister_(t),folders=new Map();assertPrivateDocumentFolder_(dest);assertPrivateDocumentFolder_(root);assertPrivateDatabase_(f.getId());
 for(let j=0;j<rows.length;j++){const r=rows[j],x=m.documents[j];if(!folders.has(r[1]))folders.set(r[1],root.createFolder(String(r[1])));const src=DriveApp.getFileById(x.copyId),file=src.makeCopy(src.getName(),folders.get(r[1]));if(backupDigest_(file.getBlob().getBytes())!==x.sha256)throw Error('Recovery file hash mismatch');assertPrivateDatabase_(file.getId());rows[j][7]=file.getId();}
 if(rows.length)t.getRange(2,8,rows.length,1).setValues(rows.map(r=>[r[7]]));SpreadsheetApp.flush();const recovered=journalRows_(db.getSheetByName('CommandJournal'));if(backupRowsHash_(recovered)!==m.journalHash)throw Error('Recovery journal mismatch');if(backupRowsHash_(backupRegister_(t))!==backupRowsHash_(rows))throw Error('Recovery document register mismatch');if(JSON.stringify(backupIntegrity_(replayJournal_(recovered)))!==JSON.stringify(m.summary))throw Error('Recovery financial mismatch');p.setProperty('LAST_RECOVERY_DRILL',stamp);
 console.log('RECOVERY DRILL VERIFIED. Active database unchanged.');return {database:db.getId(),documents:root.getId(),summary:m.summary};
 }finally{lock.releaseLock();}
}

function testBackupControls(){requireOwner_();let n=0;const check=x=>{if(!x)throw Error('Backup control check '+(n+1));n++},deny=f=>{let rejected=false;try{f()}catch(e){rejected=true}check(rejected)};const row=['doc1','C1','','Other','fixture.pdf','application/pdf',6,'original','2026-01-01','hash'],map={documentId:'doc1',originalId:'original',copyId:'copy',sha256:'hash',bytes:6};check(backupMappingValid_([row],[map]));deny(()=>backupMappingValid_([row],[]));deny(()=>backupMappingValid_([row],[{...map,bytes:7}]));deny(()=>backupMappingValid_([row],[{...map,sha256:'bad'}]));deny(()=>backupMappingValid_([row,row],[map,map]));const now=Date.parse('2026-01-03T12:00:00Z');check(backupAgeStatus_('2026-01-03T00:00:00Z',now)==='CURRENT');check(backupAgeStatus_('2026-01-01T00:00:00Z',now)==='STALE');check(backupAgeStatus_('',now)==='MISSING');check(backupAgeStatus_('2026-01-04T00:00:00Z',now)==='MISSING');console.log('BACKUP CONTROL TESTS PASSED: '+n);return n;}
