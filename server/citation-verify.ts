import { assessJudgmentIdentity as assessDocketIdentity, readJudgmentHeader as readArchiveHeader, courtIdentity as archiveCourtIdentity } from "./archive-citation-core";
import { legacyCourtDocument } from "./legacy-court-envelope";
import { publicJudgmentReference } from "../shared/public-judgment-reference";
/**
 * Citation verification, shared by the MCP protocol tools (server/mcp-server.ts)
 * and the REST endpoints under /api/mcp/* (server/routes.ts).
 *
 * Both surfaces answer the same questions and must answer them identically:
 * does this citation name a real judgment, and is the text stored under it
 * actually that judgment's own? Keeping two copies is how one of them drifts
 * back to serving another case's judgment as fact.
 */
import { db, dbAvailable } from "./db";
import { judgments, lawJournals } from "@shared/schema";
import { eq, and, sql, isNull, inArray } from "drizzle-orm";
import { formatJudgmentText } from "./lib/judgmentFormatter";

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
const CITATION_JOURNALS = "PLD|SCMR|YLR|MLD|CLC|PLJ|NLR|PCRLJ|PCrLJ|PTCL|PTD|PLCCS|PLC|PSC|ALD|KLR|SLS|GBLR|CLD|AIR";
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
    new RegExp(`\\b(?:19|20)\\d{2}\\s*(?:${CITATION_JOURNALS})\\s*(?:\\([^)]{1,20}\\)\\s*)?\\d{1,5}\\b`, "gi"),
    // journal-first: PLD 2013 SC 793
    new RegExp(`\\b(?:${CITATION_JOURNALS})\\s*(?:19|20)\\d{2}\\s*(?:\\([^)]{1,20}\\)\\s*)?(?:${CITATION_SEATS})?\\s*\\d{1,5}\\b`, "gi"),
  ];
  for (const re of patterns) {
    for (const m of flat.matchAll(re)) {
      const c = m[0].replace(/\s+/g, " ").trim();
      if (c) out.add(c);
    }
  }
  return [...out];
}

export async function buildResearchCitationReport(
  query: string,
  context: string,
  exactHit?: { citation: string; id?: string | number },
) {
  const compact = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
  const requested = compact(query);
  const rawCitations = extractCitations(context).slice(0, 40);
  const verifiedMap = await verifyCitations(rawCitations);
  const citations = rawCitations.map(citation => {
    const judgmentId = verifiedMap.get(citation);
    // Only an exact lookup tied to the hit from the verified judgment path can
    // validate a citation here. Resolving a reference found in general context
    // does not establish that the surrounding excerpt belongs to that judgment.
    const verified = Boolean(judgmentId && exactHit?.id === judgmentId
      && compact(citation) === requested && compact(exactHit.citation) === requested);
    return { citation, verified, judgmentId };
  });
  const unverified = citations.filter(citation => !citation.verified).map(citation => citation.citation);
  const banner = citations.length === 0
    ? "[CITATION VERIFICATION] No citations detected in this context. Do not introduce any citation of your own."
    : citations.some(citation => citation.verified)
      ? "[CITATION VERIFICATION] The requested judgment matched its verified library record. Read it with get_judgment before relying on the holding. Treat every other citation as unverified."
      : "[CITATION VERIFICATION] Context excerpts are unverified. Do not attribute facts or holdings from this context to any citation. Inspect the corresponding judgment and independently verify its source.";
  return { citations, unverified, banner };
}


/**
 * Confirm each citation actually exists in the `judgments` table.
 * Exact normalized match only — never LIKE, which binds to the wrong case.
 * Returns raw citation -> judgment UUID for the ones that are real.
 */
export async function verifyCitations(raws: string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  for (const raw of raws) {
    const match = await resolveJudgment(raw, {
      id: judgments.id, citation: judgments.citationString, title: judgments.title,
      court: judgments.courtNameSnapshot, textStatus: judgments.textStatus,
      textTrueCitation: judgments.textTrueCitation,
      opening: sql<string>`left(${judgments.fullText}, 16000)`,
    });
    if (match && assessJudgmentIdentity(match).textIntegrity === "own") found.set(raw, String(match.id));
  }
  return found;
}

/**
 * Structured citation resolution.
 *
 * Numeric components select candidates through an index. Court and publisher
 * qualifiers disambiguate them; an unqualified citation with several owners
 * remains unresolved. Never choose a different case by row order.
 */
/**
 * Returns the canonical public site origin for external links (MCP, citations, PDFs).
 * Render sets PUBLIC_SITE_URL to the apex (https://alwakeelo.com), which redirects 301
 * to https://www.alwakeelo.com — normalizing here ensures links go straight to the
 * canonical www host without cross-host redirect failures.
 */
