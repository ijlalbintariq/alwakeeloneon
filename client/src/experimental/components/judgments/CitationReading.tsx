import React, { useEffect, useState } from 'react';

export function CitationReading({ judgmentId, linkId }: { judgmentId?: string; linkId: number }) {
  const [note, setNote] = useState<{ treatment: string; quote: string } | null>(null);
  useEffect(() => {
    const controller = new AbortController(); setNote(null);
    if (judgmentId && Number.isSafeInteger(linkId) && linkId > 0) {
      fetch(`/api/judgments/${encodeURIComponent(judgmentId)}/citation-note?linkId=${linkId}`, { credentials: 'include', signal: controller.signal })
        .then(async response => response.ok ? response.json() : null)
        .then(data => { if (!controller.signal.aborted) setNote(data?.note || null); })
        .catch(() => {});
    }
    return () => controller.abort();
  }, [judgmentId, linkId]);
  if (!note) return null;
  return <div className="space-y-2 text-xs">
    <p className="font-semibold">AI reading: {note.treatment.replaceAll('_', ' ')} · draft, check the citing passage</p>
    <blockquote className="border-l-2 pl-3 whitespace-pre-wrap">{note.quote}</blockquote>
  </div>;
}
