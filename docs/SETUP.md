# Development setup
1. Create a blank Google Sheet inside the development database folder.
2. Open Extensions > Apps Script. Paste Code.gs and add an HTML file named Index containing Index.html.
3. In Project Settings > Script Properties set DATABASE_ID to the spreadsheet ID. Keep this out of GitHub.
4. Run setupDevelopment and authorize access. Run testQuote and inspect results.
5. Deploy as a web app for yourself only. Do not enable anonymous access.

Prototype only. Money is stored as integer cents (KES 1 = 100 cents). Rate is nominal annual, periods use fixed 12/52/365 conventions. No fees, calendar schedule, posting, approval, repayment or security controls implemented yet. Do not use for real lending. Migration: copy the sheet, update DATABASE_ID, reauthorize and verify schema. GitHub is public; never commit private data or IDs.