export function getCanonicalPublicSiteUrl(): string {
  const raw = (process.env.PUBLIC_SITE_URL || process.env.VITE_PUBLIC_SITE_URL || "https://www.alwakeelo.com")
    .trim()
    .replace(/\/+$/, "");
  return raw.replace(/^https?:\/\/alwakeelo\.com$/i, "https://www.alwakeelo.com");
}

export function judgmentSourceUrl(judgmentId: string): string {
  return `${getCanonicalPublicSiteUrl()}/judgment/current/${judgmentId}`;
}

export function judgmentGeneratedPdfUrl(judgmentId: string): string {
  return `${getCanonicalPublicSiteUrl()}/api/public/judgments/${judgmentId}/pdf?current=1`;
}

/** "PLC(CS)N" -> "PLCCSN". Same shape parseCitation produces. */
export function canonJournalCode(code: string): string {
  return String(code || "").toUpperCase().replace(/[^A-Z]/g, "");
}

let journalCodeCache: Map<string, number> | null = null;
async function getJournalCodes(): Promise<Map<string, number>> {
  if (journalCodeCache) return journalCodeCache;
  if (!db?.select) {
    const fallback = new Map<string, number>([
      ["PLD", 1], ["SCMR", 2], ["YLR", 3], ["MLD", 4], ["CLC", 5],
      ["PCRLJ", 6], ["PLJ", 7], ["NLR", 8], ["PTCL", 9], ["PTD", 10],
      ["PLCCS", 11], ["PLC", 12], ["PSC", 13], ["ALD", 14], ["KLR", 15],
      ["SLS", 16], ["GBLR", 17], ["CLD", 18], ["AIR", 19],
    ]);
    return fallback;
  }
  const rows = await db.select({ id: lawJournals.id, code: lawJournals.code }).from(lawJournals);
  const map = new Map<string, number>();
  for (const r of rows) map.set(canonJournalCode(r.code), r.id);
  journalCodeCache = map;
  return map;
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
  s = s.replace(/[.,()\[\]\/-]/g, " ");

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
  textIntegrity: "missing" | "mislabeled" | "unknown" | "own";
  belongsTo?: string;
  textWarning?: string;
  identityConflict?: boolean;
};

const IDENTITY_JOURNALS = new Set([
  "PLD", "SCMR", "YLR", "YLRN", "MLD", "CLC", "CLCN", "PLJ", "NLR", "PCRLJ", "PCRLJN",
  "PTCL", "PTD", "PLCCS", "PLCCSN", "PLCCST", "PLC", "PLCN", "PSC", "SCP", "ALD", "KLR", "SLS",
  "GBLR", "CLD", "AIR", "LHC", "SHC", "IHC", "PHC", "BHC", "FSC", "AJKHC", "GBCC",
]);

function titleParties(value: string): string[][] | null {
  let parts = value.split(/\s+(?:v(?:s)?\.?|versus)\s+/i);
  if (parts.length === 1) {
    const entity = value.match(/^\s*(?:in\s+the\s+matter\s+of|in\s+re)\s*:?\s*(.+)$/i)?.[1]
      || value.match(/^(.+?):\s*in\s+the\s+matter\s+of\s*$/i)?.[1];
    if (!entity) return null;
    parts = [entity];
  } else if (parts.length !== 2) return null;
  const ignored = new Set(["the", "and", "another", "others", "other", "through", "legal", "heirs", "petitioner", "respondent", "appellant", "mr", "mrs", "mst", "matter", "not", "unknown", "nil", "none", "case", "company", "limited", "ltd", "messrs"]);
  const tokens = parts.map((part) => [...new Set((part.toLowerCase().match(/[a-z0-9]+/g) || [])
    .filter((word) => word.length >= 3 && !ignored.has(word)))]);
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
    if (!field) break;
    // Only citation vocabulary may continue the field; never absorb narrative authorities.
    const words = field.replace(/\./g, "").toUpperCase().match(/[A-Z]+/g) || [];
    if (parts.length && (!/\d/.test(field) || words.some(word => !citationWords.has(word) && word.length !== 1))) break;
    // A complete citation on a new line starts another parallel citation.
    const previousReport = splitCitations(parts.join(" ")).at(-1);
    const nextReport = splitCitations(field)[0];
    const separator = previousReport && nextReport && parseCitation(previousReport, IDENTITY_JOURNALS)
      && isReportedCitation(nextReport)
      && !/(?:[,;&]|\band)\s*$/i.test(parts.at(-1)!) ? "," : "";
    if (separator) parts[parts.length - 1] += separator;
    parts.push(field);
    if (field !== line.trim()) break;
  }
  return parts.join(" ") || undefined;
}

