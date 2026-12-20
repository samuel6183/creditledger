# CreditLedger | Lending operations and journal controls

An Apps Script and Sheets-based lending lifecycle project: customer registration, product setup, assessment, maker-checker approvals, disbursement, payments and reversals, collections and journal-derived reports. The public repository contains code, not company customer records. Deployment and live data approval are installation-specific.

[Installation guide](docs/INSTALLATION.md) · [Setup](docs/SETUP.md)

## Learning notebook and production pathway

[Start here: context, theory, method selection and executed examples](notebooks/Project_Context_and_Methods.ipynb) · [Production readiness and release guide](docs/PRODUCTION_READINESS.md) · [Automated notebook checks](https://github.com/samuel6183/creditledger/actions/workflows/learning-notebook.yml)

Open the notebook in GitHub or run it in Jupyter from the repository root. For code-only verification: `python -m pip install -r requirements-learning.txt` then `python scripts/check_learning_notebook.py`. Existing research, application code and deployment settings are preserved. The new notebook tests do not certify live production.
