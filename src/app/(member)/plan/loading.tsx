import { Bone, BoneCard, BoneLines, SkeletonPage } from "@/components/skeleton/Skeleton";

export default function PlanLoading() {
  return (
    <SkeletonPage label="Loading your plan">
      <main className="space-y-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-accent">Current plan</p>
          <Bone className="mt-2 h-7 w-3/4" />
          <div className="mt-3">
            <BoneLines lines={2} />
          </div>
        </div>
        <section className="rounded-2xl border border-line bg-card p-5">
          <h2>Status</h2>
          <div className="mt-3">
            <BoneLines lines={2} />
          </div>
        </section>
        <BoneCard className="h-40" />
      </main>
    </SkeletonPage>
  );
}
