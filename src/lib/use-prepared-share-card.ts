"use client";

import { useEffect, useRef } from "react";

/**
 * Builds the share picture a moment after the screen opens, so the Share tap can open
 * the iPhone share sheet right away. A share that starts after a wait is refused by
 * the iPhone web view because it no longer counts as a tap.
 */
export function usePreparedShareCard(build: (() => Promise<Blob>) | null, key: string) {
  const ready = useRef<{ key: string; blob: Blob } | null>(null);
  const buildRef = useRef(build);
  useEffect(() => {
    buildRef.current = build;
  });
  const enabled = build !== null;
  useEffect(() => {
    ready.current = null;
    if (!enabled) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      const make = buildRef.current;
      if (!make) return;
      make()
        .then((blob) => {
          if (alive) ready.current = { key, blob };
        })
        .catch(() => undefined);
    }, 900);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [enabled, key]);
  return ready;
}
