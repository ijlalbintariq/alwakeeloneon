import { pool } from "./db";

export async function loadPendingCitationMentions(sourceId: string, limit: number) {
  if (limit <= 0) return { mentions: [], total: 0 };

  const { rows } = await pool.query<{
    id: number;
    citation: string;
    evidenceQuote: string;
    total: number;
  }>(
    `SELECT u.id, u.raw_citation AS citation, left(u.context_excerpt, 1000) AS "evidenceQuote",
            count(*) OVER ()::integer AS total
       FROM unresolved_citations u
       JOIN judgments j ON j.id = u.source_judgment_id AND j.is_active
                       AND j.text_status = 'own' AND j.canonical_judgment_id IS NULL
      WHERE u.source_judgment_id = $1 AND u.status = 'pending'
        AND NOT EXISTS (
          SELECT 1 FROM citation_links l
          JOIN judgments target ON target.id=l.target_judgment_id AND target.is_active
                                AND target.text_status='own' AND target.canonical_judgment_id IS NULL
          WHERE l.source_judgment_id=u.source_judgment_id
            AND lower(regexp_replace(l.citation_text, '[^a-zA-Z0-9]', '', 'g'))
              = lower(regexp_replace(u.raw_citation, '[^a-zA-Z0-9]', '', 'g'))
        )
      ORDER BY u.id
      LIMIT $2`,
    [sourceId, limit],
  );
  return {
    total: rows[0]?.total || 0,
    mentions: rows.map(({ id, citation, evidenceQuote }) => ({ id, citation, evidenceQuote })),
  };
}
