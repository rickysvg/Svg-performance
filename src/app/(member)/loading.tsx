import { Bone, BoneCard, BoneLines, SkeletonPage } from "@/components/skeleton/Skeleton";

/** Fallback for member pages without their own skeleton. */
export default function MemberLoading() {
  return (
    <SkeletonPage label="Loading this page">
      <div className="space-y-4">
        <Bone className="h-7 w-40" />
        <BoneCard>
          <BoneLines />
        </BoneCard>
        <BoneCard className="h-32" />
      </div>
    </SkeletonPage>
  );
}
