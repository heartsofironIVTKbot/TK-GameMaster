/** Things by their name, for the kinds of name of which the game doesn't care
 * which letters are capitals. Mods rely on that: they write GRE_army in a
 * focus and gre_army where the spirit is. */
export class Names<T> extends Map<string, T> {
  private readonly written = new Map<string, string>();

  constructor(entries: Iterable<readonly [string, T]> = []) {
    super();
    for (const [name, value] of entries) this.set(name, value);
  }

  /** The name as it is written where the thing itself is. */
  named(name: string): string {
    return super.has(name) ? name : (this.written.get(name.toLowerCase()) ?? name);
  }

  override get(name: string): T | undefined {
    return super.get(this.named(name));
  }

  override has(name: string): boolean {
    return super.has(this.named(name));
  }

  override set(name: string, value: T): this {
    this.written.set(name.toLowerCase(), name);
    return super.set(name, value);
  }
}
