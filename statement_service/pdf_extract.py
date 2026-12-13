"""Password-protected PDF extraction for synthetic development statements.
Only a deliberately strict, normalized table layout is accepted.
Actual Safaricom layouts require separate parser validation.
"""
import csv
import io
import re
from pypdf import PdfReader

HEADER = "Reference Date Inflow Outflow Balance Description"
ROW = re.compile(r"^([A-Za-z0-9_-]{1,40}) (\d{4}-\d{2}-\d{2}) (\d+(?:\.\d{1,2})?) (\d+(?:\.\d{1,2})?) (\d+(?:\.\d{1,2})?) (.{1,300})$")

def classify(description, inflow, outflow):
    text = description.casefold()
    if "reversal" in text:
        return "reversal"
    if any(x in text for x in ("loan repayment", "fuliza repayment", "overdraft repayment", "loan installment")) and outflow:
        return "debt_repayment"
    if any(x in text for x in ("loan disbursement", "loan received", "fuliza advance")) and inflow:
        return "loan_receipt"
    if "own account transfer" in text:
        return "internal_transfer"
    if "salary payment" in text and inflow:
        return "income"
    if "supplier payment" in text and outflow:
        return "business_expense"
    if any(x in text for x in ("rent payment", "utility payment", "school fees")) and outflow:
        return "living_expense"
    return "unknown"

def extract_pdf(raw, password=""):
    if not raw.startswith(b"%PDF-") or len(raw)>5*1024*1024:
        raise ValueError("Unsupported PDF")
    if not isinstance(password,str) or len(password)>256:
        raise ValueError("Invalid password")
    reader = PdfReader(io.BytesIO(raw), strict=True)
    if reader.is_encrypted and not reader.decrypt(password):
        raise ValueError("Unable to unlock statement")
    if not 1 <= len(reader.pages) <= 100:
        raise ValueError("Unsupported page count")
    output=io.StringIO()
    writer=csv.writer(output)
    writer.writerow(["reference","date","inflow","outflow","balance","category"])
    count=0
    for page in reader.pages:
        lines=[x.strip() for x in (page.extract_text() or "").splitlines() if x.strip()]
        if not lines or lines[0]!=HEADER:
            raise ValueError("Unsupported statement layout")
        for line in lines[1:]:
            match=ROW.fullmatch(line)
            if not match:
                raise ValueError("Incomplete or unsupported transaction row")
            ref,day,inc,out,balance,description=match.groups()
            from decimal import Decimal
            writer.writerow([ref,day,inc,out,balance,classify(description,Decimal(inc)>0,Decimal(out)>0)])
            count+=1
            if count>50000:
                raise ValueError("Too many rows")
    if not count:
        raise ValueError("No transactions")
    return output.getvalue().encode("utf-8")
