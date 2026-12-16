#!/usr/bin/env python3
"""
Import the vendor-wise "Client Submission Report" workbooks into the
ClientSubmissionRecord table (management reporting, ADMIN / SUPER_ADMIN only).

The workbooks themselves contain consultant names and pay rates, so they are
never committed: pass their paths on the command line. The script prints SQL
(one transaction of idempotent upserts) to stdout, so it needs only openpyxl:

    python3 -m venv .venv && .venv/bin/pip install openpyxl
    .venv/bin/python scripts/import_client_submissions.py --check  a.xlsx b.xlsx
    .venv/bin/python scripts/import_client_submissions.py a.xlsx b.xlsx | psql "$DATABASE_URL"

`--check` prints a cleaning summary instead of SQL. Re-importing a file updates
its rows in place: rows are keyed by (sourceFile, sourceSheet, sourceRow).

Cleaning rules. Unknowns stay NULL; nothing is guessed.
- The sheet name is the vendor (who the consultant was submitted through).
- "Vendor / End client" in the client cell is split: the last name is the client,
  the ones before it are the intermediary.
- Some 2026 rows have the end client typed in the location column, and one has
  the location typed in the rate column. Those are detected by value, not position.
- Q1 2026 dates written as "8th Jan" take the year of the file they come from.
  Excel serials that decode to 1900 and dates outside the file's period are
  kept as raw text with a dateIssue, and submittedOn stays NULL.
"""
from __future__ import annotations

import datetime as dt
import re
import sys
import uuid
from pathlib import Path

import openpyxl

# ---------------------------------------------------------------------------
# Text helpers
# ---------------------------------------------------------------------------

def clean(value) -> str | None:
    if value is None:
        return None
    text = str(value).replace("\xa0", " ").replace("–", "–")
    text = re.sub(r"\s+", " ", text).strip()
    return text or None


def key(text: str | None) -> str:
    return re.sub(r"[^a-z0-9&]+", "", (text or "").lower())


# ---------------------------------------------------------------------------
# Vendors (sheet names) and companies
# ---------------------------------------------------------------------------

VENDORS = {
    "eit": "EIT",
    "synergent": "Synergent",
    "villwaatech": "Villwaa Tech",
    "excelencia": "Excelencia",
    "nousinfo": "Nous Info",
    "prodapt": "Prodapt",
    "aspire": "Aspire",
    "virtusa": "Virtusa",
}

# Normalized company spellings. Keys are key(text); values are display names.
COMPANIES = {
    "nous": "Nous", "nousinfo": "Nous",
    "vialto": "Vialto",
    "fitchratings": "Fitch Ratings", "fitch": "Fitch Ratings", "finchrating": "Fitch Ratings",
    "persistent": "Persistent Systems", "persistentsystems": "Persistent Systems",
    "whisker": "Whisker", "intuit": "Intuit",
    "j&j": "Johnson & Johnson",
    "teksystems": "TEKsystems",
    "agfirst": "AgFirst", "agfrist": "AgFirst", "agfirstbank": "AgFirst",
    "citi": "Citi", "citibank": "Citi",
    "trinamix": "Trinamix",
    "hitachi": "Hitachi",
    "ust": "UST", "tmobiles": "T-Mobile", "tmobile": "T-Mobile",
    "ge": "GE",
    "wipro": "Wipro", "vilwaa": "Villwaa Tech",
    "mastek": "Mastek", "republicservices": "Republic Services",
    "statestreet": "State Street", "homedepot": "Home Depot",
    "nexinfo": "NexInfo",
    "multiplan": "MultiPlan",
    "tangenz": "Tangenz",
    "accionlabs": "Accion Labs",
    "ness": "NESS Digital Engineering", "nessdigitalengineering": "NESS Digital Engineering",
    "s&p": "S&P Global",
    "navyfederalcreditunion": "Navy Federal Credit Union", "nfcu": "Navy Federal Credit Union",
    "synergent": "Synergent", "fedralcreditunion": "Federal Credit Union",
    "deckers": "Deckers Brands", "deckersbrands": "Deckers Brands",
    "rsmus": "RSM US", "rsm": "RSM US",
    "hearstcorp": "Hearst", "hearst": "Hearst", "hearstmotor": "Hearst (MOTOR)",
    "concord": "Concord", "creditone": "Credit One",
    "worldwidetechnology": "World Wide Technology", "driscolls": "Driscoll's",
    "aberdeenadvisors": "Aberdeen Advisors", "hangerclinic": "Hanger Clinic",
    "pmptexashealthandhumanservicescommission": "Texas Health & Human Services Commission",
    "texashealthandhumanservicescommission": "Texas Health & Human Services Commission",
    "southcarolinadepartmentofhealth&humanservices": "South Carolina Dept. of Health & Human Services",
    "virtusa": "Virtusa", "jpmc": "JPMorgan Chase",
    "prodapt": "Prodapt", "sysco": "Sysco", "aspire": "Aspire",
    "bhhc": "BHHC",
    "kineactive": "Kineactive",
    "stéris": "STERIS", "steris": "STERIS",
    "missionunderwriters": "Mission Underwriters",
    "amazon": "Amazon", "visa": "Visa", "paramount": "Paramount",
    "ucsfhealthsystem": "UCSF Health System",
    "buchanan": "Buchanan", "assurant": "Assurant", "insurity": "Insurity",
    "flsmidth": "FLSmidth", "thinkaicorp": "Think AI Corp",
    "orioninnovation": "Orion Innovation", "mabl": "mabl", "niosh": "NIOSH",
    "yardglobal": "Yard Global", "idexxlaboratories": "IDEXX Laboratories",
    "peleton": "Peloton", "appassociates": "App Associates", "fdic": "FDIC",
    "usg": "USG", "healthcareitleaders": "Healthcare IT Leaders",
    "dminds": "Dminds", "softchoice": "Softchoice",
    # Generic descriptions the sheet used in place of a name.
    "insurancedomain": "Unnamed insurance client",
    "bank": "Unnamed bank",
    "semiconductorclient": "Unnamed semiconductor client",
}


