import { Bone, BoneCard, BoneLines, SkeletonPage } from "@/components/skeleton/Skeleton";

export default function TrainingLoading() {
  return (
    <SkeletonPage label="Loading training">
      <main className="min-w-0 max-w-full space-y-4">
        <div>
          <h1 className="text-2xl">Training</h1>
          <Bone className="mt-2 h-3 w-40" />
        </div>
        <ol className="grid w-full grid-cols-7 gap-1" aria-hidden>
          {Array.from({ length: 7 }, (_, i) => (
            <li key={i}>
              <Bone className="h-[5.5rem] w-full rounded-2xl" />
            </li>
          ))}
        </ol>
        <Bone className="h-3 w-48" />
        <BoneCard className="space-y-3">
          <Bone className="h-6 w-2/3" />
          <BoneLines lines={2} />
          <Bone className="h-12 w-full rounded-full" />
        </BoneCard>
        <BoneCard className="h-24" />
        <BoneCard className="h-24" />
      </main>
    </SkeletonPage>
  );
}
