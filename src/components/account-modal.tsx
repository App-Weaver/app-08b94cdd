"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { SignOutButton } from "@/components/sign-out-button";

interface AccountModalProps {
  onClose: () => void;
  authenticated: boolean;
  userEmail: string | null;
  displayName: string;
  completedStoryCount: number;
  totalStoryJobs: number;
  dailyCompletedCount: number;
  onSaveDisplayName: (nextName: string) => Promise<string | null>;
}

export function AccountModal({
  onClose,
  authenticated,
  userEmail,
  displayName,
  completedStoryCount,
  totalStoryJobs,
  dailyCompletedCount,
  onSaveDisplayName,
}: AccountModalProps) {
  const [nameInput, setNameInput] = useState(displayName);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSavedMsg(null);
    try {
      const err = await onSaveDisplayName(nameInput);
      if (err) {
        setError(err);
      } else {
        setSavedMsg("Display name updated!");
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Washer Profile"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-2xl animate-sheet-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 pb-3.5">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">Washer Profile</h2>
            <p className="text-xs font-medium text-slate-600">
              {authenticated
                ? `Cloud sync active · ${userEmail ?? "Signed in"}`
                : "Playing as Guest · Progress saved on this device"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-700 transition hover:bg-slate-100 active:scale-95"
            aria-label="Close profile"
          >
            ✕
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Story Jobs
            </p>
            <p className="mt-0.5 text-xl font-extrabold text-slate-900">
              {completedStoryCount} / {totalStoryJobs}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Daily Washes
            </p>
            <p className="mt-0.5 text-xl font-extrabold text-sky-700">
              {dailyCompletedCount}
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4">
          <label
            htmlFor="profile-display-name"
            className="block text-xs font-bold text-slate-700"
          >
            Display Name (shown on Leaderboard)
          </label>
          <div className="mt-1.5 flex gap-2">
            <input
              id="profile-display-name"
              type="text"
              maxLength={24}
              placeholder="Your washer name"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              className="min-h-[44px] flex-1 rounded-xl border border-slate-300 px-3 text-sm font-medium text-slate-900 focus:border-sky-600 focus:ring-2 focus:ring-sky-600/20 focus:outline-none"
            />
            <button
              type="submit"
              disabled={saving || nameInput.trim().length === 0}
              className="min-h-[44px] rounded-xl bg-sky-600 px-4 text-xs font-bold text-white transition hover:bg-sky-700 active:scale-95 disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
          {error && (
            <p role="alert" className="mt-1.5 text-xs font-semibold text-red-600">
              {error}
            </p>
          )}
          {savedMsg && (
            <p role="status" className="mt-1.5 text-xs font-semibold text-emerald-700">
              {savedMsg}
            </p>
          )}
        </form>

        <div className="mt-5 border-t border-slate-200 pt-4">
          {authenticated ? (
            <SignOutButton className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-white px-4 text-sm font-bold text-slate-800 transition hover:bg-slate-50 active:scale-[0.99]" />
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-slate-600">
                Sign in optionally to sync your unlocked jobs and completion progress across devices.
              </p>
              <Link
                href="/auth"
                className="flex min-h-[46px] w-full items-center justify-center rounded-xl bg-slate-900 px-4 text-sm font-bold text-white transition hover:bg-slate-800 active:scale-[0.99]"
              >
                Sign in / Create account
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