def company(text: str | None) -> str | None:
    text = clean(text)
    if not text:
        return None
    k = key(text.rstrip("."))
    return COMPANIES.get(k, text.strip(" ."))


def split_client(raw: str | None) -> tuple[str | None, str | None]:
    """'Mastek / State Street' -> (client='State Street', intermediary='Mastek')."""
    raw = clean(raw)
    if not raw:
        return None, None
    parts = [company(p) for p in re.split(r"\s*/\s*", raw) if clean(p)]
    parts = [p for p in parts if p]
    if not parts:
        return None, None
    if len(parts) == 1:
        return parts[0], None
    return parts[-1], " / ".join(parts[:-1])


# ---------------------------------------------------------------------------
# Locations
# ---------------------------------------------------------------------------

STATES = {
    "AL": "Alabama", "AK": "Alaska", "AZ": "Arizona", "AR": "Arkansas", "CA": "California",
    "CO": "Colorado", "CT": "Connecticut", "DE": "Delaware", "FL": "Florida", "GA": "Georgia",
    "HI": "Hawaii", "ID": "Idaho", "IL": "Illinois", "IN": "Indiana", "IA": "Iowa",
    "KS": "Kansas", "KY": "Kentucky", "LA": "Louisiana", "ME": "Maine", "MD": "Maryland",
    "MA": "Massachusetts", "MI": "Michigan", "MN": "Minnesota", "MS": "Mississippi",
    "MO": "Missouri", "MT": "Montana", "NE": "Nebraska", "NV": "Nevada", "NH": "New Hampshire",
    "NJ": "New Jersey", "NM": "New Mexico", "NY": "New York", "NC": "North Carolina",
    "ND": "North Dakota", "OH": "Ohio", "OK": "Oklahoma", "OR": "Oregon", "PA": "Pennsylvania",
    "RI": "Rhode Island", "SC": "South Carolina", "SD": "South Dakota", "TN": "Tennessee",
    "TX": "Texas", "UT": "Utah", "VT": "Vermont", "VA": "Virginia", "WA": "Washington",
    "WV": "West Virginia", "WI": "Wisconsin", "WY": "Wyoming", "DC": "District of Columbia",
}
STATE_NAMES = {v.lower(): k for k, v in STATES.items()}
STATE_NAMES.update({"new jersy": "NJ", "connecticut": "CT"})

