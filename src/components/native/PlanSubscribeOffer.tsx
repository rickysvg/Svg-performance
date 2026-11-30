"use client";

import Link from "next/link";
import { NativeProPaywallSlot } from "@/components/native/NativeProPaywall";
import { useStoreBillingBlocked } from "@/components/native/useStoreBillingBlocked";

/** /plan subscribe action. The website keeps Pricing. The store app uses the in-app purchase. */
export function PlanSubscribeOffer() {
  const native = useStoreBillingBlocked();
  if (native) {
    return (
      <div className="mt-4" data-plan-native-subscribe>
        <NativeProPaywallSlot />
      </div>
    );
  }
  return (
    <Link
      href="/pricing"
      className="touch-target mt-4 inline-flex items-center rounded-full bg-accent px-5 text-black"
    >
      Subscribe on Pricing
    </Link>
  );
}