export function courtIdentity(value: string): string | null {
  const court = value.toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
  if (/\bsupreme court\b/.test(court) || court === "sc") return /azad|kashmir|ajk/.test(court) ? "supreme:ajk" : "supreme:pakistan";
  if (/^(?:sc\s*ajk|scajk)$/.test(court)) return "supreme:ajk";
  if (/federal shariat court/.test(court) || court === "fsc") return "shariat:federal";
  if (/federal court/.test(court) || court === "fc") return "federal:pakistan";
  const aliases: Record<string, string> = { lhc: "lahore", shc: "sindh", ihc: "islamabad", phc: "peshawar", bhc: "balochistan", ajkhc: "ajk" };
  if (aliases[court]) return `high:${aliases[court]}`;
  if (/high court/.test(court)) {
    const seat = /lahore|sindh|karachi|islamabad|peshawar|balochistan|quetta|azad|kashmir|ajk|dacca|dhaka|east pakistan/.exec(court)?.[0];
    return `high:${seat === "karachi" ? "sindh" : seat === "quetta" ? "balochistan" : ["azad", "kashmir", "ajk"].includes(seat || "") ? "ajk" : ["dacca", "dhaka", "east pakistan"].includes(seat || "") ? "dhaka" : seat || "unspecified"}`;
  }
  if (/tribunal|labou?r court/.test(court)) {
    const kind = /service|customs|labou?r|tax|banking|election/.exec(court)?.[0]?.replace("labor", "labour");
    if (!kind) return null;
    const seat = /federal|punjab|sindh|balochistan|khyber pakhtunkhwa/.exec(court)?.[0] || "unspecified";
    return `${kind}-${/tribunal/.test(court) ? "tribunal" : "court"}:${seat}`;
  }
  return archiveCourtIdentity(value);
}

/** Preserve the court qualifier that year/journal/page parsing deliberately omits. */
export function citationCourtQualifier(raw: string): string | null {
  const parsed = parseCitation(raw, IDENTITY_JOURNALS);
  if (!parsed) return null;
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
  if (/\b(?:SUPREME\s+COURT|SC)\b/.test(qualifier)) return ajk ? "supreme:ajk" : "supreme:pakistan";
  if (/\b(?:FEDERAL\s+SHARIAT|FSC)\b/.test(qualifier)) return "shariat:federal";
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
    if (parseCitation(part, IDENTITY_JOURNALS)?.journal === "SCMR" && actual && !actual.startsWith("supreme:")) return false;
    const requested = citationCourtQualifier(part);
    return !requested || requested === actual || (requested === "region:ajk" && !!actual?.endsWith(":ajk"))
      || (requested === "high:unspecified" && !!actual?.startsWith("high:"))
      || (requested === "tribunal:unspecified" && /\btribunal\b/i.test(String(court || "")));
  });
}

/** Preserve publisher sections. Unknown labels match literally, never by guessed meaning. */
export function citationSection(raw: string): string | null {
  const part = splitCitations(String(raw || ""))[0] || "";
  const parsed = parseCitation(part, IDENTITY_JOURNALS);
  if (!parsed) return null;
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
  return Boolean(parsed && [String(parsed.year) + parsed.journal, parsed.journal + parsed.year].some(prefix => compact.startsWith(prefix)));
}

export function citationIdentifiesJudgment(raw: string, record: { citation: string; court?: string | null; opening?: string | null; title?: string; textStatus?: string | null }): boolean {
  const expected = parseCitation(raw, IDENTITY_JOURNALS), actual = parseCitation(record.citation, IDENTITY_JOURNALS);
  if (!(expected && actual && expected.year === actual.year && expected.journal === actual.journal
    && expected.page === actual.page && citationMatchesCourt(raw, record.court))) return false;
  const requested = citationSection(raw), stored = citationSection(record.citation);
  if (requested === null) return false;
  if (!requested || requested === stored) return true;
  if (!record.opening) return false;
  if (record.title && assessJudgmentIdentity({ ...record, textStatus: record.textStatus || "own" }).identityConflict) return false;
  return splitCitations(readJudgmentHeader(record.opening).reported || "").some(part => {
    const parsed = parseCitation(part, IDENTITY_JOURNALS);
    return parsed && parsed.year === expected.year && parsed.journal === expected.journal && parsed.page === expected.page
      && citationSection(part) === requested && citationMatchesCourt(part, record.court);
  });
}

