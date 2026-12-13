"""Synthetic statement analysis service. No persistent storage or external AI.
Strict CSV input is the initial supported transaction format. PDF layout extraction
requires validation against representative synthetic statements before activation.
"""
import csv
import io
import re
import os
import hmac
from collections import defaultdict
from datetime import date
from decimal import Decimal, InvalidOperation
from fastapi import FastAPI, Header, HTTPException, UploadFile, File, Form
from .pdf_extract import extract_pdf
from pypdf.errors import PdfReadError

app = FastAPI(title="CreditLedger Statement Intelligence", docs_url=None, redoc_url=None)
MAX_BYTES = 5 * 1024 * 1024
CATEGORIES = {"income", "business_expense", "living_expense", "debt_repayment",
              "loan_receipt", "internal_transfer", "reversal", "unknown"}

def money(value):
    try:
        d = Decimal(value)
        if not d.is_finite() or d < 0 or d > 1000000000 or d != d.quantize(Decimal(".01")):
            raise ValueError("Invalid amount")
        return int(d * 100)
    except (InvalidOperation, TypeError):
        raise ValueError("Invalid amount") from None

def analyze_csv(raw):
    reader = csv.DictReader(io.StringIO(raw.decode("utf-8-sig"), newline=""))
    required = {"reference", "date", "inflow", "outflow", "balance", "category"}
    if not reader.fieldnames or len(reader.fieldnames) != len(required) or set(reader.fieldnames) != required:
        raise ValueError("Expected normalized transaction CSV")
    seen = set()
    months = defaultdict(lambda: defaultdict(int))
    previous = None
    previous_date = None
    flags = set()
    for i, row in enumerate(reader):
        if i >= 50000:
            raise ValueError("Too many transactions")
        if None in row or any(v is None for v in row.values()):
            raise ValueError("Invalid transaction row")
        ref = row["reference"].strip()
        if not ref or ref in seen:
            raise ValueError("Duplicate or missing reference")
        seen.add(ref)
        day = date.fromisoformat(row["date"])
        if previous_date and day < previous_date:
            raise ValueError("Transactions must be chronological")
        previous_date = day
        inc, out, balance = map(money, (row["inflow"], row["outflow"], row["balance"]))
        if bool(inc) == bool(out):
            raise ValueError("Exactly one transaction direction required")
        if previous is not None and previous + inc - out != balance:
            flags.add("balance_mismatch")
        previous = balance
        category = row["category"]
        if category not in CATEGORIES:
            raise ValueError("Unknown category")
        m = months[day.strftime("%Y-%m")]
        m["inflow_cents"] += inc
        m["outflow_cents"] += out
        m["closing_balance_cents"] = balance
        if category == "income" and inc:
            m["candidate_income_cents"] += inc
        elif category in {"business_expense", "living_expense"} and out:
            m["non_debt_expenses_cents"] += out
        elif category == "debt_repayment" and out:
            m["observed_debt_payments_cents"] += out
        elif category == "loan_receipt" and inc:
            m["borrowed_funds_cents"] += inc
        else:
            m["unclassified_inflow_cents"] += inc
            m["unclassified_outflow_cents"] += out
            if category == "unknown":
                flags.add("unclassified_transactions")
    if not seen:
        raise ValueError("Empty statement")
    # Observed payments are not necessarily all contractual obligations.
    return {"transactions": len(seen), "months": [{"month": k, **v} for k,v in sorted(months.items())],
            "flags": sorted(flags), "requires_human_review": True,
            "verified_income": False, "complete_obligations": False,
            "eligible_for_automatic_approval": False}

@app.post("/v1/analyze")
async def analyze(file: UploadFile = File(...), authorization: str = Header(default=""), password: str = Form(default="")):
    key = os.environ.get("CL_STATEMENT_API_KEY", "")
    if len(key) < 32 or not hmac.compare_digest(authorization, "Bearer " + key):
        raise HTTPException(401, "Unauthorized")
    raw = await file.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise HTTPException(413, "File too large")
    try:
        source_hash = __import__('hashlib').sha256(raw).hexdigest()
        if raw.startswith(b"%PDF-"):
            raw = extract_pdf(raw, password)
        result = analyze_csv(raw)
        result["source_sha256"] = source_hash
        return result
    except (ValueError, UnicodeError, csv.Error, PdfReadError):
        raise HTTPException(422, "Invalid or unsupported statement format") from None
