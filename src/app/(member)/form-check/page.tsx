import { requireUser } from "@/lib/session";
import { canUseFormCheck } from "@/lib/form-check-access";
import { getProfileForUser, timeZoneForUser } from "@/lib/profile";
import {
  formCheckCreditLine,
  formCheckUsage,
  listFormChecksForUser,
  presentFormCheckForAthlete,
  unseenFormCheckCount,
} from "@/lib/form-check";
import { getEffectivePlanId } from "@/lib/entitlements";
import { formCheckStorageNotice } from "@/lib/form-check-storage";
import { PageBackLink } from "@/components/fight-camp/PageBackLink";
import { FormCheckFollowUpForm, FormCheckUploadForm } from "@/components/form-check/FormCheckUploadForm";
import { FormCheckSeenMarker } from "@/components/form-check/FormCheckSeenMarker";
import { FormCheckLockedView } from "@/components/form-check/FormCheckLockedSheet";
import { VipUpsellSlot } from "@/components/vip/VipUpsellSlot";

export default async function FormCheckPage() {
  const user = await requireUser();
  const allowed = await canUseFormCheck(user);
  if (!allowed) {
    return (
      <main className="space-y-6" data-testid="form-check-locked">
        <div className="flex items-center gap-3">
          <PageBackLink />
          <h1 className="text-2xl">Form check</h1>
        </div>
        <FormCheckLockedView />
      </main>
    );
  }

  const profile = await getProfileForUser(user.id);
  const timeZone = await timeZoneForUser(user.id, profile?.timeZone ?? null);
  const now = new Date();
  const [usage, rows, unseen, planId] = await Promise.all([
    formCheckUsage(user.id, now, timeZone),
    listFormChecksForUser(user.id),
    unseenFormCheckCount(user.id),
    getEffectivePlanId(user.id, now),
  ]);
  const checks = rows.map(presentFormCheckForAthlete);

  return (
    <main className="space-y-6" data-testid="form-check-open">
      <FormCheckSeenMarker unseen={unseen} />
      <div className="flex items-center gap-3">
        <PageBackLink />
        <h1 className="text-2xl">Form check</h1>
      </div>
      <p className="text-sm text-muted" data-form-check-credit>
        {formCheckCreditLine(usage.remaining, usage.limit)}. {usage.turnaround}
      </p>
      <VipUpsellSlot userId={user.id} />
      <FormCheckUploadForm
        remaining={usage.remaining}
        limit={usage.limit}
        upgradeOnEmpty={usage.upgradeOnEmpty}
        storageNotice={formCheckStorageNotice()}
      />
      <section className="space-y-3">
        <h2 className="text-lg">Past submissions</h2>
        {checks.length === 0 ? (
          <p className="rounded-[1.5rem] border border-line bg-card px-4 py-4 text-sm text-muted">
            No clips yet. Send a lift or a technique when you want a real coach to look.
          </p>
        ) : (
          <ul className="space-y-3">
            {checks.map((check) => (
              <li key={check.id} className="rounded-[1.5rem] border border-line bg-white px-4 py-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-display text-lg uppercase tracking-wide">{check.movement}</p>
                    <p className="mt-1 text-xs text-muted">
                      {formatWhen(check.submittedAt, timeZone)} · {check.durationSeconds}s
                    </p>
                  </div>
                  <StatusPill status={check.status} label={check.statusLabel} />
                </div>
                {check.note ? <p className="mt-3 text-sm">{check.note}</p> : null}
                <video
                  controls
                  preload="metadata"
                  className="mt-3 aspect-video w-full rounded-2xl bg-black"
                  src={`/api/form-checks/${check.id}`}
                />
                {check.reviewerLabel && check.feedback ? (
                  <blockquote className="mt-3 rounded-2xl bg-card px-4 py-3 text-sm">
                    <p className="font-display text-xs uppercase tracking-wide">{check.reviewerLabel}</p>
                    <p className="mt-2">“{check.feedback}”</p>
                  </blockquote>
                ) : (
                  <p className="mt-3 text-sm text-muted">{usage.turnaround}</p>
                )}
                {check.feedback && planId === "contender" ? (
                  rows.find((row) => row.id === check.id)?.followUp ? (
                    <p className="mt-3 text-sm">
                      Your follow-up: {rows.find((row) => row.id === check.id)?.followUp}
                    </p>
                  ) : (
                    <FormCheckFollowUpForm checkId={check.id} />
                  )
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

function StatusPill({ status, label }: { status: string; label: string }) {
  const className =
    status === "reviewed"
      ? "bg-accent text-black"
      : status === "in_review"
        ? "border border-black bg-white text-black"
        : "bg-black text-white";
  return (
    <span className={`inline-flex shrink-0 rounded-full px-2.5 py-1 font-display text-[11px] uppercase tracking-wide ${className}`}>
      {label}
    </span>
  );
}

function formatWhen(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone,
  }).format(date);
}
