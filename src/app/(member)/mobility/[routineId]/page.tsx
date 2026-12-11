import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { canUseFeature } from "@/lib/entitlements";
import { getTrialState } from "@/lib/trial";
import { getMobilityRoutine, routineIsPro } from "@/lib/mobility";
import { CreditList } from "@/components/mobility/CreditList";
import { MobilityChecklist } from "@/components/mobility/MobilityChecklist";
import { IgDrillCard } from "@/components/mobility/IgDrillCard";
import { IG_DRILLS } from "@/lib/ig-drills";
import { UpgradePreview } from "@/components/upgrade/UpgradePreview";
import { RoundTimerButton } from "@/components/timer/RoundTimerButton";

export default async function MobilityRoutinePage({
  params,
  searchParams,
}: {
  params: Promise<{ routineId: string }>;
  searchParams: Promise<{ saved?: string; min?: string; done?: string; of?: string }>;
}) {
  const user = await requireUser();
  const { routineId } = await params;
  const query = await searchParams;
  const routine = getMobilityRoutine(routineId);
  if (!routine) notFound();
  const [pro, trial] = await Promise.all([
    canUseFeature(user.id, "mobility_pro"),
    getTrialState(user.id),
  ]);
  const locked = routineIsPro(routine.id) && !pro;

  return (
    <main className="space-y-5">
      <Link href="/mobility" className="text-sm font-semibold text-accent">
        All routines
      </Link>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-display text-xs uppercase tracking-[0.12em] text-accent">
            {routine.minutesLabel} · {routine.when}
          </p>
          <h1 className="mt-1 text-3xl">{routine.title}</h1>
          <p className="mt-2 text-sm text-muted">{routine.summary}</p>
        </div>
        <RoundTimerButton />
      </div>
      {query.saved ? (
        <div
          data-testid="mobility-saved"
          className="space-y-1 rounded-2xl bg-accent px-4 py-3 text-center text-sm text-black"
        >
          <p className="font-semibold">
            Session saved
            {query.min ? ` · ${query.min} min` : ""}
            {query.done && query.of ? ` · ${query.done} of ${query.of} drills` : ""}
          </p>
          <Link href="/progress#mobility" className="font-semibold underline">
            See it on Progress
          </Link>
        </div>
      ) : null}
      {locked ? (
        <UpgradePreview
          kind="mobility"
          canStartTrial={trial.canStartTrial}
          trialDays={trial.trialLengthDays}
          next={`/mobility/${routine.id}`}
        />
      ) : (
        <>
          <div className="grid gap-3">
            <Link
              href={`/mobility/${routine.id}/play`}
              className="touch-target flex items-center justify-center rounded-full bg-accent text-black"
            >
              Follow along
            </Link>
            <Link
              href={`/mobility/${routine.id}/log`}
              className="touch-target flex items-center justify-center rounded-full border border-black font-semibold"
            >
              Log holds and reps
            </Link>
          </div>
          {routine.id === "kickers-hips" ? (
            <section className="space-y-3">
              <h2 className="text-lg">Hip work for the kicks</h2>
              <ul className="space-y-3">
                {IG_DRILLS.filter((drill) => drill.place === "Kicker’s Hips").map((drill) => (
                  <IgDrillCard key={drill.id} drill={drill} />
                ))}
              </ul>
              <Link href="/mobility/drills" className="text-sm font-semibold text-accent">
                All drill ideas
              </Link>
            </section>
          ) : null}
          <MobilityChecklist
            routineId={routine.id}
            drills={routine.blocks.map((block) => ({
              key: block.key,
              name: block.name,
              prescription: block.prescription,
              cues: block.cues,
              advanced: block.advanced,
              videoUrl: block.videoUrl,
              sides: block.sides,
              holdSeconds: block.holdSeconds,
              reps: block.reps,
              sets: block.sets,
              seconds: block.timerSeconds * Math.max(1, block.repeats),
            }))}
          />
        </>
      )}
      <CreditList credits={routine.credits} />
    </main>
  );
}
