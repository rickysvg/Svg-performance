import Link from "next/link";
import { getMobilityRoutine } from "@/lib/mobility";
import type { MobilitySummary, RecentMobilitySession } from "@/lib/mobility-stats";

function when(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone }).format(date);
}

/** Mobility sessions and minutes, counted apart from lifting and bagwork. */
export function MobilityProgressCard({
  summary,
  recent,
  trainingThisWeek,
  timeZone,
}: {
  summary: MobilitySummary;
  recent: RecentMobilitySession[];
  /** Saved training sessions (lifting, bag, bike) this Monday to Sunday week. */
  trainingThisWeek: number;
  timeZone: string;
}) {
  return (
    <section id="mobility" data-progress-mobility className="hc-panel scroll-mt-4 space-y-2 px-3 py-2">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="hc-kicker">Mobility</p>
          <h2 className="mt-0.5 text-base">Sessions and minutes</h2>
        </div>
        <Link href="/mobility" className="text-sm text-accent underline">
          Start one
        </Link>
      </div>
      <dl className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-line bg-card px-2.5 py-2">
          <dt className="text-xs text-muted">This week</dt>
          <dd className="font-telemetry mt-1 text-xl leading-none text-[#CBF805]" data-mobility-week>
            {summary.weekSessions} {summary.weekSessions === 1 ? "session" : "sessions"}
          </dd>
          <dd className="mt-1 text-[11px] text-muted">{summary.weekMinutes} min</dd>
        </div>
        <div className="rounded-xl border border-line bg-card px-2.5 py-2">
          <dt className="text-xs text-muted">All time</dt>
          <dd className="font-telemetry mt-1 text-xl leading-none text-[#CBF805]" data-mobility-all>
            {summary.allSessions} {summary.allSessions === 1 ? "session" : "sessions"}
          </dd>
          <dd className="mt-1 text-[11px] text-muted">{summary.allMinutes} min</dd>
        </div>
      </dl>
      <p className="text-sm" data-sessions-this-week>
        All sessions this week: {trainingThisWeek + summary.weekSessions}
        <span className="text-muted">
          {" "}
          ({trainingThisWeek} training + {summary.weekSessions} mobility)
        </span>
      </p>
      {recent.length > 0 ? (
        <ul className="space-y-1 text-sm">
          {recent.map((row) => {
            const routine = getMobilityRoutine(row.routineId);
            return (
              <li key={row.id} data-mobility-recent>
                <Link href={`/mobility/${row.routineId}`} className="underline-offset-4 hover:underline">
                  {routine?.title ?? "Mobility"}
                </Link>
                <span className="text-muted">
                  {" "}
                  · {when(row.performedAt, timeZone)} · {Math.max(1, Math.round(row.durationSeconds / 60))} min
                  {row.drillCount > 0 ? ` · ${row.drillCount} ${row.drillCount === 1 ? "drill" : "drills"}` : ""}
                  {row.status === "partial" ? " · partial" : row.status === "complete" ? " · complete" : ""}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted">No mobility logged yet. Open a routine, follow along or check drills off, then save.</p>
      )}
      <p className="text-[11px] leading-snug text-muted">
        A mobility session of 5 minutes or more keeps your streak going. It is not part of lifting
        volume, bagwork load, or session feel.
      </p>
    </section>
  );
}
