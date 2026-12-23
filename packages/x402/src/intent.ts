import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

export interface PaymentIntent {
  id: string;
  payer: string;
  method: "GET";
  resource: string;
  amount: number;
  recipient: string;
  network: "devnet";
  mint: string;
  expiresAt: number;
}
type Scope = Omit<PaymentIntent, "id" | "expiresAt">;
export const DEVNET_MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";

export class IntentSigner {
  constructor(private readonly key: Buffer) {
    if (key.length < 32) throw new Error("Intent key must be at least 32 bytes");
  }
  issue(scope: Scope, ttlSeconds: number, now = Math.floor(Date.now() / 1000)): string {
    const intent: PaymentIntent = { ...scope, id: randomUUID(), expiresAt: now + ttlSeconds };
    const body = Buffer.from(JSON.stringify(intent)).toString("base64url");
    return body + "." + this.mac(body).toString("base64url");
  }
  verify(token: string, expected: Scope, now = Math.floor(Date.now() / 1000)): PaymentIntent | null {
    if (typeof token !== "string" || token.length > 4096) return null;
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    try {
      const [body, tag] = parts;
      const mac = this.mac(body);
      const supplied = Buffer.from(tag, "base64url");
      if (supplied.length !== mac.length || !timingSafeEqual(supplied, mac)) return null;
      const intent = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as PaymentIntent;
      if (!Number.isSafeInteger(intent.expiresAt) || intent.expiresAt <= now ||
          typeof intent.id !== "string" || !Object.entries(expected).every(([k, v]) => intent[k as keyof Scope] === v)) return null;
      return intent;
    } catch {
      return null;
    }
  }
  private mac(body: string): Buffer { return createHmac("sha256", this.key).update(body).digest(); }
}

export interface IntentLedger {
  claim(intentId: string, signature: string): boolean;
}

/**
 * Single-host durable prototype, Node 22.13+; separate filesystem from ephemeral
 * containers. A single unique insert claims intent and signature atomically.
 * No expiration deletion to prevent replay after late confirmations.
 */
export class SqliteIntentLedger implements IntentLedger {
  private readonly db: {
    exec(sql: string): void;
    prepare(sql: string): { run(...args: string[]): { changes: number | bigint } };
    close(): void;
  };
  constructor(path: string) {
    if (!path || path === ":memory:" || path.startsWith("file:")) throw new Error("Persistent SQLite path required");
    const { DatabaseSync } = require("node:sqlite");
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;");
    this.db.exec("CREATE TABLE IF NOT EXISTS payment_claims (intent_id TEXT PRIMARY KEY, signature TEXT UNIQUE NOT NULL)");
  }
  claim(intentId: string, signature: string): boolean {
    return this.db.prepare("INSERT OR IGNORE INTO payment_claims(intent_id, signature) VALUES (?, ?)").run(intentId, signature).changes === 1;
  }
  close(): void { this.db.close(); }
}
