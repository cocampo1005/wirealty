/**
 * Small in-memory cache with a time-to-live, a size cap and in-flight request
 * de-duplication: concurrent callers asking for the same key share one
 * pending promise, so a page render, its metadata and its 404 check never
 * trigger duplicate upstream requests.
 *
 * Memory only — nothing is written to disk, and entries vanish on restart.
 */
export class TtlCache<T> {
  private readonly entries = new Map<string, { value: T; expires: number }>()
  private readonly pending = new Map<string, Promise<T>>()

  constructor(
    private readonly ttlMs: number,
    private readonly maxEntries: number,
    private readonly now: () => number = Date.now,
  ) {}

  get(key: string): T | undefined {
    const entry = this.entries.get(key)
    if (!entry) return undefined
    if (entry.expires <= this.now()) {
      this.entries.delete(key)
      return undefined
    }
    // Refresh recency for LRU eviction.
    this.entries.delete(key)
    this.entries.set(key, entry)
    return entry.value
  }

  set(key: string, value: T): void {
    this.entries.delete(key)
    this.entries.set(key, { value, expires: this.now() + this.ttlMs })
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value
      if (oldest === undefined) break
      this.entries.delete(oldest)
    }
  }

  /** Returns the cached value, or runs `load` once for all concurrent callers. Failures are not cached. */
  async getOrLoad(key: string, load: () => Promise<T>): Promise<T> {
    const cached = this.get(key)
    if (cached !== undefined) return cached
    const inflight = this.pending.get(key)
    if (inflight) return inflight
    const promise = load()
      .then((value) => {
        this.set(key, value)
        return value
      })
      .finally(() => this.pending.delete(key))
    this.pending.set(key, promise)
    return promise
  }

  get size(): number {
    return this.entries.size
  }
}
