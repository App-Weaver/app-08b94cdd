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
import type { PrecisionBreakdown, PrecisionFactor } from "@/lib/precision";

function sanitizePrecisionBreakdown(raw: unknown): PrecisionBreakdown | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const obj = raw as Record<string, unknown>;
  const score = Number(obj.score);
  const edgeCornerPercent = Number(obj.edgeCornerPercent);
  const surfacePercent = Number(obj.surfacePercent);
  const oversprayPercent = Number(obj.oversprayPercent);
  if (
    !Number.isFinite(score) ||
    !Number.isFinite(edgeCornerPercent) ||
    !Number.isFinite(surfacePercent) ||
    !Number.isFinite(oversprayPercent) ||
    !Array.isArray(obj.factors)
  ) {
    return undefined;
  }

  const validIds = new Set(["edges_corners", "surface_finish", "overspray"]);
  const factors: PrecisionFactor[] = [];
  for (const item of obj.factors.slice(0, 4)) {
    if (!item || typeof item !== "object") continue;
    const f = item as Record<string, unknown>;
    const id = typeof f.id === "string" && validIds.has(f.id) ? (f.id as PrecisionFactor["id"]) : null;
    const kind = f.kind === "reward" || f.kind === "deduction" ? f.kind : null;
    const points = Number(f.points);
    const maxPoints = Number(f.maxPoints);
    if (!id || !kind || !Number.isFinite(points) || !Number.isFinite(maxPoints)) continue;
    factors.push({
      id,
      kind,
      label: typeof f.label === "string" ? f.label.slice(0, 60) : "",
      points: Math.max(-100, Math.min(100, Math.round(points))),
      maxPoints: Math.max(0, Math.min(100, Math.round(maxPoints))),
      statusLabel: typeof f.statusLabel === "string" ? f.statusLabel.slice(0, 24) : "",
      metricText: typeof f.metricText === "string" ? f.metricText.slice(0, 40) : "",
      detail: typeof f.detail === "string" ? f.detail.slice(0, 180) : "",
    });
  }
  if (factors.length === 0) return undefined;

  const gaps = Array.isArray(obj.gaps)
    ? obj.gaps
        .filter((g): g is string => typeof g === "string" && g.trim().length > 0)
        .slice(0, 4)
        .map((g) => g.slice(0, 60))
    : [];

  return {
    score: Math.max(1, Math.min(100, Math.round(score))),
    edgeCornerPercent: Math.max(0, Math.min(100, Math.round(edgeCornerPercent))),
    surfacePercent: Math.max(0, Math.min(100, Math.round(surfacePercent))),
    oversprayPercent: Math.max(0, Math.min(100, Math.round(oversprayPercent))),
    gaps,
    tip: typeof obj.tip === "string" ? obj.tip.slice(0, 200) : "",
    factors,
  };
}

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
    const precisionBreakdown = sanitizePrecisionBreakdown(rec.precisionBreakdown);
    result[key] = {
      completedAt,
      bestSeconds: Math.min(36000, Math.max(1, Math.round(bestSeconds))),
      efficiency: Number.isFinite(efficiency)
        ? Math.min(100, Math.max(1, Math.round(efficiency)))
        : 85,
      completions: Number.isFinite(completions)
        ? Math.min(9999, Math.max(1, Math.round(completions)))
        : 1,
      ...(precisionBreakdown ? { precisionBreakdown } : {}),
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
