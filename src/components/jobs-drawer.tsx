"use client";

import {
  STORY_JOBS,
  type JobDefinition,
  type JobRecord,
  type PlayerProgress,
} from "@/lib/game-data";

interface JobsDrawerProps {
  open: boolean;
  onClose: () => void;
  progress: PlayerProgress;
  activeJobId: string;
  dailyJob: JobDefinition;
  onSelectJob: (job: JobDefinition) => void;
  onViewRecord: (job: JobDefinition, record: JobRecord) => void;
}

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export function JobsDrawer({
  open,
  onClose,
  progress,
  activeJobId,
  dailyJob,
  onSelectJob,
  onViewRecord,
}: JobsDrawerProps) {
  if (!open) return null;

  const dailyRecord = dailyJob.dailyDateKey
    ? progress.dailyCompleted[dailyJob.dailyDateKey]
    : undefined;
  const completedCount = Object.keys(progress.completedJobs).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Work Orders"
      onClick={onClose}
    >
      <div
        className="flex max-h-[86dvh] w-full max-w-md flex-col rounded-t-3xl bg-white shadow-2xl animate-sheet-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">Work Orders</h2>
            <p className="text-xs font-medium text-slate-600">
              {completedCount} of {STORY_JOBS.length} story jobs spotless
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-700 transition hover:bg-slate-100 active:scale-95"
            aria-label="Close job list"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
          {/* Today's Daily Wash */}
          <div
            className={`w-full rounded-2xl border-2 p-3.5 text-left transition ${
              activeJobId === dailyJob.id
                ? "border-sky-600 bg-sky-50"
                : "border-sky-200 bg-gradient-to-r from-sky-50 to-cyan-50 hover:border-sky-400"
            }`}
          >
            <button
              type="button"
              onClick={() => {
                onSelectJob(dailyJob);
                onClose();
              }}
              className="w-full text-left active:scale-[0.99]"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded-full bg-sky-600 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">
                    Daily · {dailyJob.dailyDateKey}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${
                      dailyJob.jobType === "item"
                        ? "border-indigo-300 bg-indigo-50 text-indigo-900"
                        : "border-slate-300 bg-white text-slate-800"
                    }`}
                  >
                    {dailyJob.jobType === "item" ? "⬡ 3D Item" : "▦ Wall"}
                  </span>
                </div>
                {dailyRecord ? (
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">
                    ✓ {dailyRecord.efficiency}% · {formatTime(dailyRecord.bestSeconds)}
                  </span>
                ) : (
                  <span className="text-xs font-bold text-sky-700">Play →</span>
                )}
              </div>
              <p className="mt-1.5 text-base font-bold text-slate-900">{dailyJob.title}</p>
              <p className="mt-0.5 text-xs text-slate-700">{dailyJob.brief}</p>
            </button>
            {dailyRecord && (
              <div className="mt-2.5 border-t border-sky-200/80 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onViewRecord(dailyJob, dailyRecord);
                  }}
                  className="flex min-h-[38px] w-full items-center justify-between rounded-xl border border-sky-300 bg-white px-3 text-xs font-bold text-sky-900 transition hover:bg-sky-50 active:scale-[0.99]"
                >
                  <span>Precision: {dailyRecord.efficiency}%</span>
                  <span>View Breakdown →</span>
                </button>
              </div>
            )}
          </div>

          <div className="pt-1">
            <h3 className="px-1 text-xs font-bold uppercase tracking-wider text-slate-500">
              Neighborhood Story Jobs
            </h3>
          </div>

          {STORY_JOBS.map((job) => {
            const isUnlocked = job.index <= progress.unlockedIndex;
            const record = progress.completedJobs[job.id];
            const inProg = progress.inProgress[job.id];
            const isActive = activeJobId === job.id;

            return (
              <div
                key={job.id}
                className={`w-full rounded-2xl border-2 p-3.5 text-left transition ${
                  !isUnlocked
                    ? "border-slate-200 bg-slate-100/90 opacity-70"
                    : isActive
                      ? "border-sky-600 bg-sky-50/70 shadow-sm"
                      : "border-slate-200 bg-white hover:border-sky-300"
                }`}
              >
                <button
                  type="button"
                  disabled={!isUnlocked}
                  onClick={() => {
                    onSelectJob(job);
                    onClose();
                  }}
                  className={`w-full text-left ${
                    !isUnlocked ? "cursor-not-allowed" : "active:scale-[0.99]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold text-white"
                        style={{
                          backgroundColor: isUnlocked ? job.accentColor : "#64748B",
                        }}
                      >
                        {!isUnlocked ? "🔒" : record ? "✓" : job.index + 1}
                      </span>
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-sm font-bold text-slate-900">{job.title}</p>
                          <span
                            className={`inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${
                              job.jobType === "item"
                                ? "border-indigo-300 bg-indigo-50 text-indigo-900"
                                : "border-slate-300 bg-slate-100 text-slate-800"
                            }`}
                          >
                            {job.jobType === "item" ? "⬡ 3D Item" : "▦ Wall"}
                          </span>
                          {job.requiresSoap && (
                            <span className="inline-flex items-center gap-0.5 rounded-md border border-purple-300 bg-purple-50 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-purple-900">
                              Soap
                            </span>
                          )}
                          {isActive && (
                            <span className="rounded-md bg-sky-600 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                              Active
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-medium text-slate-600">
                          {job.client} · {job.itemCategory ? `${job.itemCategory} · ` : ""}
                          {job.location}
                        </p>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      {record ? (
                        <span className="inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">
                          ✓ {record.efficiency}% · {formatTime(record.bestSeconds)}
                        </span>
                      ) : isUnlocked && inProg && inProg.percent > 0 ? (
                        <span className="inline-block rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">
                          {inProg.percent}% washed
                        </span>
                      ) : isUnlocked ? (
                        <span className="inline-block rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-700">
                          {job.difficulty}
                        </span>
                      ) : (
                        <span className="text-xs font-semibold text-slate-500">Locked</span>
                      )}
                    </div>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-700">
                    {isUnlocked
                      ? job.brief
                      : `Finish ${STORY_JOBS[job.index - 1]?.title ?? "previous job"} to unlock this work order.`}
                  </p>
                </button>
                {record && (
                  <div className="mt-2.5 border-t border-slate-100 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onViewRecord(job, record);
                      }}
                      className="flex min-h-[38px] w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-800 transition hover:border-sky-300 hover:bg-sky-50 active:scale-[0.99]"
                    >
                      <span>Saved Precision: {record.efficiency}%</span>
                      <span className="text-sky-700">View Breakdown →</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
