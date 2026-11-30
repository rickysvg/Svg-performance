"use client";

import { createContext, createElement, useContext, useSyncExternalStore, type ReactNode } from "react";
import { nativePlatform, storeBillingBlocksWebCheckout } from "@/lib/native-app";

const NativeBillingContext = createContext(false);

/** Set from the request user agent so the store app's first HTML has no web checkout. */
export function NativeBillingProvider({
  native,
  children,
}: {
  native: boolean;
  children: ReactNode;
}) {
  return createElement(NativeBillingContext.Provider, { value: native }, children);
}

// The platform never changes after load. Hydration renders the server snapshot
// (false), so ping React once after mount to compare against the real value.
function subscribeOnce(onChange: () => void) {
  const id = window.setTimeout(onChange, 0);
  return () => window.clearTimeout(id);
}

/**
 * True inside the SVG Performance store app, where Stripe Checkout and the
 * Stripe billing portal must not be offered. False on the website. A native
 * user agent from the server wins immediately, so the app does not paint a
 * web checkout link and then hide it.
 */
export function useStoreBillingBlocked(): boolean {
  const fromServer = useContext(NativeBillingContext);
  const fromClient = useSyncExternalStore(
    subscribeOnce,
    () => storeBillingBlocksWebCheckout(nativePlatform()),
    () => false,
  );
  return fromServer || fromClient;
}
