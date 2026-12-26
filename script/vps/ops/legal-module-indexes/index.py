import collections
from datetime import date
import csv
import functools
import json
import re
import subprocess
csv.field_size_limit(1000000)
from pathlib import Path

PS = ['/opt/alwakeelo/ps', '-qAt']
OWN = "is_active AND canonical_judgment_id IS NULL AND text_status = 'own'"
REPORTERS = ('SCMR','PLD','PLJ','MLD','CLC','PCRLJ','YLR','NLR','CLD','PTD','PLC','PSC','SLR','LHC','IHC','SHC','PHC','BHC','SCP','SCLR','PTCL','KLR','PCTLR')
def dotted(code):
    return r"[. \t\r\n]{0,4}".join(code) + r"\.?"

codes = "|".join(dotted(code) for code in sorted(REPORTERS,key=len,reverse=True))
space = r"[ \t\r\n]{1,8}"
year = r"((?:19|20)\d{2})"
page = r"([1-9]\d{0,5})(?!\d)"
ordered = re.compile(r"\b"+year+space+r"("+codes+r")"+space+page,re.I)
pld = re.compile(r"\b"+dotted("PLD")+space+year+space+r"("+dotted("SC")+r"|Supreme Court|Karachi|Sindh|Lahore|Quetta|Balochistan|Peshawar|Islamabad|Federal Shariat Court)"+space+page,re.I)
court_codes = {'supremecourt':'sc','supremecourtofpakistan':'sc','sindh':'karachi','balochistan':'quetta','federalshariatcourt':'federalshariatcourt'}
# Preserve publisher sections in journals that reuse a page number.
psc_section = re.compile(r"\b"+year+space+dotted("PSC")+space+r"\((Crl\.?|Criminal|Civ\.?|Civil)\)"+space+page,re.I)
klr_sc = re.compile(r"\b"+dotted("KLR")+space+year+space+r"Supreme"+space+r"Court"+space+r"Cases"+space+page,re.I)
printed_bench = re.compile(
    r"(?im)^[ \t]*(?:Before|Present)[ \t]*:?[ \t]+([^\n]{3,320}?)[, \t]+"
    r"(?:C\.?\s*J\.?|J\s*\.?\s*J\.?|JJ\.?|J\.|Justices?)[ \t.]*$"
)
judge_suffix = re.compile(r"(?:[,\s]+)(?:C\.?\s*J\.?|J\.?(?:\s*J\.?)?|JJ\.?|Judges?|Justices?)\.?\s*$",re.I)
report_field = re.compile(
    r"(?im)^[ \t]*Reported[ \t]+As[ \t]*:[\s\S]{0,1024}?"
    r"(?=^[ \t]*(?:(?:Result|Date of Judgment|Case No\.?|Title|Court Name)[ \t]*:|Judg(?:e)?ment\b))"
)
current_year = date.today().year
judge_label = re.compile(r'(?:^|\n)[ \t]*(?:Judge\(s\)|Judges?|Bench|Coram)\s*:[ \t]*([^\r\n]{3,300})',re.I)
judge_prefix = re.compile(r'^(?:(?:the\s+honou?rable|hon[’\x27.]?ble|mr\.?|mrs\.?|ms\.?|justice|chief justice)\s+)+',re.I)
name_pattern = re.compile(r"^[A-Za-z][A-Za-z.'’-]*(?:\s+[A-Za-z][A-Za-z.'’-]*){1,6}$")
bad_names = re.compile(r'\b(?:court|bench|petition|respondent|advocate|appellant|judge|judgment|present|versus|counsel|honourable|adjudicating|authority)\b',re.I)
caption_boundary = re.compile(r'\b(?:Court Name|Case No\.?|Title|Reported As|Date of Judgment|Result)\s*:',re.I)

def squash(raw):
    return re.sub(r'[^a-z0-9]','',raw.lower())

@functools.lru_cache(maxsize=4096)
def court_label(raw):
    label = raw or ''
    for name in ('Balochistan','Lahore','Sindh','Islamabad','Peshawar'):
        if name.lower() in label.lower() and re.search(r'high[\s-]*court',label,re.I):
            if name == 'Balochistan':
                return 'Balochistan High Court'
            return f'{name} High Court'
    if re.search(r'^SUPREME[- ]COURT(?:$|[- ]OF[- ]PAKISTAN$)',label,re.I):
        return 'Supreme Court of Pakistan'
    return label

