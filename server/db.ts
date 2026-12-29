import { mkdirSync } from "node:fs";
import { SEED_ORDERS } from "./domain/seed-orders.ts";
import type { OrderStore } from "./domain/tools.ts";
import type { CallRecord, Order, StoredCall } from "./domain/types.ts";
import type { DroppedCall, ResumeData } from "./voice/session.ts";

type Row = Record<string, unknown>;
interface Sql {
  query(text: string, params?: unknown[]): Promise<{ rows: Row[] }>;
  close(): Promise<void>;
}

/** Hosted Postgres when DATABASE_URL is set, otherwise Postgres embedded in this process. Same SQL for both. */
async function connect(url: string | undefined, localDir: string | undefined): Promise<Sql> {
  if (url) {
    const { default: pg } = await import("pg");
    const pool = new pg.Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 10_000 });
    // Neon closes idle connections. Without this handler that would crash the server.
    pool.on("error", (error) => console.warn("[db] idle connection dropped:", error.message));
    return {
      query: async (text, params) => ({ rows: (await pool.query(text, params)).rows as Row[] }),
      close: () => pool.end(),
    };
  }
  const { PGlite } = await import("@electric-sql/pglite");
  if (localDir) mkdirSync(localDir, { recursive: true });
  const lite = await PGlite.create(localDir);
  return {
    query: async (text, params) => ({ rows: (await lite.query(text, params)).rows as Row[] }),
    close: () => lite.close(),
  };
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, status TEXT NOT NULL, details JSONB NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS calls (
     id TEXT PRIMARY KEY,
     started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     ended_at TIMESTAMPTZ,
     body JSONB NOT NULL DEFAULT '{}',
     strip BYTEA
   )`,
  // For going on with a call after its connection dropped. `connection` counts them, and only the newest may write.
  `ALTER TABLE calls ADD COLUMN IF NOT EXISTS key TEXT, ADD COLUMN IF NOT EXISTS resume JSONB,
     ADD COLUMN IF NOT EXISTS connection INTEGER NOT NULL DEFAULT 1`,
  // A counter row, not a sequence: Postgres sequences skip 32 numbers after every hard stop.
  `CREATE TABLE IF NOT EXISTS call_counter (only_row BOOLEAN PRIMARY KEY DEFAULT true CHECK (only_row), last INTEGER NOT NULL)`,
  `INSERT INTO call_counter (last) SELECT COALESCE(MAX(substr(id, 6)::int), 0) FROM calls ON CONFLICT DO NOTHING`,
];

const toOrder = (row: Row): Order => ({ ...(row.details as Order), status: row.status as Order["status"] });

/** Postgres does not keep the order of JSON fields. This puts the record back in the order of the brief. */
function inBriefOrder(record: CallRecord | null | undefined): CallRecord | null {
  if (!record) return null;
  const { call_id, customer_intent, order_id, customer_verified, resolution_status, tools_used, handed_off_to_human,
    language, customer_sentiment, voice_settings: { speed, tone, reply_length }, call_summary } = record;
  return { call_id, customer_intent, order_id, customer_verified, resolution_status, tools_used, handed_off_to_human,
    language, customer_sentiment, voice_settings: { speed, tone, reply_length }, call_summary };
}

const toCall = (row: Row): StoredCall => ({
  endReason: null, transcript: [], events: [], handoff: null, quality: null, overview: null, customInstructions: "",
  ...(row.body as Partial<StoredCall>),
  record: inBriefOrder((row.body as Partial<StoredCall>).record),
  id: row.id as string,
  startedAt: new Date(row.started_at as string).toISOString(),
  endedAt: row.ended_at ? new Date(row.ended_at as string).toISOString() : null,
});

export type CallBody = Omit<StoredCall, "id" | "startedAt" | "endedAt">;

export class Database implements OrderStore {
  private readonly sql: Sql;
  private constructor(sql: Sql) {
    this.sql = sql;
  }

  static async open(options: { url?: string; localDir?: string } = {}): Promise<Database> {
    const db = new Database(await connect(options.url, options.localDir));
    for (const statement of SCHEMA) await db.sql.query(statement);
    await db.addMissingOrders();
    return db;
  }

  private async addMissingOrders() {
    for (const { status, ...details } of SEED_ORDERS) {
      await this.sql.query(
        `INSERT INTO orders (id, status, details) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`,
        [details.id, status, JSON.stringify(details)],
      );
    }
  }

  async get(id: string): Promise<Order | null> {
    const { rows } = await this.sql.query(`SELECT status, details FROM orders WHERE id = $1`, [id]);
    return rows[0] ? toOrder(rows[0]) : null;
  }

  async listOrders(): Promise<Order[]> {
    return (await this.sql.query(`SELECT status, details FROM orders ORDER BY id`)).rows.map(toOrder);
  }

  /** The rule is part of the write itself, so two calls at the same moment cannot both succeed. */
  async cancelIfProcessing(id: string): Promise<boolean> {
    const { rows } = await this.sql.query(
      `UPDATE orders SET status = 'Cancelled' WHERE id = $1 AND status = 'Processing' RETURNING id`, [id],
    );
    return rows.length === 1;
  }

  /** Restores the original orders. Call history is kept. */
  async resetOrders(): Promise<void> {
    for (const { status, ...details } of SEED_ORDERS) {
      await this.sql.query(
        `INSERT INTO orders (id, status, details) VALUES ($1, $2, $3)
         ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, details = EXCLUDED.details`,
        [details.id, status, JSON.stringify(details)],
      );
    }
  }

  async startCall(key: string): Promise<string> {
    const { rows } = await this.sql.query(
      `WITH next AS (UPDATE call_counter SET last = last + 1 RETURNING last::text AS n)
       INSERT INTO calls (id, key) SELECT 'CALL-' || lpad(n, GREATEST(4, length(n)), '0'), $1 FROM next RETURNING id`, [key],
    );
    return rows[0]!.id as string;
  }

  /** Null `resume` means the call is over. Returns false if a newer connection has taken the call. */
  async saveCall(id: string, connection: number, body: CallBody, resume: ResumeData | null): Promise<boolean> {
    const { rows } = await this.sql.query(
      `UPDATE calls SET body = $3, resume = $4, ended_at = CASE WHEN $4::jsonb IS NULL THEN now() END
       WHERE id = $1 AND connection = $2 AND ended_at IS NULL RETURNING id`,
      [id, connection, JSON.stringify(body), resume && JSON.stringify(resume)],
    );
    return rows.length === 1;
  }

  /** Gives a call that is still open to a new connection. One statement, so two connections cannot both get it. */
  async takeOver(id: string, key: string): Promise<DroppedCall | null> {
    const { rows } = await this.sql.query(
      `UPDATE calls SET connection = connection + 1
       WHERE id = $1 AND key = $2 AND ended_at IS NULL AND resume IS NOT NULL RETURNING connection, body, resume`,
      [String(id), String(key)],
    );
    return (rows[0] as unknown as DroppedCall | undefined) ?? null;
  }

  /** Adds what is written after the call without touching the rest. */
  async updateCall(id: string, part: Partial<CallBody>): Promise<void> {
    await this.sql.query(`UPDATE calls SET body = body || $2::jsonb WHERE id = $1`, [id, JSON.stringify(part)]);
  }

  async saveStrip(id: string, strip: Buffer): Promise<void> {
    await this.sql.query(`UPDATE calls SET strip = $2 WHERE id = $1`, [id, strip]);
  }

  async getStrip(id: string): Promise<Buffer | null> {
    const { rows } = await this.sql.query(`SELECT strip FROM calls WHERE id = $1`, [id]);
    return rows[0]?.strip ? Buffer.from(rows[0].strip as Uint8Array) : null;
  }

  async getCall(id: string): Promise<StoredCall | null> {
    const { rows } = await this.sql.query(`SELECT id, started_at, ended_at, body FROM calls WHERE id = $1`, [id]);
    return rows[0] ? toCall(rows[0]) : null;
  }

  async listCalls(limit = 100): Promise<StoredCall[]> {
    const { rows } = await this.sql.query(
      `SELECT id, started_at, ended_at, body FROM calls WHERE ended_at IS NOT NULL ORDER BY started_at DESC, id DESC LIMIT $1`, [limit],
    );
    return rows.map(toCall);
  }

  close(): Promise<void> {
    return this.sql.close();
  }
}
