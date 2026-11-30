"use client";

import type { ReactNode } from "react";
import { NativeProPaywallSlot } from "@/components/native/NativeProPaywall";
import { useStoreBillingBlocked } from "@/components/native/useStoreBillingBlocked";

/** Website children stay. In the store app, a Pricing link becomes the Pro purchase. */
export function NativePricingCta({ children }: { children: ReactNode }) {
  const native = useStoreBillingBlocked();
  if (native) return <NativeProPaywallSlot />;
  return children;
}
