import { NextRequest, NextResponse } from "next/server";
import { getServerSession, getSessionUserIds } from "@/lib/auth/server";
import { getSql } from "@/lib/db";
import { ensureGameSchema, getResolvedDisplayName } from "@/lib/game-db";
import { sanitizeDisplayName } from "@/lib/game-validation";

export async function GET() {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json({ authenticated: false, user: null });
  }

  const userIds = getSessionUserIds(session);
  const fallbackName = session.user.name || session.user.email?.split("@")[0] || "Washer";
  let displayName = fallbackName;

  try {
    displayName = await getResolvedDisplayName(userIds, fallbackName);
  } catch {
    // Fallback if DB is not configured yet
  }

  return NextResponse.json({
    authenticated: true,
    user: {
      id: session.user.id,
      email: session.user.email,
      name: session.user.name,
      displayName,
    },
  });
}

export async function PUT(req: NextRequest) {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json({ error: "Sign in to update your display name." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const displayName = sanitizeDisplayName((body as { displayName?: unknown })?.displayName);
  if (!displayName) {
    return NextResponse.json(
      { error: "Display name must be 1 to 24 characters." },
      { status: 400 },
    );
  }

  const sql = getSql();
  if (!sql) {
    return NextResponse.json(
      { error: "Database is not configured yet. Set DATABASE_URL to save profiles." },
      { status: 503 },
    );
  }

  try {
    await ensureGameSchema();
    const userIds = getSessionUserIds(session);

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

    return NextResponse.json({ ok: true, displayName });
  } catch {
    return NextResponse.json({ error: "Could not save display name." }, { status: 500 });
  }
}
