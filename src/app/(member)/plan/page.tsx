import Link from "next/link";
import { requireUser } from "@/lib/session";
import { getMemberEntitlements } from "@/lib/entitlements";
import { creditsForCurrentPlan } from "@/lib/credits";
import { getEffectiveSubscription, getLatestStripeSubscription } from "@/lib/access";
import { PLAN_CATALOG } from "@/lib/plans";
import { subscriptionScheduleLine } from "@/lib/subscription-copy";
import { AiDisclaimer } from "@/components/billing/AiDisclaimer";
import { ManageBillingButton } from "@/components/billing/ManageBillingButton";
import { BillingPendingNote } from "@/components/billing/BillingPendingNote";
import { currentPlanLine, getTrialState, trialEndedSummary } from "@/lib/trial";
import { subscriptionBlocksCheckout, subscriptionGrantsAccess } from "@/lib/subscription-access";
import { planOffersSubscribe, planStatusMessage } from "@/lib/plan-status";
import { LegalLinks } from "@/components/LegalLinks";
import { WebOnly } from "@/components/native/WebOnly";
import { NativeOnly } from "@/components/native/NativeOnly";
import { PlanSubscribeOffer } from "@/components/native/PlanSubscribeOffer";
import { PlanBillingSource } from "@/components/native/PlanBillingSource";
import { ManageStoreSubscriptionButton } from "@/components/native/ManageStoreSubscriptionButton";

export default async function PlanPage({
  searchParams,
}: {
  searchParams: Promise<{ billing?: string }>;
}) {
  const query = await searchParams;
  const user = await requireUser();
  const now = new Date();
  const [entitlements, creditBundle, subscription, stripeSubscription, trial] = await Promise.all([
    getMemberEntitlements(user.id, now),
    creditsForCurrentPlan(user.id),
    getEffectiveSubscription(user.id, now),
    getLatestStripeSubscription(user.id),
    getTrialState(user.id, now),
  ]);
  const plan = entitlements.plan;
  const subscriptionLive = Boolean(
    subscription && subscriptionGrantsAccess(subscription.status, subscription.currentPeriodEnd),
  );

  return (
    <main className="space-y-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-wide text-accent">Current plan</p>
        <h1 className="text-2xl" data-current-plan>
          {currentPlanLine({
            trialActive: trial.trialActive,
            trialDaysLeft: trial.trialDaysLeft,
            trialLengthDays: trial.trialLengthDays,
            verified: trial.verified,
            timeZone: trial.timeZone,
            planLabel: plan.label,
            subscription,
          })}
        </h1>
        <WebOnly>
          <p className="mt-2 text-sm text-muted" data-plan-summary>
            {entitlements.planId === "member_access"
              ? trialEndedSummary({
                  trialLengthDays: trial.trialLengthDays,
                  trialEndsAt: trial.trialEndsAt,
                  timeZone: trial.timeZone,
                })
              : plan.summary}
          </p>
        </WebOnly>
        <NativeOnly>
          <p className="mt-2 text-sm text-muted" data-plan-summary>
            {entitlements.planId === "performance"
              ? "SVG Pro. The price is shown by the App Store or Google Play."
              : entitlements.planId === "coaching"
                ? "VIP Coaching includes Pro. It stays billed on the web."
                : entitlements.planId === "member_access"
                  ? "Your trial ended. Subscribe in the app to keep training. History and progress stay visible. Downloads stay off."
                  : plan.summary.replace(/\$[0-9.,]+\/(?:mo|yr|month|year)/g, "").replace(/\s{2,}/g, " ").trim()}
          </p>
        </NativeOnly>
        <PlanBillingSource store={subscription?.store} />
        <AiDisclaimer className="mt-2" />
      </div>

      <section className="rounded-2xl border border-line bg-card p-5">
        <h2>Status</h2>
        <p className="mt-2 text-sm text-muted" data-plan-status>
          {planStatusMessage({
            planId: entitlements.planId,
            subscriptionLive,
            subscriptionPresent: Boolean(subscription),
            subscriptionStatus: subscription?.status ?? null,
            subscriptionNote: subscription
              ? `${subscriptionScheduleLine(subscription)}${
                  subscription.source === "admin" ? " · set by an SVG admin" : ""
                }`
              : "",
            verified: trial.verified,
            trialActive: trial.trialActive,
            trialLengthDays: trial.trialLengthDays,
          })}
        </p>
        {planOffersSubscribe({
          planId: entitlements.planId,
          subscriptionLive,
          blocksCheckout: Boolean(subscription && subscriptionBlocksCheckout(subscription.status)),
        }) ? (
          <PlanSubscribeOffer />
        ) : null}
      </section>

      {subscription && (subscription.store === "app_store" || subscription.store === "play_store") ? (
        <NativeOnly>
          <section className="rounded-2xl border border-line bg-card p-5">
            <h2>Billing</h2>
            <p className="mt-2 text-sm text-muted">
              This subscription is billed by {subscription.store === "play_store" ? "Google Play" : "the App Store"}. Manage or cancel it in your device settings. Deleting the account does not cancel it.
            </p>
            <div className="mt-4">
              <ManageStoreSubscriptionButton />
            </div>
          </section>
        </NativeOnly>
      ) : null}

      {stripeSubscription?.stripeCustomerId ? (
        <section className="rounded-2xl border border-line bg-card p-5" data-manage-billing="1">
          <h2>Billing</h2>
          <p className="mt-2 text-sm text-muted">
            Update your card, see invoices, or cancel at the end of the period. You can add a card and make it the default. The card on an open subscription stays on file. No refunds except billing errors.
          </p>
          <div className="mt-4">
            <ManageBillingButton store={stripeSubscription.store} />
          </div>
        </section>
      ) : query.billing === "pending" ? (
        <section className="rounded-2xl border border-line bg-card p-5">
          <h2>Billing</h2>
          <BillingPendingNote />
        </section>
      ) : null}

      <section className="rounded-2xl border border-line bg-card p-5">
        <h2>This billing month&apos;s credits</h2>
        <p className="mt-1 text-sm text-muted">
          Counts are per UTC month, not “weekly.” An admin marks a credit used after the session.
        </p>
        {creditBundle.credits.length === 0 ? (
          <p className="mt-3 text-sm text-muted">
            {PLAN_CATALOG[creditBundle.planId].label} does not include coaching credits.
          </p>
        ) : (
          <ul className="mt-3 space-y-2 text-sm">
            {creditBundle.credits.map((row) => (
              <li key={row.id} className="flex justify-between gap-3 border-b border-line/60 py-2 last:border-0">
                <span>{row.label}</span>
                <span>
                  {row.remaining} left / {row.allotted}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-line bg-card p-5">
        <h2>What this plan opens</h2>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted">
          {plan.includes.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>

      <LegalLinks />
      <p className="text-sm">
        <Link href="/book" className="text-accent underline-offset-4 hover:underline">
          Book with Ricky
        </Link>
        {" · "}
        <WebOnly>
          <Link href="/pricing" className="text-accent underline-offset-4 hover:underline">
            Pricing
          </Link>
        </WebOnly>
      </p>
    </main>
  );
}
