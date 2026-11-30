"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { nativePlatform } from "@/lib/native-app";
import {
  getProOffering,
  purchasePackage,
  restorePurchases,
  syncStorePurchase,
  type ProPackageView,
} from "@/lib/native-purchases";

/** One paywall on the page. A later copy is hidden without a second purchase form. */
export function NativeProPaywallSlot() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const slots = document.querySelectorAll("[data-native-pro-paywall-slot]");
    if (slots.length > 0 && slots[0] !== node) node.hidden = true;
  }, []);
  return (
    <div ref={ref} data-native-pro-paywall-slot>
      <NativeProPaywall />
    </div>
  );
}

export function RestorePurchasesButton({
  className = "touch-target w-full rounded-full border border-line px-5 text-sm font-semibold",
}: {
  className?: string;
}) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  return (
    <div className="space-y-2">
      <button
        type="button"
        data-restore-purchases
        disabled={pending}
        className={className}
        onClick={() => {
          setPending(true);
          setMessage("");
          void restorePurchases()
            .then(async (result) => {
              if (result.ok) await syncStorePurchase();
              setMessage(result.message);
              if (result.ok) router.refresh();
            })
            .finally(() => setPending(false));
        }}
      >
        {pending ? "Restoring…" : "Restore Purchases"}
      </button>
      {message ? <p className="text-sm text-muted">{message}</p> : null}
    </div>
  );
}

function storeBillingKeysMissing() {
  const ios = process.env.NEXT_PUBLIC_REVENUECAT_IOS_KEY?.trim() ?? "";
  const android = process.env.NEXT_PUBLIC_REVENUECAT_ANDROID_KEY?.trim() ?? "";
  const platform = nativePlatform();
  if (platform === "ios") return !ios;
  if (platform === "android") return !android;
  return !ios && !android;
}

function NativeProPaywall() {
  const router = useRouter();
  const platform = nativePlatform();
  const [packages, setPackages] = useState<ProPackageView[] | null>(() =>
    storeBillingKeysMissing() ? [] : null,
  );
  const [message, setMessage] = useState("");
  const [pendingId, setPendingId] = useState("");
  const billedBy = platform === "android" ? "Google account" : "Apple ID";

  useEffect(() => {
    if (storeBillingKeysMissing()) return;
    let cancelled = false;
    void getProOffering()
      .then((rows) => {
        if (!cancelled) setPackages(rows);
      })
      .catch(() => {
        if (!cancelled) setPackages([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function buy(row: ProPackageView) {
    setPendingId(row.id);
    setMessage("");
    const result = await purchasePackage(row.pkg);
    if (result.outcome === "purchased") {
      await syncStorePurchase();
      router.refresh();
    } else if (result.outcome !== "cancelled") {
      setMessage(result.message);
    }
    setPendingId("");
  }

  return (
    <section data-native-pro-paywall className="space-y-3 rounded-2xl border border-line bg-card p-4">
      <h2 className="text-lg">SVG Pro</h2>
      <p className="text-sm text-muted">
        Auto-renews until you cancel. Cancel in Settings at least 24 hours before the period ends.
        Payment is charged to your {billedBy}.
      </p>
      {packages === null ? <p className="text-sm text-muted">Loading store prices…</p> : null}
      {packages && packages.length === 0 ? (
        <p className="text-sm text-muted">Subscriptions are not available in this build yet.</p>
      ) : null}
      <div className="space-y-2">
        {(packages ?? []).map((row) => (
          <button
            key={row.id}
            type="button"
            data-store-package={row.id}
            disabled={Boolean(pendingId)}
            onClick={() => void buy(row)}
            className="touch-target w-full rounded-full bg-accent px-5 text-black disabled:opacity-60"
          >
            {pendingId === row.id ? "Contacting the store…" : `${row.title} · ${row.priceString} / ${row.period}`}
          </button>
        ))}
      </div>
      {message ? <p className="text-sm">{message}</p> : null}
      <RestorePurchasesButton />
      <p className="text-xs text-muted">
        <Link href="/terms" className="text-accent underline">
          Terms
        </Link>
        {" · "}
        <Link href="/privacy" className="text-accent underline">
          Privacy
        </Link>
      </p>
    </section>
  );
}
