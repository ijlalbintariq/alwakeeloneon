import { pool } from "./db";
import { verifiedReportedCitations, parseCitation, citationSection } from "./citation-verify";
import { courtIdentity, IDENTITY_JOURNALS } from "./archive-citation-core";

type Identity = { id: string; citation: string; title: string; court: string; opening: string; textStatus: string };
type Node = { id: string; [key: string]: any };
type Edge = { source: string; target: string; reliable: boolean; [key: string]: any };

/** A parallel citation joins records only after each source header verifies it in the same court. */
export function equivalentCaseIds(records: Identity[]): Map<string, string> {
  const parent = new Map(records.map(row => [row.id, row.id]));
  const order = new Map(records.map((row, index) => [row.id, index]));
  const owner = new Map<string, string>();
  const find = (id: string): string => { while (parent.get(id) !== id) id = parent.get(id)!; return id; };
  for (const row of records) {
    const court = courtIdentity(row.court);
    if (!court) continue;
    for (const citation of verifiedReportedCitations(row)) {
      const parsed = parseCitation(citation, IDENTITY_JOURNALS);
      if (!parsed) continue;
      const key = JSON.stringify([court, parsed.year, parsed.journal, parsed.page, citationSection(citation)]);
      const previous = owner.get(key);
      if (previous) {
        const a = find(previous), b = find(row.id);
        if (a !== b) parent.set(order.get(a)! < order.get(b)! ? b : a, order.get(a)! < order.get(b)! ? a : b);
      } else owner.set(key, row.id);
    }
  }
  return new Map(records.map(row => [row.id, find(row.id)]));
}

export async function collapsePrecedentCases<N extends Node, E extends Edge>(nodes: N[], edges: E[]) {
  const ids = nodes.map(node => node.id);
  if (!ids.length) return { nodes, edges, duplicatesCollapsed: 0 };
  const { rows } = await pool.query(`SELECT id,citation_string AS citation,title,court_name_snapshot AS court,
    left(full_text,16000) AS opening,text_status AS "textStatus" FROM judgments WHERE id=ANY($1::uuid[])`, [ids]);
  const byId = new Map<string, Identity>(rows.map((row: Identity) => [row.id, row]));
  const groups = equivalentCaseIds(ids.flatMap(id => byId.has(id) ? [byId.get(id)!] : []));
  const canonical = (id: string) => groups.get(id) || id;
  const groupedNodes = new Map<string, N & { recordIds: string[] }>();
  for (const node of nodes) {
    const id = canonical(node.id);
    if (!groupedNodes.has(id)) groupedNodes.set(id, { ...(nodes.find(n => n.id === id) || node), id, recordIds: [] });
    groupedNodes.get(id)!.recordIds.push(node.id);
  }
  const groupedEdges = new Map<string, E>();
  for (const edge of edges) {
    const source = canonical(edge.source), target = canonical(edge.target);
    if (source === target) continue;
    const key = JSON.stringify([source, target]);
    const previous = groupedEdges.get(key);
    // Queries order strongest treatment first; replace only unsupported evidence.
    if (!previous || (!previous.reliable && edge.reliable)) groupedEdges.set(key, { ...edge, source, target });
  }
  return { nodes: [...groupedNodes.values()], edges: [...groupedEdges.values()], duplicatesCollapsed: nodes.length - groupedNodes.size };
}
