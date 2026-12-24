"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { apiFetch } from "@/lib/api";
import { nextWeeklyResetUTC, formatDay as fmtDay } from "@/lib/freeTier";

// Projected-score trend. Reads GET /api/diagnostic/score-history, which
// returns one point per completed attempt (oldest first) from the
// projected_score_low/high the backend has always written on /complete
// but nothing ever charted.
//
// Form: a range band (low–high) with the midpoint as a line — the band
// narrowing over time IS the story, because the backend's margin shrinks
// as sqrt(questions answered). A bare line would throw that away.
//
// One series, so no legend. Values are reachable three ways (header,
// endpoint labels, table view) rather than tooltip-only.
const BRAND = "#1a56db"; // validated: lightness band, chroma floor, 3:1 vs #fff

function ChartTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const p = payload[0]?.payload;
  if (!p) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-md">
      <p className="text-[11px] font-semibold text-slate-900">
        {p.low}–{p.high}
      </p>
      <p className="text-[10px] text-slate-500">
        {fmtDay(p.completedAt)} · {p.totalCorrect}/{p.totalQuestions} correct
      </p>
      <p className="text-[10px] capitalize text-slate-400">{p.kind}</p>
    </div>
  );
}

export default function ScoreTrend({ tier = "free" }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [showTable, setShowTable] = useState(false);

  useEffect(() => {
    let alive = true;
    apiFetch("/diagnostic/score-history?limit=30")
      .then((d) => alive && setData(d))
      .catch(() => alive && setFailed(true))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  // Stay silent rather than render a broken card — the readiness tile
  // above already carries the current number.
  if (failed) return null;
  if (loading) {
    return (
      <div className="mb-6 h-[260px] animate-pulse rounded-xl border border-slate-200 bg-white shadow-sm" />
    );
  }

  const points = data?.points || [];
  const isPaid = tier !== "free";

  // Honest empty state. No simulated points, no flat placeholder line.
  if (points.length < 2) {
    return (
      <div className="mb-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-sm font-bold text-slate-800">Your projected score</h2>
        <p className="mt-1 text-[13px] text-slate-500">
          {points.length === 0
            ? "Finish a diagnostic and your projected range appears here."
            : "One result so far. Finish another and your trend line starts."}
        </p>
        {!isPaid && (
          <p className="mt-3 text-[12px] text-slate-400">
            On the free plan you add about one point a week.{" "}
            <Link href="/settings" className="font-semibold text-[#1a56db] hover:underline">
              Upgrade for unlimited questions
            </Link>
          </p>
        )}
      </div>
    );
  }

  const delta = data?.delta?.mid ?? 0;
  const latest = data?.latest;
  const lows = points.map((p) => p.low);
  const highs = points.map((p) => p.high);
  // Pad the domain, then clamp to the real MCAT scale so the band never
  // implies a score outside 472–528.
  const yMin = Math.max(472, Math.min(...lows) - 3);
  const yMax = Math.min(528, Math.max(...highs) + 3);
  const resetsOn = nextWeeklyResetUTC();

  return (
    <div className="mb-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-bold text-slate-800">Your projected score</h2>
          <p className="mt-0.5 text-[12px] text-slate-500">
            Now{" "}
            <span className="font-semibold text-slate-700">
              {latest.low}–{latest.high}
            </span>{" "}
            · {points.length} results
          </p>
        </div>
        {delta !== 0 && (
          <span
            className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
              delta > 0 ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
            }`}
          >
            {delta > 0 ? `+${delta}` : delta} since you started
          </span>
        )}
      </div>

      {/* Height covers plot + x-axis band so the card never nests a scrollbar. */}
      <div
        className="h-[200px] w-full"
        role="img"
        aria-label={`Projected MCAT score over ${points.length} results. Started ${points[0].low} to ${points[0].high}, now ${latest.low} to ${latest.high}.`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={points} margin={{ top: 8, right: 16, bottom: 4, left: -16 }}>
            <CartesianGrid stroke="#f1f5f9" strokeWidth={1} vertical={false} />
            <XAxis
              dataKey="completedAt"
              tickFormatter={fmtDay}
              tick={{ fontSize: 10, fill: "#94a3b8" }}
              axisLine={{ stroke: "#e2e8f0" }}
              tickLine={false}
              minTickGap={24}
            />
            <YAxis
              domain={[yMin, yMax]}
              tick={{ fontSize: 10, fill: "#94a3b8" }}
              axisLine={false}
              tickLine={false}
              width={44}
              allowDecimals={false}
            />
            <Tooltip content={<ChartTooltip />} cursor={{ stroke: "#cbd5e1", strokeWidth: 1 }} />
            {/* Confidence band: low–high as a range area. */}
            <Area
              dataKey={(d) => [d.low, d.high]}
              stroke="none"
              fill={BRAND}
              fillOpacity={0.12}
              isAnimationActive={false}
              activeDot={false}
            />
            {/* Midpoint. 2px line, 8px markers. */}
            <Line
              dataKey="mid"
              stroke={BRAND}
              strokeWidth={2}
              dot={{ r: 4, fill: BRAND, stroke: "#fff", strokeWidth: 2 }}
              activeDot={{ r: 6, fill: BRAND, stroke: "#fff", strokeWidth: 2 }}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* The cap turned into the reason to upgrade, with the real reset date. */}
      {!isPaid && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2.5">
          <p className="text-[12px] text-slate-600">
            Next point unlocks{" "}
            <span className="font-semibold text-slate-800">{fmtDay(resetsOn)}</span> — free plans
            add about one a week.
          </p>
          <Link
            href="/settings"
            className="shrink-0 rounded-lg bg-[#1a56db] px-3 py-1.5 text-[12px] font-bold text-white hover:bg-[#1648b8]"
          >
            Keep going now
          </Link>
        </div>
      )}

      {/* Table view — values must not be reachable only by hover. */}
      <button
        type="button"
        onClick={() => setShowTable((v) => !v)}
        className="mt-3 text-[11px] font-semibold text-slate-400 hover:text-slate-600"
        aria-expanded={showTable}
      >
        {showTable ? "Hide table" : "View as table"}
      </button>
      {showTable && (
        <div className="mt-2 max-h-48 overflow-y-auto">
          <table className="w-full text-left text-[11px] tabular-nums">
            <thead className="sticky top-0 bg-white text-slate-400">
              <tr>
                <th className="py-1 font-semibold">Date</th>
                <th className="py-1 font-semibold">Range</th>
                <th className="py-1 font-semibold">Correct</th>
              </tr>
            </thead>
            <tbody className="text-slate-600">
              {points.map((p) => (
                <tr key={p.attemptId} className="border-t border-slate-100">
                  <td className="py-1">{fmtDay(p.completedAt)}</td>
                  <td className="py-1">
                    {p.low}–{p.high}
                  </td>
                  <td className="py-1">
                    {p.totalCorrect}/{p.totalQuestions}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
