"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AccountModal } from "@/components/account-modal";
import { JobsDrawer } from "@/components/jobs-drawer";
import { LeaderboardModal } from "@/components/leaderboard-modal";
import { PrecisionBreakdownPanel } from "@/components/precision-breakdown-panel";
import {
  Wash3DCanvas,
  type ItemInteractionMode,
} from "@/components/wash-3d-canvas";
import { WashCanvas } from "@/components/wash-canvas";
import { WashAudioEngine } from "@/lib/audio-engine";
import {
  computeDailyScore,
  createDailyJob,
  getDefaultProgress,
  mergeProgress,
  STORY_JOBS,
  type JobDefinition,
  type JobRecord,
  type NozzleType,
  type PlayerProgress,
} from "@/lib/game-data";
import { getLocalDateKey, sanitizeDisplayName } from "@/lib/game-validation";
import { createHubBridge } from "@/lib/hub-bridge";
import type { PrecisionBreakdown } from "@/lib/precision";

const STORAGE_PROGRESS_KEY = "jetwash_progress_v1";
const STORAGE_GUEST_ID_KEY = "jetwash_guest_id_v1";
const STORAGE_GUEST_NAME_KEY = "jetwash_guest_name_v1";
const STORAGE_MUTED_KEY = "jetwash_muted_v1";

