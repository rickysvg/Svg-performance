import {
  dismissMoreIntensityNoteAction,
  enableMoreIntensityAction,
} from "@/app/actions/profile";

/** A suggestion only. Turning it on takes the explicit button. */
export function MoreIntensityOffer({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <section
      data-testid="more-intensity-offer"
      className="rounded-2xl border border-line bg-card px-4 py-3 text-sm"
    >
      <p>
        The same lifts beat the written reps or load on two completed sessions. More intensity can
        raise targets on the next plan. It stays off until you turn it on.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <form action={enableMoreIntensityAction}>
          <button
            type="submit"
            className="touch-target inline-flex items-center rounded-full bg-accent px-4 text-sm text-black"
          >
            Turn on More intensity
          </button>
        </form>
        <form action={dismissMoreIntensityNoteAction}>
          <button type="submit" className="text-sm text-muted underline underline-offset-4">
            Not now
          </button>
        </form>
      </div>
    </section>
  );
}
