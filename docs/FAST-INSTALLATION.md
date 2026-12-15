# Fast independent TEST installation (Windows / VS Code)

Use Google's official clasp CLI. This is an alternative to copying source files manually; it is not a migration or production release.

## One-time prerequisites
- Node.js LTS and Git installed.
- In a browser signed into the intended company account, enable Apps Script API at https://script.google.com/home/usersettings.
- In a VS Code PowerShell terminal run `npm install -g @google/clasp`.
- Run `clasp login` and authorize the intended company account. Use `clasp show-authorized-user` to verify identity (check `clasp --help` if your version differs).

## Each new company
1. Clone this repository into a NEW directory: `git clone https://github.com/samuel6183/creditledger.git CreditLedger-CompanyA` and `cd CreditLedger-CompanyA`. Never reuse another company's folder or .clasp.json.
2. Create a fresh standalone Apps Script project in the intended account using https://script.google.com/. Record its Script ID from Project Settings. Do not use an existing project ID.
3. In the local repository root, create .clasp.json with this structure, replacing the placeholder with the fresh project ID:
   ```json
   {"scriptId":"NEW_PROJECT_ID","rootDir":"apps-script","scriptExtensions":[".gs",".js"],"htmlExtensions":[".html"]}
   ```
4. Run `clasp open-script` (or open the project manually) and verify the target account and project ID. Run `clasp status` to verify all .gs and .html files plus appsscript.json are included. Never use --force against an existing project.
5. Run `clasp push`. If the tool reports a conflict or unexpected remote content, stop and inspect it. This replaces remote source code; it must only target the fresh project.
6. In the Apps Script editor set only COMPANY_NAME under Script Properties. Run testInstallationControls, then installCreditLedger once, then inspectCreditLedgerInstallation. Verify zero customers, loans, journal rows and documents.
7. Set optional COMPANY_THEME, REGISTRATION_FEE_KES and PROCESSING_FEE_PERCENT after installation. Run fee and security regression tests. Configure and verify manual backup and daily trigger using the existing installation guide.
8. Deploy as a web app executing as the owner with access initially restricted to the owner. Use fictional data only.

## Important
Do not commit .clasp.json or OAuth credentials. Do not copy script properties, databases, backups, or employees between clients. Use clasp logout before switching Google accounts; verify account identity again after login. The manifest uses automatic scope detection and Africa/Nairobi timezone. No production authentication, automatic deployment, or billing setup is performed. This workflow has not been executed against a real second account yet.