REGIONS = {
    "Northeast": {"CT", "ME", "MA", "NH", "RI", "VT", "NJ", "NY", "PA"},
    "Southeast": {"DE", "FL", "GA", "MD", "NC", "SC", "VA", "DC", "WV", "AL", "KY", "MS", "TN", "AR", "LA"},
    "Midwest": {"IL", "IN", "MI", "OH", "WI", "IA", "KS", "MN", "MO", "NE", "ND", "SD"},
    "Southwest": {"AZ", "NM", "OK", "TX"},
    "West": {"AK", "CA", "CO", "HI", "ID", "MT", "NV", "OR", "UT", "WA", "WY"},
}

CITY_ALIASES = {
    "nyc": ("New York City", "NY"), "ny": (None, "NY"), "new york": ("New York City", "NY"),
    "mtv": ("Mountain View", "CA"), "mountain view": ("Mountain View", "CA"),
    "bay area": ("San Francisco Bay Area", "CA"),
    "chicago": ("Chicago", "IL"), "chicago (chi)": ("Chicago", "IL"),
    "columbis": ("Columbia", "SC"), "viennea": ("Vienna", "VA"),
    "stanford": ("Stamford", "CT"), "los vegas": ("Las Vegas", "NV"),
    "mentor": ("Mentor", "OH"), "lansing": ("Lansing", "MI"), "columbus": ("Columbus", "OH"),
    "boston": ("Boston", "MA"), "rockville or tysons": ("Rockville / Tysons", "MD"),
    "wilmington": ("Wilmington", "DE"), "texas": (None, "TX"), "south carolina": (None, "SC"),
    "new jersy": (None, "NJ"), "nj": (None, "NJ"), "va": (None, "VA"),
}

CANADA_CITIES = {"toronto": "ON", "mississauga": "ON"}

MODE_WORDS = r"\b(remote|hybrid|onsite|on-site|on site|day one|\d+\s*-?\s*\d*\s*days?)\b"


def work_mode(text: str) -> str:
    t = text.lower()
    if "hybrid" in t:
        return "Hybrid"
    if re.search(r"on\s*-?\s*site", t):
        return "Onsite"
    if "remote" in t:
        return "Remote"
    return "Not specified"


def parse_location(raw: str | None):
    """Return (city, stateCode, region, country, workMode)."""
    raw = clean(raw)
    if not raw:
        return None, None, None, None, "Not specified"
    mode = work_mode(raw)
    low = raw.lower()

    # Several alternatives ("Pensacola, FL | Vienna, VA", "NYC, NJ, CT, VA").
    alternatives = [a for a in re.split(r"\||\bor\b", low) if key(re.sub(MODE_WORDS, " ", a, flags=re.I))]
    multiple = len(alternatives) > 1 or low.count(",") >= 3

    if "canada" in low or re.search(r",\s*on\b", low) or any(c in low for c in CANADA_CITIES):
        city = next((c.title() for c in CANADA_CITIES if c in low), None)
        if "tampa" in low or "irving" in low:
            multiple = True
        return ("Multiple locations" if multiple else city), None, None, "Canada", mode

    # Strip the work-mode words to look at the place itself.
    place = re.sub(MODE_WORDS, " ", raw, flags=re.I)
    place = re.sub(r"[()]", ",", place)
    place = re.sub(r"[–\-]+", ",", place)
    place = re.sub(r"\s+", " ", place).strip(" ,.|/")
    if not place or key(place) in {"", "remote", "est", "eastcoast", "pstorcstpreferred", "ca"} and mode == "Remote":
        # "Remote -CA" keeps its state below; a bare "Remote" has no place.
        if key(place) != "ca":
            return None, None, None, None, mode

    state = None
    city = None
    first = re.split(r"\||\bor\b|/", place)[0].strip(" ,")
    tokens = [t.strip(" .") for t in first.split(",") if t.strip(" .")]

    for tok in tokens:
        up = tok.upper()
        if up in STATES:
            state = state or up
            continue
        m = re.match(r"^(.*?)\s+([A-Za-z]{2})$", tok)
        if m and m.group(2).upper() in STATES:
            state = state or m.group(2).upper()
            tok = m.group(1)
        lowtok = tok.lower()
        if lowtok in STATE_NAMES:
            state = state or STATE_NAMES[lowtok]
            continue
        if lowtok in CITY_ALIASES:
            c, s = CITY_ALIASES[lowtok]
            city = city or c
            state = state or s
            continue
        if tok and not city and not re.search(r"preferred|candidate|good|travel|usa", lowtok):
            city = " ".join(w[:1].upper() + w[1:] for w in tok.split())

    if state is None and city:
        alias = CITY_ALIASES.get(city.lower())
        if alias:
            city, state = alias[0] or city, alias[1]

    region = next((r for r, codes in REGIONS.items() if state in codes), None)
    country = "United States" if (state or city) else None
    if multiple:
        city = "Multiple locations"
    return city, state, region, country, mode


