/** Files kept in memory up to a total size, the least used dropped first.
 * Only for files that never change. */
export class ByteCache {
  private readonly limit: number;
  private readonly kept = new Map<string, Uint8Array>();
  private readonly loading = new Map<string, Promise<Uint8Array | null>>();
  private size = 0;

  constructor(limit: number) {
    this.limit = limit;
  }

  /** Everyone asking at once shares one `load`. Missing files aren't remembered. */
  async get(key: string, load: () => Promise<Uint8Array | null>): Promise<Uint8Array | null> {
    const known = this.kept.get(key);
    if (known) {
      // Back in at the end: the front is the least used.
      this.kept.delete(key);
      this.kept.set(key, known);
      return known;
    }
    let request = this.loading.get(key);
    if (!request) {
      request = load()
        .then((bytes) => {
          if (bytes) this.keep(key, bytes);
          return bytes;
        })
        .finally(() => this.loading.delete(key));
      this.loading.set(key, request);
    }
    return request;
  }

  private keep(key: string, bytes: Uint8Array): void {
    this.kept.set(key, bytes);
    this.size += bytes.length;
    for (const [oldest, { length }] of this.kept) {
      if (this.size <= this.limit) return;
      this.kept.delete(oldest);
      this.size -= length;
    }
  }
}
