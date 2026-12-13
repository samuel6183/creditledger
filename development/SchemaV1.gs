/**
 * Credit Ledger: additive schema migration for the development spreadsheet.
 * Run clInstallV1 only from a bound Apps Script on a TEST COPY.
 * Existing sheets and headers are never overwritten; missing columns are appended.
 * No customer data is copied or published.
 */
const CL_SCHEMA_V1 = {
  CL_Customers: ['customerId','firstName','middleName','surname','nationalId','dateOfBirth','phone','kraPin','county','residence','landmark','physicalAddress','createdAt','createdBy'],
  CL_Referees: ['refereeId','customerId','fullName','phone','relationship','residence','landmark','verifiedAt','verifiedBy'],
  CL_Employment: ['customerId','employer','workLocation','employeeNumber','netSalaryKes','payDate'],
  CL_Businesses: ['customerId','businessName','businessLocation','landmark','businessPermitNumber','businessType'],
  CL_FamilyAddresses: ['customerId','contactName','relationship','phone','address','landmark'],
  CL_Guarantors: ['guarantorId','customerId','fullName','nationalId','kraPin','phone','address','relationship'],
  CL_Assets: ['assetId','loanId','assetType','plateNumber','make','model','yearOfManufacture','engineNumber','chassisNumber','colour'],
  CL_Trackers: ['trackerId','assetId','trackerNumber','imei','simNumber','network','installationStatus'],
  CL_Documents: ['documentId','ownerType','ownerId','loanId','documentType','privateFileId','uploadedAt','uploadedBy','verificationStatus'],
  CL_Products: ['productCode','productName','minimumMinor','maximumMinor','enabled','policyVersion'],
  CL_Loans: ['loanId','customerId','productCode','requestedMinor','approvedMinor','status','initiatorId','approverId','assessmentId','createdAt','approvedAt','disbursedAt','closedAt','version'],
  CL_Assessments: ['assessmentId','loanId','verifiedMonthlyIncomeMinor','nonDebtExpensesMinor','existingDebtMinor','proposedInstalmentMinor','currentDti','projectedDti','remainingIncomeMinor','policyVersion','reviewedBy','reviewedAt'],
  CL_Obligations: ['obligationId','assessmentId','provider','category','monthlyPaymentMinor','source','verificationStatus','externalReference'],
  CL_Approvals: ['decisionId','loanId','loanVersion','actorId','decision','reason','createdAt'],
  CL_RepaymentSchedule: ['instalmentId','loanId','dueDate','principalMinor','interestMinor','feesMinor','paidPrincipalMinor','paidInterestMinor','paidFeesMinor'],
  CL_Payments: ['paymentId','loanId','direction','provider','providerReference','idempotencyKey','amountMinor','status','confirmedAt'],
  CL_Allocations: ['allocationId','paymentId','instalmentId','principalMinor','interestMinor','feesMinor'],
  CL_ParSnapshots: ['snapshotDate','scopeType','scopeId','outstandingPrincipalMinor','par1Minor','par7Minor','par14Minor','par30Minor','par60Minor','par90Minor','par180Minor','par365Minor'],
  CL_Audit: ['eventId','actorId','entityType','entityId','eventType','createdAt','reason']
};
function clInstallV1() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Use a bound development spreadsheet.');
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('CL_TEST_SPREADSHEET_ID') !== ss.getId()) throw new Error('Set CL_TEST_SPREADSHEET_ID to the test copy ID first.');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    Object.keys(CL_SCHEMA_V1).forEach(name => {
      const sheet = ss.getSheetByName(name) || ss.insertSheet(name);
      const desired = CL_SCHEMA_V1[name];
      const width = sheet.getLastColumn();
      const current = width ? sheet.getRange(1,1,1,width).getDisplayValues()[0] : [];
      if (current.some(x => !x) || new Set(current).size !== current.length) throw new Error('Invalid existing headers: '+name);
      const missing = desired.filter(x => !current.includes(x));
      if (missing.length) {
        const required = width + missing.length;
        if (required > sheet.getMaxColumns()) sheet.insertColumnsAfter(sheet.getMaxColumns(), required-sheet.getMaxColumns());
        sheet.getRange(1,width+1,1,missing.length).setValues([missing]);
      }
      sheet.setFrozenRows(1);
    });
    SpreadsheetApp.flush();
    return {tables:Object.keys(CL_SCHEMA_V1).length, status:'schema_ready'};
  } finally { lock.releaseLock(); }
}