/** PLD page numbers repeat between court sections. */
export function citationCanLinkDirectly(raw: string): boolean {
  return citationSection(raw) !== null && (parseCitation(raw, IDENTITY_JOURNALS)?.journal !== "PLD" || Boolean(citationCourtQualifier(raw)));
}

/** Read identity fields from text/Markdown without changing the stored judgment. */
export function readJudgmentHeader(text: string): { title?: string; reported?: string; court?: string } {
  const header = String(text || "").trim().slice(0, 16000)
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, "").replace(/\*\*/g, "");
  let title = header.match(/(?:^|\n)\s*Title\s*:\s*([\s\S]*?)(?=\s*(?:Case\s+No\.?|Date\s+of\s+Judgment|Reported\s+As|Result)\s*:)/i)?.[1]
    ?.replace(/\bJUDGMENT\b[\s\S]*$/i, "").trim();
  // The import verifier already recognizes wrapped party names and reporter captions.
  const printed = title ? undefined : readArchiveHeader(header);
  title ||= printed?.title;

  let reported = reportedCitationHeader(header) || printed?.reported
    || header.split(/\r?\n/).slice(0, 10).find((line) => line.trim().length <= 100
      && /^(?:(?:19|20)\d{2}\s+|[A-Z. ]+\s+(?:19|20)\d{2}\b)/i.test(line.trim())
      && parseCitation(line, IDENTITY_JOURNALS));
  if (!reported) {
    const rawLines = header.split(/\r?\n/).slice(0, 10).map((l) => l.trim()).filter(Boolean);
    for (let i = 0; i < rawLines.length - 1; i++) {
      const combined = `${rawLines[i]} ${rawLines[i + 1]}`;
      const parsed = parseCitation(combined, IDENTITY_JOURNALS);
      if (combined.length <= 120 && /^(?:(?:19|20)\d{2}\s+|[A-Z. ]+\s+(?:19|20)\d{2}\b)/i.test(combined) && parsed && parsed.page !== parsed.year) {
        reported = combined;
        break;
      }
    }
  }
  const court = header.match(/(?:^|\n)\s*(?:Court Name|COURT)\s*:\s*([^\r\n]+)/i)?.[1]
    || header.slice(0, 3500).match(/(?:^|\n)\s*\[([^\]\r\n]*(?:Court|Tribunal)[^\]\r\n]*)\]/i)?.[1];
  return { title, reported: reported || printed?.reported, court: court?.trim() || printed?.court };
}

/** Display original header parties only after the existing identity gate passes. */
export function verifiedJudgmentTitle(record: JudgmentIdentity): string {
  if(assessJudgmentIdentity(record).textIntegrity!=='own')return record.title||'';
  const native=!String(record.citation||'').trim()&&legacyCourtDocument(record.opening||'');
  const header=readArchiveHeader(native?native.body:record.opening||'');
  const title=header.title||record.title||'';
  return /\b(?:CITATION|PARTIES|DOCKET|BENCH|SOURCE URL)\s*:/i.test(title)
    ? header.docket || 'Court document (party names unavailable)' : title || 'Party names unavailable';
}

/** Check internal consistency only; source authenticity still requires independent verification. */
export function assessJudgmentIdentity(record: JudgmentIdentity): JudgmentIntegrity {
  // The old court scraper prepended provisional CITATION/PARTIES labels. For
  // explicitly unreported records validate the unchanged native court text,
  // never that administrative envelope or its invented report-like label.
  const native = !String(record.citation || "").trim() && legacyCourtDocument(record.opening || "");
  if (native) record = { ...record, opening: native.body };
  const legacy = assessLegacyJudgmentIdentity(record);
  if (legacy.textIntegrity === "own" || legacy.identityConflict || record.textStatus !== "own") {
    return legacy;
  }
  const independent = assessDocketIdentity(record);
  if (independent.textIntegrity === "own" && independent.courtVerified &&
      independent.reportedCitationVerified && !independent.identityConflict) {
    return { textIntegrity: "own" };
  }
  return legacy;
}

