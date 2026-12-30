"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { LeaderboardEntry } from "@/app/api/leaderboard/route";

interface LeaderboardModalProps {
  onClose: () => void;
  dailyDateKey: string;
  initialTab?: "daily" | "career";
  authenticated: boolean;
  displayName: string;
  guestId: string;
  careerScore: number;
  careerJobsCompleted: number;
  dailyBestScore: number | null;
  dailyBestSeconds: number | null;
  onSaveDisplayName: (nextName: string) => Promise<string | null>;
}

function formatTime(seconds: number): string {
  if (!seconds) return "—";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export function LeaderboardModal({
  onClose,
  dailyDateKey,
  initialTab = "daily",
  authenticated,
  displayName,
  guestId,
  careerScore,
  careerJobsCompleted,
  dailyBestScore,
  dailyBestSeconds,
  onSaveDisplayName,
}: LeaderboardModalProps) {
  const [tab, setTab] = useState<"daily" | "career">(initialTab);
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [nameInput, setNameInput] = useState(displayName);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchBoard = useCallback(async () => {
    try {
      const params = new URLSearchParams({ board: tab });
      if (tab === "daily") params.set("date", dailyDateKey);
      if (guestId) params.set("guestId", guestId);
      const res = await fetch(`/api/leaderboard?${params.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        setError("Could not load leaderboard.");
        return;
      }
      const data = (await res.json()) as {
        configured?: boolean;
        entries?: LeaderboardEntry[];
      };
      setConfigured(data.configured !== false);
      setEntries(Array.isArray(data.entries) ? data.entries : []);
      setError(null);
    } catch {
      setError("Could not reach leaderboard.");
    } finally {
      setLoading(false);
    }
  }, [tab, dailyDateKey, guestId]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ board: tab });
    if (tab === "daily") params.set("date", dailyDateKey);
    if (guestId) params.set("guestId", guestId);

    fetch(`/api/leaderboard?${params.toString()}`, { cache: "no-store" })
      .then(async (res) => {
        if (!active) return;
        if (!res.ok) {
          setError("Could not load leaderboard.");
          return;
        }
        const data = (await res.json()) as {
          configured?: boolean;
          entries?: LeaderboardEntry[];
        };
        if (!active) return;
        setConfigured(data.configured !== false);
        setEntries(Array.isArray(data.entries) ? data.entries : []);
        setError(null);
      })
      .catch(() => {
        if (active) setError("Could not reach leaderboard.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [tab, dailyDateKey, guestId]);

  async function handleSaveAndSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const err = await onSaveDisplayName(nameInput);
      if (err) {
        setError(err);
        return;
      }

      // If player has a score for this tab, also submit/update it on the leaderboard
      if (tab === "daily" && dailyBestScore !== null) {
        const res = await fetch("/api/leaderboard", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            board: "daily",
            date: dailyDateKey,
            displayName: nameInput.trim(),
            guestId,
            score: dailyBestScore,
            seconds: dailyBestSeconds ?? 0,
            jobsCompleted: careerJobsCompleted,
          }),
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          setError(data.error || "Could not post daily score.");
          return;
        }
        setFeedback("Name saved & Daily Wash score posted!");
      } else if (tab === "career" && careerJobsCompleted > 0) {
        const res = await fetch("/api/leaderboard", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            board: "career",
            displayName: nameInput.trim(),
            guestId,
            score: careerScore,
            seconds: 0,
            jobsCompleted: careerJobsCompleted,
          }),
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          setError(data.error || "Could not post career score.");
          return;
        }
        setFeedback("Name saved & Career rank updated!");
      } else {
        setFeedback("Display name saved! Finish a job to post your score.");
      }

      await fetchBoard();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Leaderboard"
      onClick={onClose}
    >
      <div
        className="flex max-h-[86dvh] w-full max-w-md flex-col rounded-t-3xl bg-white shadow-2xl animate-sheet-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">Leaderboard</h2>
            <p className="text-xs font-medium text-slate-600">
              {tab === "daily" ? `Daily Wash · ${dailyDateKey}` : "Top Neighborhood Washers"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-700 transition hover:bg-slate-100 active:scale-95"
            aria-label="Close leaderboard"
          >
            ✕
          </button>
        </div>

        <div className="px-4 pt-3">
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setTab("daily")}
              className={`min-h-[40px] rounded-lg text-xs font-bold transition ${
                tab === "daily"
                  ? "bg-white text-sky-700 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Today&apos;s Daily Wash
            </button>
            <button
              type="button"
              onClick={() => setTab("career")}
              className={`min-h-[40px] rounded-lg text-xs font-bold transition ${
                tab === "career"
                  ? "bg-white text-sky-700 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Story Career
            </button>
          </div>

          <form
            onSubmit={(e) => void handleSaveAndSubmit(e)}
            className="mt-3 rounded-2xl border border-slate-200 bg-slate-50 p-3"
          >
            <label
              htmlFor="lb-display-name"
              className="block text-[11px] font-bold uppercase tracking-wide text-slate-600"
            >
              {authenticated ? "Your Display Name (Synced)" : "Guest Display Name (No login needed)"}
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="lb-display-name"
                type="text"
                maxLength={24}
                placeholder="Enter name (1-24 chars)"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 focus:border-sky-600 focus:ring-2 focus:ring-sky-600/20 focus:outline-none"
              />
              <button
                type="submit"
                disabled={saving || nameInput.trim().length === 0}
                className="min-h-[44px] shrink-0 rounded-xl bg-sky-600 px-3.5 text-xs font-bold text-white transition hover:bg-sky-700 active:scale-95 disabled:opacity-50"
              >
                {saving
                  ? "Saving…"
                  : (tab === "daily" && dailyBestScore !== null) ||
                      (tab === "career" && careerJobsCompleted > 0)
                    ? "Save & Post"
                    : "Save Name"}
              </button>
            </div>
            {error && (
              <p role="alert" className="mt-1.5 text-xs font-semibold text-red-600">
                {error}
              </p>
            )}
            {feedback && (
              <p role="status" className="mt-1.5 text-xs font-semibold text-emerald-700">
                {feedback}
              </p>
            )}
          </form>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3">
          {!configured ? (
            <p className="rounded-xl bg-amber-50 p-4 text-center text-xs font-medium text-amber-900">
              Leaderboard storage requires DATABASE_URL on the server.
            </p>
          ) : loading ? (
            <p className="py-8 text-center text-sm font-medium text-slate-500">
              Loading rankings…
            </p>
          ) : entries.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-600">
              No scores yet for {tab === "daily" ? "today's wash" : "career"}. Finish a job and claim #1!
            </p>
          ) : (
            <ol className="space-y-2">
              {entries.map((entry) => (
                <li
                  key={`${entry.playerKey}-${entry.rank}`}
                  className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 ${
                    entry.isCurrentPlayer
                      ? "border-sky-500 bg-sky-50"
                      : "border-slate-200 bg-white"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${
                        entry.rank === 1
                          ? "bg-amber-400 text-slate-950"
                          : entry.rank === 2
                            ? "bg-slate-300 text-slate-900"
                            : entry.rank === 3
                              ? "bg-orange-300 text-slate-950"
                              : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {entry.rank}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-slate-900">
                        {entry.displayName}
                        {entry.isCurrentPlayer && (
                          <span className="ml-1.5 text-[11px] font-bold text-sky-700">(You)</span>
                        )}
                      </p>
                      <p className="text-[11px] font-medium text-slate-600">
                        {tab === "daily"
                          ? `Time ${formatTime(entry.seconds)}`
                          : `${entry.jobsCompleted} jobs spotless`}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-sm font-extrabold text-slate-900">
                    {entry.score.toLocaleString()}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
}
