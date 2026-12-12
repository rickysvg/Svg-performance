import { Bone, BoneCard, SkeletonPage } from "@/components/skeleton/Skeleton";

export default function ProfileLoading() {
  return (
    <SkeletonPage label="Loading profile">
      <main className="space-y-3">
        <div>
          <h1 className="text-2xl">Profile</h1>
          <Bone className="mt-2 h-3 w-64 max-w-full" />
          <Bone className="mt-3 h-4 w-48" />
        </div>
        {["Training", "Reminders", "Account"].map((title) => (
          <div key={title} className="rounded-2xl border border-line bg-card px-4 py-4 text-lg font-semibold">
            {title}
          </div>
        ))}
        <BoneCard className="h-20" />
      </main>
    </SkeletonPage>
  );
}
