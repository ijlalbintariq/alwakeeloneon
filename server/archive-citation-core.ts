/** Shared pure citation and judgment-header engine. No database or network access. */


export const IDENTITY_JOURNALS = new Set([
  "PLD", "SCMR", "YLR", "YLRN", "MLD", "CLC", "CLCN", "PLJ", "NLR", "PCRLJ", "PCRLJN",
  "PTCL", "PTD", "PLCCS", "PLCCSN", "PLCCST", "PLC", "PLCN", "PSC", "SCP", "ALD", "KLR", "SLS",
  "GBLR", "CLD", "CLR", "PCTLR", "SLR", "PCRR", "PLR", "SLJ", "STR", "LN", "AIR", "LHC", "SHC", "IHC", "PHC", "BHC", "FSC", "AJKHC", "GBCC",
]);


/**
 * Universal Pakistani citation normalizer.
 * Converts any citation format (journal-first, year-first, dots, brackets,
 * court-seat codes) into canonical search variants that match the DB.
 *
 * Examples:
 *   "PLD 2013 SC 793"        → ["PLD2013793", "2013PLD793"]
 *   "P Cr. L J 2021 1124"    → ["PCRLJ20211124", "2021PCRLJ1124"]
 *   "PLC (C.S.) 2020 1267"   → ["PLCCS20201267", "2020PLCCS1267"]
 *   "YLR Notes 2023 52"      → ["YLRN202352", "2023YLRN52"]
 *   "2024 SCMR 128"          → ["2024SCMR128", "SCMR2024128"]
 */
export function normalizeCitation(raw: string): string[] {
  let s = raw.toUpperCase().trim();

  // Step 1: Normalize journal aliases BEFORE stripping punctuation
  // Order matters: longer patterns first to avoid partial matches

  // PCrLJ Note variants → PCRLJN
  s = s.replace(/P\s*\.?\s*CR?\s*\.?\s*L\s*\.?\s*J\s*\.?\s*N(?:OTES?)?/gi, 'PCRLJN');
  // PCrLJ variants → PCRLJ
  s = s.replace(/P\s*\.?\s*CR?\s*\.?\s*L\s*\.?\s*J\b/gi, 'PCRLJ');

  // PLC(CS) Note variants → PLCCSN
  s = s.replace(/PLC\s*\(?\s*C\.?\s*S\.?\s*\)?\s*N(?:OTES?)?\s*/gi, 'PLCCSN ');
  // PLC(CS) variants → PLCCS
  s = s.replace(/PLC\s*\(?\s*C\.?\s*S\.?\s*\)?\s*/gi, 'PLCCS ');

  // YLR Note → YLRN
  s = s.replace(/Y\.?\s*L\.?\s*R\.?\s*N(?:OTES?)?/gi, 'YLRN');
  // CLC Note → CLCN
  s = s.replace(/C\.?\s*L\.?\s*C\.?\s*N(?:OTES?)?/gi, 'CLCN');
  // PLC Note → PLCN
  s = s.replace(/PLC\s*N(?:OTES?)?/gi, 'PLCN');

  // Dotted journal codes → canonical
  s = s.replace(/S\.?\s*C\.?\s*M\.?\s*R\.?/gi, 'SCMR');
  s = s.replace(/P\.?\s*L\.?\s*D\.?/gi, 'PLD');
  s = s.replace(/G\.?\s*B\.?\s*L\.?\s*R\.?/gi, 'GBLR');
  s = s.replace(/P\.?\s*S\.?\s*C\.?/gi, 'PSC');

  // Step 2: Strip all remaining dots, brackets, commas
  s = s.replace(/[.,()[\]]/g, '');

  // Step 3: Strip court-seat codes (multi-word first, then single-word)
  const COURT_SEATS = [
    'SUPREME COURT OF PAKISTAN', 'SUPREME COURT',
    'LAHORE HIGH COURT', 'SINDH HIGH COURT', 'PESHAWAR HIGH COURT',
    'BALOCHISTAN HIGH COURT', 'ISLAMABAD HIGH COURT',
    'HIGH COURT',
  ];
  for (const seat of COURT_SEATS) {
    s = s.replace(new RegExp(seat, 'gi'), ' ');
  }
  const SINGLE_SEATS = [
    'LAHORE', 'LAH', 'KARACHI', 'KAR', 'SINDH', 'PESHAWAR', 'PESH',
    'BALOCHISTAN', 'ISLAMABAD', 'QUETTA', 'MULTAN', 'RAWALPINDI',
    'BAHAWALPUR', 'ABBOTTABAD', 'FAISALABAD', 'HYDERABAD', 'SUKKUR',
  ];
  // Only strip standalone "SC" if it's NOT part of SCMR/PSC
  s = s.replace(/\bSC\b(?!MR)/g, ' ');
  for (const seat of SINGLE_SEATS) {
    s = s.replace(new RegExp(`\\b${seat}\\b`, 'gi'), ' ');
  }

  // Collapse whitespace
  s = s.replace(/\s+/g, ' ').trim();

  // Step 4: Extract year + journal + page and build search variants
  const variants: string[] = [];

  // Try stripped version (all spaces removed)
  const fullyStripped = s.replace(/\s+/g, '');
  variants.push(fullyStripped);

  // Detect journal-first: JOURNAL YEAR PAGE (e.g. "PLD 2013 793" or "PCRLJ 2021 1124")
  const journalFirst = s.match(/^([A-Z]+)\s+(\d{4})\s+(.+)$/);
  if (journalFirst) {
    const [, journal, year, rest] = journalFirst;
    const flipped = `${year}${journal}${rest.replace(/\s+/g, '')}`;
    if (!variants.includes(flipped)) variants.push(flipped);
  }

  // Detect year-first: YEAR JOURNAL PAGE (e.g. "2013 PLD 793")
  const yearFirst = s.match(/^(\d{4})\s+([A-Z]+)\s+(.+)$/);
  if (yearFirst) {
    const [, year, journal, rest] = yearFirst;
    const flipped = `${journal}${year}${rest.replace(/\s+/g, '')}`;
    if (!variants.includes(flipped)) variants.push(flipped);
  }

  // Deduplicate
  return [...new Set(variants)];
}


// Journal codes accepted in a Pakistani citation (dots are stripped before matching).
const CITATION_JOURNALS = [...IDENTITY_JOURNALS].sort((a,b)=>b.length-a.length).join("|");

// Court-seat tokens that may sit between the year and the page number.
const CITATION_SEATS = "SC|Supreme Court|Lahore|Lah|Karachi|Kar|Sindh|Peshawar|Pesh|Balochistan|Islamabad|Quetta|Multan|Rawalpindi|Bahawalpur|Abbottabad|Faisalabad|Hyderabad|Sukkur";


/**
 * Pull every citation-shaped token out of a free-text RAG context blob.
 * Dots are stripped first so "P.Cr.L.J" / "P.L.D" match too.
 */
export function extractCitations(text: string): string[] {
  const flat = String(text || "").replace(/\./g, "");
  const out = new Set<string>();
  const patterns = [
    // year-first: 2001 SCMR 1986
    new RegExp(`\\b(?:19|20)\\d{2}\\s*(?:${CITATION_JOURNALS})\\s*(?:\\([^)]{1,20}\\)\\s*)?\\d{1,5}\\b(?:\\s*\\([1-9]\\d?\\))?`, "gi"),
    // journal-first: PLD 2013 SC 793
    new RegExp(`\\b(?:${CITATION_JOURNALS})\\s*(?:19|20)\\d{2}\\s*(?:\\([^)]{1,20}\\)\\s*)?(?:${CITATION_SEATS})?\\s*\\d{1,5}\\b(?:\\s*\\([1-9]\\d?\\))?`, "gi"),
  ];
  patterns.push(/\bP\s*L\s*D\s*\(\s*Rev\s*\)\s*(?:19|20)\d{2}\s*(?:(?:W\s*P|Punjab|Sindh?|West\s+Pakistan)\s*)?\d{1,5}\b/gi);
  patterns.push(/\b(?:19|20)\d{2}\s*\[\s*M\s*\]\s*C\s*L\s*R\s*\d{1,5}\b/gi);
  for (const re of patterns) {
    for (const m of flat.matchAll(re)) {
      const c = m[0].replace(/\s+/g, " ").trim();
      if (c) out.add(c);
    }
  }
  return [...out];
}


/** "PLC(CS)N" -> "PLCCSN". Same shape parseCitation produces. */
export function canonJournalCode(code: string): string {
  return String(code || "").toUpperCase().replace(/[^A-Z]/g, "");
}


/**
 * Split a field that crams several citations into one string,
 * e.g. "2023 SCMR 1450 & 2023 PLJ 55" or a "Reported As:" header listing
 * every journal a judgment was reported in, comma separated.
 */
export function splitCitations(raw: string): string[] {
  return String(raw || "")
    // "&" separates citations only between digits ("1450 & 2023 PLJ 55").
    // Inside a journal's category name it is part of the name and must not
    // split ("K.L.R. 2001 Labour & Service Cases 52").
    .split(/(?:\s*[,;]\s*|(?<=\d)\s+and\s+|(?<=\d)\s*&\s*)/i)
    .map((p) => p.trim())
    .filter(Boolean);
}