# ---------------------------------------------------------------------------
# Job titles
# ---------------------------------------------------------------------------

ROLE_RULES: list[tuple[str, str]] = [
    ("Salesforce", r"salesforce|\bcpq\b"),
    ("ServiceNow", r"servicenow|service now|\bhrsd\b|\bitam\b"),
    ("SAP", r"\bsap\b|\babap\b|\bs/4|\bpapm\b"),
    ("Oracle Apps (EBS / Cloud / EPM)", r"oracle(?!.*\bdba\b)|\bebs\b|\botl\b|\boic\b|cutover lead|p2p|install base"),
    ("Microsoft Dynamics", r"dynamics|\bd365\b"),
    ("Microsoft 365 / SharePoint / Copilot", r"sharepoint|co-?pilot|\bm365\b|power platform"),
    ("Mobile (iOS / Android)", r"android|\bios\b|flutter|kotlin|swift|\broku\b|mobile"),
    ("RPA / Automation", r"uipath|\brpa\b|automation anywhere|blue prism"),
    ("AI / ML & Data Science", r"\bai\b|\bml\b|gen ?ai|machine learning|data scientist|\bllm|artificial intelligence"),
    ("Data Engineering & BI", r"data engineer|databricks|snowflake|\betl\b|power ?bi|tableau|spotfire|analytics|data architect|big data|informatica|data analyst|\bbi\b|data modeler|reporting"),
    ("Mainframe", r"mainframe|cobol|\bjcl\b"),
    ("QA / Testing", r"\bqa\b|test|sdet|quality|automation engineer"),
    ("Database / DBA", r"\bdba\b|sql server|postgres|mysql|database|\bsql\b"),
    (".NET / C#", r"\.net|\bnet full|c#|asp\.net|\bvba\b"),
    ("Java", r"\bjava\b(?!script)"),
    ("Python", r"python"),
    ("Front-end / Full stack / Web", r"angular|react|\bui\b|front ?end|full[- ]?stack|\baem\b|javascript|web developer|node"),
    ("Cloud / DevOps / SRE", r"devops|\bsre\b|site reliability|\baws\b|azure|\bgcp\b|cloud|kubernetes|platform engineer|github"),
    ("Security / IAM", r"security|\biam\b|cyber|identity|sailpoint"),
    ("Project / Program / Scrum", r"project manager|program manager|scrum|\bpmp?\b|delivery manager|product owner|product manager"),
    ("Business Analysis", r"business analyst|\bba\b|functional analyst|systems? analyst|config analyst"),
    ("Infrastructure / Support", r"systems engineer|network|infrastructure|system admin|sysadmin|application support|support engineer|service desk|service manager"),
    ("Software Engineering (general)", r"software (engineer|developer)|golang|c\+\+|principal engineer|drupal|as400|retailix|mulesoft|kafka|\bapi\b"),
    ("Design / Content", r"designer|\bux\b|technical writer|content"),
    ("Architecture", r"architect"),
]


def role_family(title: str) -> str:
    t = title.lower()
    for name, pattern in ROLE_RULES:
        if re.search(pattern, t):
            return name
    return "Other"


def seniority(title: str) -> str:
    t = title.lower()
    if re.search(r"architect|\blead\b|principal|manager|head of|director|leader", t):
        return "Lead / Architect / Manager"
    if re.search(r"\bsr\b|senior|\bsr\.", t):
        return "Senior"
    if re.search(r"\bjr\b|junior|entry|associate", t):
        return "Junior"
    return "Not specified"


def clean_title(title: str) -> str:
    # A stray leading "r " came from a copy-paste in a few 2026 rows.
    return re.sub(r"^r\s+(?=[A-Z])", "", title)


# ---------------------------------------------------------------------------
# Rates, outcomes, dates
# ---------------------------------------------------------------------------

