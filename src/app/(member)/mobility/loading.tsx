import { Bone, BoneCard, SkeletonPage } from "@/components/skeleton/Skeleton";

export default function MobilityLoading() {
  return (
    <SkeletonPage label="Loading mobility">
      <main className="space-y-6">
        <div>
          <p className="font-display text-xs uppercase tracking-[0.12em] text-accent">Mobility</p>
          <h1 className="mt-1 text-3xl">Move better</h1>
          <Bone className="mt-3 h-3 w-full" />
          <Bone className="mt-2 h-3 w-2/3" />
        </div>
        <Bone className="h-28 rounded-[1.5rem]" />
        <ul className="space-y-3" aria-hidden>
          {Array.from({ length: 6 }, (_, i) => (
            <li key={i}>
              <BoneCard className="space-y-2 rounded-[1.5rem] py-4">
                <div className="flex items-start justify-between gap-3">
                  <Bone className="h-6 w-1/2" />
                  <Bone className="h-6 w-16 rounded-full" />
                </div>
                <Bone className="h-3 w-2/3" />
              </BoneCard>
            </li>
          ))}
        </ul>
      </main>
    </SkeletonPage>
  );
}
