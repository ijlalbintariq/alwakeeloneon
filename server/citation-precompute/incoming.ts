/**
 * Independent citation precomputation: classify incoming ("cited by") links.
 *
 * Pure module. It has no database, network or file access. It imports the
 * existing identity functions so the "confirmed" decision matches the current
 * judgment reader rule exactly. Unlike the reader, it NEVER drops a stored
 * incoming link: a link that fails a check is returned as "unconfirmed" with
 * a reason. Existing application code is not changed by this module.
 */
import {
  assessJudgmentIdentity,
  citationCanLinkDirectly,
  citationIdentifiesJudgment,
} from "../citation-verify";

export type CaseIdentityRow = {
  id: string;
  citation: string | null;
  title: string | null;
  court: string | null;
  opening: string | null;
  textStatus: string | null;
  textTrueCitation?: string | null;
  isActive?: boolean | null;
  canonicalJudgmentId?: string | null;
};

export type IncomingLinkRow = {
  id: number;
  sourceJudgmentId: string;
  citationType: string;
  treatment?: string | null;
  citationText: string;
  contextExcerpt?: string | null;
};

export type IncomingStatus = "confirmed" | "unconfirmed";

export type IncomingReason =
  | "ok"
  | "target_inactive"
  | "target_duplicate"
  | "target_text_unverified"
  | "citing_missing"
  | "citing_inactive"
  | "citing_duplicate"
  | "citing_text_unverified"
  | "citation_not_directly_linkable"
  | "citation_does_not_identify_target";

export type IncomingDecision = {
  linkId: number;
  targetJudgmentId: string;
  sourceJudgmentId: string;
  status: IncomingStatus;
  reason: IncomingReason;
  citationType: string;
  treatment: string;
  citationText: string;
  contextExcerpt: string | null;
  citingCitation: string | null;
  citingTitle: string | null;
  citingCourt: string | null;
};

function isOwnText(record: {
  citation?: string | null;
  title?: string | null;
  court?: string | null;
  opening?: string | null;
  textStatus?: string | null;
  textTrueCitation?: string | null;
}): boolean {
  return assessJudgmentIdentity({
    citation: record.citation || "",
    title: record.title || "",
    court: record.court || "",
    opening: record.opening || "",
    textStatus: record.textStatus || null,
    textTrueCitation: record.textTrueCitation || null,
  }).textIntegrity === "own";
}

/** Why the open case cannot show incoming links at all. */
export function targetProblem(target: CaseIdentityRow): IncomingReason | null {
  if (target.isActive === false) return "target_inactive";
  if (target.canonicalJudgmentId) return "target_duplicate";
  if (!isOwnText(target)) return "target_text_unverified";
  return null;
}

/** Why the citing case cannot be linked, or null when it can be shown. */
export function citingProblem(citing: CaseIdentityRow | undefined): IncomingReason | null {
  if (!citing) return "citing_missing";
  if (citing.isActive === false) return "citing_inactive";
  if (citing.canonicalJudgmentId) return "citing_duplicate";
  if (!isOwnText(citing)) return "citing_text_unverified";
  return null;
}

/**
 * Classify one stored incoming link. Same checks as the reader's strict
 * filter, in the same order, but every failure is kept with a reason.
 */
export function classifyIncomingLink(
  link: IncomingLinkRow,
  citing: CaseIdentityRow | undefined,
  target: CaseIdentityRow,
): IncomingDecision {
  const base: IncomingDecision = {
    linkId: link.id,
    targetJudgmentId: target.id,
    sourceJudgmentId: link.sourceJudgmentId,
    status: "unconfirmed",
    reason: "ok",
    citationType: link.citationType || "referred_to",
    treatment: link.treatment || "",
    citationText: link.citationText,
    contextExcerpt: link.contextExcerpt ?? null,
    citingCitation: citing?.citation ?? null,
    citingTitle: citing?.title ?? null,
    citingCourt: citing?.court ?? null,
  };

  const targetIssue = targetProblem(target);
  if (targetIssue) return { ...base, reason: targetIssue };

  const citingIssue = citingProblem(citing);
  if (citingIssue) return { ...base, reason: citingIssue };

  if (!citationCanLinkDirectly(link.citationText)) {
    return { ...base, reason: "citation_not_directly_linkable" };
  }

  // Identical input to server/storage.ts: the open case citation and court.
  const identifies = citationIdentifiesJudgment(link.citationText, {
    citation: target.citation || "",
    court: target.court,
  });
  if (!identifies) return { ...base, reason: "citation_does_not_identify_target" };

  return { ...base, status: "confirmed", reason: "ok" };
}

/** Classify all incoming links for one open case. Input order is preserved. */
export function classifyIncomingForTarget(
  target: CaseIdentityRow,
  links: IncomingLinkRow[],
  citingById: Map<string, CaseIdentityRow>,
): IncomingDecision[] {
  return links.map((link) =>
    classifyIncomingLink(link, citingById.get(link.sourceJudgmentId), target),
  );
}

export function summarizeDecisions(decisions: IncomingDecision[]) {
  const reasons: Record<string, number> = {};
  let confirmed = 0;
  for (const decision of decisions) {
    if (decision.status === "confirmed") confirmed += 1;
    reasons[decision.reason] = (reasons[decision.reason] || 0) + 1;
  }
  return {
    total: decisions.length,
    confirmed,
    unconfirmed: decisions.length - confirmed,
    reasons,
  };
}
