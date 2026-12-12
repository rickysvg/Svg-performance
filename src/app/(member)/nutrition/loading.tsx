import { Bone, BoneCard, BoneLines, SkeletonPage } from "@/components/skeleton/Skeleton";

export default function NutritionLoading() {
  return (
    <SkeletonPage label="Loading nutrition">
      <main className="min-w-0 space-y-6">
        <div>
          <h1 className="text-2xl">Nutrition</h1>
          <p className="mt-1 text-sm text-muted">Your estimates. Not medical advice.</p>
        </div>
        <BoneCard className="space-y-3">
          <Bone className="h-5 w-32" />
          <Bone className="h-3 w-full rounded-full" />
          <div className="grid grid-cols-3 gap-2">
            <Bone className="h-14" />
            <Bone className="h-14" />
            <Bone className="h-14" />
          </div>
        </BoneCard>
        <BoneCard>
          <BoneLines lines={4} />
        </BoneCard>
        <BoneCard className="h-14" />
      </main>
    </SkeletonPage>
  );
}
