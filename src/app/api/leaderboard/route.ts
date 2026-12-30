import { NextRequest, NextResponse } from "next/server";
import { getServerSession, getSessionUserIds } from "@/lib/auth/server";
import { getSql } from "@/lib/db";
import { ensureGameSchema, getResolvedDisplayName } from "@/lib/game-db";
import {
  isValidGuestId,
  isValidLocalDateKey,
  sanitizeDisplayName,
} from "@/lib/game-validation";

export interface LeaderboardEntry {
  rank: number;
  playerKey: string;
  displayName: string;
  score: number;
  seconds: number;
  jobsCompleted: number;
  isCurrentPlayer: boolean;
  updatedAt: string;
}

export async function GET(req: NextRequest) {
  const board = req.nextUrl.searchParams.get("board") === "daily" ? "daily" : "career";
  const dateParam = req.nextUrl.searchParams.get("date");
  const guestId = req.nextUrl.searchParams.get("guestId");

  let boardKey = "career";
  if (board === "daily") {
    if (!isValidLocalDateKey(dateParam)) {
      return NextResponse.json({ error: "Invalid local date key." }, { status: 400 });
    }
    boardKey = `daily:${dateParam}`;
  }

  const sql = getSql();
  if (!sql) {
    return NextResponse.json({
      board,
      boardKey,
      configured: false,
      entries: [] as LeaderboardEntry[],
    });
  }

  try {
    await ensureGameSchema();
    const session = await getServerSession();
    const currentKeys = new Set<string>();
    if (session) {
      for (const uid of getSessionUserIds(session)) {
        currentKeys.add(`user:${uid}`);
      }
    }
    if (isValidGuestId(guestId)) {
      currentKeys.add(`guest:${guestId}`);
    }

    const rows = await sql`
      SELECT player_key, display_name, score, seconds, jobs_completed, updated_at
      FROM jetwash_leaderboard
      WHERE board_key = ${boardKey}
      ORDER BY score DESC, seconds ASC, updated_at ASC
      LIMIT 25
    `;

    const entries: LeaderboardEntry[] = rows.map((row, idx) => ({
      rank: idx + 1,
      playerKey: String(row.player_key),
      displayName: String(row.display_name),
      score: Number(row.score) || 0,
      seconds: Number(row.seconds) || 0,
      jobsCompleted: Number(row.jobs_completed) || 0,
      isCurrentPlayer: currentKeys.has(String(row.player_key)),
      updatedAt:
        row.updated_at instanceof Date
          ? row.updated_at.toISOString()
          : String(row.updated_at ?? ""),
    }));

    return NextResponse.json({ board, boardKey, configured: true, entries });
  } catch {
    return NextResponse.json({ error: "Could not load leaderboard." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const payload = body as Record<string, unknown>;
  const board = payload.board === "daily" ? "daily" : "career";
  const dateKey = payload.date;
  const rawScore = Number(payload.score);
  const rawSeconds = Number(payload.seconds ?? 0);
  const rawJobsCompleted = Number(payload.jobsCompleted ?? 0);

  if (!Number.isFinite(rawScore) || rawScore < 0 || rawScore > 1_000_000) {
    return NextResponse.json({ error: "Invalid score." }, { status: 400 });
  }

  let boardKey = "career";
  if (board === "daily") {
    if (!isValidLocalDateKey(dateKey)) {
      return NextResponse.json({ error: "Invalid local date key." }, { status: 400 });
    }
    boardKey = `daily:${dateKey}`;
  }

  const score = Math.round(rawScore);
  const seconds = Math.max(0, Math.min(36000, Math.round(rawSeconds || 0)));
  const jobsCompleted = Math.max(0, Math.min(999, Math.round(rawJobsCompleted || 0)));

  const sql = getSql();
  if (!sql) {
    return NextResponse.json(
      { error: "Leaderboard database is not configured yet." },
      { status: 503 },
    );
  }

  try {
    await ensureGameSchema();
    const session = await getServerSession();

    let playerKey: string;
    let userId: string | null = null;
    let displayName: string | null = sanitizeDisplayName(payload.displayName);

    if (session) {
      const userIds = getSessionUserIds(session);
      userId = session.user.id;
      playerKey = `user:${session.user.id}`;
      const fallback = session.user.name || session.user.email?.split("@")[0] || "Washer";

      if (displayName) {
        await sql`
          INSERT INTO jetwash_profiles (user_id, display_name, updated_at)
          VALUES (${session.user.id}, ${displayName}, NOW())
          ON CONFLICT (user_id)
          DO UPDATE SET display_name = EXCLUDED.display_name, updated_at = NOW()
        `;
        await sql`
          UPDATE jetwash_leaderboard
          SET display_name = ${displayName}
          WHERE user_id = ANY(${userIds})
        `;
      } else {
        displayName = await getResolvedDisplayName(userIds, fallback);
      }
    } else {
      const guestId = payload.guestId;
      if (!isValidGuestId(guestId)) {
        return NextResponse.json({ error: "Invalid guest identifier." }, { status: 400 });
      }
      if (!displayName) {
        return NextResponse.json(
          { error: "Enter a display name (1 to 24 characters)." },
          { status: 400 },
        );
      }
      playerKey = `guest:${guestId}`;

      // Keep returning guest's name updated across boards
      await sql`
        UPDATE jetwash_leaderboard
        SET display_name = ${displayName}
        WHERE player_key = ${playerKey}
      `;
    }

    await sql`
      INSERT INTO jetwash_leaderboard (
        board_key,
        player_key,
        user_id,
        display_name,
        score,
        seconds,
        jobs_completed,
        updated_at
      )
      VALUES (
        ${boardKey},
        ${playerKey},
        ${userId},
        ${displayName},
        ${score},
        ${seconds},
        ${jobsCompleted},
        NOW()
      )
      ON CONFLICT (board_key, player_key)
      DO UPDATE SET
        display_name = EXCLUDED.display_name,
        score = GREATEST(jetwash_leaderboard.score, EXCLUDED.score),
        seconds = CASE
          WHEN EXCLUDED.score > jetwash_leaderboard.score THEN EXCLUDED.seconds
          WHEN EXCLUDED.score = jetwash_leaderboard.score AND EXCLUDED.seconds > 0
            THEN LEAST(NULLIF(jetwash_leaderboard.seconds, 0), EXCLUDED.seconds)
          ELSE jetwash_leaderboard.seconds
        END,
        jobs_completed = GREATEST(jetwash_leaderboard.jobs_completed, EXCLUDED.jobs_completed),
        updated_at = NOW()
    `;

    return NextResponse.json({ ok: true, boardKey, displayName, score });
  } catch {
    return NextResponse.json({ error: "Could not submit score." }, { status: 500 });
  }
}
