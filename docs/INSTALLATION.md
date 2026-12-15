# CreditLedger independent installation (TEST only)

Each installation must use a new standalone Apps Script project owned by the intended company's Google account. Do not copy a populated spreadsheet, script properties, OAuth secrets, employee credentials, or backup identifiers.

1. Sign in as the intended company owner. Create a new standalone Apps Script project at https://script.google.com/.
2. Copy every source file from the repository's apps-script directory into the new project, retaining filenames and file types. Include Installer.gs. Do not copy existing project settings or credentials.
3. In Project Settings, set timezone Africa/Nairobi. Add exactly one Script Property: COMPANY_NAME, with the business name.
4. Run testInstallationControls. Run installCreditLedger once and authorize the requested Google services. This creates separate private storage, initializes empty tables, and sets TEST mode with employee access disabled.
5. Run inspectCreditLedgerInstallation. Verify zero customers, loans, journal rows and registered documents. If setup fails before properties are saved, inspect the newly created Drive resources before retrying; the installer does not delete incomplete resources automatically.
6. Run runManualBackup, verifyLatestBackup, restoreLatestBackupToDrill, installDailyBackup and inspectBackupStatus. Each account installs its own trigger.
7. Deploy a new web app, initially owner only, executing as the owner. Test fictional data only. Any employee pilot must follow the existing TEST-only authentication setup and independent permission tests.
8. Repeat from step 1 for a second company. Never share database or document folder identifiers between installations.

The installer intentionally refuses any existing script properties other than COMPANY_NAME, and any existing project triggers. It does not configure production authentication, migrate records, create a LIVE deployment, or automatically install a scheduled trigger. Company name is currently used for storage labels and installation inspection; UI branding, configurable fees and production authentication are separate future changes.

The same Google account can own multiple separate projects but a dedicated company-controlled account is recommended for separation. The backup vault remains inside that account; off-site recovery, retention, data protection obligations and Google service quotas must be addressed before real data is used.
