import { getSql } from "@/lib/db";

let schemaInitialized = false;

export async function ensureGameSchema(): Promise<boolean> {
  const sql = getSql();
  if (!sql) return false;
  if (schemaInitialized) return true;

  await sql`
    CREATE TABLE IF NOT EXISTS jetwash_profiles (
      user_id TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS jetwash_progress (
      user_id TEXT PRIMARY KEY,
      unlocked_index INTEGER NOT NULL DEFAULT 0,
      active_job_id TEXT NOT NULL DEFAULT 'patio',
      completed_jobs JSONB NOT NULL DEFAULT '{}'::jsonb,
      daily_completed JSONB NOT NULL DEFAULT '{}'::jsonb,
      in_progress JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS jetwash_leaderboard (
      id BIGSERIAL PRIMARY KEY,
      board_key TEXT NOT NULL,
      player_key TEXT NOT NULL,
      user_id TEXT,
      display_name TEXT NOT NULL,
      score INTEGER NOT NULL DEFAULT 0,
      seconds INTEGER NOT NULL DEFAULT 0,
      jobs_completed INTEGER NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (board_key, player_key)
    )
  `;

  await sql`
    CREATE INDEX IF NOT EXISTS idx_jetwash_leaderboard_board_score
    ON jetwash_leaderboard (board_key, score DESC, seconds ASC, updated_at ASC)
  `;

  await sql`
    CREATE INDEX IF NOT EXISTS idx_jetwash_leaderboard_user_id
    ON jetwash_leaderboard (user_id)
  `;

  schemaInitialized = true;
  return true;
}

export async function getResolvedDisplayName(
  userIds: string[],
  fallbackName: string,
): Promise<string> {
  const sql = getSql();
  if (!sql || userIds.length === 0) return fallbackName;
  await ensureGameSchema();

  const rows = await sql`
    SELECT display_name
    FROM jetwash_profiles
    WHERE user_id = ANY(${userIds})
    ORDER BY updated_at DESC
    LIMIT 1
  `;

  const row = rows[0];
  if (row && typeof row.display_name === "string" && row.display_name.trim()) {
    return row.display_name.trim();
  }
  return fallbackName;
}
