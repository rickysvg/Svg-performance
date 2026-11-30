import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => undefined, push: () => undefined }),
}));
import { PlanSubscribeOffer } from "@/components/native/PlanSubscribeOffer";
import { NativeBillingProvider } from "@/components/native/useStoreBillingBlocked";
import { SubscribeToTrainBanner } from "@/components/upgrade/SubscribeToTrainBanner";
import { TrialEndedPaywall } from "@/components/upgrade/TrialEndedPaywall";

function render(node: ReactNode, native: boolean) {
  return renderToStaticMarkup(createElement(NativeBillingProvider, { native, children: node }));
}

describe("native trial-ended purchase", () => {
  it("shows the in-app Pro purchase on /home instead of web checkout", () => {
    const html = render(createElement(TrialEndedPaywall), true);
    expect(html).toContain('id="trial-ended"');
    expect(html).toContain("data-native-pro-paywall");
    expect(html).toContain("Restore Purchases");
    expect(html).toContain("Subscriptions are not available in this build yet");
    expect(html).not.toContain("checkout bills today");
    expect(html).not.toContain('href="/pricing"');
    expect(html).not.toContain("$9.99");
    expect(html).not.toContain("$72.99");
  });

  it("keeps web checkout on the /home trial-ended paywall", () => {
    const html = render(createElement(TrialEndedPaywall), false);
    expect(html).toContain("checkout bills today");
    expect(html).toContain("performance_monthly");
    expect(html).toContain("performance_year");
    expect(html).not.toContain("data-native-pro-paywall");
  });

  it("replaces the locked subscribe banner link in the app", () => {
    const html = render(createElement(SubscribeToTrainBanner), true);
    expect(html).toContain("data-subscribe-to-train");
    expect(html).toContain("data-native-pro-paywall");
    expect(html).toContain("Restore Purchases");
    expect(html).toContain("Subscriptions are not available in this build yet");
    expect(html).not.toContain('href="/pricing"');
    expect(html).not.toContain("checkout bills today");
  });

  it("keeps the website subscribe banner pointed at pricing", () => {
    const html = render(createElement(SubscribeToTrainBanner), false);
    expect(html).toContain('href="/pricing"');
    expect(html).toContain("Subscribe to keep training");
    expect(html).not.toContain("data-native-pro-paywall");
  });

  it("replaces Subscribe on Pricing on /plan in the app and keeps it on the web", () => {
    const native = render(createElement(PlanSubscribeOffer), true);
    expect(native).toContain("data-plan-native-subscribe");
    expect(native).toContain("data-native-pro-paywall");
    expect(native).toContain("Restore Purchases");
    expect(native).toContain("Subscriptions are not available in this build yet");
    expect(native).not.toContain("Subscribe on Pricing");
    expect(native).not.toContain('href="/pricing"');
    expect(native).not.toContain("checkout bills today");

    const web = render(createElement(PlanSubscribeOffer), false);
    expect(web).toContain("Subscribe on Pricing");
    expect(web).toContain('href="/pricing"');
    expect(web).not.toContain("data-native-pro-paywall");
  });
});
