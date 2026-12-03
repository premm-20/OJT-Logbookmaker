import { getDb } from "@/lib/db";

/**
 * `app_users` holds the student accounts from when the app had sign-in.
 * Sign-in is gone; the admin panel still lists these older accounts.
 */
export interface UserRecord {
  id: string;
  name: string;
  email: string;
  mobile: string | null;
  avatar_url: string | null;
  neon_user_id: string | null;
}

let tableReady: Promise<void> | null = null;

/** Creates / upgrades the accounts table on first use. */
export function ensureUsersTable(): Promise<void> {
  if (!tableReady) {
    tableReady = (async () => {
      const sql = getDb();
      await sql`
        CREATE TABLE IF NOT EXISTS app_users (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          email TEXT NOT NULL UNIQUE,
          mobile TEXT UNIQUE,
          avatar_url TEXT,
          neon_user_id TEXT UNIQUE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          last_login_at TIMESTAMPTZ
        );
      `;
      // Upgrades for tables created by earlier versions of the app.
      await sql`ALTER TABLE app_users ADD COLUMN IF NOT EXISTS neon_user_id TEXT UNIQUE`;
      await sql`ALTER TABLE app_users ALTER COLUMN mobile DROP NOT NULL`;
    })().catch((err) => {
      tableReady = null;
      throw err;
    });
  }
  return tableReady;
}
