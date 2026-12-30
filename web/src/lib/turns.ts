/** Waited longer than allowed for their turn. */
export class TurnTooLate extends Error {
  constructor() {
    super("Waited too long for a turn");
    this.name = "TurnTooLate";
  }
}

/**
 * One at a time per key, in the order they came, inside this server process.
 * Whoever waits holds nothing meanwhile: no database connection, no lock.
 */
export class Turns {
  private readonly maxWaitMs: number;
  /** The last one in line per key: settles once they are done. */
  private readonly last = new Map<string, Promise<void>>();

  constructor(maxWaitMs: number) {
    this.maxWaitMs = maxWaitMs;
  }

  async take<T>(key: string, work: () => Promise<T>): Promise<T> {
    const before = this.last.get(key) ?? Promise.resolve();
    let done = () => {};
    const mine = new Promise<void>((resolve) => {
      done = resolve;
    });
    this.last.set(key, mine);
    const leave = () => {
      done();
      if (this.last.get(key) === mine) this.last.delete(key);
    };

    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), this.maxWaitMs);
    });
    const reached = await Promise.race([before.then(() => true), late]);
    clearTimeout(timer);
    if (!reached) {
      // Out of the line, but whoever comes after still waits for those before.
      void before.then(leave);
      throw new TurnTooLate();
    }
    try {
      return await work();
    } finally {
      leave();
    }
  }
}
