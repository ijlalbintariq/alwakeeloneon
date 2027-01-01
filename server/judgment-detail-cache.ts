import type { JudgmentDetail } from "./storage";

/** Short-lived, memory-bounded cache. Integrity is still checked at delivery. */
export class JudgmentDetailCache<T = JudgmentDetail> {
  private entries = new Map<string, { value: T; bytes: number; expires: number }>();
  private pending = new Map<string, Promise<T | undefined>>();
  private bytes = 0;
  constructor(private readonly maxBytes = 8 * 1024 * 1024, private readonly ttlMs = 30000,
    private readonly now = Date.now, private readonly maxEntryBytes = 512 * 1024) {}

  async get(key: string, load: () => Promise<T | undefined>): Promise<T | undefined> {
    for (const [id, entry] of this.entries) if (entry.expires <= this.now()) {
      this.bytes -= entry.bytes; this.entries.delete(id);
    }
    const cached = this.entries.get(key);
    if (cached) return structuredClone(cached.value);
    const existing = this.pending.get(key);
    if (existing) { const value = await existing; return value && structuredClone(value); }
    if (this.pending.size >= 32) return load();
    const task = load().then(value => {
      if (value) {
        // Account for UTF-16 strings conservatively, including repeated fields.
        const bytes = JSON.stringify(value).length * 2;
        if (bytes <= Math.min(this.maxBytes, this.maxEntryBytes)) {
          while (this.entries.size && (this.bytes + bytes > this.maxBytes || this.entries.size >= 128)) {
            const oldest = this.entries.keys().next().value!;
            this.bytes -= this.entries.get(oldest)!.bytes; this.entries.delete(oldest);
          }
          this.entries.set(key, { value: structuredClone(value), bytes, expires: this.now() + this.ttlMs });
          this.bytes += bytes;
        }
      }
      return value;
    }).finally(() => { this.pending.delete(key); });
    this.pending.set(key, task);
    return task;
  }
}
