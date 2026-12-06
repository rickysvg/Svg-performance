"use client";

import { useId, useState, type ReactNode } from "react";
import { formatTelemetrySessionDate, type TelemetrySessionLoad } from "@/lib/home-telemetry";

function formatSessionLoad(value: number) {
  if (!Number.isFinite(value)) return "0";
  return String(Math.round(value));
}

export function LoadSessionBreakdown({ sessions }: { sessions: TelemetrySessionLoad[] }) {
  if (sessions.length === 0) {
    return <p className="mt-2 text-sm">No sessions this week.</p>;
  }
  return (
    <ul className="mt-2 space-y-2">
      {sessions.map((session) => (
        <li
          key={session.id}
          data-load-session={session.id}
          className="min-w-0 border-t border-white/10 pt-2 first:border-t-0 first:pt-0"
        >
          <p className="truncate font-display text-base uppercase leading-none tracking-wide">{session.name}</p>
          <p className="mt-1 font-telemetry text-[10px] uppercase tracking-[0.14em] text-white/55">
            {formatTelemetrySessionDate(session.dayKey)}
          </p>
          <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 font-telemetry text-[11px] uppercase tracking-[0.08em]">
            <span>
              <span className="text-white/70">Lifting </span>
              <span className="bg-[#CBF805] px-1 text-black">{formatSessionLoad(session.lifting)} lb</span>
            </span>
            <span>
              <span className="text-white/70">Bagwork </span>
              <span className="bg-[#CBF805] px-1 text-black">{formatSessionLoad(session.bagwork)}</span>
            </span>
          </p>
        </li>
      ))}
    </ul>
  );
}

export function LoadCard({
  value,
  unit,
  sessions,
  compact = false,
  children,
}: {
  value: string;
  unit: string;
  sessions: TelemetrySessionLoad[];
  compact?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <div className={`grid grid-cols-2 ${compact ? "mt-2 gap-1.5" : "mt-4 gap-2"}`}>
      <button
        type="button"
        data-load-card
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((current) => !current)}
        className={`w-full cursor-pointer border border-[#cbf805]/25 bg-black/45 text-left ${compact ? "px-2 py-1" : "px-3 py-2"}`}
      >
        <span className="flex items-center font-telemetry text-[10px] uppercase tracking-[0.16em] text-muted">
          <span>Load</span>
          <span className="sr-only">{open ? "Hide session breakdown" : "Show session breakdown"}</span>
          <span
            aria-hidden
            className={`ml-auto inline-block h-1.5 w-1.5 shrink-0 border-b border-r border-[#CBF805] ${
              open ? "rotate-[225deg]" : "rotate-45"
            }`}
          />
        </span>
        <span
          className={`block font-telemetry leading-none text-[#CBF805] ${compact ? "mt-0.5 text-xl" : "mt-1 text-2xl"}`}
        >
          {value}
        </span>
        <span className="mt-0.5 block font-telemetry text-[10px] uppercase tracking-[0.14em] text-muted">{unit}</span>
      </button>
      {children}
      <div
        id={panelId}
        data-load-breakdown
        hidden={!open}
        className={`col-span-2 rounded-2xl border border-white/10 bg-black/60 text-white ${compact ? "px-2 py-2" : "px-3 py-3"}`}
      >
        <h3 className="font-display text-sm uppercase leading-none tracking-wide">By session</h3>
        <LoadSessionBreakdown sessions={sessions} />
      </div>
    </div>
  );
}
