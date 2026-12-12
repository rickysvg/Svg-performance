import { Bone, BoneCard, BoneLines, SkeletonPage } from "@/components/skeleton/Skeleton";

export default function ProgressLoading() {
  return (
    <SkeletonPage label="Loading progress">
      <main className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h1 className="font-display text-2xl uppercase tracking-wide">Progress</h1>
          <Bone className="h-7 w-24 rounded-full" />
        </div>
        <div className="flex gap-2" aria-hidden>
          <Bone className="h-8 w-24 rounded-full" />
          <Bone className="h-8 w-28 rounded-full" />
          <Bone className="h-8 w-20 rounded-full" />
        </div>
        <section className="space-y-1.5">
          <h2 className="text-lg">Streak</h2>
          <BoneCard className="h-28" />
        </section>
        <BoneCard>
          <BoneLines lines={2} />
        </BoneCard>
        <div className="grid grid-cols-2 gap-3">
          <BoneCard className="h-24" />
          <BoneCard className="h-24" />
        </div>
        <BoneCard className="h-40" />
      </main>
    </SkeletonPage>
  );
}