def matches(text, *, stored_court=""):
    for m in psc_section.finditer(text):
        year, section, page = m.groups()
        if int(year) <= current_year:
            yield (year, "PSC", int(page), "criminal" if section.lower().startswith("cr") else "civil"), m
    for m in klr_sc.finditer(text):
        year, page = m.groups()
        if int(year) <= current_year:
            yield (year, "KLR", int(page), "sc"), m
    for m in ordered.finditer(text):
        year, report, page = m.groups()
        code = squash(report).upper()
        if int(year) > current_year:
            continue
        if code != "PLD":
            yield (year, code, int(page), ""), m
        elif stored_court:
            court = squash(court_label(stored_court))
            for seat in ("balochistan","quetta","lahore","sindh","karachi","peshawar","islamabad"):
                if seat in court and ("highcourt" in court or court == seat):
                    court = seat
                    break
            if court in court_codes or court in {"sc","quetta","lahore","karachi","peshawar","islamabad"}:
                yield (year, code, int(page), court_codes.get(court, court)), m
    for m in pld.finditer(text):
        year, court, page = m.groups()
        if int(year) <= current_year:
            court = squash(court)
            yield (year, "PLD", int(page), court_codes.get(court, court)), m

def rows(query):
    proc = subprocess.Popen(PS, stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,encoding='utf8')
    assert proc.stdin and proc.stdout
    proc.stdin.write(f'COPY ({query}) TO STDOUT WITH CSV;\n')
    proc.stdin.close()
    try:
        yield from csv.reader(proc.stdout)
    finally:
        proc.stdout.close()
        if proc.wait() != 0:
            raise RuntimeError("VPS judgment export failed")

def names(text, bench):
    source = judge_label.search(text[:5000])
    if source:
        text = caption_boundary.split(source.group(1),maxsplit=1)[0]
    elif bench and bench.strip():
        text=bench
    else:
        # A reporter's printed panel is evidence only in the opening and with a judicial suffix.
        panel=printed_bench.search(text[:900])
        text=panel.group(1) if panel else ""
    if not text:
        return set()
    result=set()
    for token in re.split(r',|;|\s+\band\b\s+|\s+&\s+',text,flags=re.I):
        clean=judge_suffix.sub('',judge_prefix.sub('',token.strip())).strip(' .')
        if not clean or len(clean)>76 or bad_names.search(clean) or not name_pattern.fullmatch(clean):
            continue
        if clean.upper()==clean or clean.lower()==clean:
            clean=clean.title()
        result.add('Justice '+clean)
    return result

def main():
    targets={}
    for id,citation,court in rows(f"SELECT id,citation_string,court_name_snapshot FROM judgments WHERE {OWN}"):
        for key, match in matches(citation or '', stored_court=court or ''):
            # Match a complete reporter label so a qualifier cannot be dropped.
            if not any(part.strip() == match.group().strip() for part in re.split(r"[,;&]",citation)):
                continue
            targets[key]=id if key not in targets or targets[key]==id else None
    with Path('verified-reports.jsonl').open() as reports:
        for line in reports:
            id,court,aliases=json.loads(line)
            for alias in aliases:
                for key,match in matches(alias,stored_court=court or ""):
                    if match.span() == (0,len(alias)):
                        targets[key]=id if key not in targets or targets[key]==id else None
    print('Unique verified reporter keys',sum(v is not None for v in targets.values()),flush=True)
    with Path('judges.csv.partial').open('w',newline='') as judgefile, Path('edges.csv.partial').open('w',newline='') as edgefile:
        jw=csv.writer(judgefile)
        ew=csv.writer(edgefile)
        totals=collections.Counter()
        query=f"SELECT id,year,coalesce(court_name_snapshot,''),coalesce(bench,''),left(full_text,600000) FROM judgments WHERE {OWN} AND full_text IS NOT NULL"
        for id,year,court,bench,text in rows(query):
            totals['sources']+=1
            if year.isdigit() and 1800<=int(year)<=2200:
                for judge in sorted(names(text,bench)):
                    jw.writerow((id,judge,court_label(court),year))
                    totals['judges']+=1
            used=set()
            heading=report_field.search(text[:3500])
            for key,m in matches(text):
                if heading and heading.start() <= m.start() < heading.end():
                    continue
                target=targets.get(key)
                if not target or target==id or target in used:
                    continue
                # A reported-as caption describes this document rather than its precedents.
                line_start=text.rfind('\n',0,m.start())+1
                if re.search(r'(?:reported\s+as|court\s+name|title|case\s+no)\s*:',text[line_start:m.start()],re.I):
                    continue
                context=' '.join(text[max(0,m.start()-90):m.end()+90].split())
                ew.writerow((id,target,'referred_to','cited',context,m.group(),m.start()))
                used.add(target)
                totals['edges']+=1
            if totals['sources']%25000==0:
                print(dict(totals),flush=True)
    Path('judges.csv.partial').rename('judges.csv')
    Path('edges.csv.partial').rename('edges.csv')
    print('Ready',dict(totals),flush=True)

if __name__=='__main__':
    main()