def parse_rate(raw: str | None):
    raw = clean(raw)
    if not raw:
        return None, None
    m = re.search(r"\$?\s*(\d+(?:\.\d+)?)", raw)
    amount = float(m.group(1)) if m else None
    term = None
    if re.search(r"c2c|corp", raw, re.I):
        term = "C2C"
    elif re.search(r"w-?2", raw, re.I):
        term = "W2"
    elif "1099" in raw:
        term = "1099"
    return amount, term


def outcome(raw: str | None) -> str:
    t = (clean(raw) or "").lower()
    if not t:
        return "No feedback recorded"
    if t.startswith("interv"):
        return "Interview" if "going" not in t else "Interview in progress"
    if "fake" in t:
        return "Rejected – profile flagged"
    if "resume" in t or "developer" in t:
        return "Rejected – profile mismatch"
    return "Other feedback"


MONTHS = {m: i for i, m in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}


def file_period(path: Path) -> tuple[dt.date, dt.date, int]:
    """Plausible date window for a workbook, from its file name."""
    name = path.name.lower()
    if "2026" in name:
        return dt.date(2025, 12, 1), dt.date(2026, 6, 30), 2026
    return dt.date(2025, 1, 1), dt.date(2025, 12, 31), 2025


def parse_date(value, path: Path):
    """Return (date | None, raw text, issue | None)."""
    lo, hi, year = file_period(path)
    if value is None:
        return None, None, "Missing"
    if isinstance(value, dt.datetime):
        d = value.date()
        raw = d.isoformat()
    else:
        raw = clean(value)
        d = None
        m = re.match(r"^(\d{1,2})\s*(?:st|nd|rd|th)?\s*([A-Za-z]{3})", raw or "")
        if m and m.group(2).lower() in MONTHS:
            try:
                d = dt.date(year, MONTHS[m.group(2).lower()], int(m.group(1)))
            except ValueError:
                d = None
        m2 = re.match(r"^(\d{1,2})/(\d{1,2})/+(\d{2,4})$", raw or "")
        if d is None and m2:
            y = int(m2.group(3))
            y = y + 2000 if y < 100 else y
            try:
                d = dt.date(y, int(m2.group(2)), int(m2.group(1)))
            except ValueError:
                d = None
        if d is None:
            return None, raw, "Unreadable"
    if d.year < 2000:
        return None, raw, "Invalid Excel date"
    if not (lo <= d <= hi):
        return None, raw, "Outside report period"
    return d, raw, None


def person(raw: str | None) -> str | None:
    name = clean(raw)
    if not name:
        return None
    if name.isupper() or name.islower():
        name = name.title()
    return name


# ---------------------------------------------------------------------------
# Workbook reading
# ---------------------------------------------------------------------------

LOCATION_LIKE = re.compile(r",\s*[A-Z]{2}\b|remote|hybrid|onsite", re.I)


def read(path: Path) -> list[dict]:
    wb = openpyxl.load_workbook(path, data_only=True)
    rows: list[dict] = []
    for ws in wb.worksheets:
        vendor = VENDORS.get(key(ws.title))
        header = None
        for idx, cells in enumerate(ws.iter_rows(values_only=True), start=1):
            if header is None:
                if "S.No" in cells:
                    header = [clean(c) for c in cells]
                continue
            if all(c is None or clean(c) is None for c in cells):
                continue
            rec = {h: c for h, c in zip(header, cells) if h}
            title = clean(rec.get("Job Title"))
            if not title:
                continue
            if vendor is None:
                raise SystemExit(f"Unknown vendor sheet {ws.title!r} in {path.name}")

            client_raw = clean(rec.get("Client Name"))
            location_raw = clean(rec.get("Job Location"))
            rate_raw = clean(rec.get("Candidate Rate"))

            client, intermediary = split_client(client_raw)

            # End client typed into the location column (2026 sheets).
            if location_raw and not LOCATION_LIKE.search(location_raw) and key(location_raw) in COMPANIES:
                end = company(location_raw)
                if client and client != end:
                    intermediary = " / ".join(p for p in [intermediary, client] if p)
                client = end
                location_raw = None
                # ...and in one row the location then sits in the rate column.
                if rate_raw and LOCATION_LIKE.search(rate_raw) and not re.search(r"\d", rate_raw):
                    location_raw, rate_raw = rate_raw, None

            submitted, date_raw, issue = parse_date(rec.get("Date"), path)
            city, state, region, country, mode = parse_location(location_raw)
            amount, term = parse_rate(rate_raw)
            title = clean_title(title)
            serial = rec.get("S.No")

            rows.append({
                "sourceFile": path.name,
                "sourceSheet": ws.title.strip(),
                "sourceRow": idx,
                "serialNo": int(serial) if isinstance(serial, (int, float)) else None,
                "submittedOn": submitted.isoformat() if submitted else None,
                "dateRaw": date_raw,
                "dateIssue": issue,
                "vendor": vendor,
                "clientRaw": client_raw,
                "client": client,
                "intermediary": intermediary,
                "jobTitle": title,
                "roleFamily": role_family(title),
                "seniority": seniority(title),
                "locationRaw": clean(rec.get("Job Location")),
                "city": city,
                "state": STATES.get(state) if state else None,
                "region": region,
                "country": country,
                "workMode": mode,
                "consultantName": person(rec.get("Consultant Name")),
                "rateRaw": clean(rec.get("Candidate Rate")),
                "rateAmount": amount,
                "taxTerm": term,
                "feedbackRaw": clean(rec.get("Feedback") or rec.get("Interview Status")),
                "outcome": outcome(rec.get("Feedback") or rec.get("Interview Status")),
                "recruiterName": person(rec.get("Recruiter Name")),
            })
    return rows


