"use client";

import { UpgradePreview } from "@/components/upgrade/UpgradePreview";
import type { PaywallReason } from "@/components/coach/useCoachStream";

const KIND: Record<PaywallReason, "ai_limit" | "ai_daily_cap" | "voice" | "read_aloud" | "coach"> = {
  locked: "coach",
  ai_limit: "ai_limit",
  ai_daily_cap: "ai_daily_cap",
  voice: "voice",
  read_aloud: "read_aloud",
};

/** Paywall prompt for the 4th AI message of the week, voice, read-aloud, or the daily fair-use cap. */
export function AiPaywallPrompt({
  reason,
  message = "",
  onDismiss,
  dismissTestId = "ai-paywall-prompt-sheet-close",
  canStartTrial = false,
  trialDays = 7,
}: {
  reason: PaywallReason;
  message?: string;
  onDismiss?: () => void;
  dismissTestId?: string;
  canStartTrial?: boolean;
  trialDays?: number;
}) {
  if (reason === "ai_daily_cap") {
    return (
      <section data-paywall="ai_daily_cap" data-daily-limit="1" className="rounded-2xl border border-white/15 bg-[#101216] p-4 text-white">
        <p className="text-sm">{message || "Daily coach limit reached."}</p>
        {onDismiss ? (
          <button
            data-testid={dismissTestId}
            type="button"
            onClick={onDismiss}
            className="touch-target mt-3 w-full rounded-full border border-white/20 bg-transparent font-semibold text-white"
          >
            Not now
          </button>
        ) : null}
      </section>
    );
  }
  return (
    <div data-paywall={reason}>
      <UpgradePreview
        kind={KIND[reason]}
        canStartTrial={canStartTrial}
        trialDays={trialDays}
        onDismiss={onDismiss}
        dismissTestId={dismissTestId}
      />
    </div>
  );
}
