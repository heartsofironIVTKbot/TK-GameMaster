// A private Backblaze B2 bucket through its S3-compatible address: put, get,
// size, list and remove are all the mod library needs. Server only: it holds the key.
import { createHash, createHmac } from "node:crypto";

export interface BucketSettings {
  keyId: string;
  appKey: string;
  bucket: string;
  /** e.g. s3.eu-central-003.backblazeb2.com */
  endpoint: string;
}

export interface BucketEntry {
  key: string;
  size: number;
  /** Changes whenever the contents do. */
  etag: string;
  /** When it was put there, in milliseconds. */
  putAt: number;
}

const NAMES = {
  keyId: "B2_LIBRARY_KEY_ID",
  appKey: "B2_LIBRARY_APP_KEY",
  bucket: "B2_LIBRARY_BUCKET",
  endpoint: "B2_LIBRARY_ENDPOINT",
} as const;
const TRIES = 4;
/** Files are written once or twice; this only stops an endless loop. */
const MOST_VERSIONS = 100;

/** Null when nothing is set. Half-set is a mistake worth stopping for. */
export function readBucketSettings(env: Record<string, string | undefined>): BucketSettings | null {
  const value = (name: string) => env[name]?.trim() ?? "";
  const missing = Object.values(NAMES).filter((name) => !value(name));
  if (missing.length === Object.keys(NAMES).length) return null;
  if (missing.length > 0) throw new Error(`The mod library's storage is missing: ${missing.join(", ")}`);
  const endpoint = value(NAMES.endpoint).replace(/^https:\/\//, "").replace(/\/+$/, "");
  if (!/^s3\.[a-z0-9-]+\.backblazeb2\.com$/.test(endpoint)) throw new Error(`${NAMES.endpoint} is not a Backblaze address`);
  return { keyId: value(NAMES.keyId), appKey: value(NAMES.appKey), bucket: value(NAMES.bucket), endpoint };
}

const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Buffer, data: string) => createHmac("sha256", key).update(data).digest();
const encode = (text: string) => encodeURIComponent(text).replace(/[!'()*]/g, (sign) => `%${sign.charCodeAt(0).toString(16).toUpperCase()}`);

/** AWS Signature Version 4, which B2 uses too: → the Authorization header.
 * `headers` must hold everything that is signed, with lowercase names. */
export function signRequest(
  { keyId, appKey, region }: { keyId: string; appKey: string; region: string },
  { method, url, headers }: { method: string; url: URL; headers: Record<string, string> },
): string {
  const time = headers["x-amz-date"];
  const names = Object.keys(headers).sort();
  const query = [...url.searchParams].map(([name, value]) => `${encode(name)}=${encode(value)}`).sort().join("&");
  const canonical = [
    method, url.pathname, query, ...names.map((name) => `${name}:${headers[name].trim()}`), "", names.join(";"), headers["x-amz-content-sha256"],
  ].join("\n");
  const scope = `${time.slice(0, 8)}/${region}/s3/aws4_request`;
  const key = [region, "s3", "aws4_request"].reduce(hmac, hmac(`AWS4${appKey}`, time.slice(0, 8)));
  const signature = hmac(key, ["AWS4-HMAC-SHA256", time, scope, sha256(canonical)].join("\n")).toString("hex");
  return `AWS4-HMAC-SHA256 Credential=${keyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}`;
}

const unescape = (text: string) =>
  text.replace(/&(lt|gt|quot|apos|amp);/g, (_, name: string) => ({ lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" })[name] ?? "");

/** Today's free downloads are used up. B2 answers this with "access denied",
 * and starts counting again at midnight UTC. */
export class UsedUpError extends Error {}

export class Bucket {
  private readonly settings: BucketSettings;
  private readonly request: typeof fetch;
  private readonly pause: (ms: number) => Promise<void>;

  constructor(
    settings: BucketSettings,
    request: typeof fetch = fetch,
    pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  ) {
    this.settings = settings;
    this.request = request;
    this.pause = pause;
  }

  async put(key: string, bytes: Uint8Array): Promise<void> {
    const answer = await this.send("PUT", key, { body: bytes });
    if (!answer.ok) await this.fail("save", answer);
  }

  /** Null when there is no such file. `start` and `size` pick out a piece. */
  async get(key: string, piece?: { start: number; size: number }): Promise<Uint8Array | null> {
    const headers: Record<string, string> = piece ? { range: `bytes=${piece.start}-${piece.start + piece.size - 1}` } : {};
    const answer = await this.send("GET", key, { headers });
    if (answer.status === 404) return null;
    if (!answer.ok) await this.fail("read", answer);
    return new Uint8Array(await answer.arrayBuffer());
  }

  async size(key: string): Promise<number | null> {
    const answer = await this.send("HEAD", key);
    if (answer.status === 404) return null;
    // This kind of answer never says why; a read of one byte does.
    if (answer.status === 403) await this.get(key, { start: 0, size: 1 });
    if (!answer.ok) await this.fail("look up", answer);
    return Number(answer.headers.get("content-length"));
  }

  /** For good: without its version, B2 would only hide a file and go on
   * counting it. B2 also keeps what the file held before, and that comes back
   * once the newest version is gone: so until nothing is left. */
  async remove(key: string): Promise<void> {
    for (let version = 0; version < MOST_VERSIONS; version += 1) {
      const found = await this.send("HEAD", key);
      if (found.status === 404) return;
      if (!found.ok) await this.fail("look up", found);
      const versionId = found.headers.get("x-amz-version-id");
      const answer = await this.send("DELETE", key, { query: versionId ? { versionId } : {} });
      if (!answer.ok && answer.status !== 404) await this.fail("remove", answer);
    }
    throw new Error("The mod library's storage keeps bringing a removed file back");
  }

  async list(prefix: string): Promise<BucketEntry[]> {
    const found: BucketEntry[] = [];
    let next: string | undefined;
    do {
      const query: Record<string, string> = { "list-type": "2", prefix, ...(next ? { "continuation-token": next } : {}) };
      const answer = await this.send("GET", "", { query });
      if (!answer.ok) await this.fail("list", answer);
      const text = await answer.text();
      const field = (part: string, name: string) => unescape(new RegExp(`<${name}>([^<]*)</${name}>`).exec(part)?.[1] ?? "");
      for (const [, part] of text.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
        found.push({ key: field(part, "Key"), size: Number(field(part, "Size")), etag: field(part, "ETag"), putAt: Date.parse(field(part, "LastModified")) });
      }
      next = field(text, "IsTruncated") === "true" ? field(text, "NextContinuationToken") || undefined : undefined;
    } while (next);
    return found;
  }

  /** B2 now and then answers "busy, try again": that is normal there. */
  private async send(
    method: string,
    key: string,
    { headers = {}, query = {}, body }: { headers?: Record<string, string>; query?: Record<string, string>; body?: Uint8Array } = {},
  ): Promise<Response> {
    const { endpoint, bucket, keyId, appKey } = this.settings;
    const url = new URL(`https://${endpoint}/${encode(bucket)}${key ? `/${key.split("/").map(encode).join("/")}` : ""}`);
    for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
    for (let attempt = 1; ; attempt++) {
      const signed: Record<string, string> = {
        ...headers,
        host: endpoint,
        "x-amz-content-sha256": sha256(body ?? ""),
        "x-amz-date": new Date().toISOString().replace(/[-:]|\.\d{3}/g, ""),
      };
      const authorization = signRequest({ keyId, appKey, region: endpoint.split(".")[1] }, { method, url, headers: signed });
      const last = attempt === TRIES;
      try {
        const answer = await this.request(url, {
          method,
          headers: { ...signed, authorization },
          body: body as Uint8Array<ArrayBuffer> | undefined,
          cache: "no-store",
          signal: AbortSignal.timeout(60_000),
        });
        if (last || (answer.status < 500 && answer.status !== 429 && answer.status !== 408)) return answer;
        await answer.body?.cancel();
      } catch (error) {
        if (last) throw new Error("The mod library's storage could not be reached", { cause: error });
      }
      await this.pause(300 * 2 ** attempt);
    }
  }

  /** Only B2's short error code: its full answer can repeat the key's id. */
  private async fail(action: string, answer: Response): Promise<never> {
    const text = await answer.text().catch(() => "");
    if (/\bcap exceeded\b/i.test(text)) throw new UsedUpError(`The mod library's storage is used up for today (${action})`);
    const code = /<Code>(\w+)<\/Code>/.exec(text)?.[1] ?? "no reason given";
    throw new Error(`The mod library's storage refused to ${action} (${answer.status}, ${code})`);
  }
}
