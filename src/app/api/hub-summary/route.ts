import { NextRequest, NextResponse } from "next/server";
import { getServerSession, getSessionUserIds } from "@/lib/auth/server";
import { getSql } from "@/lib/db";
import { ensureGameSchema } from "@/lib/game-db";
import { computeDailyScore, STORY_JOBS, type JobRecord } from "@/lib/game-data";
import type { GameProgressReport } from "@/lib/hub-bridge";

/**
 * Standardized hub summary endpoint pulled by The Margin on launch, foreground,
 * sign-in, and game return so external browser play syncs into the native hub.
 */
export async function GET(req: NextRequest) {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json(
      { synced: false, reason: "unauthorized", reports: [] as GameProgressReport[] },
      { status: 401 },
    );
  }

  const rawDays = Number(req.nextUrl.searchParams.get("days") ?? 14);
  const days = Number.isFinite(rawDays) ? Math.min(60, Math.max(1, Math.floor(rawDays))) : 14;

  const sql = getSql();
  if (!sql) {
    return NextResponse.json({
      synced: true,
      days,
      reports: [] as GameProgressReport[],
    });
  }

  try {
    await ensureGameSchema();
    const userIds = getSessionUserIds(session);
    const rows = await sql`
      SELECT completed_jobs, daily_completed, updated_at
      FROM jetwash_progress
      WHERE user_id = ANY(${userIds})
      ORDER BY updated_at DESC
    `;

    const dailyMap = new Map<string, JobRecord>();
    let totalStoryDone = 0;

    for (const row of rows) {
      const completedJobs = (row.completed_jobs ?? {}) as Record<string, JobRecord>;
      totalStoryDone = Math.max(totalStoryDone, Object.keys(completedJobs).length);

      const daily = (row.daily_completed ?? {}) as Record<string, JobRecord>;
      for (const [dateKey, rec] of Object.entries(daily)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !rec) continue;
        const existing = dailyMap.get(dateKey);
        if (!existing || rec.bestSeconds < existing.bestSeconds) {
          dailyMap.set(dateKey, rec);
        }
      }
    }

    const cutoffMs = Date.now() - (days + 1) * 86_400_000;
    const reports: GameProgressReport[] = [];

    for (const [dateKey, rec] of dailyMap.entries()) {
      const ts = Date.parse(`${dateKey}T00:00:00Z`);
      if (Number.isFinite(ts) && ts < cutoffMs) continue;
      reports.push({
        date: dateKey,
        status: "solved",
        summaryNote: `${totalStoryDone}/${STORY_JOBS.length} story jobs · Daily Wash clean`,
        metrics: {
          solveSeconds: rec.bestSeconds,
          score: computeDailyScore(rec.bestSeconds, rec.efficiency),
        },
        updatedAt: rec.completedAt || new Date().toISOString(),
      });
    }

    reports.sort((a, b) => b.date.localeCompare(a.date));

    return NextResponse.json({
      synced: true,
      days,
      reports,
    });
  } catch {
    return NextResponse.json({
      synced: false,
      days,
      reports: [] as GameProgressReport[],
    });
  }
}