function assessLegacyJudgmentIdentity(record: JudgmentIdentity): JudgmentIntegrity {
  if (record.textStatus === "own" && !String(record.citation || "").trim()) {
    const identity = assessDocketIdentity(record);
    if (identity.textIntegrity === "own" && identity.verificationBasis === "docket_court") {
      return { textIntegrity: "own" };
    }
  }

  const body = String(record.opening || "").trim();
  if (record.textStatus === "mislabeled") return {
    textIntegrity: "mislabeled", belongsTo: String(record.textTrueCitation || "").trim() || undefined,
    identityConflict: true,
    textWarning: "The stored text belongs to a different judgment and must not be attributed to this citation.",
  };
  if (body.length < 200) return { textIntegrity: "missing", textWarning: "No usable judgment text is stored for this record." };

  const { title, reported, court: headerCourt } = readJudgmentHeader(body);
  const storedParties = titleParties(String(record.title || ""));
  const bodyParties = titleParties(title || "");
  const malformedTitle = /\b(?:JUDGMENT|Reported\s+As|Case\s+No)\b|Honou?rable\s+Justice|(?:^|\s)(?:v(?:s)?\.?|versus)\s+(?:NOT|N\/A|NIL|NONE|UNKNOWN)\s*$|^(?:NOT|N\/A|NIL|NONE|UNKNOWN)\s+(?:v(?:s)?\.?|versus)\s/i;
  // Party-name overlap must not validate a paragraph quoting another case.
  const narrativeTitle = /\b(?:reliance\s+(?:is|was)\s+placed|dictum\s+laid\s+down|(?:this|the)\s+court\s+(?:held|observed)|(?:held|observed)\s+that)\b/i;
  if ([String(record.title || ""), title || ""].some(value => malformedTitle.test(value) || narrativeTitle.test(value))) return {
    textIntegrity: "unknown", identityConflict: true,
    textWarning: "The case title contains incomplete party names or extraction artifacts; it cannot identify this judgment reliably.",
  };
  const sameParties = storedParties && bodyParties && storedParties.length === bodyParties.length && storedParties.every((party, index) => {
    const other = bodyParties[index];
    const shorter = party.length <= other.length ? party : other;
    const longer = party.length <= other.length ? other : party;
    if (shorter.length === 1 && longer.length > 1 && shorter[0] === longer.join("")) return true;
    return shorter.every((token) => longer.includes(token));
  });
  if (storedParties && bodyParties && !sameParties) return { textIntegrity: "unknown", identityConflict: true, textWarning: "The stored case title conflicts with the parties named in the judgment text." };

  const expected = parseCitation(String(record.citation || ""), IDENTITY_JOURNALS);
  const declaredParts = splitCitations(String(record.citation || ""));
  if (declaredParts.length > 1 && declaredParts.some(part =>
    Number(part.match(/\b(?:18|19|20)\d{2}\b/)?.[0] || 0) > new Date().getUTCFullYear())) return {
    textIntegrity: "unknown", identityConflict: true,
    textWarning: "One of the stored report citations uses a future publication year.",
  };
  if (declaredParts.some(part => isReportedCitation(part) && citationSection(part) === null)) return {
    textIntegrity: "unknown", textWarning: "A publisher qualifier in this citation is not supported; case identity remains unverified.",
  };
  const reportedCitations = splitCitations(reported || "").map(part => ({ parsed: parseCitation(part, IDENTITY_JOURNALS), section: citationSection(part) })).filter(item => item.parsed);
  if (expected && reportedCitations.length && declaredParts.some(part => {
    const parsed = parseCitation(part, IDENTITY_JOURNALS), section = citationSection(part);
    return parsed && !reportedCitations.some(item => item.parsed!.year === parsed.year && item.parsed!.journal === parsed.journal
      && item.parsed!.page === parsed.page && (!section || item.section === section));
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
  if (!sameParties || !reported || !expected || !reportedCitations.length) return { textIntegrity: "unknown", textWarning: "The citation and case title cannot be confirmed from the judgment header." };
  if (record.textStatus !== "own") return { textIntegrity: "unknown", textWarning: "The stored judgment text has not been verified for this citation." };
  return { textIntegrity: "own" };
}

function citationsFromOwnHeader(record: JudgmentIdentity): string[] {
  return [...new Set(splitCitations(readJudgmentHeader(record.opening || "").reported || "")
    .filter(part => citationCanLinkDirectly(part) && citationMatchesCourt(part, record.court)))];
}

export function verifiedReportedCitations(record: JudgmentIdentity): string[] {
  return assessJudgmentIdentity(record).textIntegrity === "own" ? citationsFromOwnHeader(record) : [];
}

/** Qualify incomplete PLD labels only from this judgment's own verified report header. */
export function verifiedJudgmentCitation(record: JudgmentIdentity): string {
  const raw = String(record.citation || "");
  const expected = parseCitation(raw, IDENTITY_JOURNALS);
  if (splitCitations(raw).length !== 1 || expected?.journal !== "PLD" || citationCanLinkDirectly(raw)) return raw;
  const matches = verifiedReportedCitations(record).filter(part => {
    const actual = parseCitation(part, IDENTITY_JOURNALS);
    return actual?.journal === expected.journal && actual.year === expected.year && actual.page === expected.page;
  });
  return matches.length === 1 ? matches[0].replace(/P\s*\.?\s*L\s*\.?\s*D\.?/i,"PLD").replace(/\s+/g," ").trim() : raw;
}

/**
 * Resolve a citation string to a real `judgments` row.
 * Resolve reported citations across court sections; ambiguous matches stay
 * unresolved. Literal docket identifiers retain their exact-match precedence.
 * Never LIKE — a substring match binds to a different, wrong judgment.
 */
export async function resolveJudgment<T extends Record<string, any>>(raw: string, selection: T): Promise<any | undefined> {
  if (!db?.select) return undefined;
  if (/^(?:https?:\/\/|\/)/i.test(String(raw || '').trim())) {
    let reference;
    try { reference = publicJudgmentReference(raw); } catch { return undefined; }
    if (reference.kind === 'citation') raw = reference.value;
    else {
      let id = reference.value;
      if (reference.kind === 'legacy') {
        const { lookupLegacyJudgmentUrl } = await import('./legacy-judgment-urls');
        const old = await lookupLegacyJudgmentUrl(id);
        if (old?.kind === 'unavailable') return undefined;
        if (old) id = old.targetId;
      }
      const { getIndexableJudgmentIds } = await import('./judgment-indexability');
      if (!(await getIndexableJudgmentIds([id])).has(id)) return undefined;
      const [row] = await db.select(selection).from(judgments).where(eq(judgments.id, id)).limit(1);
      return row;
    }
  }
  const requestedReports = splitCitations(raw);
  if (requestedReports.length > 1) {
    if (requestedReports.length > 12) return undefined;
    let result: any;
    for (const report of requestedReports) {
      const match = await resolveJudgment(report, { ...selection, __reportOwner: judgments.id });
      if (!match || (result && result.__reportOwner !== match.__reportOwner)) return undefined;
      result = match;
    }
    const { __reportOwner, ...selected } = result;
    return selected;
  }
  const codes = await getJournalCodes();
  const known = new Set(codes.keys());
  const lookupSelection = { ...selection, __lookupId: judgments.id, __lookupCourt: judgments.courtNameSnapshot, __lookupCitation: judgments.citationString,
    __lookupTitle: judgments.title, __lookupStatus: judgments.textStatus,
    __lookupOpening: isReportedCitation(raw, known) ? sql<string>`left(${judgments.fullText},16000)` : sql<string>`NULL::text` };
  const accept = (row: any, requested: string, exact = false) => {
    if (!row || !citationMatchesCourt(requested, row.__lookupCourt)) return undefined;
    if (exact ? String(row.__lookupCitation || "").trim() !== requested.trim()
      : !citationIdentifiesJudgment(requested, { citation: row.__lookupCitation, court: row.__lookupCourt,
        title: row.__lookupTitle, textStatus: row.__lookupStatus, opening: row.__lookupOpening })) return undefined;
    const { __lookupId, __lookupCourt, __lookupCitation, __lookupTitle, __lookupStatus, __lookupOpening, ...selected } = row;
    return selected;
  };
  const unique = (rows: any[], requested: string, exact = false) => {
    if (rows.length >= 64) return undefined;
    const accepted = rows.map(row => accept(row, requested, exact)).filter(Boolean);
    return accepted.length === 1 ? accepted[0] : undefined;
  };
  const active = () => and(eq(judgments.isActive, true), isNull(judgments.canonicalJudgmentId));
  const literal = String(raw || "").trim();
  const reportedShape = isReportedCitation(literal, known);
  // A docket number can parse into another case's journal key. Only exact
  // docket identities take precedence; reported citations require court checks.
  if (literal && !reportedShape) {
    const exact = await db.select(lookupSelection)
      .from(judgments)
      .where(and(active(), eq(judgments.citationString, literal)))
      .limit(64);
    if (exact.length) return unique(exact, literal, true);
  }

  for (const part of splitCitations(raw)) {
    const parsed = parseCitation(part, known);
    if (parsed) {
      const journalId = codes.get(parsed.journal);
      const primary = journalId === undefined ? [] : await db.select(lookupSelection)
        .from(judgments).where(and(active(), eq(judgments.year, parsed.year),
          eq(judgments.journalId, journalId), eq(judgments.page, parsed.page))).limit(64);
      if (!citationCanLinkDirectly(part)) return unique(primary, part);

      // Search the judgment's own report heading. A reference elsewhere in
      // the body can be a candidate text match, but it cannot establish identity.
      const compact = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, "");
      const key = compact(part);
      const candidates = key ? await db.select({
        ...lookupSelection,
        __lookupOpening: sql<string>`left(${judgments.fullText},16000)`,
      }).from(judgments).where(and(
        sql`${judgments.isActive} AND ${judgments.textStatus} = 'own' AND ${judgments.canonicalJudgmentId} IS NULL`,
        sql`regexp_replace(upper(left(substring(left(${judgments.fullText}, 16000) from '(?i)reported[[:space:]]+as[[:space:]]*:.*'), 1024)), '[^A-Z0-9]', '', 'g') LIKE ${"%" + key + "%"}`,
      )).limit(64) : [];
      if (primary.length >= 64 || candidates.length >= 64) return undefined;
      const matches = new Map<string, any>();
      for (const row of primary) {
        if (accept(row, part)) matches.set(row.__lookupId, row);
      }
      for (const row of candidates) {
        const reports = verifiedReportedCitations({ citation: row.__lookupCitation, title: row.__lookupTitle,
          court: row.__lookupCourt, textStatus: row.__lookupStatus, opening: row.__lookupOpening });
        if (reports.some(report => compact(report) === key)) matches.set(row.__lookupId, row);
      }
      let matched = matches.values().next().value;
      if (matches.size > 1) {
        const identities = [...matches.values()].map(row => ({id:row.__lookupId,citation:row.__lookupCitation,
          title:row.__lookupTitle,court:row.__lookupCourt,opening:row.__lookupOpening,textStatus:row.__lookupStatus}));
        const { equivalentCaseIds } = await import('./precedent-case-groups');
        const groups = equivalentCaseIds(identities);
        const titles = new Set(identities.map(row => verifiedJudgmentTitle(row).toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')));
        const sameCase = new Set(groups.values()).size === 1 && titles.size === 1 && !titles.has('');
        if (!sameCase) {
          // Separate reporter records can hold a byte-identical copy of one judgment.
          const copies = await db.select({ text: judgments.fullText, court: judgments.courtNameSnapshot,
            decisionDate: judgments.decisionDate }).from(judgments).where(and(active(),
            inArray(judgments.id, [...matches.keys()]), eq(judgments.textStatus, "own")));
          const first = copies[0];
          const court = first?.court && courtIdentity(first.court);
          if (copies.length !== matches.size || !first?.text || !court || !first.decisionDate
            || !copies.every(copy => copy.text === first.text && !!copy.court && courtIdentity(copy.court) === court
              && String(copy.decisionDate) === String(first.decisionDate))) return undefined;
        }
        matched = [...matches.values()].sort((a, b) =>
          splitCitations(b.__lookupCitation).length - splitCitations(a.__lookupCitation).length
          || a.__lookupId.localeCompare(b.__lookupId))[0];
      }
      if (matched) {
        const { __lookupId, __lookupCourt, __lookupCitation, __lookupTitle, __lookupStatus, __lookupOpening, ...selected } = matched;
        return selected;
      }
      continue;
    }
    for (const variant of normalizeCitation(part)) {
      const hits = await db.select(lookupSelection)
        .from(judgments)
        .where(and(active(), sql`upper(replace(replace(replace(replace(replace(${judgments.citationString}, ' ', ''), '.', ''), '(', ''), ')', ''), ',', '')) = ${variant}`))
        .limit(64);
      const accepted = unique(hits, part);
      if (accepted) return accepted;
    }
  }
  return undefined;
}

/**
 * Judgment text integrity.
 *
 * The original ingest wrote a document's body to every citation that document
 * mentioned, so about 20% of `judgments` rows hold a body belonging to a
 * different case, with a plausible title, headnotes and date. No text is
 * deleted to fix that: script/judgment_text_label.ts records per row whether
 * the stored body is that row's own, and if not, which citation it belongs to.
 *
 * A provenance label alone cannot establish identity. Compare the stored
 * citation and parties against the body header before returning the text.
 */
export async function assessJudgmentText(
  judgmentId: string,
  fullText: string | null | undefined,
  textStatus?: string | null,
  textTrueCitation?: string | null,
  identity?: { citation?: string | null; title?: string | null; court?: string | null },
): Promise<JudgmentIntegrity> {
  return assessJudgmentIdentity({ ...identity, opening: fullText, textStatus, textTrueCitation });
}

export function judgmentPdfUrl(value: unknown): string | null {
  const raw = String(value || "").trim();
  if (raw.startsWith("/") && !raw.startsWith("//") && !/[\\\r\n]/.test(raw)) {
    if (/^\/api\/(?:public\/)?judgments\/[a-f0-9-]+\/pdf(?:\?|$)/i.test(raw)) {
      const url = new URL(raw, getCanonicalPublicSiteUrl());
      url.searchParams.set("current", "1");
      return url.pathname + url.search;
    }
    return raw;
  }
  try {
    const url = new URL(raw);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return null;
    if (["www.alwakeelo.com", "alwakeelo.com"].includes(url.hostname) && /^\/api\/(?:public\/)?judgments\/[a-f0-9-]+\/pdf$/i.test(url.pathname)) {
      url.hostname="www.alwakeelo.com";
      url.protocol="https:";
      url.searchParams.set("current","1");
    }
    return url.href;
  } catch { return null; }
}

/** Availability is separate from verification: plain text and PDF records remain readable. */
export function prepareJudgmentDetail<T extends {
  id: string; citation: string; title: string; court: string; fullText: string; pdfUrl?: string | null;
}>(detail: T, stored: { opening?: string | null; textStatus?: string | null; textTrueCitation?: string | null } | undefined): T & JudgmentIntegrity & { contentFormat: string; reportedCitations?: string[] } {
  const identity = { citation: detail.citation, title: detail.title, court: detail.court, ...stored };
  const check: JudgmentIntegrity = stored ? assessJudgmentIdentity(identity) : { textIntegrity: "unknown", textWarning: "Judgment identity could not be checked." };
  if (check.identityConflict || !stored) return {
    ...detail, title: "Judgment identity unverified", court: "", petitioner: null, respondent: null,
    decisionDate: null, headnotes: null, fullText: "", formattedText: null, pdfUrl: null,
    citations: { made: [], received: [] }, ...check, contentFormat: "unavailable",
  } as T & JudgmentIntegrity & { contentFormat: string; reportedCitations?: string[] };
  // A matching header cannot validate altered holdings in a cached formatted body.
  const renderedCheck = assessJudgmentIdentity({ ...identity, opening: detail.fullText });
  const words = (text: string) => String(text || "").replace(/\s+/g, " ").trim();
  const original = String(stored.opening || "");
  const sourceDerived = !original || detail.fullText === original || words(detail.fullText) === words(original)
    || words(detail.fullText) === words(formatJudgmentText(original));
  const fullText = (!sourceDerived || renderedCheck.identityConflict || (check.textIntegrity === "own" && renderedCheck.textIntegrity !== "own"))
    ? String(stored.opening || "") : String(detail.fullText || stored.opening || "");
  const pdfUrl = judgmentPdfUrl(detail.pdfUrl);
  const hasText = fullText.trim().length >= 200;
  return {
    ...detail, ...check, citation:verifiedJudgmentCitation(identity), title:verifiedJudgmentTitle(identity), ...(check.textIntegrity !== "own" ? { title: "Judgment identity unverified", court: "", petitioner: null, respondent: null, decisionDate: null } : {}),
    fullText: hasText ? fullText : "", pdfUrl, headnotes: null,
    formattedText: hasText && (detail as any).formattedText === fullText ? fullText : null,
    citations: check.textIntegrity === "own" ? (detail as any).citations : { made: [], received: [] },
    reportedCitations: check.textIntegrity === "own" ? citationsFromOwnHeader(identity) : undefined,
    contentFormat: hasText ? (pdfUrl ? "text_and_pdf" : "text") : (pdfUrl ? "pdf" : "unavailable"),
    textWarning: check.textIntegrity === "own"
      ? detail.id === "f425a40b-dcf5-5d71-bae3-98894c9858fd"
        ? "Source transcription warning: the sentencing charts and Act numerals in this archived text contain reported OCR errors. Do not quote chart figures or Act numbers without checking the original report. The generated PDF reproduces database text; it is not an original scan."
        : undefined
      : pdfUrl && !hasText
      ? "PDF available. Searchable text and case identity have not been verified. Open the PDF to read this record."
      : check.textWarning,
  } as T & JudgmentIntegrity & { contentFormat: string; reportedCitations?: string[] };
}

/** Validate stored identity while preserving available text and PDF sources. */
export async function protectJudgmentDetail<T extends {
  id: string; citation: string; title: string; court: string; fullText: string; pdfUrl?: string | null;
}>(detail: T): Promise<T & JudgmentIntegrity & { contentFormat: string }> {
  const [stored] = await db.select({
    textStatus: judgments.textStatus, textTrueCitation: judgments.textTrueCitation,
    opening: judgments.fullText,
  }).from(judgments).where(eq(judgments.id, detail.id)).limit(1);
  return prepareJudgmentDetail(detail, stored);
}

