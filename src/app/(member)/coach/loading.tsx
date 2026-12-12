import { Bone, SkeletonPage } from "@/components/skeleton/Skeleton";

export default function CoachLoading() {
  return (
    <SkeletonPage label="Loading your coach">
      <div className="fixed inset-x-0 z-10 mx-auto flex w-full max-w-3xl flex-col overflow-hidden bg-background top-[env(safe-area-inset-top)] bottom-[calc(4.75rem+env(safe-area-inset-bottom))] max-[480px]:bottom-[calc(6.5rem+env(safe-area-inset-bottom))] md:top-[calc(3.5rem+env(safe-area-inset-top))]">
        <header className="flex shrink-0 items-center gap-2.5 border-b border-[#cbf805]/35 bg-[#0b0c0e] px-3 py-2">
          <Bone className="h-9 w-9 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Bone className="h-4 w-24" />
            <Bone className="h-2.5 w-44" />
          </div>
        </header>
        <div className="flex-1 space-y-3 px-3 py-4" aria-hidden>
          <Bone className="h-14 w-4/5 rounded-2xl" />
          <Bone className="ml-auto h-10 w-3/5 rounded-2xl" />
          <Bone className="h-20 w-4/5 rounded-2xl" />
        </div>
        <div className="shrink-0 border-t border-white/10 p-3" aria-hidden>
          <Bone className="h-11 w-full rounded-full" />
        </div>
      </div>
    </SkeletonPage>
  );
}
