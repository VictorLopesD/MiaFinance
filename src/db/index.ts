import path from "path";
import fs from "fs";
import { Pool } from "pg";
import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite, type PgliteDatabase } from "drizzle-orm/pglite";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import * as schema from "./schema";
import { BOOTSTRAP_DDL_SQL, RLS_POLICIES_SQL, APP_ROLE_SQL } from "./bootstrap-sql";

export type AppDatabase = NodePgDatabase<typeof schema>;

type GlobalDbState = {
  db?: AppDatabase;
  pgPool?: Pool;
  pglite?: PGlite;
  initPromise?: Promise<AppDatabase>;
  hasAppRole?: boolean;
};

const globalForDb = globalThis as unknown as { __miaFinanceDb?: GlobalDbState };
if (!globalForDb.__miaFinanceDb) {
  globalForDb.__miaFinanceDb = {};
}

function normalizeDatabaseUrl(raw: string | undefined): string {
  if (!raw) return "";
  const unquoted = raw.trim().replace(/^['"]|['"]$/g, "").trim();
  if (!unquoted || unquoted.startsWith("pglite://")) return unquoted;
  try {
    const parsed = new URL(unquoted);
    parsed.searchParams.delete("channel_binding");
    return parsed.toString();
  } catch {
    return unquoted;
  }
}

async function initializeDatabase(): Promise<AppDatabase> {
  const state = globalForDb.__miaFinanceDb!;
  const databaseUrl = normalizeDatabaseUrl(process.env.DATABASE_URL);

  if (databaseUrl && !databaseUrl.startsWith("pglite://")) {
    const pool = new Pool({
      connectionString: databaseUrl,
      max: 10,
      idleTimeoutMillis: 30_000,
    });
    state.pgPool = pool;
    const db = drizzlePg(pool, { schema });

    // Skip heavy multi-statement DDL on cold starts when schema is already bootstrapped
    const check = await pool.query<{ tbl: string | null }>(
      "SELECT to_regclass('public.plan_activation_codes') AS tbl"
    );
    if (!check.rows[0]?.tbl) {
      await pool.query(BOOTSTRAP_DDL_SQL);
      try {
        await pool.query(RLS_POLICIES_SQL);
      } catch {
        // Some managed Postgres providers manage RLS via migrations
      }
      try {
        await pool.query(APP_ROLE_SQL);
        state.hasAppRole = true;
      } catch {
        state.hasAppRole = false;
      }
    } else {
      state.hasAppRole = false;
    }

    state.db = db;
    return db;
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "DATABASE_URL não configurada em produção. Configure a connection string do PostgreSQL (Neon/Supabase) nas variáveis de ambiente."
    );
  }

  // Zero-config embedded PostgreSQL 16 (PGlite) persisted on server filesystem
  const dataDir = path.join(process.cwd(), ".data", "pglite");
  fs.mkdirSync(dataDir, { recursive: true });
  const client = new PGlite(dataDir);
  await client.waitReady;
  state.pglite = client;

  await client.exec(BOOTSTRAP_DDL_SQL);
  await client.exec(RLS_POLICIES_SQL);
  try {
    await client.exec(APP_ROLE_SQL);
    state.hasAppRole = true;
  } catch {
    state.hasAppRole = false;
  }

  const db = drizzlePglite(client, { schema }) as unknown as AppDatabase;
  state.db = db;
  return db;
}

export async function getDb(): Promise<AppDatabase> {
  const state = globalForDb.__miaFinanceDb!;
  if (state.db) return state.db;
  if (!state.initPromise) {
    state.initPromise = initializeDatabase().catch((err) => {
      state.initPromise = undefined;
      throw err;
    });
  }
  return state.initPromise;
}

/**
 * Executa operacoes de negocio dentro de uma transacao PostgreSQL com
 * Row Level Security (RLS) forcado para o workspace autenticado.
 */
export async function withWorkspaceRLS<T>(
  workspaceId: string,
  fn: (tx: AppDatabase) => Promise<T>
): Promise<T> {
  // Validacao estrita de UUID para impedir qualquer injecao no set_config
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(workspaceId)
  ) {
    throw new Error("Invalid workspaceId UUID");
  }

  const db = await getDb();
  const state = globalForDb.__miaFinanceDb!;

  // Cast seguro pois tanto NodePgDatabase quanto PgliteDatabase compartilham a API de transaction
  return await (db as NodePgDatabase<typeof schema>).transaction(async (tx) => {
    await tx.execute(
      sql`SELECT set_config('app.current_workspace_id', ${workspaceId}, true)`
    );
    if (state.hasAppRole) {
      await tx.execute(sql`SET LOCAL ROLE mia_app_user`);
    }
    return await fn(tx as unknown as AppDatabase);
  });
}

export * from "./schema";
