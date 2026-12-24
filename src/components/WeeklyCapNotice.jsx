"use client";

import Link from "next/link";
import { nextWeeklyResetUTC, formatDay, daysUntilReset } from "@/lib/freeTier";

// Shown when a free user spends their weekly question pool.
//
// Deliberately framed as progress, not an error. The user has just been
// answering questions — they are the warmest they will ever be — so this
// states what they earned, when the next one arrives, and offers the way
// to skip the wait. No red, no warning icon, no dead end: there is always
// a link onward.
//
// variant="full"   — cap hit at start; nothing was answered this session.
// variant="banner" — cap hit mid-attempt; answers were banked first and
//                    the results screen is rendering underneath.
export default function WeeklyCapNotice({ cap, variant = "full" }) {
  if (!cap) return null;

  const limit = cap.limit ?? 10;
  const resetsOn = formatDay(nextWeeklyResetUTC());
  const days = daysUntilReset();
  const inDays = days <= 1 ? "tomorrow" : `in ${days} days`;

  if (variant === "banner") {
    return (
      <div className="mb-6 rounded-xl border border-[#1a56db]/20 bg-[#1a56db]/[0.04] p-4">
        <p className="text-[13px] font-bold text-slate-800">
          That&apos;s your {limit} questions for this week
        </p>
        <p className="mt-1 text-[13px] text-slate-600">
          Your answers are saved and your projected range has been updated. The next free
          questions unlock {inDays}, on {resetsOn}.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link
            href="/settings"
            className="rounded-lg bg-[#1a56db] px-3.5 py-2 text-[12px] font-bold text-white hover:bg-[#1648b8]"
          >
            Keep going now
          </Link>
          <Link
            href="/dashboard"
            className="rounded-lg border border-slate-300 px-3.5 py-2 text-[12px] font-bold text-slate-700 hover:bg-slate-50"
          >
            See my progress
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg py-12 text-center">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#1a56db]/10">
        <svg className="h-6 w-6 text-[#1a56db]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      </div>

      <h1 className="text-xl font-bold tracking-tight text-slate-900">
        You&apos;ve used this week&apos;s {limit} questions
      </h1>
      <p className="mx-auto mt-2 max-w-sm text-[14px] leading-relaxed text-slate-500">
        Your free questions refill {inDays}, on {resetsOn}. Everything you&apos;ve answered is
        saved — your projected score keeps it.
      </p>

      <div className="mt-6 flex flex-col items-center gap-2.5">
        <Link
          href="/settings"
          className="w-full max-w-[260px] rounded-lg bg-[#1a56db] px-4 py-3 text-[14px] font-bold text-white hover:bg-[#1648b8]"
        >
          Upgrade for unlimited questions
        </Link>
        <Link
          href="/dashboard"
          className="w-full max-w-[260px] rounded-lg border border-slate-300 px-4 py-3 text-[14px] font-bold text-slate-700 hover:bg-slate-50"
        >
          See my progress
        </Link>
      </div>

      {/* Things a free user can still do — never leave them with nothing. */}
      <p className="mt-6 text-[12px] text-slate-400">
        Still free meanwhile:{" "}
        <Link href="/flashcards" className="font-semibold text-slate-500 hover:underline">
          review your flashcards
        </Link>{" "}
        or{" "}
        <Link href="/journal" className="font-semibold text-slate-500 hover:underline">
          go through your wrong answers
        </Link>
        .
      </p>
    </div>
  );
}