# ---------------------------------------------------------------------------
# Output
# ---------------------------------------------------------------------------

COLUMNS = [
    "sourceFile", "sourceSheet", "sourceRow", "serialNo", "submittedOn", "dateRaw", "dateIssue",
    "vendor", "clientRaw", "client", "intermediary", "jobTitle", "roleFamily", "seniority",
    "locationRaw", "city", "state", "region", "country", "workMode", "consultantName",
    "rateRaw", "rateAmount", "taxTerm", "feedbackRaw", "outcome", "recruiterName",
]


def sql_value(v) -> str:
    if v is None:
        return "NULL"
    if isinstance(v, (int, float)):
        return repr(v)
    return "'" + str(v).replace("'", "''") + "'"


def to_sql(rows: list[dict]) -> str:
    cols = ", ".join(f'"{c}"' for c in ["id", *COLUMNS, "updatedAt"])
    updates = ", ".join(f'"{c}" = EXCLUDED."{c}"' for c in COLUMNS[3:]) + ', "updatedAt" = now()'
    out = ["BEGIN;"]
    for r in rows:
        values = [sql_value(str(uuid.uuid4()))]
        for c in COLUMNS:
            v = r[c]
            values.append(f"{sql_value(v)}::date" if c == "submittedOn" and v else sql_value(v))
        values.append("now()")
        out.append(
            f'INSERT INTO "ClientSubmissionRecord" ({cols}) VALUES ({", ".join(values)}) '
            f'ON CONFLICT ("sourceFile", "sourceSheet", "sourceRow") DO UPDATE SET {updates};'
        )
    out.append("COMMIT;")
    return "\n".join(out) + "\n"


def summary(rows: list[dict]) -> str:
    from collections import Counter

    lines = [f"{len(rows)} rows"]
    for field in ["vendor", "client", "roleFamily", "seniority", "city", "state", "region",
                  "country", "workMode", "taxTerm", "outcome", "dateIssue"]:
        c = Counter(r[field] for r in rows)
        lines.append(f"\n## {field} ({len(c)})")
        lines.extend(f"  {v!s:45} {n}" for v, n in c.most_common())
    dated = sorted(r["submittedOn"] for r in rows if r["submittedOn"])
    lines.append(f"\ndated {len(dated)}: {dated[0]} .. {dated[-1]}")
    lines.append("\nRows with a date issue:")
    lines.extend(f"  {r['sourceFile']} / {r['sourceSheet']} row {r['sourceRow']}: {r['dateRaw']} ({r['dateIssue']})"
                 for r in rows if r["dateIssue"])
    return "\n".join(lines)


def main(argv: list[str]) -> None:
    check = "--check" in argv
    paths = [Path(a) for a in argv if a != "--check"]
    if not paths:
        raise SystemExit(__doc__)
    rows = [r for p in paths for r in read(p)]
    sys.stdout.write(summary(rows) + "\n" if check else to_sql(rows))


if __name__ == "__main__":
    main(sys.argv[1:])
