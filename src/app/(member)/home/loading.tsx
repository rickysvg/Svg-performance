import { Bone, BoneCard, BoneLines, SkeletonPage } from "@/components/skeleton/Skeleton";

export default function HomeLoading() {
  return (
    <SkeletonPage label="Loading home">
      <main className="space-y-6 pb-8">
        <section className="hc-panel hc-carbon -mx-4 -mt-6 px-4 pb-6 pt-6">
          <p className="hc-kicker">Let&apos;s go</p>
          <Bone className="mt-4 h-9 w-3/4" />
          <div className="mt-4 space-y-2">
            <Bone className="h-3 w-full" />
            <Bone className="h-3 w-2/3" />
          </div>
        </section>
        <BoneCard className="h-24" />
        <BoneCard>
          <div className="flex items-center gap-3">
            <Bone className="h-12 w-12 shrink-0 rounded-full" />
            <div className="flex-1">
              <BoneLines lines={2} />
            </div>
          </div>
        </BoneCard>
        <div className="grid grid-cols-2 gap-3">
          {Array.from({ length: 4 }, (_, i) => (
            <Bone key={i} className="h-36 rounded-[1.5rem]" />
          ))}
        </div>
      </main>
    </SkeletonPage>
  );
}
