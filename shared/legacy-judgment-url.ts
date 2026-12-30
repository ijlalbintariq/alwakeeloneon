export type LegacyUrlRow = {
  status: string; targetId: string | null; sourceMatches: boolean;
  originalCitation?: string | null;
};
export type LegacyUrlDecision = { kind: "current" | "redirect"; targetId: string }
  | { kind: "unavailable"; originalCitation?: string | null };

/** An old citation label alone never authorizes a redirect to another case. */
export function decideLegacyJudgmentUrl(id: string, row?: LegacyUrlRow): LegacyUrlDecision | null {
  if (!row) return null;
  if (row.status !== "verified" || !row.targetId || row.sourceMatches !== true) {
    return { kind: "unavailable", originalCitation: row.originalCitation };
  }
  return { kind: row.targetId.toLowerCase() === id.toLowerCase() ? "current" : "redirect", targetId: row.targetId };
}
