import type { ReactNode } from "react";

/**
 * Loading shapes for member pages. They paint inside the member frame
 * (header, bottom bar) the moment a tab is tapped, then the real page replaces them.
 * Static headings are real text so the page does not jump when data arrives.
 */

export function SkeletonPage({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="status" aria-busy="true" aria-live="polite" data-page-skeleton className="min-w-0">
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

export function Bone({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`animate-pulse rounded-xl bg-line/70 ${className}`} />;
}

export function BoneCard({ className = "", children }: { className?: string; children?: ReactNode }) {
  return (
    <div aria-hidden className={`rounded-2xl border border-line bg-card p-4 ${className}`}>
      {children}
    </div>
  );
}

/** Three short lines of text. */
export function BoneLines({ lines = 3 }: { lines?: number }) {
  return (
    <div aria-hidden className="space-y-2">
      {Array.from({ length: lines }, (_, i) => (
        <Bone key={i} className={`h-3 ${i === lines - 1 ? "w-2/3" : "w-full"}`} />
      ))}
    </div>
  );
}
