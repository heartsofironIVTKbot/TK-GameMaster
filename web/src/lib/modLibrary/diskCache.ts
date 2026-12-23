// Library files kept on the server's own disk. Render empties it at every
// deploy, so nothing may depend on what is in here.
import fs from "node:fs/promises";
import path from "node:path";

const NAME = /^[\w-]+$/;
const DRAFT = ".tmp";

/** Files up to a total size, the least used dropped first. Only for files
 * that never change. A full or broken disk only means more downloads. */
export class DiskCache {
  private readonly root: string;
  private readonly limit: number;
  /** Name → size, the least used first. */
  private kept: Promise<Map<string, number>> | null = null;
  private readonly loading = new Map<string, Promise<Uint8Array | null>>();
  private complained = false;

  constructor(root: string, limit: number) {
    this.root = root;
    this.limit = limit;
  }

  /** Everyone asking at once shares one `load`. Missing files aren't remembered. */
  get(name: string, load: () => Promise<Uint8Array | null>): Promise<Uint8Array | null> {
    if (!NAME.test(name)) throw new Error("Not a name for a kept file");
    let request = this.loading.get(name);
    if (!request) {
      request = this.find(name, load).finally(() => this.loading.delete(name));
      this.loading.set(name, request);
    }
    return request;
  }

  /** Drop every file whose name starts like this. */
  async forget(start: string): Promise<void> {
    const kept = await this.open();
    await Promise.all([...kept.keys()].filter((name) => name.startsWith(start)).map((name) => this.drop(kept, name)));
  }

  private async find(name: string, load: () => Promise<Uint8Array | null>): Promise<Uint8Array | null> {
    const kept = await this.open();
    const size = kept.get(name);
    if (size !== undefined) {
      const bytes = await fs.readFile(this.file(name)).catch(() => null);
      kept.delete(name);
      if (bytes?.length === size) {
        // Back in at the end: the front is the least used.
        kept.set(name, size);
        return bytes;
      }
    }
    const bytes = await load();
    if (bytes && bytes.length <= this.limit) await this.keep(kept, name, bytes);
    return bytes;
  }

  /** Written under another name first: a file is there in full or not at all. */
  private async keep(kept: Map<string, number>, name: string, bytes: Uint8Array): Promise<void> {
    const draft = `${this.file(name)}.${crypto.randomUUID()}${DRAFT}`;
    try {
      await fs.writeFile(draft, bytes);
      await fs.rename(draft, this.file(name));
    } catch (error) {
      await fs.rm(draft, { force: true }).catch(() => {});
      if (!this.complained) console.warn("[mod-library] nothing can be kept on the disk:", (error as NodeJS.ErrnoException).code);
      this.complained = true;
      return;
    }
    kept.set(name, bytes.length);
    await this.shrink(kept);
  }

  private async shrink(kept: Map<string, number>): Promise<void> {
    let total = 0;
    for (const size of kept.values()) total += size;
    for (const [name, size] of [...kept]) {
      if (total <= this.limit) return;
      total -= size;
      await this.drop(kept, name);
    }
  }

  private async drop(kept: Map<string, number>, name: string): Promise<void> {
    kept.delete(name);
    await fs.rm(this.file(name), { force: true }).catch(() => {});
  }

  private open(): Promise<Map<string, number>> {
    this.kept ??= this.look();
    return this.kept;
  }

  /** What an earlier run left behind, if anything. */
  private async look(): Promise<Map<string, number>> {
    await fs.mkdir(this.root, { recursive: true }).catch(() => {});
    const names = await fs.readdir(this.root).catch(() => []);
    await Promise.all(names.filter((name) => name.endsWith(DRAFT)).map((name) => fs.rm(this.file(name), { force: true }).catch(() => {})));
    const found = await Promise.all(
      names.filter((name) => NAME.test(name)).map(async (name) => ({ name, about: await fs.stat(this.file(name)).catch(() => null) })),
    );
    const files = found.flatMap(({ name, about }) => (about?.isFile() ? [{ name, size: about.size, at: about.mtimeMs }] : []));
    const kept = new Map(files.sort((a, b) => a.at - b.at).map(({ name, size }) => [name, size]));
    await this.shrink(kept);
    return kept;
  }

  private file(name: string): string {
    return path.join(this.root, name);
  }
}
