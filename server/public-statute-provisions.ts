import type { Express } from "express";
import { pool } from "./db";
import { getCanonicalPublicSiteUrl } from "./citation-verify";

export const PUBLIC_STATUTE_FILTER = "length(btrim(coalesce(short_title,'')))>0 AND length(btrim(coalesce(description,'')))>=40";
export type PublicStatuteProvision = { id: number; short_title: string; section: string; description: string; punishment?: string | null };
export function statuteProvisionUrl(id: number): string {
  if (!Number.isSafeInteger(id) || id < 1) throw new RangeError("Invalid statute provision ID");
  return `${getCanonicalPublicSiteUrl()}/statute/current/${id}`;
}
export function publicStatuteProvision(row: PublicStatuteProvision) {
  return { id: row.id, shortTitle: row.short_title, section: row.section,
    description: row.description, punishment: row.punishment || null,
    sourceUrl: statuteProvisionUrl(row.id), source_file: `statute:${row.id}`,
    sourceVerified: false, contentFormat: "text", coverage: "archived_statutory_provision" };
}

/** Attach a reader link only when the returned provision matches catalogue text. */
export async function linkStatuteResults<T extends { shortTitle?: string; section?: string; description?: string }>(items: T[]) {
  if (!items.length) return items;
  const found = await pool.query<PublicStatuteProvision>(`SELECT id,short_title,section,description,punishment
    FROM statutes WHERE short_title=ANY($1::text[]) AND coalesce(section,'')=ANY($2::text[])
    AND ${PUBLIC_STATUTE_FILTER} ORDER BY id LIMIT 500`,
    [[...new Set(items.map(s => s.shortTitle || ''))], [...new Set(items.map(s => s.section || ''))]]);
  return items.map(item => {
    const normalize = (s: string) => s.replace(/\s+/g, ' ').trim();
    const excerpt = normalize(item.description || '');
    const candidates = found.rows.filter(row => row.short_title === item.shortTitle &&
      (row.section || '') === (item.section || '') && excerpt.length >= 40 && normalize(row.description).startsWith(excerpt));
    // Identical catalogue copies may share the lowest permanent ID. Distinct
    // versions with the same title/section do not authorize a guessed link.
    if (!candidates.length || new Set(candidates.map(row => row.description)).size !== 1) return item;
    return { ...item, id: candidates[0].id, sourceUrl: statuteProvisionUrl(candidates[0].id) };
  });
}
const esc = (value: unknown) => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;")
  .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function renderStatuteProvision(row: PublicStatuteProvision): string {
  const title = `${row.short_title}${row.section ? ` — ${row.section}` : ""}`;
  const canonical = statuteProvisionUrl(row.id);
  const schema = JSON.stringify({ "@context": "https://schema.org", "@type": "Legislation",
    "@id": canonical, url: canonical, name: title, identifier: `statute:${row.id}` }).replace(/</g, "\\u003c");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} | Alwakeelo</title><link rel="canonical" href="${esc(canonical)}"><meta name="robots" content="index,follow">
<meta name="description" content="${esc(`${title}. Archived statutory provision on Alwakeelo.`)}">
<script type="application/ld+json">${schema}</script><style>body{margin:0;background:#faf9f6;color:#24221e;font:17px/1.7 Georgia,serif}header,main,footer{max-width:880px;margin:auto;padding:24px}header{border-bottom:1px solid #d9d3c5;font:600 16px system-ui}a{color:#655024}h1{font-size:clamp(24px,4vw,36px);line-height:1.25}article{white-space:pre-wrap;overflow-wrap:anywhere}.note,footer{font:14px/1.6 system-ui;color:#59564f}.note{padding:16px;border-left:3px solid #b39656;background:#f1eee6}nav{display:flex;gap:20px;flex-wrap:wrap}</style></head><body>
<header><nav><a href="/">ALWAKEELO</a><a href="/statute-search">Search statutes</a><a href="/judgments/browse">Judgments</a></nav></header>
<main><p class="note">Archived statutory provision. Check the original enactment, amendments and territorial applicability before relying on this text.</p>
<h1>${esc(row.short_title)}</h1>${row.section ? `<h2>${esc(row.section)}</h2>` : ""}
<article>${esc(row.description)}</article>${row.punishment ? `<h2>Punishment recorded in catalogue</h2><article>${esc(row.punishment)}</article>` : ""}
</main><footer>Source reference: statute:${row.id} · <a href="${esc(canonical)}">Permanent link</a></footer></body></html>`;
}

export function registerPublicStatuteProvisions(app: Express) {
  const read = async (req: any, res: any, html: boolean) => {
    const value = String(req.params.id || "");
    if (!/^[1-9]\d{0,9}$/.test(value) || !Number.isSafeInteger(Number(value))) {
      res.setHeader("X-Robots-Tag", "noindex");
      return res.status(404).send("Statutory provision not found");
    }
    try {
      const found = await pool.query<PublicStatuteProvision>(`SELECT id,short_title,section,description,punishment
        FROM statutes WHERE id=$1 AND ${PUBLIC_STATUTE_FILTER} LIMIT 1`, [Number(value)]);
      if (!found.rows[0]) {
        res.setHeader("X-Robots-Tag", "noindex");
        return res.status(404).send("Statutory provision not found");
      }
      res.setHeader("Cache-Control", "public, max-age=300, s-maxage=3600");
      return html ? res.type("html").send(renderStatuteProvision(found.rows[0])) : res.json(publicStatuteProvision(found.rows[0]));
    } catch {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Retry-After", "30");
      return res.status(503).send("Statutory provision temporarily unavailable");
    }
  };
  app.get("/statute/current/:id", (req, res) => read(req, res, true));
  app.get("/api/public/statute-provisions/:id", (req, res) => read(req, res, false));
}
