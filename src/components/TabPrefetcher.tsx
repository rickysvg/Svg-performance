"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Main tabs and the bottom-bar pages. Prefetching them fetches the page frame (loading skeleton), so a tap paints at once. */
const TAB_ROUTES = ["/home", "/training", "/nutrition", "/coach", "/learn", "/book", "/shop", "/progress", "/profile"];

/**
 * Renders nothing. After the page settles it prefetches each tab one at a time,
 * skipping the page already open. Default prefetch only: no member data is cached early.
 */
export function TabPrefetcher({ current }: { current: string }) {
  const router = useRouter();
  useEffect(() => {
    const timers: number[] = [];
    const targets = TAB_ROUTES.filter((href) => current !== href && !current.startsWith(href + "/"));
    const start = () => {
      targets.forEach((href, index) => {
        timers.push(window.setTimeout(() => router.prefetch(href), index * 250));
      });
    };
    const handle = window.setTimeout(start, 1500);
    return () => {
      window.clearTimeout(handle);
      timers.forEach((id) => window.clearTimeout(id));
    };
    // Run once per mounted frame: tabs stay prefetched across switches.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);
  return null;
}
