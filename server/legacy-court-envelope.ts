/** Recover court text from the old scraper's administrative envelope.
 * Envelope CITATION values are provisional identifiers, never report citations.
 * Every byte of the envelope must be preserved separately before publication.
 */
export function legacyCourtDocument(text: string): { body: string; offset: number } | null {
  if (!/^COURT:[^\n]+\r?\nCASE NO:/i.test(text)) return null;
  const separator = /^-{20,}\s*$/m.exec(text.slice(0, 2500));
  if (!separator) return null;
  const envelope = text.slice(0, separator.index);
  if (!['COURT', 'CASE NO', 'CITATION', 'PARTIES', 'ORDER DATE', 'BENCH'].every(label =>
    new RegExp(`^${label}:`, 'mi').test(envelope))) return null;
  const offset = separator.index + separator[0].length;
  const body = text.slice(offset).replace(/^\r?\n/, '');
  if (body.length < 500 || !/HIGH\s+COURT|SUPREME\s+COURT/i.test(body.slice(0, 2500))) return null;
  return { body, offset: text.length - body.length };
}

export function courtDecisionDate(body: string): string | null {
  const match = /(?:Date\s+of\s+(?:judgment|order|decision)|Date\s+of\s+announcement|Decision\s+date)\s*[:：]?\s*(\d{1,4}[.\/-]\d{1,2}[.\/-]\d{1,4})/i.exec(body.slice(0, 16000));
  if (!match) return null;
  const parts = match[1].split(/[.\/-]/);
  const iso = parts[0].length === 4 ? `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`
    : `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === iso ? iso : null;
}
