import { NextRequest, NextResponse } from "next/server";
import { getServerSession, getSessionUserIds } from "@/lib/auth/server";
import { getSql } from "@/lib/db";
import { ensureGameSchema } from "@/lib/game-db";
import {
  getDefaultProgress,
  mergeProgress,
  STORY_JOBS,
  type InProgressRecord,
  type JobRecord,
  type PlayerProgress,
} from "@/lib/game-data";

function sanitizeJobRecordMap(raw: unknown): Record<string, JobRecord> {
  if (!raw || typeof raw !== "object") return {};
  const result: Record<string, JobRecord> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (key.length > 40 || !val || typeof val !== "object") continue;
    const rec = val as Record<string, unknown>;
    const bestSeconds = Number(rec.bestSeconds);
    const efficiency = Number(rec.efficiency);
    const completions = Number(rec.completions);
    const completedAt =
      typeof rec.completedAt === "string" ? rec.completedAt : new Date().toISOString();
    if (!Number.isFinite(bestSeconds) || bestSeconds < 0) continue;
    result[key] = {
      completedAt,
      bestSeconds: Math.min(36000, Math.max(1, Math.round(bestSeconds))),
      efficiency: Number.isFinite(efficiency)
        ? Math.min(100, Math.max(1, Math.round(efficiency)))
        : 85,
      completions: Number.isFinite(completions)
        ? Math.min(9999, Math.max(1, Math.round(completions)))
        : 1,
    };
  }
  return result;
}

function sanitizeInProgressMap(raw: unknown): Record<string, InProgressRecord> {
  if (!raw || typeof raw !== "object") return {};
  const result: Record<string, InProgressRecord> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (key.length > 40 || !val || typeof val !== "object") continue;
    const rec = val as Record<string, unknown>;
    const percent = Number(rec.percent);
    const elapsedSeconds = Number(rec.elapsedSeconds);
    const updatedAt =
      typeof rec.updatedAt === "string" ? rec.updatedAt : new Date().toISOString();
    if (!Number.isFinite(percent)) continue;
    const grimeSnapshot =
      typeof rec.grimeSnapshot === "string" &&
      rec.grimeSnapshot.length > 0 &&
      rec.grimeSnapshot.length <= 16000 &&
      /^[A-Za-z0-9+/=:_|-]+$/.test(rec.grimeSnapshot)
        ? rec.grimeSnapshot
        : undefined;
    result[key] = {
      percent: Math.min(100, Math.max(0, Math.round(percent))),
      elapsedSeconds: Number.isFinite(elapsedSeconds)
        ? Math.min(36000, Math.max(0, Math.round(elapsedSeconds)))
        : 0,
      updatedAt,
      ...(grimeSnapshot ? { grimeSnapshot } : {}),
    };
  }
  return result;
}

function parseRowToProgress(row: Record<string, unknown>): PlayerProgress {
  return {
    unlockedIndex: Math.min(
      STORY_JOBS.length - 1,
      Math.max(0, Number(row.unlocked_index ?? 0) || 0),
    ),
    activeJobId:
      typeof row.active_job_id === "string" && row.active_job_id
        ? row.active_job_id
        : STORY_JOBS[0].id,
    completedJobs: sanitizeJobRecordMap(row.completed_jobs),
    dailyCompleted: sanitizeJobRecordMap(row.daily_completed),
    inProgress: sanitizeInProgressMap(row.in_progress),
    updatedAt:
      row.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : typeof row.updated_at === "string"
          ? row.updated_at
          : new Date().toISOString(),
  };
}

export async function GET() {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sql = getSql();
  if (!sql) {
    return NextResponse.json({ progress: null, configured: false });
  }

  try {
    await ensureGameSchema();
    const userIds = getSessionUserIds(session);
    const rows = await sql`
      SELECT unlocked_index, active_job_id, completed_jobs, daily_completed, in_progress, updated_at
      FROM jetwash_progress
      WHERE user_id = ANY(${userIds})
      ORDER BY updated_at DESC
    `;

    if (rows.length === 0) {
      return NextResponse.json({ progress: null, configured: true });
    }

    let merged = parseRowToProgress(rows[0] as Record<string, unknown>);
    for (let i = 1; i < rows.length; i++) {
      merged = mergeProgress(merged, parseRowToProgress(rows[i] as Record<string, unknown>));
    }

    return NextResponse.json({ progress: merged, configured: true });
  } catch {
    return NextResponse.json({ error: "Could not load progress." }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const incomingRaw = (body as { progress?: unknown })?.progress;
  if (!incomingRaw || typeof incomingRaw !== "object") {
    return NextResponse.json({ error: "Missing progress payload." }, { status: 400 });
  }

  const rec = incomingRaw as Record<string, unknown>;
  const incoming: PlayerProgress = {
    unlockedIndex: Math.min(
      STORY_JOBS.length - 1,
      Math.max(0, Number(rec.unlockedIndex ?? 0) || 0),
    ),
    activeJobId:
      typeof rec.activeJobId === "string" && rec.activeJobId.length <= 40
        ? rec.activeJobId
        : STORY_JOBS[0].id,
    completedJobs: sanitizeJobRecordMap(rec.completedJobs),
    dailyCompleted: sanitizeJobRecordMap(rec.dailyCompleted),
    inProgress: sanitizeInProgressMap(rec.inProgress),
    updatedAt: new Date().toISOString(),
  };

  const sql = getSql();
  if (!sql) {
    return NextResponse.json({ progress: incoming, configured: false });
  }

  try {
    await ensureGameSchema();
    const userIds = getSessionUserIds(session);
    const existingRows = await sql`
      SELECT unlocked_index, active_job_id, completed_jobs, daily_completed, in_progress, updated_at
      FROM jetwash_progress
      WHERE user_id = ANY(${userIds})
      ORDER BY updated_at DESC
    `;

    let merged = incoming;
    if (existingRows.length > 0) {
      let existing = parseRowToProgress(existingRows[0] as Record<string, unknown>);
      for (let i = 1; i < existingRows.length; i++) {
        existing = mergeProgress(
          existing,
          parseRowToProgress(existingRows[i] as Record<string, unknown>),
        );
      }
      merged = mergeProgress(existing, incoming);
    } else {
      merged = mergeProgress(getDefaultProgress(), incoming);
    }

    await sql`
      INSERT INTO jetwash_progress (
        user_id,
        unlocked_index,
        active_job_id,
        completed_jobs,
        daily_completed,
        in_progress,
        updated_at
      )
      VALUES (
        ${session.user.id},
        ${merged.unlockedIndex},
        ${merged.activeJobId},
        ${JSON.stringify(merged.completedJobs)}::jsonb,
        ${JSON.stringify(merged.dailyCompleted)}::jsonb,
        ${JSON.stringify(merged.inProgress)}::jsonb,
        NOW()
      )
      ON CONFLICT (user_id)
      DO UPDATE SET
        unlocked_index = EXCLUDED.unlocked_index,
        active_job_id = EXCLUDED.active_job_id,
        completed_jobs = EXCLUDED.completed_jobs,
        daily_completed = EXCLUDED.daily_completed,
        in_progress = EXCLUDED.in_progress,
        updated_at = NOW()
    `;

    return NextResponse.json({ progress: merged, configured: true });
  } catch {
    return NextResponse.json({ error: "Could not save progress." }, { status: 500 });
  }
}