function getOrCreateGuestId(): string {
  if (typeof window === "undefined") return "guest_ssr00001";
  try {
    const existing = window.localStorage.getItem(STORAGE_GUEST_ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const generated =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `g_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`
        : `g_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
    window.localStorage.setItem(STORAGE_GUEST_ID_KEY, generated);
    return generated;
  } catch {
    return `g_${Date.now().toString(36)}`;
  }
}

function loadLocalProgress(): PlayerProgress {
  if (typeof window === "undefined") return getDefaultProgress();
  try {
    const raw = window.localStorage.getItem(STORAGE_PROGRESS_KEY);
    if (!raw) return getDefaultProgress();
    const parsed = JSON.parse(raw) as Partial<PlayerProgress>;
    return mergeProgress(getDefaultProgress(), {
      unlockedIndex: typeof parsed.unlockedIndex === "number" ? parsed.unlockedIndex : 0,
      activeJobId: typeof parsed.activeJobId === "string" ? parsed.activeJobId : STORY_JOBS[0].id,
      completedJobs: parsed.completedJobs ?? {},
      dailyCompleted: parsed.dailyCompleted ?? {},
      inProgress: parsed.inProgress ?? {},
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
    });
  } catch {
    return getDefaultProgress();
  }
}

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export function JetWashGame() {
  const [dailyDateKey, setDailyDateKey] = useState<string>(() => getLocalDateKey());
  const dailyJob = useMemo(() => createDailyJob(dailyDateKey), [dailyDateKey]);

  const [progress, setProgress] = useState<PlayerProgress>(() => loadLocalProgress());
  const [activeJob, setActiveJob] = useState<JobDefinition>(() => {
    const local = loadLocalProgress();
    const found = STORY_JOBS.find((j) => j.id === local.activeJobId);
    if (found && found.index <= local.unlockedIndex) return found;
    return STORY_JOBS[Math.min(local.unlockedIndex, STORY_JOBS.length - 1)] ?? STORY_JOBS[0];
  });

  const [resetKey, setResetKey] = useState(0);
  const [nozzle, setNozzle] = useState<NozzleType>("fan");
  const [itemMode, setItemMode] = useState<ItemInteractionMode>("spray");
  const [percentClean, setPercentClean] = useState(0);
  const [spotterTrigger, setSpotterTrigger] = useState(0);
  const [muted, setMuted] = useState(() =>
    typeof window !== "undefined" ? window.localStorage.getItem(STORAGE_MUTED_KEY) === "1" : false,
  );
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false,
  );

  const [completionState, setCompletionState] = useState<{
    job: JobDefinition;
    elapsedSeconds: number;
    efficiency: number;
    precisionBreakdown?: PrecisionBreakdown;
    unlockedNext: JobDefinition | null;
    dailyScore: number | null;
    fromHistory?: boolean;
  } | null>(null);

  const [jobsOpen, setJobsOpen] = useState(false);
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [leaderboardTab, setLeaderboardTab] = useState<"daily" | "career">("daily");
  const [accountOpen, setAccountOpen] = useState(false);

  // Auth & profile state
  const [authenticated, setAuthenticated] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState(() =>
    typeof window !== "undefined" ? (window.localStorage.getItem(STORAGE_GUEST_NAME_KEY) ?? "") : "",
  );
  const [guestId] = useState(() => getOrCreateGuestId());
  const [syncBadge, setSyncBadge] = useState<"idle" | "synced">("idle");

  // Audio & Hub bridge refs
  const audioRef = useRef<WashAudioEngine | null>(null);
  const bridgeRef = useRef<ReturnType<typeof createHubBridge> | null>(null);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Initialize client-only audio, preferences, and Hub bridge
  useEffect(() => {
    const engine = new WashAudioEngine();
    audioRef.current = engine;
    const savedMuted = window.localStorage.getItem(STORAGE_MUTED_KEY) === "1";
    engine.setMuted(savedMuted);

    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMqChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener("change", onMqChange);

    const bridge = createHubBridge();
    bridgeRef.current = bridge;

    return () => {
      mq.removeEventListener("change", onMqChange);
      engine.destroy();
      audioRef.current = null;
      bridge.destroy();
      bridgeRef.current = null;
    };
  }, []);

  // Local-midnight rollover detection (load, focus/visibilitychange, and exact midnight timer)
  useEffect(() => {
    const checkDateRollover = () => {
      const nextKey = getLocalDateKey();
      setDailyDateKey((prev) => {
        if (prev !== nextKey) {
          setActiveJob((curr) => (curr.isDaily ? createDailyJob(nextKey) : curr));
          return nextKey;
        }
        return prev;
      });
    };

    const scheduleMidnightTimer = () => {
      const now = new Date();
      const nextMidnight = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + 1,
        0,
        0,
        0,
        300,
      );
      const delay = Math.max(1000, nextMidnight.getTime() - now.getTime());
      return setTimeout(() => {
        checkDateRollover();
        timerId = scheduleMidnightTimer();
      }, delay);
    };

    let timerId = scheduleMidnightTimer();
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        checkDateRollover();
      }
    };
    window.addEventListener("focus", checkDateRollover);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      clearTimeout(timerId);
      window.removeEventListener("focus", checkDateRollover);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  // Persist progress locally and sync to server when signed in
  const syncProgressToServer = useCallback(
    (nextProgress: PlayerProgress) => {
      if (!authenticated) return;
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      syncTimerRef.current = setTimeout(() => {
        void fetch("/api/progress", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ progress: nextProgress }),
        })
          .then((res) => {
            if (res.ok) setSyncBadge("synced");
          })
          .catch(() => {});
      }, 450);
    },
    [authenticated],
  );

  const saveProgress = useCallback(
    (updater: (prev: PlayerProgress) => PlayerProgress) => {
      setProgress((prev) => {
        const next = updater(prev);
        try {
          window.localStorage.setItem(STORAGE_PROGRESS_KEY, JSON.stringify(next));
        } catch {
          // ignore quota errors
        }
        syncProgressToServer(next);
        return next;
      });
    },
    [syncProgressToServer],
  );

  // Check signed-in session and merge cloud progress on mount
  useEffect(() => {
    let cancelled = false;
    async function loadAccount() {
      try {
        const res = await fetch("/api/profile", { cache: "no-store" });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          authenticated?: boolean;
          user?: { id: string; email: string; name: string; displayName: string } | null;
        };
        if (!data.authenticated || !data.user || cancelled) return;

        setAuthenticated(true);
        setUserEmail(data.user.email || null);
        setDisplayName(data.user.displayName || data.user.name || "");

        const progRes = await fetch("/api/progress", { cache: "no-store" });
        if (!progRes.ok || cancelled) return;
        const progData = (await progRes.json()) as { progress?: PlayerProgress | null };
        const local = loadLocalProgress();
        const merged = progData.progress
          ? mergeProgress(local, progData.progress)
          : local;

        if (!cancelled) {
          setProgress(merged);
          window.localStorage.setItem(STORAGE_PROGRESS_KEY, JSON.stringify(merged));
          setSyncBadge("synced");
          // Push merged progress back so local guest progress gets saved to cloud
          void fetch("/api/progress", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ progress: merged }),
          }).catch(() => {});
        }
      } catch {
        // Offline or guest mode — continue seamlessly
      }
    }
    void loadAccount();
    return () => {
      cancelled = true;
    };
  }, []);

  const careerJobsCompleted = Object.keys(progress.completedJobs).length;
  const careerScore = useMemo(() => {
    let total = careerJobsCompleted * 1000;
    for (const rec of Object.values(progress.completedJobs)) {
      total += Math.max(50, Math.round(rec.efficiency * 3 - Math.min(200, rec.bestSeconds)));
    }
    return total;
  }, [careerJobsCompleted, progress.completedJobs]);

  const dailyRecord = progress.dailyCompleted[dailyDateKey];
  const dailyBestScore = dailyRecord
    ? computeDailyScore(dailyRecord.bestSeconds, dailyRecord.efficiency)
    : null;

  const handleSelectJob = useCallback(
    (job: JobDefinition) => {
      setActiveJob(job);
      setItemMode("spray");
      setCompletionState(null);
      setPercentClean(0);
      setResetKey((k) => k + 1);
      if (!job.isDaily) {
        saveProgress((prev) => ({
          ...prev,
          activeJobId: job.id,
          updatedAt: new Date().toISOString(),
        }));
      }
    },
    [saveProgress],
  );

  const handleToggleItemMode = useCallback(() => {
    setItemMode((prev) => {
      const next: ItemInteractionMode = prev === "spray" ? "rotate" : "spray";
      audioRef.current?.playNozzleClick(next === "spray" ? "narrow" : "fan");
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        try {
          navigator.vibrate(8);
        } catch {
          // ignore
        }
      }
      return next;
    });
  }, []);

  const handleToggleNozzle = useCallback((nextNozzle: NozzleType) => {
    setNozzle(nextNozzle);
    audioRef.current?.playNozzleClick(nextNozzle);
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      try {
        navigator.vibrate(8);
      } catch {
        // ignore
      }
    }
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      audioRef.current?.setMuted(next);
      try {
        window.localStorage.setItem(STORAGE_MUTED_KEY, next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const handleSpotGrime = useCallback(() => {
    setSpotterTrigger((n) => n + 1);
    audioRef.current?.playPing();
  }, []);

  const handleResetJob = useCallback(() => {
    setItemMode("spray");
    setCompletionState(null);
    setPercentClean(0);
    setResetKey((k) => k + 1);
    saveProgress((prev) => {
      if (!prev.inProgress[activeJob.id]) return prev;
      const nextInProgress = { ...prev.inProgress };
      delete nextInProgress[activeJob.id];
      return {
        ...prev,
        inProgress: nextInProgress,
        updatedAt: new Date().toISOString(),
      };
    });
  }, [activeJob.id, saveProgress]);

  const handleCanvasProgress = useCallback(
    (percent: number, elapsedSeconds: number, grimeSnapshot?: string) => {
      const rounded = Math.round(percent);
      setPercentClean(rounded);
      if ((rounded > 0 && rounded < 100 && rounded % 15 === 0) || grimeSnapshot) {
        saveProgress((prev) => ({
          ...prev,
          inProgress: {
            ...prev.inProgress,
            [activeJob.id]: {
              percent: rounded,
              elapsedSeconds,
              updatedAt: new Date().toISOString(),
              ...(grimeSnapshot
                ? { grimeSnapshot }
                : prev.inProgress[activeJob.id]?.grimeSnapshot
                  ? { grimeSnapshot: prev.inProgress[activeJob.id]!.grimeSnapshot }
                  : {}),
            },
          },
          updatedAt: new Date().toISOString(),
        }));
      }
    },
    [activeJob.id, saveProgress],
  );

  const handleJobComplete = useCallback(
    ({
      elapsedSeconds,
      efficiency,
      precisionBreakdown,
    }: {
      elapsedSeconds: number;
      efficiency: number;
      precisionBreakdown: PrecisionBreakdown;
    }) => {
      const nowIso = new Date().toISOString();
      let unlockedNext: JobDefinition | null = null;
      let dailyScore: number | null = null;

      saveProgress((prev) => {
        const nextInProgress = { ...prev.inProgress };
        delete nextInProgress[activeJob.id];

        if (activeJob.isDaily && activeJob.dailyDateKey) {
          const existing = prev.dailyCompleted[activeJob.dailyDateKey];
          const updatedDaily = {
            ...prev.dailyCompleted,
            [activeJob.dailyDateKey]: {
              completedAt: nowIso,
              bestSeconds: existing
                ? Math.min(existing.bestSeconds, elapsedSeconds)
                : elapsedSeconds,
              efficiency,
              precisionBreakdown,
              completions: (existing?.completions ?? 0) + 1,
            },
          };
          return {
            ...prev,
            dailyCompleted: updatedDaily,
            inProgress: nextInProgress,
            updatedAt: nowIso,
          };
        }

        const existing = prev.completedJobs[activeJob.id];
        const nextUnlocked = Math.min(
          STORY_JOBS.length - 1,
          Math.max(prev.unlockedIndex, activeJob.index + 1),
        );
        if (nextUnlocked > prev.unlockedIndex) {
          unlockedNext = STORY_JOBS[nextUnlocked] ?? null;
        }

        return {
          ...prev,
          unlockedIndex: nextUnlocked,
          completedJobs: {
            ...prev.completedJobs,
            [activeJob.id]: {
              completedAt: nowIso,
              bestSeconds: existing
                ? Math.min(existing.bestSeconds, elapsedSeconds)
                : elapsedSeconds,
              efficiency,
              precisionBreakdown,
              completions: (existing?.completions ?? 0) + 1,
            },
          },
          inProgress: nextInProgress,
          updatedAt: nowIso,
        };
      });

      if (activeJob.isDaily && activeJob.dailyDateKey) {
        dailyScore = computeDailyScore(elapsedSeconds, efficiency);
        void bridgeRef.current?.reportProgress({
          date: activeJob.dailyDateKey,
          status: "solved",
          summaryNote: `Daily Wash clean in ${formatTime(elapsedSeconds)}`,
          metrics: { solveSeconds: elapsedSeconds, score: dailyScore },
          updatedAt: nowIso,
        });
      }

      // Auto-post to leaderboard if player already has a display name
      const trimmedName = displayName.trim();
      if (trimmedName || authenticated) {
        if (activeJob.isDaily && activeJob.dailyDateKey && dailyScore !== null) {
          void fetch("/api/leaderboard", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              board: "daily",
              date: activeJob.dailyDateKey,
              displayName: trimmedName || undefined,
              guestId,
              score: dailyScore,
              seconds: elapsedSeconds,
              jobsCompleted: careerJobsCompleted,
            }),
          }).catch(() => {});
        } else {
          const nextCompletedCount = progress.completedJobs[activeJob.id]
            ? careerJobsCompleted
            : careerJobsCompleted + 1;
          void fetch("/api/leaderboard", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              board: "career",
              displayName: trimmedName || undefined,
              guestId,
              score: nextCompletedCount * 1000 + Math.round(efficiency * 3),
              seconds: elapsedSeconds,
              jobsCompleted: nextCompletedCount,
            }),
          }).catch(() => {});
        }
      }

      setCompletionState({
        job: activeJob,
        elapsedSeconds,
        efficiency,
        precisionBreakdown,
        unlockedNext,
        dailyScore,
        fromHistory: false,
      });
    },
    [
      activeJob,
      authenticated,
      careerJobsCompleted,
      displayName,
      guestId,
      progress.completedJobs,
      saveProgress,
    ],
  );

  const handleViewCompletedRecord = useCallback((job: JobDefinition, record: JobRecord) => {
    setCompletionState({
      job,
      elapsedSeconds: record.bestSeconds,
      efficiency: record.efficiency,
      precisionBreakdown: record.precisionBreakdown,
      unlockedNext: null,
      dailyScore: job.isDaily ? computeDailyScore(record.bestSeconds, record.efficiency) : null,
      fromHistory: true,
    });
  }, []);

  const handleSaveDisplayName = useCallback(
    async (rawName: string): Promise<string | null> => {
      const sanitized = sanitizeDisplayName(rawName);
      if (!sanitized) {
        return "Display name must be 1 to 24 characters.";
      }

      if (authenticated) {
        const res = await fetch("/api/profile", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ displayName: sanitized }),
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          return data.error || "Could not update display name.";
        }
        setDisplayName(sanitized);
        return null;
      }

      setDisplayName(sanitized);
      try {
        window.localStorage.setItem(STORAGE_GUEST_NAME_KEY, sanitized);
      } catch {
        // ignore
      }
      return null;
    },
    [authenticated],
  );

  const nextStoryJob = useMemo(() => {
    if (activeJob.isDaily) {
      return STORY_JOBS[Math.min(progress.unlockedIndex, STORY_JOBS.length - 1)] ?? STORY_JOBS[0];
    }
    return STORY_JOBS[activeJob.index + 1] ?? null;
  }, [activeJob, progress.unlockedIndex]);

  return (
    <div className="mx-auto flex h-[100dvh] w-full max-w-md flex-col overflow-hidden bg-slate-100 text-slate-900">
      {/* Top HUD */}
      <header className="shrink-0 border-b border-slate-200 bg-white px-3 pt-2.5 pb-2.5 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setJobsOpen(true)}
            className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left transition hover:border-sky-400 active:scale-[0.98]"
            aria-label="Open work orders"
          >
            <span
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold text-white"
              style={{ backgroundColor: activeJob.accentColor }}
            >
              {activeJob.isDaily ? "★" : activeJob.index + 1}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className="truncate text-sm font-extrabold leading-tight text-slate-900">
                  {activeJob.title}
                </p>
                <span
                  className={`shrink-0 rounded border px-1 py-0.5 text-[9px] font-extrabold uppercase tracking-wide ${
                    activeJob.jobType === "item"
                      ? "border-indigo-300 bg-indigo-50 text-indigo-900"
                      : "border-slate-300 bg-white text-slate-700"
                  }`}
                >
                  {activeJob.jobType === "item" ? "3D" : "Wall"}
                </span>
                {activeJob.requiresSoap && (
                  <span className="shrink-0 rounded border border-purple-300 bg-purple-50 px-1 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-purple-900">
                    Soap
                  </span>
                )}
              </div>
              <p className="truncate text-[11px] font-semibold text-slate-600">
                Jobs {careerJobsCompleted}/{STORY_JOBS.length} · Tap to switch ▾
              </p>
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setLeaderboardTab(activeJob.isDaily ? "daily" : "career");
                setLeaderboardOpen(true);
              }}
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-base font-bold text-slate-800 transition hover:border-sky-400 active:scale-95"
              aria-label="Open leaderboard"
              title="Leaderboard"
            >
              🏆
            </button>
            <button
              type="button"
              onClick={handleToggleMute}
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-base font-bold text-slate-800 transition hover:border-sky-400 active:scale-95"
              aria-label={muted ? "Unmute sound" : "Mute sound"}
              aria-pressed={muted}
              title={muted ? "Unmute" : "Mute"}
            >
              {muted ? "🔇" : "🔊"}
            </button>
            <button
              type="button"
              onClick={() => setAccountOpen(true)}
              className={`flex h-11 min-w-[44px] items-center justify-center rounded-xl border px-2.5 text-xs font-extrabold transition active:scale-95 ${
                authenticated
                  ? "border-sky-300 bg-sky-50 text-sky-900"
                  : "border-slate-200 bg-white text-slate-800 hover:border-sky-400"
              }`}
              aria-label="Open washer profile and sign-in"
            >
              {authenticated ? (syncBadge === "synced" ? "☁️" : "👤") : "Sign in"}
            </button>
          </div>
        </div>

        {/* Live Completion Bar (Color-independent striped progress + numeric percent) */}
        <div className="mt-2">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="truncate text-slate-700">
              {activeJob.client}: <span className="font-medium text-slate-600">{activeJob.grimeLabel}</span>
            </span>
            <span
              className={`shrink-0 font-mono text-sm font-extrabold ${
                percentClean >= 100 ? "text-emerald-700" : "text-sky-800"
              }`}
            >
              {percentClean}% Clean
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Surface cleanliness progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percentClean}
            className="relative mt-1 h-3.5 w-full overflow-hidden rounded-full border border-slate-300 bg-slate-200"
          >
            <div
              className={`h-full transition-[width] duration-100 ${
                percentClean >= 100 ? "bg-emerald-500" : "bg-sky-600 progress-striped"
              }`}
              style={{ width: `${percentClean}%` }}
            />
            {/* Milestone dividers at 25%, 50%, 75% for color-independent progress reading */}
            <span className="pointer-events-none absolute inset-y-0 left-1/4 w-px bg-white/70" />
            <span className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-white/70" />
            <span className="pointer-events-none absolute inset-y-0 left-3/4 w-px bg-white/70" />
          </div>
        </div>
      </header>

      {/* Center Playable Surface */}
      <main className="relative flex min-h-0 flex-1 flex-col items-center justify-center px-3 py-2.5">
        {activeJob.jobType === "item" ? (
          <Wash3DCanvas
            job={activeJob}
            resetKey={resetKey}
            nozzle={nozzle}
            interactionMode={itemMode}
            initialSnapshot={progress.inProgress[activeJob.id]?.grimeSnapshot}
            spotterTrigger={spotterTrigger}
            reducedMotion={reducedMotion}
            audioRef={audioRef}
            isCompleted={completionState !== null && !completionState.fromHistory}
            onProgress={handleCanvasProgress}
            onComplete={handleJobComplete}
          />
        ) : (
          <WashCanvas
            job={activeJob}
            resetKey={resetKey}
            nozzle={nozzle}
            spotterTrigger={spotterTrigger}
            reducedMotion={reducedMotion}
            audioRef={audioRef}
            isCompleted={completionState !== null && !completionState.fromHistory}
            onProgress={handleCanvasProgress}
            onComplete={handleJobComplete}
          />
        )}

        {/* Job Complete / Saved Result Overlay */}
        {completionState && (
          <div
            className="absolute inset-0 z-20 flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-[1.5px]"
            role="dialog"
            aria-modal="true"
            aria-label={completionState.fromHistory ? "Saved Job Result" : "Job Complete"}
          >
            <div className="max-h-[86dvh] w-full max-w-sm overflow-y-auto rounded-3xl border-2 border-emerald-400 bg-white p-4 shadow-2xl animate-pop-in">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-emerald-800">
                  {completionState.fromHistory ? "✓ Saved Result" : "✓ 100% Spotless!"}
                </span>
                <button
                  type="button"
                  onClick={() => setCompletionState(null)}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-600"
                  aria-label={
                    completionState.fromHistory ? "Close saved result" : "Admire clean surface"
                  }
                >
                  ✕
                </button>
              </div>

              <h2 className="mt-2 text-lg font-extrabold text-slate-900">
                {completionState.job.title}
              </h2>
              <p className="mt-1 rounded-xl bg-slate-50 p-2.5 text-xs leading-relaxed font-medium text-slate-700">
                &ldquo;{completionState.job.completionQuote}&rdquo;
                <span className="mt-1 block font-bold text-slate-900">
                  — {completionState.job.client}
                </span>
              </p>

              <div
                className={`mt-3 grid gap-2 ${
                  completionState.dailyScore !== null ? "grid-cols-3" : "grid-cols-2"
                }`}
              >
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-center">
                  <p className="text-[10px] font-bold uppercase text-slate-500">Wash Time</p>
                  <p className="text-base font-extrabold text-slate-900">
                    {formatTime(completionState.elapsedSeconds)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-center">
                  <p className="text-[10px] font-bold uppercase text-slate-500">Precision</p>
                  <p className="text-base font-extrabold text-sky-700">
                    {completionState.efficiency}%
                  </p>
                </div>
                {completionState.dailyScore !== null && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-center">
                    <p className="text-[10px] font-bold uppercase text-slate-500">Daily Score</p>
                    <p className="text-base font-extrabold text-emerald-700">
                      {completionState.dailyScore.toLocaleString()}
                    </p>
                  </div>
                )}
              </div>

              {/* Plain-language precision explanation & factor breakdown */}
              <PrecisionBreakdownPanel
                efficiency={completionState.efficiency}
                breakdown={completionState.precisionBreakdown}
              />

              {/* Unfinished Momentum: closest upcoming milestone */}
              {!completionState.fromHistory && (
                <div className="mt-3 rounded-xl border border-sky-100 bg-sky-50/70 px-3 py-2">
                  <div className="flex items-center justify-between text-[11px] font-bold text-sky-950">
                    <span>
                      {completionState.unlockedNext
                        ? `Unlocked: ${completionState.unlockedNext.title}`
                        : careerJobsCompleted < STORY_JOBS.length
                          ? "Neighborhood Story Progress"
                          : "All Story Jobs Complete!"}
                    </span>
                    <span>
                      {careerJobsCompleted}/{STORY_JOBS.length}
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-sky-200">
                    <div
                      className="h-full rounded-full bg-sky-600 transition-all motion-reduce:transition-none"
                      style={{ width: `${(careerJobsCompleted / STORY_JOBS.length) * 100}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="mt-3.5 flex flex-col gap-2">
                {completionState.fromHistory ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handleSelectJob(completionState.job)}
                      className="min-h-[46px] w-full rounded-2xl bg-sky-600 px-4 text-sm font-extrabold text-white shadow-md shadow-sky-600/25 transition hover:bg-sky-700 active:scale-[0.98]"
                    >
                      Replay {completionState.job.title}
                    </button>
                    <button
                      type="button"
                      onClick={() => setCompletionState(null)}
                      className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 transition hover:bg-slate-50 active:scale-95"
                    >
                      Close
                    </button>
                  </>
                ) : (
                  <>
                    {nextStoryJob && !activeJob.isDaily ? (
                      <button
                        type="button"
                        onClick={() => handleSelectJob(nextStoryJob)}
                        className="min-h-[48px] w-full rounded-2xl bg-sky-600 px-4 text-sm font-extrabold text-white shadow-md shadow-sky-600/25 transition hover:bg-sky-700 active:scale-[0.98]"
                      >
                        Next Job: {nextStoryJob.title} →
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleResetJob}
                        className="min-h-[48px] w-full rounded-2xl bg-sky-600 px-4 text-sm font-extrabold text-white shadow-md shadow-sky-600/25 transition hover:bg-sky-700 active:scale-[0.98]"
                      >
                        Play Again
                      </button>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setLeaderboardTab(activeJob.isDaily ? "daily" : "career");
                          setLeaderboardOpen(true);
                        }}
                        className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 transition hover:bg-slate-50 active:scale-95"
                      >
                        🏆 Leaderboard
                      </button>
                      {!activeJob.isDaily ? (
                        <button
                          type="button"
                          onClick={() => handleSelectJob(dailyJob)}
                          className="min-h-[44px] rounded-xl border border-sky-300 bg-sky-50 px-3 text-xs font-bold text-sky-900 transition hover:bg-sky-100 active:scale-95"
                        >
                          ★ Daily Wash
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setJobsOpen(true)}
                          className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 transition hover:bg-slate-50 active:scale-95"
                        >
                          All Jobs
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Bottom Thumb Zone Controls */}
      <footer className="shrink-0 border-t border-slate-200 bg-white px-2.5 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-4px_16px_rgba(15,23,42,0.06)]">
        <div className="flex items-stretch gap-1.5">
          {/* 3D Item Spray / Rotate Mode Toggle (only shown on Item jobs) */}
          {activeJob.jobType === "item" && (
            <button
              type="button"
              onClick={handleToggleItemMode}
              aria-pressed={itemMode === "rotate"}
              aria-label={`Interaction mode: ${itemMode === "spray" ? "Spray" : "Rotate"}. Tap to switch.`}
              className={`flex min-h-[54px] flex-1 flex-col items-center justify-center rounded-2xl border-2 px-1 py-1.5 transition active:scale-[0.96] ${
                itemMode === "rotate"
                  ? "border-amber-500 bg-amber-500 text-slate-950 shadow-md shadow-amber-500/25"
                  : "border-slate-900 bg-slate-900 text-white shadow-md shadow-slate-900/20"
              }`}
            >
              <span className="flex items-center gap-0.5 text-[11px] font-extrabold">
                {itemMode === "spray" ? (
                  <>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path
                        d="M12 2.5C12 2.5 6 10 6 14.5C6 17.8 8.7 20.5 12 20.5C15.3 20.5 18 17.8 18 14.5C18 10 12 2.5 12 2.5Z"
                        stroke="currentColor"
                        strokeWidth="2.4"
                        strokeLinejoin="round"
                      />
                    </svg>
                    Spray
                  </>
                ) : (
                  <>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path
                        d="M20 12A8 8 0 1 1 17.6 6.3M20 4V9H15"
                        stroke="currentColor"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                    Rotate
                  </>
                )}
              </span>
              <span
                className={`mt-0.5 text-[9.5px] font-bold ${
                  itemMode === "rotate" ? "text-slate-900/80" : "text-slate-300"
                }`}
              >
                {itemMode === "spray" ? "Tap: Spin" : "Tap: Wash"}
              </span>
            </button>
          )}

          {/* Wide Fan Nozzle */}
          <button
            type="button"
            onClick={() => handleToggleNozzle("fan")}
            aria-pressed={nozzle === "fan"}
            className={`flex min-h-[54px] flex-1 flex-col items-center justify-center rounded-2xl border-2 px-1 py-1.5 transition active:scale-[0.97] ${
              nozzle === "fan"
                ? "border-sky-600 bg-sky-600 text-white shadow-md shadow-sky-600/25"
                : "border-slate-200 bg-slate-50 text-slate-800 hover:border-sky-300"
            }`}
          >
            <span className="flex items-center gap-0.5 text-[11px] font-extrabold">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M12 19V14M12 14L4 5M12 14L8.5 4M12 14V3.5M12 14L15.5 4M12 14L20 5"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
              </svg>
              40° Fan
            </span>
            <span
              className={`mt-0.5 text-[9.5px] font-semibold ${
                nozzle === "fan" ? "text-sky-100" : "text-slate-500"
              }`}
            >
              Wide
            </span>
          </button>

          {/* Narrow Jet Nozzle */}
          <button
            type="button"
            onClick={() => handleToggleNozzle("narrow")}
            aria-pressed={nozzle === "narrow"}
            className={`flex min-h-[54px] flex-1 flex-col items-center justify-center rounded-2xl border-2 px-1 py-1.5 transition active:scale-[0.97] ${
              nozzle === "narrow"
                ? "border-sky-600 bg-sky-600 text-white shadow-md shadow-sky-600/25"
                : "border-slate-200 bg-slate-50 text-slate-800 hover:border-sky-300"
            }`}
          >
            <span className="flex items-center gap-0.5 text-[11px] font-extrabold">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M12 20V3M9.5 6.5L12 3L14.5 6.5"
                  stroke="currentColor"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              0° Jet
            </span>
            <span
              className={`mt-0.5 text-[9.5px] font-semibold ${
                nozzle === "narrow" ? "text-sky-100" : "text-slate-500"
              }`}
            >
              Power
            </span>
          </button>

          {/* Soap Foam Nozzle */}
          <button
            type="button"
            onClick={() => handleToggleNozzle("soap")}
            aria-pressed={nozzle === "soap"}
            className={`relative flex min-h-[54px] flex-1 flex-col items-center justify-center rounded-2xl border-2 px-1 py-1.5 transition active:scale-[0.97] ${
              nozzle === "soap"
                ? "border-purple-600 bg-purple-600 text-white shadow-md shadow-purple-600/25"
                : activeJob.requiresSoap
                  ? "border-purple-400 bg-purple-50 text-purple-950 hover:border-purple-500"
                  : "border-slate-200 bg-slate-50 text-slate-800 hover:border-purple-300"
            }`}
          >
            {activeJob.requiresSoap && nozzle !== "soap" && (
              <span
                className="absolute -right-1 -top-1 flex h-3 w-3 rounded-full bg-purple-600 ring-2 ring-white"
                aria-hidden="true"
              />
            )}
            <span className="flex items-center gap-0.5 text-[11px] font-extrabold">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <circle cx="9" cy="14" r="4.5" stroke="currentColor" strokeWidth="2.2" />
                <circle cx="16.5" cy="9" r="3" stroke="currentColor" strokeWidth="2.2" />
                <circle cx="16.5" cy="17.5" r="2" stroke="currentColor" strokeWidth="2.2" />
              </svg>
              Soap
            </span>
            <span
              className={`mt-0.5 text-[9.5px] font-semibold ${
                nozzle === "soap"
                  ? "text-purple-100"
                  : activeJob.requiresSoap
                    ? "text-purple-700"
                    : "text-slate-500"
              }`}
            >
              {activeJob.requiresSoap ? "Needed" : "Foam"}
            </span>
          </button>

          {/* Spot Grime Pulse */}
          <button
            type="button"
            onClick={handleSpotGrime}
            className="flex min-h-[54px] min-w-[50px] flex-col items-center justify-center rounded-2xl border-2 border-amber-300 bg-amber-50 px-1.5 py-1.5 text-amber-950 transition hover:bg-amber-100 active:scale-[0.96]"
            aria-label="Highlight remaining grime"
            title="Spot remaining grime"
          >
            <span className="text-sm leading-none">◎</span>
            <span className="mt-0.5 text-[9.5px] font-extrabold">Spot</span>
          </button>

          {/* Reset Surface (Wall jobs) */}
          {activeJob.jobType === "wall" && (
            <button
              type="button"
              onClick={handleResetJob}
              className="flex min-h-[54px] min-w-[48px] flex-col items-center justify-center rounded-2xl border-2 border-slate-200 bg-slate-50 px-1.5 py-1.5 text-slate-800 transition hover:border-slate-300 active:scale-[0.96]"
              aria-label="Reset current job"
              title="Reset job"
            >
              <span className="text-sm leading-none">↺</span>
              <span className="mt-0.5 text-[9.5px] font-extrabold">Reset</span>
            </button>
          )}
        </div>
      </footer>

      {/* Modals / Drawers */}
      <JobsDrawer
        open={jobsOpen}
        onClose={() => setJobsOpen(false)}
        progress={progress}
        activeJobId={activeJob.id}
        dailyJob={dailyJob}
        onSelectJob={handleSelectJob}
        onViewRecord={handleViewCompletedRecord}
      />

      {leaderboardOpen && (
        <LeaderboardModal
          onClose={() => setLeaderboardOpen(false)}
          dailyDateKey={dailyDateKey}
          initialTab={leaderboardTab}
          authenticated={authenticated}
          displayName={displayName}
          guestId={guestId}
          careerScore={careerScore}
          careerJobsCompleted={careerJobsCompleted}
          dailyBestScore={dailyBestScore}
          dailyBestSeconds={dailyRecord?.bestSeconds ?? null}
          onSaveDisplayName={handleSaveDisplayName}
        />
      )}

      {accountOpen && (
        <AccountModal
          onClose={() => setAccountOpen(false)}
          authenticated={authenticated}
          userEmail={userEmail}
          displayName={displayName}
          completedStoryCount={careerJobsCompleted}
          totalStoryJobs={STORY_JOBS.length}
          dailyCompletedCount={Object.keys(progress.dailyCompleted).length}
          onSaveDisplayName={handleSaveDisplayName}
        />
      )}
    </div>
  );
}
