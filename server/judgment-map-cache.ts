import { gzip, gunzip } from "node:zlib";
import { promisify } from "node:util";

const compress = promisify(gzip);
const expand = promisify(gunzip);

// Canonical public XML only. Share an in-flight build and keep compressed pages
// for at most the existing six-hour HTTP freshness window.
export class JudgmentMapCache {
  private pages = new Map<string, { expires: number; data: Promise<Buffer | null> }>();

  clear() { this.pages.clear(); }

  async get(key: string, build: () => Promise<string | null>): Promise<string | null> {
    const hit = this.pages.get(key);
    if (hit && hit.expires > Date.now()) {
      const bytes = await hit.data;
      return bytes && (await expand(bytes)).toString();
    }
    this.pages.delete(key);
    if (this.pages.size >= 32) this.pages.delete(this.pages.keys().next().value!);
    const data = build().then(xml => xml ? compress(xml, { level: 1 }) : null);
    const entry = { expires: Date.now() + 6 * 3600_000, data };
    this.pages.set(key, entry);
    try {
      const bytes = await data;
      if (!bytes || bytes.length > 1024 * 1024) {
        if (this.pages.get(key) === entry) this.pages.delete(key);
      }
      return bytes && (await expand(bytes)).toString();
    } catch (error) {
      if (this.pages.get(key) === entry) this.pages.delete(key);
      throw error;
    }
  }
}

export const judgmentMaps = new JudgmentMapCache();
