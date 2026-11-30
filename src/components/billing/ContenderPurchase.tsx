"use client";

import Link from "next/link";
import { CheckoutButton } from "@/components/billing/CheckoutButton";
import { WaitlistButton } from "@/components/billing/WaitlistButton";
import { useStoreBillingBlocked } from "@/components/native/useStoreBillingBlocked";
import { contenderStoreOffer, CONTENDER_SKU } from "@/lib/contender";
import { usd } from "@/lib/pricing";

export function ContenderPurchase({
  active,
  closed,
  verified,
  loggedIn,
  firstMonthCents,
  recurringCents,
  native,
}: {
  active: boolean;
  closed: boolean;
  verified: boolean;
  loggedIn: boolean;
  firstMonthCents: number;
  recurringCents: number;
  /** Tests pass this. The store app is detected when it is omitted. */
  native?: boolean;
}) {
  const detected = useStoreBillingBlocked();
  const offer = contenderStoreOffer({ native: native ?? detected, active });
  if (offer.activeLabel) {
    return (
      <p className="text-sm font-semibold text-foreground" data-contender-native="active">
        {offer.activeLabel}
      </p>
    );
  }
  if (!offer.showPurchase) return null;
  if (active) {
    return <p className="text-sm text-foreground">You&apos;re on Contender.</p>;
  }
  if (!loggedIn) {
    return (
      <Link
        href="/login"
        data-contender-login
        className="touch-target flex w-full items-center justify-center rounded-full bg-accent text-black"
      >
        Log in to subscribe
      </Link>
    );
  }
  if (closed) {
    return (
      <div className="space-y-2" data-contender-waitlist="1">
        <p className="text-sm text-foreground">Contender is full or paused. Join the waitlist. This is not a charge.</p>
        <WaitlistButton plan="contender" />
      </div>
    );
  }
  const label = verified
    ? `Subscribe · ${usd(firstMonthCents / 100)} first month`
    : `Subscribe · ${usd(recurringCents / 100)}/mo`;
  return <CheckoutButton plan={CONTENDER_SKU} label={label} />;
}
