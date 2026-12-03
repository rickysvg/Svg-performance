import Link from "next/link";
import { requireAdmin } from "@/lib/roles";
import { AdminBack } from "@/components/admin/AdminChrome";
import { getPilotQueues } from "@/lib/pilot";
import { bookingLabel } from "@/lib/bookings";
import { PLAN_CATALOG, normalizePlanId } from "@/lib/plans";

export default async function AdminQueuesPage() {
  await requireAdmin();
  const queues = await getPilotQueues();

  return (
    <main className="space-y-8">
      <div>
        <AdminBack />
        <h1 className="mt-2 text-2xl">Comment queues</h1>
        <p className="mt-1 text-sm text-muted">
          Work lists only. Open a member on Staff → Coach notes to write in your own words.
          Week key {queues.weekStartKey}.
        </p>
      </div>

      <section className="space-y-3" data-weekly-comment-queue>
        <h2 className="text-lg">Weekly report comments needed</h2>
        <p className="text-sm text-muted">
          Coach notes for the weekly report, for week {queues.weekStartKey} (Monday–Sunday,
          Mountain time). Check-ins are a separate desk. A member is listed after they log a
          workout, submit a check-in, or save another log this week, and still have no coach
          comment on that report. The line under the name says what they logged. Every name
          on this list logged something this week.
        </p>
        {queues.commentsWaiting.length === 0 ? (
          <p className="text-sm text-muted">Nobody who logged something this week is waiting on a comment.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {queues.commentsWaiting.map((row) => (
              <li key={row.id} className="rounded-2xl border border-line bg-card p-4" data-activity={row.activityLabel}>
                <p className="font-medium">{row.displayName}</p>
                {row.displayName !== row.email ? <p className="text-muted">{row.email}</p> : null}
                <p className="mt-1 text-muted">Logged this week: {row.activityLabel}</p>
                <Link href={`/staff/coaching?member=${row.id}`} className="text-accent underline">
                  Write comment
                </Link>
              </li>
            ))}
          </ul>
        )}
        {queues.commentsWaitingTruncated ? (
          <p className="text-sm text-muted">
            Showing the {queues.commentsWaiting.length} most recent. More members logged something this week.
          </p>
        ) : null}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg">Journal feedback needed</h2>
        {queues.journalWaiting.length === 0 ? (
          <p className="text-sm text-muted">No unanswered journal entries.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {queues.journalWaiting.map((row) => (
              <li key={row.id} className="rounded-2xl border border-line bg-card p-4">
                {row.user.email} · {row.title}{" "}
                <Link
                  href={`/staff/coaching?member=${row.user.id}`}
                  className="text-accent underline"
                >
                  Open
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg">Book requests</h2>
        {queues.bookings.length === 0 ? (
          <p className="text-sm text-muted">No open Book requests.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {queues.bookings.map((row) => (
              <li key={row.id} className="rounded-2xl border border-line bg-card p-4">
                {row.user.email} · {bookingLabel(row.kind)} · {row.status}{" "}
                <Link href="/admin/plans" className="text-accent underline">
                  Plans
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg">Waitlist</h2>
        {queues.waitlist.length === 0 ? (
          <p className="text-sm text-muted">Nobody is waiting.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {queues.waitlist.map((row) => (
              <li key={row.id} className="rounded-2xl border border-line bg-card p-4">
                {row.user.email} · {PLAN_CATALOG[normalizePlanId(row.plan)].label}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg">Clips waiting for notes</h2>
        {queues.clipsWaiting.length === 0 ? (
          <p className="text-sm text-muted">No clips waiting.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {queues.clipsWaiting.map((row) => (
              <li key={row.id} className="rounded-2xl border border-line bg-card p-4">
                {row.user.email} · {row.title}{" "}
                <Link href={`/clips/${row.id}`} className="text-accent underline">
                  Review
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