/** Parse a citation into (year, journal code, page). Returns null if not parseable. */
export function parseCitation(raw: string, knownJournals: Set<string>): { year: number; journal: string; page: number } | null {
  let s = String(raw || "").toUpperCase();
  s = s.replace(/\[\s*M\s*\]\s*(?=C\s*\.?\s*L\s*\.?\s*R)/g," MARKEDPREFIX ");
  s = s.replace(/PLC\s*\(\s*C\.?\s*S\.?\s*T\.?\s*\)/g, " PLCCST ");

  // Canonicalize dotted/spaced journal codes BEFORE punctuation is stripped.
  s = s.replace(/P\s*\.?\s*CR?\s*\.?\s*L\s*\.?\s*J\s*\.?\s*N(?:OTES?)?/g, " PCRLJN ");
  s = s.replace(/P\s*\.?\s*CR?\s*\.?\s*L\s*\.?\s*J/g, " PCRLJ ");
  s = s.replace(/PLC\s*\(?\s*C\.?\s*S\.?\s*\)?\s*N(?:OTES?)?/g, " PLCCSN ");
  s = s.replace(/PLC\s*\(?\s*C\.?\s*S\.?\s*\)?/g, " PLCCS ");
  s = s.replace(/Y\s*\.?\s*L\s*\.?\s*R\s*\.?\s*N(?:OTES?)?/g, " YLRN ");
  s = s.replace(/C\s*\.?\s*L\s*\.?\s*C\s*\.?\s*N(?:OTES?)?/g, " CLCN ");
  s = s.replace(/\bPLC\s*N(?:OTES?)?\b/g, " PLCN ");
  s = s.replace(/S\s*\.?\s*C\s*\.?\s*M\s*\.?\s*R\s*\.?/g, " SCMR ");
  s = s.replace(/P\s*\.?\s*L\s*\.?\s*D\s*\.?/g, " PLD ");
  s = s.replace(/G\s*\.?\s*B\s*\.?\s*L\s*\.?\s*R\s*\.?/g, " GBLR ");

  // Strip remaining punctuation.
  s = s.replace(/[.,()\[\]\/'’\-]/g, " ");

  // KEY FIX: split letter/digit boundaries so "PLD1968281" becomes "PLD 1968 281".
  s = s.replace(/([A-Z])(\d)/g, "$1 $2").replace(/(\d)([A-Z])/g, "$1 $2");

  const rawTokens = s.split(/\s+/).filter(Boolean);

  // Merge runs of single letters so a spaced-out journal code such as
  // "1990 C L C 1439" collapses to "CLC" and matches law_journals.
  const tokens: string[] = [];
  for (const t of rawTokens) {
    const prev = tokens[tokens.length - 1];
    if (t.length === 1 && /^[A-Z]$/.test(t) && prev && /^[A-Z]+$/.test(prev) && prev.length <= 5) {
      tokens[tokens.length - 1] = prev + t;
    } else {
      tokens.push(t);
    }
  }

  // The rule above only joins a letter to a letter, so "2021 P SC 1345" keeps
  // "P" and "SC" apart and the journal PSC is never seen. Join adjacent
  // alphabetic tokens when, and only when, the join is itself a known journal
  // code: that cannot invent a journal, it can only recognise a spaced one.
  for (let i = 0; i < tokens.length - 1; i++) {
    if (!/^[A-Z]+$/.test(tokens[i])) continue;
    for (let span = 3; span >= 2; span--) {
      const parts = tokens.slice(i, i + span);
      if (parts.length < span) continue;
      if (!parts.every((t) => /^[A-Z]+$/.test(t))) continue;
      const joined = parts.join("");
      if (joined.length <= 8 && knownJournals.has(joined)) {
        tokens.splice(i, span, joined);
        break;
      }
    }
  }

  const yearIdx = tokens.findIndex((t) => /^(?:1[89]|20)\d{2}$/.test(t));
  if (yearIdx === -1 || Number(tokens[yearIdx]) > new Date().getUTCFullYear()) return null;

  const journalIdx = tokens.findIndex((t) => knownJournals.has(t));
  if (journalIdx === -1) return null;
  const journal = tokens[journalIdx];

  // The page is the FIRST number after the year/journal pair, not the last
  // number in the string. Taking the last one made a pin cite resolve to a
  // different real judgment: "2001 SCMR 1986 at 1988" bound to 2001 SCMR 1988.
  // Intervening words are skipped so seat tokens ("PLD 2013 SC 793") and
  // series names ("K.L.R. 2001 Labour & Service Cases 52") still parse.
  const isNum = (t: string) => /^\d{1,5}$/.test(t);
  let page = -1;
  for (let i = Math.max(journalIdx, yearIdx) + 1; i < tokens.length; i++) {
    if (i === yearIdx) continue;
    if (isNum(tokens[i])) { page = Number(tokens[i]); break; }
  }
  // Formats that put the page before the year/journal are rare but legal;
  // fall back to a backward scan only when nothing follows.
  if (page < 0) {
    for (let i = Math.max(journalIdx, yearIdx) - 1; i >= 0; i--) {
      if (i === yearIdx) continue;
      if (isNum(tokens[i])) { page = Number(tokens[i]); break; }
    }
  }
  if (page < 0) return null;

  return { year: Number(tokens[yearIdx]), journal, page };
}


type JudgmentIdentity = {
  citation?: string | null;
  title?: string | null;
  court?: string | null;
  opening?: string | null;
  textStatus?: string | null;
  textTrueCitation?: string | null;
};


export type JudgmentIntegrity = {
  sourceIdentifiers?: CourtDocumentIdentifier[];
  citationKinds?: Array<"reported"|"neutral">;
  textIntegrity: "missing" | "mislabeled" | "unknown" | "own";
  belongsTo?: string;
  textWarning?: string;
  identityConflict?: boolean;
  docket?: string;
  reportedCitationVerified?: boolean;
  courtVerified?: boolean;
  verificationBasis?: "reported_citation_title" | "reported_citation_docket" | "reported_citation_title_court" | "reported_citation_court" | "reported_citation_docket_court" | "docket_court";
};




function titleParties(value: string): string[][] | null {
  value=value.replace(/\s+/g," ").trim();
  let parts = value.split(/\s+(?:v(?:s)?\.?|versus)\s+/i);
  if (parts.length === 1) {
    const entity = value.match(/^\s*(?:in\s+the\s+matter\s+of|in\s+re)\s*:?\s*(.+)$/i)?.[1]
      || value.match(/^(.+?):\s*in\s+the\s+matter\s+of\s*$/i)?.[1];
    if (!entity) {
      const docket=validDocket(value);
      return docket?[["docket:"+docket.toLowerCase()]]:null;
    }
    parts = [entity];
  } else if (parts.length !== 2) return null;
  const ignored = new Set(["the", "and", "another", "others", "other", "through", "legal", "heirs", "petitioner", "respondent", "appellant", "mr", "mrs", "mst", "matter", "not", "unknown", "nil", "none", "case", "company", "limited", "ltd", "messrs"]);
  const tokens = parts.map((part) => {
    const words=(part.toLowerCase().match(/[a-z0-9]+/g)||[]).filter(word=>!ignored.has(word));
    const names=[...new Set(words.filter(word=>word.length>=3))];
    if(names.length)return names;
    if(words.length&&words.every(word=>/^[a-z]{1,2}$/.test(word)))return ["initials:"+words.join("")];
    return [];
  });
  return tokens.every((part) => part.length > 0) ? tokens : null;
}


function reportedCitationHeader(header: string): string | undefined {
  const match = /\bReported\s+As\s*:[ \t]*/i.exec(header);
  if (!match) return undefined;
  const lines = header.slice(match.index + match[0].length).split(/\r?\n/);
  const parts: string[] = [];
  const citationWords = new Set([...IDENTITY_JOURNALS, ..."SC SUPREME COURT FEDERAL SHARIAT LAHORE LAH KARACHI KAR SINDH PESHAWAR PESH BALOCHISTAN ISLAMABAD QUETTA MULTAN RAWALPINDI BAHAWALPUR ABBOTTABAD HYDERABAD SUKKUR TRIB TRIBUNAL CS CST CR CRL CRC CRIM C CIV CIVIL CRIMINAL CASES CL LABOUR SERVICE NOTES NOTE".split(" ")]);
  for (const line of lines.slice(0, 20)) {
    const field = line.split(/\s*\b(?:Result|Case\s+No\.?|Date\s+of\s+Judgment|Court\s+Name|Title)\s*:/i)[0].trim();
    if (!parts.length && !line.trim()) continue;
    if (!field) {
      const tail=splitCitations(parts.join(" ")).at(-1);
      if(!line.trim()&&tail&&!parseCitation(tail,IDENTITY_JOURNALS))continue;
      break;
    }
    // Only citation vocabulary may continue the field; never absorb narrative authorities.
    const words = field.replace(/\./g, "").toUpperCase().match(/[A-Z]+/g) || [];
    if (parts.length && (!/\d/.test(field) || words.some(word => !citationWords.has(word) && word.length !== 1))) break;
    // A complete citation on a new line starts another parallel citation.
    const tail=splitCitations(parts.join(" ")).at(-1);
    const next = splitCitations(field)[0];
    const separator = parts.length && tail && parseCitation(tail,IDENTITY_JOURNALS) && next && isReportedCitation(next)
      && !/(?:[,;&]|\band)\s*$/i.test(parts.at(-1)!) ? "," : "";
    if (separator) parts[parts.length - 1] += separator;
    parts.push(field);
    if (field !== line.trim()) break;
  }
  const declared=parts.join(" ").trim();
  return /^(?:N\/?A|NOT|NIL|NONE|UNREPORTED|NOT REPORTED|NOT APPLICABLE)[ .]*$/i.test(declared)?undefined:declared||undefined;
}


export function courtIdentity(value: string): string | null {
  const court = value.toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim().replace(/\ba\s*j\s*k\b/g,"ajk").replace(/\bs\s+c\b/g,"sc").replace(/\bind\b/g,"india");
  if (/^federal constitutional court$/.test(court)) return "constitutional:federal";
  if (/^baghdad\s*(?:ul\s*)?jadid$/.test(court)) return "reported-seat:baghdad-ul-jadid";
  if (/\bsupreme court\b/.test(court)&&/\bindia\b/.test(court)) return "supreme:india";
  if (/\bsupreme court\b/.test(court) || court === "sc") return /azad|kashmir|ajk/.test(court) ? "supreme:ajk" : "supreme:pakistan";
  if (/^(?:sc\s*ajk|scajk)$/.test(court)) return "supreme:ajk";
  if (/^(?:northern areas )?supreme appel(?:late|ate) court(?: gilgit(?: baltistan)?)?$/.test(court)) return "supreme-appellate:gilgit";
  if (/^(?:chief court gilgit(?: baltistan)?|gilgit baltistan chief court)$/.test(court)) return "chief:gilgit";
  if (/^securities and exchange commission of pakistan$/.test(court)) return "securities-commission:pakistan";
  if (/^competition commission of pakistan$/.test(court)) return "competition-commission:pakistan";
  if (/^shariat court of azad (?:jammu and )?kashmir$/.test(court)) return "shariat:ajk";
  if (/^national industrial relations commission$/.test(court)) return "industrial-commission:national";
  if (/^(?:punjab )?revenue appellate tribunal$/.test(court)) return "revenue-tribunal:"+(/punjab/.test(court)?"punjab":"unspecified");
  if (/^administrative tribunal punjab$/.test(court)) return "administrative-tribunal:punjab";
  if (/^financial commissioner(?: (?:west pakistan|punjab|sindh))?$/.test(court)) return "financial-commissioner:"+( /west pakistan|punjab|sindh/.exec(court)?.[0]||"unspecified");
  const revenue=/^(?:(?:(west pakistan|punjab|sindh?) )?board of revenue(?: (west pakistan|punjab|sindh?))?|revenue decision (punjab|sindh?))$/.exec(court);
  if(revenue)return "revenue-board:"+(revenue[1]||revenue[2]||revenue[3]||"unspecified").replace(/^sind$/,"sindh").replace(/ /g,"-");
  if (/^(?:the )?privy\s*council$/.test(court)) return "privy-council:unspecified";
  if (/federal tax ombudsman/.test(court)) return "tax-ombudsman:federal";
  if (/inland revenue appellate tribunal/.test(court)) return "inland-revenue-tribunal:pakistan";
  if (/industrial appellate tribunal/.test(court)) return "industrial-tribunal:"+(/west pakistan/.test(court)?"west-pakistan":/punjab|sindh|balochistan|khyber pakhtunkhwa/.exec(court)?.[0]||"unspecified");
  if (/^shariat appellate bench$/.test(court)) return "supreme:pakistan";
  if (/federal shariat court/.test(court) || court === "fsc") return "shariat:federal";
  if (/federal court/.test(court) || court === "fc") return "federal:pakistan";
  const aliases: Record<string, string> = { lhc: "lahore", shc: "sindh", ihc: "islamabad", phc: "peshawar", bhc: "balochistan", ajkhc: "ajk" };
  const seats:Record<string,string>={lahore:"lahore",karachi:"sindh",sind:"sindh",sindh:"sindh",peshawar:"peshawar",islamabad:"islamabad",quetta:"balochistan",balochistan:"balochistan",baluchistan:"balochistan",dacca:"dhaka",dhaka:"dhaka"};
  const bare=/^(lahore|karachi|sindh?|peshawar|islamabad|quetta|balochistan|baluchistan|dacca|dhaka)(?: (?:east |west )?pakistan)?(?: [a-z ]{1,60} bench(?: dar ul qaza)?)?$/.exec(court);
  if(bare)return "high:"+seats[bare[1]];
  if (aliases[court]) return `high:${aliases[court]}`;
  if (/high court/.test(court)) {
    if(/\bindia\b/.test(court)){
      const indian=/madras|bombay|calcutta|allahabad|andhra pradesh|kerala|mysore|madhya pradesh|gujarat|patna|orissa|delhi|assam|maharashtra|chandigarh|punjab and haryana/.exec(court)?.[0];
      return "high:india:"+(indian||"unspecified").replace(/ /g,"-");
    }
    const seat = /lahore|sindh|karachi|islamabad|peshawar|balochistan|quetta|azad|kashmir|ajk|dacca|dhaka|east pakistan/.exec(court)?.[0];
    return `high:${seat === "karachi" ? "sindh" : seat === "quetta" ? "balochistan" : ["azad", "kashmir", "ajk"].includes(seat || "") ? "ajk" : ["dacca", "dhaka", "east pakistan"].includes(seat || "") ? "dhaka" : seat || "unspecified"}`;
  }
  if (/tribunal|labou?r court/.test(court)) {
    const kind = /service|customs|labou?r|tax|banking|election/.exec(court)?.[0]?.replace("labor", "labour");
    if (!kind) return null;
    const seat = /federal|punjab|sindh|balochistan|khyber pakhtunkhwa/.exec(court.replace(/\bsind\b/g,"sindh").replace(/\bn\s*w\s*f\s*p\b/g,"khyber pakhtunkhwa"))?.[0] || "unspecified";
    return `${kind}-${/tribunal/.test(court) ? "tribunal" : "court"}:${seat}`;
  }
  return null;
}


export function matchesRequestedCourt(actual: string, requested: string): boolean {
  const wanted = courtIdentity(requested);
  const found = courtIdentity(actual);
  if (wanted && wanted !== "high:unspecified") return found === wanted;
  return actual.toLowerCase().includes(requested.toLowerCase());
}


/** Preserve the court qualifier that year/journal/page parsing deliberately omits. */
export function citationCourtQualifier(raw: string): string | null {
  const parsed = parseCitation(raw, IDENTITY_JOURNALS);
  if (!parsed) return null;
  if(parsed.journal==="PLD"&&/\bREV\.?\b/i.test(raw.replace(/P\s*L\s*D/gi,"PLD")))return "revenue:unspecified";
  const neutralCourts: Record<string, string> = { LHC: "high:lahore", SHC: "high:sindh", IHC: "high:islamabad", PHC: "high:peshawar", BHC: "high:balochistan", AJKHC: "high:ajk", FSC: "shariat:federal", SCP: "supreme:pakistan" };
  if (neutralCourts[parsed.journal]) return neutralCourts[parsed.journal];
  const text = raw.toUpperCase().replace(/\./g, "").replace(/([A-Z])(\d)|(\d)([A-Z])/g, "$1$3 $2$4").replace(/[-_()[\],]/g, " ");
  if (/\bTRIB(?:UNAL)?\b/.test(text)) return "tribunal:unspecified";
  const year = new RegExp(`\\b${parsed.year}\\b`).exec(text);
  if (!year) return null;
  const afterYear = text.slice(year.index + year[0].length)
    .replace(new RegExp(`\\b${parsed.journal.split("").join("\\s*")}\\b`, "g"), " ")
    .replace(/\bA\s*J\s*&?\s*K\b/g, "AJK").replace(/\b([LISPB])\s*H\s*C\b/g, "$1HC")
    .replace(/\bF\s*S\s*C\b/g, "FSC").replace(/\bF\s*C\b/g, "FC")
    .replace(/\bS\s*C\b/g, "SC").replace(/\bSC\s*AJK\b/g, "SC AJK");
  const page = new RegExp(`\\b${parsed.page}\\b`).exec(afterYear);
  if (!page) return null;
  const suffix = afterYear.slice(page.index + page[0].length).trim();
  const suffixIsCourt = courtIdentity(suffix) || /^(?:AJK|LAHORE|LAH|SINDH|KARACHI|KAR|ISLAMABAD|PESHAWAR|PESH|BALOCHISTAN|QUETTA|DACCA|DHAKA)$/.test(suffix);
  const qualifier = `${afterYear.slice(0, page.index)} ${suffixIsCourt ? suffix : ""}`;
  const ajk = /\b(?:AJK|AZAD|KASHMIR)\b/.test(qualifier);
  if(/\bPRIVY\s*COUNCIL\b/.test(qualifier))return "privy-council:unspecified";
  if (/\b(?:SUPREME\s+COURT|SC)\b/.test(qualifier)) return /\bIND(?:IA)?\b/.test(qualifier) ? "supreme:india" : ajk ? "supreme:ajk" : "supreme:pakistan";
  if (/\b(?:FEDERAL\s+SHARIAT|FSC)\b/.test(qualifier)) return "shariat:federal";
  if (/\bFEDERAL\s+CONSTITUTIONAL\s+COURT\b/.test(qualifier)) return "constitutional:federal";
  if (/\b(?:FEDERAL\s+COURT|FC)\b/.test(qualifier)) return "federal:pakistan";
  if (ajk) return /\b(?:HIGH\s+COURT|AJKHC)\b/.test(qualifier) ? "high:ajk" : "region:ajk";
  const seats: [RegExp, string][] = [
    [/\b(?:LHC|LAHORE|LAH|MULTAN|RAWALPINDI|BAHAWALPUR)\b/, "lahore"],
    [/\b(?:SHC|SINDH|SIND|KARACHI|KAR|HYDERABAD|SUKKUR)\b/, "sindh"],
    [/\b(?:IHC|ISLAMABAD)\b/, "islamabad"],
    [/\b(?:PHC|PESHAWAR|PESH|ABBOTTABAD)\b/, "peshawar"],
    [/\b(?:BHC|BALOCHISTAN|QUETTA)\b/, "balochistan"],
    [/\b(?:DACCA|DHAKA)\b/, "dhaka"],
  ];
  const seat = seats.find(([pattern]) => pattern.test(qualifier));
  return seat ? `high:${seat[1]}` : /\bHIGH\s+COURT\b/.test(qualifier) ? "high:unspecified" : null;
}


export function citationMatchesCourt(raw: string, court: string | null | undefined): boolean {
  const actual = courtIdentity(String(court || ""));
  return splitCitations(raw).every(part => {
    // SCMR includes reprinted Privy Council decisions with their own printed court label.
    if (parseCitation(part, IDENTITY_JOURNALS)?.journal === "SCMR" && actual && !actual.startsWith("supreme:") && actual !== "privy-council:unspecified") return false;
    const requested = citationCourtQualifier(part);
    return !requested || requested === actual || (requested === "region:ajk" && !!actual?.endsWith(":ajk"))
      || (requested === "high:unspecified" && !!actual?.startsWith("high:"))
      || (requested === "revenue:unspecified" && /^(?:revenue-board|financial-commissioner|revenue-decision):/.test(actual||""))
      || (requested === "tribunal:unspecified" && /\btribunal\b/i.test(String(court || "")));
  });
}


/** Preserve publisher sections. Unknown labels match literally, never by guessed meaning. */
export function citationSection(raw: string): string | null {
  const part = splitCitations(String(raw || ""))[0] || "";
  const parsed = parseCitation(part, IDENTITY_JOURNALS);
  if (!parsed) return null;
  const marked=/\[\s*M\s*\]/i.exec(part);
  if(marked&&parsed.journal==="CLR"){
    const base=citationSection(part.slice(0,marked.index)+part.slice(marked.index+marked[0].length));
    return base!==null?["prefix:m",base].filter(Boolean).join(":"):null;
  }
  const numbered=/\(\s*([1-9][0-9]?)\s*\)\s*$/.exec(part);
  if(numbered){
    const base=citationSection(part.slice(0,numbered.index));
    return base!==null&&!base.includes("item:")?[base,"item",numbered[1]].filter(Boolean).join(":"):null;
  }
  let text = part.toUpperCase().replace(/\./g, "").replace(/[()[\],]/g, " ")
    .replace(/([A-Z])(\d)|(\d)([A-Z])/g, "$1$3 $2$4");
  for (const token of ["AJK", "AJKHC", "DACCA", "DHAKA", "FSC", "FC", "LHC", "SHC", "IHC", "PHC", "BHC", "SCP"]) {
    if (token !== parsed.journal) text = text.replace(new RegExp(`\\b${token}\\b`, "g"), " ");
  }
  text = text.replace(/\b(?:AZAD\s+(?:JAMMU\s+AND\s+)?KASHMIR|EAST\s+PAKISTAN)\b/g, " ");
  let normalized = normalizeCitation(text)[0].replace(/[^A-Z0-9]/g, "");
  normalized = normalized.replace(String(parsed.year), "");
  if (!normalized.startsWith(parsed.journal)) return null;
  const qualifier = normalized.slice(parsed.journal.length).replace(new RegExp(`0*${parsed.page}(?!\\d)`), "");
  if (!qualifier || ["DB", "SB"].includes(qualifier)) return "";
  if (["CIV", "CIVIL", "CIVILCASES"].includes(qualifier)) return "civil";
  if (["CR", "CRL", "CRC", "CRIM", "CRIMINAL", "CRIMINALCASES"].includes(qualifier)) return "criminal";
  if (["TRIB", "TRIBUNAL"].includes(qualifier)) return "tribunal";
  return /^[A-Z]+$/.test(qualifier) ? `literal:${qualifier.toLowerCase()}` : null;
}


export function isReportedCitation(raw: string, known = IDENTITY_JOURNALS): boolean {
  const part = splitCitations(String(raw || ""))[0] || "";
  const parsed = parseCitation(part, known);
  const compact = part.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const prefixes=parsed?[String(parsed.year)+parsed.journal,parsed.journal+parsed.year,...(parsed.journal==="PLD"?["PLDREV"+parsed.year]:[]),...(parsed.journal==="CLR"?[parsed.year+"MCLR","MCLR"+parsed.year]:[])]:[];
  return Boolean(parsed && prefixes.some(prefix => compact.startsWith(prefix)));
}


function citationSectionsCompatible(requested:string|null,source:string|null):boolean {
  return requested===source || (!requested && !source?.startsWith("prefix:") && !source?.startsWith("literal:rev"));
}


export function citationIdentifiesJudgment(raw: string, record: { citation: string; court?: string | null; opening?: string | null; title?: string; textStatus?: string | null }): boolean {
  const expected = parseCitation(raw, IDENTITY_JOURNALS), actual = parseCitation(record.citation, IDENTITY_JOURNALS);
  if (!(expected && actual && citationMatchesCourt(raw, record.court))) return false;
  if(citationCourtQualifier(raw)){
    const sourceCourt=record.opening?readJudgmentHeader(record.opening).court:undefined;
    if(!sourceCourt||!citationMatchesCourt(raw,sourceCourt))return false;
  }
  const requested = citationSection(raw), stored = citationSection(record.citation);
  if (requested === null) return false;
  if (expected.year !== actual.year || expected.journal !== actual.journal || expected.page !== actual.page) {
    if (!record.opening || !citationCanLinkDirectly(raw)
      || assessJudgmentIdentity({ ...record, textStatus: record.textStatus || "unknown" }).textIntegrity !== "own") return false;
    const reported = splitCitations(readJudgmentHeader(record.opening).reported || "");
    const matches = (part: string, citation: typeof expected, section: string | null) => {
      const parsed = parseCitation(part, IDENTITY_JOURNALS);
      return parsed && parsed.year === citation.year && parsed.journal === citation.journal && parsed.page === citation.page
        && citationSection(part) === section && citationMatchesCourt(part, record.court);
    };
    return reported.some(part => matches(part, actual, stored)) && reported.some(part => matches(part, expected, requested));
  }
  if (citationSectionsCompatible(requested,stored)) return true;
  if (!record.opening) return false;
  if (assessJudgmentIdentity({ ...record, textStatus: record.textStatus || "own" }).textIntegrity !== "own") return false;
  return splitCitations(readJudgmentHeader(record.opening).reported || "").some(part => {
    const parsed = parseCitation(part, IDENTITY_JOURNALS);
    return parsed && parsed.year === expected.year && parsed.journal === expected.journal && parsed.page === expected.page
      && citationSection(part) === requested && citationMatchesCourt(part, record.court);
  });
}


/** Prefer complete header parties only after confirming the record's identity. */
export function judgmentDisplayTitle(record: { citation: string; title: string; court?: string | null; opening?: string | null; textStatus?: string | null; textTrueCitation?: string | null }): string {
  return assessJudgmentIdentity(record).textIntegrity === "own" ? readJudgmentHeader(record.opening || "").title || record.title || "Party names unavailable" : record.title;
}


/** PLD page numbers repeat between court sections. */
export function citationCanLinkDirectly(raw: string): boolean {
  return citationSection(raw) !== null && (parseCitation(raw, IDENTITY_JOURNALS)?.journal !== "PLD" || Boolean(citationCourtQualifier(raw)));
}



function validDocket(value: string, labelled=false): string | null {
  const s=value.replace(/[\u2010-\u2015\u2212]/g,"-").replace(/\s+/g," ").split(/,?\s*(?:decided|dated)\b/i)[0].trim();
  if(s.length>200||(s.match(/\d+/g)||[]).length<2||(!/\b(?:19|20)\d{2}\b/.test(s)&&!(labelled&&/(?:\/|of\s+)\d{2}\b/i.test(s)))||(!labelled&&!/(?:petition|appeal|reference|application|suit|case|I\s*\.\s*T\s*\.\s*A|W\.?\s*P\.?|Cr\.?\s*A\.?)/i.test(s)))return null;
  if(/JUDGMENT|Reported\s+As|Result\s*:|Honou?rable|\b(?:held|observed)\s+that/i.test(s))return null;
  return s;
}



export function judgmentSourceText(value:string):string {
  let text=String(value||"").trim();
  for(let layer=0;layer<=8;layer++){
    const split=/\n[ \t]*={20,}[ \t]*\r?\n/.exec(text);
    const cover=split?text.slice(0,split.index):text;
    if(!(/(?:^|\n)CASE\s*:/im.test(cover)&&/(?:^|\n)TITLE\s*:/im.test(cover)&&/(?:^|\n)COURT\s*:/im.test(cover)))return text;
    if(!split&&!/^(?:CASE|CITATION)[ \t]*:/i.test(text))return text;
    // An incomplete import wrapper cannot authenticate its own copied labels.
    if(!split||layer===8)return "";
    text=text.slice(split.index+split[0].length).trim();
  }
  return "";
}


/** Read identity fields from text/Markdown without changing the stored judgment. */
export function readJudgmentHeader(text: string): { title?: string; reported?: string; court?: string; docket?: string } {
  const header = judgmentSourceText(text).slice(0, 16000)
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, "").replace(/\*\*/g, "").replace(/[\u2010-\u2015\u2212]/g,"-");
  const headingStop=/(?:^|\n)[ \t]*(?:(?:J[ \t]*U[ \t]*D[ \t]*G[ \t]*M[ \t]*E[ \t]*N[ \t]*T|ORDER)[ \t]*$|\([a-z]\)[ \t]|[-—–‑]{2,}(?![-—–‑])(?![ \t]*(?:Petitioners?|Appellants?|Applicants?|Respondents?|Defendants?|Opponents?|Plaintiffs?)\b)[A-Za-z])/im.exec(header);
  const docketHeading=header.slice(0,Math.min(headingStop?.index??2500,2500));

  let title = header.match(/(?:^|\n)\s*Title\s*:\s*([\s\S]*?)(?=\s*(?:Case\s+No\.?|Date\s+of\s+Judgment|Reported\s+As|Result|Court(?:\s+Name)?|CITATION|DOCKET|BENCH|JUDGES?|DECISION\s+DATE|SOURCE\s+URL)\s*:)/i)?.[1]
    ?.replace(/\bJUDGMENT\b[\s\S]*$/i, "").trim();


  // Wrapped party names end at explicit role labels before the case narrative.
  if(!title) {
    const first=header.slice(0,3500).replace(/[\u2010-\u2015\u2212]/g,"-");
    const versus=/\n\s*(?:Versus|Vs?\.?|V\s*\/\s*S\.?|V[ \t]*E[ \t]*R[ \t]*S[ \t]*U[ \t]*S)\s*\n/i.exec(first);
    if(versus) {
      let left=first.slice(0,versus.index).trim();
      const judge=/(?:^|\n)[ \t]*(?:Before|Present)\b[\s\S]{1,650}?\b(?:JJ?\.?|C\.?[ \t]*J\.?|Members?|Chairman|Presiding\s+Officer|Commissioners?)[ .,\t]*(?:\r?\n)/i.exec(left+"\n");
      const revenueJudge=/(?:^|\n)[ \t]*(?:Before|Present)\b[\s\S]{1,450}?\bMembers?(?:[ \t]*\([^)\n]{1,80}\))?[\s,]*Board\s+of\s+Revenue(?:[ \t,]+(?:West[ \t]+Pakistan|Punjab|Sindh?))?[ \t]*\r?\n/i.exec(left+"\n");
      const panelJudge=revenueJudge&&(!judge||/\bMembers?[ .,\t]*\r?\n$/i.test(judge[0]))?revenueJudge:judge;
      if(panelJudge)left=left.slice(panelJudge.index+panelJudge[0].length).trim();
      const suffix=/[-]+\s*(?:Petitioners?|Appellants?|Applicants?|Complainants?)\s*$/i.exec(left);
      const right=first.slice(versus.index+versus[0].length);
      const end=/[-]+\s*(?:Respondents?|Defendants?|Opponents?)\b/i.exec(right.slice(0,400));
      if(suffix && end) {
        const a=left.slice(0,suffix.index).trim().split(/\n\s*\n/).at(-1)?.replace(/\s+/g," ").trim();
        const b=right.slice(0,end.index).replace(/\s+/g," ").trim();
        if(a&&b&&a.length<=220&&b.length<=300&&!/\b(?:Before|Present|Judgment|Case\s+No)\b|\b(?:19|20)\d{2}\b/i.test(a))title=a+" vs "+b;
      }
    }
  }

  // Role labels bound the printed parties. Do not consume the headnotes or body.
  if (!title) {
    const printed = header.slice(0,3500).match(/\n([^\n]{2,180}?)[ \t]*[-—–][ \t]*(?:Petitioners?|Appellants?|Applicants?)[ \t]*\n\s*Versus\s*\n([\s\S]{2,250}?)[ \t]*[-—–][ \t]*Respondents?\b/i);
    if (printed && /[A-Za-z]{2}/.test(printed[1])) title = printed[1].trim()+" vs "+printed[2].replace(/\s+/g," ").trim();
  }


  if(!title&&!/\n\s*(?:Versus|Vs?\.?|V\s*\/\s*S\.?|V[ \t]*E[ \t]*R[ \t]*S[ \t]*U[ \t]*S)\s*\n/i.test(docketHeading)) {
    const paragraphs=docketHeading.split(/\n\s*\n/);
    for(const paragraph of paragraphs) {
      const one=paragraph.trim().replace(/\s+/g," ");
      if(one.length<12||one.length>450||/\b(?:petition|appeal|case|held|decided|learned|counsel|judgment|relied|reported|citation|advocate|ordinance|section)\b/i.test(one)||/\b(?:19|20)\d{2}\b/.test(one))continue;
      if(!one.includes("\n")&&/\s+(?:v(?:s)?\.?|v\/s|v[ \t]*e[ \t]*r[ \t]*s[ \t]*u[ \t]*s)\s+/i.test(one)){title=one;break;}
    }
  }

  // Reporter HTML collapses paragraph boundaries but keeps the judge/caption/docket order.
  if(!title) {
    const first=header.slice(0,3500).replace(/[\u2010-\u2015\u2212]/g,"-");
    const versus=/\n\s*(?:Versus|Vs?\.?|V\s*\/\s*S\.?)\s*\n/i.exec(first);
    if(versus){
      let a=first.slice(0,versus.index).trim(),b=first.slice(versus.index+versus[0].length);
      const judge=/(?:^|\n)[ \t]*(?:Before|Present)\b[\s\S]{1,650}?\b(?:JJ?\.?|Members?|Chairman|Presiding\s+Officer|Commissioners?)[ .,\t]*(?:\r?\n)/i.exec(a+"\n");
      if(judge)a=a.slice(judge.index+judge[0].length).trim();
      else a=a.split(/\n\s*\n/).at(-1)||"";
      a=a.replace(/[-]+\s*(?:Petitioners?|Appellants?|Applicants?|Complainants?|Plaintiffs?)\s*$/i,"").replace(/\s+/g," ").trim();
      b=b.split(/\n[ \t]*(?:(?:(?:[A-Z]\.[ \t]*){1,5}[A-Z]?\.?s?\.?|W\.?[ \t]*P\.?|C\.?[ \t]*P\.?|I\.?[ \t]*T\.?[ \t]*A\.?|Crl\.?[ \t]*Misc\.?|(?:Writ|Civil|Criminal|Constitutional|Service|Tax)[ \t\r\n]+(?:Petition|Appeal|Reference)|Appeal|Petition|Reference|Complaint|Suit|Case|Review|Appellate[ \t]+Side)[^\n]{0,40}\bNo\.?|(?:Appeal|Writ|Civil|Criminal|Service)\s*\n|(?:J\s*U\s*D\s*G\s*M\s*E\s*N\s*T|ORDER)\b)/i)[0]
        .replace(/[-]+\s*(?:Respondents?|Defendants?|Opponents?)\b[\s\S]*$/i,"").replace(/\s+/g," ").trim();
      if(a&&b&&a.length<=300&&b.length<=400&&!/\b(?:Before|Present|Reported|Judgment)\b|\b(?:19|20)\d{2}\b/i.test(a+" "+b))title=a+" vs "+b;
    }
  }

  // Printed reporter pages often use a standalone Versus instead of labelled metadata.
  if (!title) {
    const opening = header.slice(0, 3500);
    const versus = /\n\s*(?:Versus|Vs?\.?|V\s*\/\s*S\.?|V[ \t]*E[ \t]*R[ \t]*S[ \t]*U[ \t]*S)\s*\n/i.exec(opening);
    if (versus) {
      const petitioner = opening.slice(0, versus.index).trim().split(/\n\s*\n/).at(-1)
        ?.replace(/^Before[\s\S]*?\bMembers?\b\s*/i, "").trim();
      const respondent = opening.slice(versus.index + versus[0].length).trim().split(/\n\s*\n/)[0];
      if (petitioner && respondent) title = `${petitioner} vs ${respondent}`;
    }
  }
  let reported:string|undefined;
  {
    const leadingBoundary=/(?:^|\n)[ \t]*(?:Before|Present|Title\s*:|Court Name\s*:|JUDGMENT|ORDER)\b/i.exec(header)?.index;
    const leading=header.slice(0,Math.min(leadingBoundary??1200,1200));
    const lines=leading.split(/\r?\n/).slice(0,12).map(line=>line.trim()).filter(Boolean);
    outer:for(let i=0;i<lines.length;i++)for(let span=1;span<=4&&i+span<=lines.length;span++){
      const candidate=lines.slice(i,i+span).join(" ");
      if(candidate.length>140||/\b(?:Before|Present|Title|Judge|Judgment)\b|[\[\]]/i.test(candidate.replace(/\[\s*M\s*\]/gi,"")))continue;
      const compact=candidate.toUpperCase().replace(/[^A-Z0-9]/g,"");
      const parsed=parseCitation(candidate,IDENTITY_JOURNALS);
      if(parsed&&compact.split(parsed.journal).length===2&&isReportedCitation(candidate)&&citationSection(candidate)!==null){
        reported=candidate;break outer;
      }
    }
  }
  if(!reported)reported=reportedCitationHeader(header.slice(0,4000));
  if(title && /(?:^\s*(?:in\s+the\s+matter\s+of|in\s+re)\s*:|:\s*in\s+the\s+matter\s+of\s+(?:vs?\.?|versus)\s+(?:NOT|N\/A|NIL|NONE|UNKNOWN)\s*$)/i.test(title))title=title.replace(/\s+(?:vs?\.?|versus)\s+(?:NOT|N\/A|NIL|NONE|UNKNOWN)\s*$/i,"").trim();
  if(title)title=title.replace(/\bV[ \t]+E[ \t]+R[ \t]+S[ \t]+U[ \t]+S\b|\bv[ \t]*\/[ \t]*s\b/gi,"vs").replace(/\s+/g," ").trim();
  if(title && !(validDocket(title,true)&&!/\s+(?:vs?\.?|versus)\s+/i.test(title)) && (!titleParties(title) || /\b(?:JUDGMENT|Reported\s+As|Case\s+No)\b|Honou?rable\s+Justice|\b(?:reliance\s+(?:is|was)\s+placed|dictum\s+laid\s+down|(?:this|the)\s+court\s+(?:held|observed)|(?:held|observed)\s+that)\b/i.test(title)))title=undefined;
  const flatSheet=/^[\s\S]{0,140}?(?:JUDGMENT|ORDER)\s+SHEET\s+(?:IN\s+THE\s+)?(?:LAHORE|ISLAMABAD|SINDH|PESHAWAR|BALOCHISTAN)\s+HIGH\s+COURT/i.test(header.slice(0,400));
  const flatCaseArea=header.slice(0,1000).split(/Date\s+of\s+(?:hearing|judgment)|\bJUDGMENT\b(?!\s+SHEET)|\bORDER\b(?!\s+SHEET)/i)[0];
  const flatDocket=flatSheet?flatCaseArea.match(/\b((?:(?:[A-Z]\.[ \t]*){1,5}[A-Z]?\.?|ICA|PTR|ITR|STR|CM|CMA|Crl\.[ \t]*(?:Appeal|Revision|Petition)|W\.?[ \t]*P\.?|C\.?[ \t]*R\.?|C\.?[ \t]*P\.?|R\.?[ \t]*[SF]\.?[ \t]*A\.?|F\.?[ \t]*A\.?[ \t]*O\.?|Crl\.[ \t]*Misc\.|(?:High[ \t]+Court|Intra[ -]Court|Criminal|Civil|Writ|Constitutional|Service)[ \t]+(?:Appeal|Revision|Petition|Reference))[ \t]*No[.:]?[ \t]*[^\n]{0,35}?(?:of[ \t]+|\/)[ \t]*(?:19|20)\d{2}(?:\/[A-Z]{2,5})?)(?=[\s.,;)]|$)/i)?.[1]:undefined;
  const resultField=/(?:^|\n)[ \t]*Result[ \t]*:/i.exec(header.slice(0,4000));
  const labelledArea=/^(?:Court Name|Court)[ \t]*:/i.test(header)&&resultField?header.slice(0,resultField.index+resultField[0].length):docketHeading;
  const wrappedDocket=labelledArea.match(/(?:^|\n)\s*(?:Case\s+No\.?|DOCKET)\s*:[ \t]*([\s\S]{3,300}?)(?=\n\s*(?:Date\s+of\s+(?:Judgment|Hearing)|Reported\s+As|Result|Court(?:\s+Name)?|Title|Judge(?:s|\(s\))?)\s*:|\n\s*(?:JUDGMENT|ORDER)\b)/i)?.[1]?.replace(/\s+/g," ").trim();
  const printedVersus=/\n\s*(?:Versus|Vs?\.?)\s*\n/i.exec(docketHeading);
  const captionTail=printedVersus?docketHeading.slice(printedVersus.index+printedVersus[0].length,printedVersus.index+printedVersus[0].length+550)
    .split(/\n\s*\([a-z]\)|\n[ \t]*[-—–‑]{2,}(?![-—–‑])(?![ \t]*(?:Respondents?|Defendants?|Opponents?)\b)|\n[^\n]{0,100}\b(?:Act|Code|Ordinance|Rules)\s*[([]/i)[0]:"";
  const printedDocket=captionTail.match(/(?:^|\n)[ \t]*((?:Appeals?|Petitions?|Revisions?|Applications?|Suits?|Cases?)\s+No(?:s)?[.:]?[ \t]*[^\n]{0,60}?(?:of\s+|\/)[ \t]*(?:19|20)\d{2}(?:-[0-9]{2,4})?(?:\/[A-Z]{2,5})?)(?![0-9A-Za-z/-])/i)?.[1];
  const rawDocket=flatDocket || (wrappedDocket&&validDocket(wrappedDocket,true)?wrappedDocket:undefined) || labelledArea.match(/(?:^|\n)\s*(?:Case\s+No\.?|DOCKET)\s*:[ \t]*([^\r\n]{3,200})/i)?.[1]
    || docketHeading.match(/(?:^|\n)[ \t]*((?:High[ \t]+Court[ \t]+Appeal|Intra[ -]Court[ \t]+Appeal|I\.?[ \t]*T\.?[ \t]*A\.?|E\.?[ \t]*D\.?[ \t]*A\.?|C\.?[ \t]*R\.?|R\.?[ \t]*F\.?[ \t]*A\.?|F\.?[ \t]*A\.?[ \t]*O\.?|S\.?[ \t]*T\.?[ \t]*A\.?|W\.?[ \t]*P\.?|Crl\.?[ \t]*Misc\.?|C\.?[ \t]*P\.?|Complaint|Reference|(?:Sales[ \t]+Tax|Income[ -]tax|Civil|Criminal|Service|Constitution(?:al)?|Writ)[ \t\r\n]+(?:Appeal|Petition|Reference|Application|Suit|Case|Rule|Misc(?:ellaneous)?\.?))[^\n]{0,65}\s*\bNo\.?[\s\S]{1,90}?(?:\bof\s+|\/)(?:19|20)\d{2}(?:-[0-9]{2,4})?(?:\/[A-Z]{2,5})?)(?![0-9A-Za-z/-])/i)?.[1] || printedDocket;
  // Standalone case-number lines immediately below an official High Court heading.
  // Stop at the first counsel, parties or narrative boundary. Never read a cited case.
  const nativeHeading=/^(?:[^\n]{0,80}\n){0,6}[ \t]*IN THE (LAHORE HIGH COURT|ISLAMABAD HIGH COURT|HIGH COURT OF SINDH)(?: AT KARACHI|,? (?:LAHORE|ISLAMABAD))?[, .\t]*\n/i.exec(header.slice(0,450));
  let nativeNumber:string|undefined;
  if(nativeHeading && !reported && nativeHeading[0].split(/\n/).slice(0,-2).every(line=>/^(?:\d+|Stereo\.[ \w.-]+|Form No[.:][ \w.\/-]+|(?:JUDGMENT|ORDER) SHEET\.?)?$/i.test(line.trim()))){
    for(const line of header.slice(nativeHeading[0].length).split("\n").slice(0,10)){
      const s=line.trim();
      if(!s||/^(?:(?:LAHORE|ISLAMABAD|KARACHI)|JUDICIAL DEPARTMENT|JUDGMENT|ORDER SHEET|MULTAN BENCH, MULTAN)[., ]*$/i.test(s))continue;
      if(/^(?:Jail Appeal|Civil Revision(?: Application)?|C\.R\.|H\.C\.A\.|Cr\. (?:Bail|Misc\.) (?:Application|Appln\.)|(?:First|2nd|Regular (?:First|Second)) Appeal|TR \(PRA\)|I\.?C\.?A\.?|Writ-Petition|Civil Original Suit|C\.P\.|COS|W\.P\.|PSLA\.|Criminal Misc\.|Crl\. Rev\.|Customs Reference|Objection Case)\s*No\.?\s*(?:[A-Z]-)?\d+(?:-[A-Z]+)?(?:\s+of\s+|[-/])(?:19|20)\d{2}\.?$/i.test(s))nativeNumber=s.replace(/\.$/,"");
      break;
    }
  }
  const docket=(nativeHeading&&!nativeNumber&&!reported&&/^Cr[.] (Bail|Misc)/i.test(rawDocket||""))?undefined:(rawDocket?validDocket(rawDocket,true):undefined) || (nativeNumber?validDocket(nativeNumber,true):undefined);
  if(!title && docket)title=docket;
  const judgeBoundary=/(?:^|\n)[ \t]*(?:Before|Present)\b/i.exec(header)?.index;
  const courtHeading=header.slice(0,Math.min(judgeBoundary??1800,1800));
  const court = courtHeading.match(/(?:^|\n)\s*(?:Court Name|COURT)\s*:[ \t]*([^\r\n]+)/i)?.[1]?.split(/\s+(?:CASE NO|DECISION DATE|CASE DETAILS|SOURCE URL)\s*:/i)[0];
  const courtLabels=[
    ...courtHeading.matchAll(/(?:^|\n)\s*\[([^\]]{3,180})\]/g),
    ...courtHeading.matchAll(/(?:^|\n)\s*\(([^\(\)]{3,180})\)/g),
    ...courtHeading.matchAll(/(?:^|\n)\s*\(([^\]\(\)]{3,180})\]/g),
    ...courtHeading.matchAll(/(?:^|\n)\s*\[([^\]\(\)]{3,180})\)/g),
    ...courtHeading.matchAll(/(?:^|\n)\s*[\[(]([^\]\)]{3,180})\s*$/g),
    ...courtHeading.matchAll(/(?:^|\n)([A-Za-z][A-Za-z \t\r\n',.-]{2,160})[\])]/g),
  ].map(match=>match[1].replace(/\s+/g," ").trim());
  const bracketCourt=courtLabels.find(label=>!/^(?:See|cf\.?|Note|On\s+appeal|Against|Appeal\s+(?:from|against))\b/i.test(label)&&/Court|Tribunal|Commission|Ombudsman|Board\s+of\s+Revenue|Shariat\s+Appellate\s+Bench|Chancery\s+Division|Privy\s+Council|House\s+of\s+Lords|Judicial\s+Committee|Employees'?[\s\S]{0,70}\bInstitution\b|\b(?:Madras|Bombay|Calcutta|Allahabad|Andhra\s+Pradesh|Kerala|Mysore|Madhya\s+Pradesh|Gujarat|Patna|Orissa|Delhi|Assam|Maharashtra|Chandigarh|Punjab)\b[\s\S]{0,35}\bInd(?:ia)?\b|Lahore|Sindh?|Karachi|Peshawar|Islamabad|Balochistan|Baluchistan|Quetta|Dacca|Dhaka|Baghdad[\W_]*(?:ul[\W_]*)?Jadid/i.test(label));

  const flatCourt=flatSheet?header.slice(0,400).match(/(?:IN[ \t]+THE[ \t]+)?((?:LAHORE|ISLAMABAD|SINDH|PESHAWAR|BALOCHISTAN)[ \t]+HIGH[ \t]+COURT)\b/i)?.[1]:undefined;
  const official=courtHeading.match(/(?:^|\n)[ \t]*(?:IN[ \t]+THE[ \t]+)?((?:ISLAMABAD|LAHORE|SINDH|PESHAWAR|BALOCHISTAN)[ \t]+HIGH[ \t]+COURT|SUPREME[ \t]+COURT[ \t]+OF[ \t]+PAKISTAN|HIGH[ \t]+COURT[ \t]+OF[ \t]+(?:SINDH|BALOCHISTAN|PESHAWAR))(?:[ \t]*,[ \t]*(?:AT[ \t]+)?(?:ISLAMABAD|LAHORE|KARACHI|PESHAWAR|QUETTA))?[, .\t]*(?:\r?\n|$)/i)?.[1];
  const revenueHeading=citationCourtQualifier(reported||"")==="revenue:unspecified"?header.slice(0,800).match(/(?:Before|Present)\b[\s\S]{0,160}?\b((?:Board\s+of\s+Revenue|Financial\s+Commissioner)(?:[\s,]+(?:West\s+Pakistan|Punjab|Sindh?)\b)?)/i)?.[1]?.replace(/\s+/g," ").trim():undefined;
  const panelSource=judgeBoundary!==undefined&&judgeBoundary<800?header.slice(judgeBoundary,judgeBoundary+800):"";
  const judicialEnd=/\b(?:JJ?\.?|C\.?[ \t]*J\.?)[ .,\t]*\r?\n/i.exec(panelSource);
  const panelArea=(judicialEnd?panelSource.slice(0,judicialEnd.index+judicialEnd[0].length):panelSource).replace(/\s+/g," ");
  const firstParty=(title||"").split(/\s+(?:vs?\.?|versus)\s+/i)[0].trim();
  const partyAt=firstParty?panelArea.toLowerCase().indexOf(firstParty.toLowerCase()):-1;
  const panel=partyAt>0?panelArea.slice(0,partyAt):"";
  const panelForum=panel.match(/\bMembers?\b.{0,100}?\b((?:(?:West Pakistan|Punjab|Sindh?) )?Board of Revenue(?:[,\s]+(?:West Pakistan|Punjab|Sindh?)\b)?)/i)?.[1]
    || panel.match(/\b(Financial Commissioner(?:[,\s]+(?:West Pakistan|Punjab|Sindh?)\b)?)/i)?.[1];
  const panelRegion=courtLabels.find(label=>/^(?:Punjab|Sindh?|West Pakistan)$/i.test(label));
  const panelCourt=panelForum?[panelForum.trim(),panelRegion&&!/\b(?:Punjab|Sindh?|West Pakistan)\b/i.test(panelForum)?panelRegion:undefined].filter(Boolean).join(" "):undefined;
  const decidingPanel=!court&&!official&&!flatCourt&&(!bracketCourt||/^(?:Punjab|Sindh?|West Pakistan)$/i.test(bracketCourt))?panelCourt:undefined;
  const seats:Record<string,string>={"supreme:india":"Supreme Court of India","constitutional:federal":"Federal Constitutional Court","privy-council:unspecified":"Privy Council","high:lahore":"Lahore High Court","high:sindh":"Sindh High Court","high:peshawar":"Peshawar High Court","high:islamabad":"Islamabad High Court","high:balochistan":"Balochistan High Court","high:dhaka":"Dacca High Court","high:ajk":"Azad Jammu and Kashmir High Court","supreme:pakistan":"Supreme Court of Pakistan","supreme:ajk":"Supreme Court Azad Jammu and Kashmir","shariat:federal":"Federal Shariat Court","federal:pakistan":"Federal Court"};
  const printedCourt=reported?(seats[citationCourtQualifier(reported)||""]||(parseCitation(reported,IDENTITY_JOURNALS)?.journal==="SCMR"?"Supreme Court of Pakistan":undefined)):undefined;
  const historicalSeat=reported&&/\bBaghdad[\W_]*(?:ul[\W_]*)?Jadid\b/i.test(reported)?"Baghdad-ul-Jadid":undefined;
  const contextualRevenue=bracketCourt&&/^(?:Sindh?|Punjab|West\s+Pakistan)$/i.test(bracketCourt)?revenueHeading:undefined;
  const qualifiedBracket=citationCourtQualifier(reported||"")==="revenue:unspecified"&&bracketCourt&&/^(?:Sindh?|Punjab|West\s+Pakistan)$/i.test(bracketCourt)?contextualRevenue:bracketCourt;
  return { title, reported, court: court?.trim()||decidingPanel||qualifiedBracket||official||flatCourt||revenueHeading||printedCourt||historicalSeat||(nativeNumber?nativeHeading?.[1]:undefined), docket:docket||undefined };

}


/** Check internal consistency only; source authenticity still requires independent verification. */
export function assessJudgmentIdentity(record: JudgmentIdentity): JudgmentIntegrity {
  const body = judgmentSourceText(record.opening || "");
  if (record.textStatus === "mislabeled") return {
    textIntegrity: "mislabeled", belongsTo: String(record.textTrueCitation || "").trim() || undefined,
    identityConflict: true,
    textWarning: "The stored text belongs to a different judgment and must not be attributed to this citation.",
  };
  if (body.length < 200) return { textIntegrity: "missing", textWarning: "No usable judgment text is stored for this record." };

  const { title, reported, court: headerCourt, docket } = readJudgmentHeader(body);
  const docketAgrees=!!docket && validDocket(String(record.title||""),true)?.toLowerCase()===docket.toLowerCase();
  const storedParties = titleParties(String(record.title || ""));
  const bodyParties = titleParties(title || "");
  const malformedTitle = /\b(?:JUDGMENT|Reported\s+As|Case\s+No)\b|Honou?rable\s+Justice|(?:^|\s)(?:v(?:s)?\.?|versus)\s+(?:NOT|N\/A|NIL|NONE|UNKNOWN)\s*$|^(?:NOT|N\/A|NIL|NONE|UNKNOWN)\s+(?:v(?:s)?\.?|versus)\s/i;
  // Party-name overlap must not validate a paragraph quoting another case.
  const narrativeTitle = /\b(?:reliance\s+(?:is|was)\s+placed|dictum\s+laid\s+down|(?:this|the)\s+court\s+(?:held|observed)|(?:held|observed)\s+that)\b/i;
  if ([String(record.title || ""), title || ""].some(value => (!docketAgrees && malformedTitle.test(value)) || narrativeTitle.test(value))) return {
    textIntegrity: "unknown", identityConflict: true,
    textWarning: "The case title contains incomplete party names or extraction artifacts; it cannot identify this judgment reliably.",
  };
  const sameParties = docketAgrees || storedParties && bodyParties && storedParties.length === bodyParties.length && storedParties.every((party, index) => {
    const other = bodyParties[index];
    const shorter = party.length <= other.length ? party : other;
    const longer = party.length <= other.length ? other : party;
    if (shorter.length === 1 && longer.length > 1 && shorter[0] === longer.join("")) return true;
    return shorter.every((token) => longer.includes(token));
  });
  if (storedParties && bodyParties && !sameParties) return { textIntegrity: "unknown", identityConflict: true, textWarning: "The stored case title conflicts with the parties named in the judgment text." };

  const expected = parseCitation(String(record.citation || ""), IDENTITY_JOURNALS);
  const declaredParts = splitCitations(String(record.citation || ""));
  if (declaredParts.some(part => isReportedCitation(part) && citationSection(part) === null)) return {
    textIntegrity: "unknown", textWarning: "A publisher qualifier in this citation is not supported; case identity remains unverified.",
  };
  const reportedCitations = splitCitations(reported || "").map(part => ({ parsed: parseCitation(part, IDENTITY_JOURNALS), section: citationSection(part) })).filter(item => item.parsed);
  if (expected && reportedCitations.length && declaredParts.some(part => {
    const parsed = parseCitation(part, IDENTITY_JOURNALS), section = citationSection(part);
    return parsed && !reportedCitations.some(item => item.parsed!.year === parsed.year && item.parsed!.journal === parsed.journal
      && item.parsed!.page === parsed.page && citationSectionsCompatible(section,item.section));
  })) {
    return { textIntegrity: "unknown", identityConflict: true, textWarning: "The stored citation does not match a citation in the judgment header." };
  }
  const court = String(record.court || "").toLowerCase().replace(/\s+/g, " ").trim();
  const bodyCourt = String(headerCourt || "").toLowerCase().replace(/\s+/g, " ").trim();
  if ((court || bodyCourt) && (!citationMatchesCourt(String(record.citation || ""), court || bodyCourt)
    || !citationMatchesCourt(reported || "", court || bodyCourt))) return {
    textIntegrity: "unknown", identityConflict: true,
    textWarning: "The citation's court qualifier conflicts with the judgment's court.",
  };
  if (court && bodyCourt && court !== bodyCourt) {
    const storedCourt = courtIdentity(court);
    const reportedCourt = courtIdentity(bodyCourt);
    if (!storedCourt || !reportedCourt || (storedCourt !== reportedCourt && storedCourt.split(":")[0] === reportedCourt.split(":")[0] && [storedCourt, reportedCourt].some((name) => name.endsWith(":unspecified")))) {
      return { textIntegrity: "unknown", textWarning: "The court names could not be reconciled; case identity remains unverified." };
    }
    if (storedCourt !== reportedCourt) return { textIntegrity: "unknown", identityConflict: true, textWarning: "The stored court conflicts with the judgment header." };
  }

  // Some published decisions withhold party names. Verify their printed report and court, not a fictional title.
  if(!String(record.title||"").trim() && (!title||title===docket) && expected && reportedCitations.length && headerCourt && courtIdentity(headerCourt)
    && body.length>=600 && /^\s*(?:JUDGMENT|ORDER|DECISION)\s*$/im.test(body)) {
    if(record.textStatus!=="own")return {textIntegrity:"unknown",textWarning:"The anonymous reported decision has not been checked."};
    return {textIntegrity:"own",verificationBasis:"reported_citation_court",courtVerified:true,reportedCitationVerified:true};
  }

  // Docket identity can be checked independently when no reported citation can be confirmed.
  if(!String(record.citation||"").trim() && sameParties && docket && headerCourt && court && !reportedCitations.length) {
    if(record.textStatus!=="own")return {textIntegrity:"unknown",textWarning:"The stored judgment text has not been verified for this docket."};
    return {textIntegrity:"own",verificationBasis:"docket_court",docket,reportedCitationVerified:false,courtVerified:true};
  }
  if (!sameParties || !reported || !expected || !reportedCitations.length) return { textIntegrity: "unknown", textWarning: "The citation and case title cannot be confirmed from the judgment header." };
  if (record.textStatus !== "own") return { textIntegrity: "unknown", textWarning: "The stored judgment text has not been verified for this citation." };
  return { textIntegrity: "own", docket:docketAgrees?docket:undefined,courtVerified:!!headerCourt,reportedCitationVerified:!!headerCourt,
    verificationBasis:docketAgrees?(headerCourt?"reported_citation_docket_court":"reported_citation_docket"):headerCourt?"reported_citation_title_court":"reported_citation_title" };
}
export const CITATION_CONTRACT_VERSION=1;
const NEUTRAL_CODES=new Set(["LHC","SHC","IHC","PHC","BHC","SCP","FSC","AJKHC","GBCC"]);
export type CourtDocumentIdentifier={value:string;kind:"court_document_id";origin:"official_court_pdf_url";sourceUrl:string;courtKey:string};
/** Court-file tokens are opaque; unlike report pages, leading zeros are retained. */
export function courtDocumentToken(raw:string):string|null {
 const text=String(raw||"").trim().replace(/([A-Za-z])\./g,"$1").replace(/\s+/g,"").toUpperCase();
 const forward=/^((?:19|20)\d{2})(LHC|SHC|IHC|PHC|BHC|SCP|FSC|AJKHC|GBCC)(\d{1,10})$/.exec(text);
 const inverted=/^(LHC|SHC|IHC|PHC|BHC|SCP|FSC|AJKHC|GBCC)((?:19|20)\d{2})(\d{1,10})$/.exec(text);
 return forward?forward[1]+forward[2]+forward[3]:inverted?inverted[2]+inverted[1]+inverted[3]:null;
}
export function courtDocumentIdentifiers(value:unknown):CourtDocumentIdentifier[] {
 try {
  const u=new URL(String(value||""));
  if(u.protocol!=="https:"||u.username||u.password||(u.port&&u.port!=="443"))return [];
  const hosts:Record<string,[string,string]>={
   "sys.lhc.gov.pk":["high:lahore","/appjudgments/"],"data.lhc.gov.pk":["high:lahore","/appjudgments/"],
   "mis.ihc.gov.pk":["high:islamabad","/attachments/judgements/"],"caselaw.shc.gov.pk":["high:sindh","/caselaw/"]
  };
  const host=hosts[u.hostname.toLowerCase()];if(!host||!u.pathname.startsWith(host[1]))return [];
  const filename=decodeURIComponent(u.pathname.split("/").at(-1)||"");
  if(!/\.pdf$/i.test(filename))return [];
  const token=courtDocumentToken(filename.slice(0,-4));
  if(!token||citationCourtQualifier(token)!==host[0])return [];
  return [{value:token,kind:"court_document_id",origin:"official_court_pdf_url",sourceUrl:u.origin+u.pathname,courtKey:host[0]}];
 }catch{return []}
}
export function citationReferences(value:string) {
 return splitCitations(String(value||"")).map(raw=>{
  const parsed=parseCitation(raw,IDENTITY_JOURNALS),section=citationSection(raw);
  if(!parsed||!isReportedCitation(raw)||section===null)return {raw,kind:"unparsed" as const,key:null};
  const court=citationCourtQualifier(raw);
  return {raw,...parsed,kind:NEUTRAL_CODES.has(parsed.journal)?"neutral" as const:"reported" as const,courtKey:court,section,
   key:JSON.stringify([parsed.year,parsed.journal,parsed.page,court||"",section])};
 });
}
export function citationEvidence(input:{citation?:string;title?:string;court?:string;body?:string;sourceUrl?:string}) {
 const citation=String(input.citation||"").trim(),body=String(input.body||"");
 const header=readJudgmentHeader(body),declared=citationReferences(citation);
 const identity=assessJudgmentIdentity({citation,title:input.title,court:input.court,opening:body,textStatus:"own"});
 const documentIdentity=assessJudgmentIdentity({citation:header.reported||"",title:header.title||"",court:input.court||header.court,opening:body,textStatus:"own"});
 const sourceIdentifiers=courtDocumentIdentifiers(input.sourceUrl);
 const token=courtDocumentToken(citation);
 const identifierMatch=!!token&&sourceIdentifiers.some(id=>id.value===token&&id.courtKey===courtIdentity(header.court||""))&&documentIdentity.textIntegrity==="own"&&documentIdentity.courtVerified===true;
 return {version:CITATION_CONTRACT_VERSION,declared,printed:citationReferences(header.reported||""),header,identity,documentIdentity,sourceIdentifiers,
  referenceCheck:identity.textIntegrity==="own"?"document_heading" as const:identifierMatch?"court_document_identifier" as const:"unverified" as const};
}
