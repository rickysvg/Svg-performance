"use client";

import { usePathname } from "next/navigation";
import {
  createContext,
  useActionState,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { saveExerciseNoteAction, type ExerciseNoteState } from "@/app/actions/exercise-notes";
import { StatusBanner } from "@/components/StatusBanner";
import { AiPaywallPrompt } from "@/components/upgrade/AiPaywallPrompt";
import { useCoachStream } from "@/components/coach/useCoachStream";
import { COACH_PUBLIC_NAME } from "@/lib/coach/topics";
import type { ExerciseNoteView } from "@/lib/exercise-notes";

function NoteIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden>
      <path
        d="M3.5 2.75h6.2L12.5 5.5v7.75H3.5Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path d="M9.6 2.85V5.6h2.7" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M5.2 8.2h5.6M5.2 10.6h3.8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}

function useExerciseNotepadState({
  exerciseName,
  programDayId = "",
  workoutId = "",
  logMode = "",
  plannedLine = "",
  note,
}: {
  exerciseName: string;
  programDayId?: string;
  workoutId?: string;
  logMode?: string;
  plannedLine?: string;
  note?: ExerciseNoteView | null;
}) {
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState(note?.body ?? "");
  const pathname = usePathname() ?? "";
  const dismissTestId = pathname.includes("/training/log")
    ? "exercise-notepad-sheet-close-2"
    : "exercise-notepad-sheet-close";
  const [saveState, saveAction, saving] = useActionState(
    saveExerciseNoteAction,
    {} as ExerciseNoteState,
  );
  const { streaming, partial, error, paywall, paywallMessage, setPaywall, start, stop } = useCoachStream();
  const [liveReply, setLiveReply] = useState("");
  const replyRef = useRef<HTMLDivElement | null>(null);
  const pending = saving || streaming;
  const shownBody = saveState.body ?? body;
  const aiReply = paywall ? "" : liveReply || partial || saveState.aiReply || note?.aiReply || "";
  const hasNote = Boolean(shownBody || aiReply);
  const label = hasNote ? "Notes · saved" : "Notes";

  useEffect(() => {
    if (streaming || partial || liveReply) {
      replyRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [streaming, partial, liveReply]);

  function payload() {
    const data = new FormData();
    data.set("exerciseName", exerciseName);
    data.set("programDayId", programDayId);
    data.set("workoutId", workoutId);
    data.set("logMode", logMode);
    data.set("plannedLine", plannedLine);
    data.set("body", body);
    return data;
  }

  return {
    exerciseName,
    programDayId,
    logMode,
    plannedLine,
    open,
    setOpen,
    body,
    setBody,
    saveAction,
    saving,
    pending,
    streaming,
    partial,
    error,
    paywall,
    paywallMessage,
    setPaywall,
    start,
    stop,
    setLiveReply,
    replyRef,
    saveState,
    label,
    dismissTestId,
    aiReply,
    payload,
  };
}

type NotepadState = ReturnType<typeof useExerciseNotepadState>;
const NotepadContext = createContext<NotepadState | null>(null);

type NotepadProps = Parameters<typeof useExerciseNotepadState>[0];

export function ExerciseNotepad(props: NotepadProps) {
  const state = useExerciseNotepadState(props);
  return (
    <NotepadContext.Provider value={state}>
      <div className="mt-2" data-exercise-notepad={props.exerciseName}>
        <ExerciseNotepadButton />
        <ExerciseNotepadPanel />
      </div>
    </NotepadContext.Provider>
  );
}

/**
 * Logger card: the Notes chip sits in the one-row chip strip, and the note
 * panel opens below the strip. Wrap both in ExerciseNotepadScope.
 */
export function ExerciseNotepadScope({
  children,
  ...props
}: NotepadProps & { children: ReactNode }) {
  const state = useExerciseNotepadState(props);
  return <NotepadContext.Provider value={state}>{children}</NotepadContext.Provider>;
}

function useNotepad() {
  const state = useContext(NotepadContext);
  if (!state) throw new Error("ExerciseNotepad parts need ExerciseNotepadScope");
  return state;
}

export function ExerciseNotepadButton({ compact = false }: { compact?: boolean }) {
  const { exerciseName, open, setOpen, label } = useNotepad();
  return (
      <button
        type="button"
        data-notepad-toggle={exerciseName}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={
          compact
            ? "inline-flex h-[30px] shrink-0 items-center gap-1 rounded-full border border-line px-2.5 text-xs font-semibold text-accent hover:border-accent"
            : "inline-flex min-h-8 items-center gap-1.5 rounded-full border border-line px-2.5 text-xs font-semibold text-accent hover:border-accent"
        }
      >
        <NoteIcon />
        {label}
      </button>
  );
}

export function ExerciseNotepadPanel() {
  const {
    exerciseName,
    open,
    body,
    setBody,
    saveAction,
    saving,
    pending,
    streaming,
    partial,
    error,
    paywall,
    paywallMessage,
    setPaywall,
    start,
    stop,
    setLiveReply,
    replyRef,
    saveState,
    dismissTestId,
    aiReply,
    payload,
    logMode,
    programDayId,
    plannedLine,
  } = useNotepad();
  return open ? (
        <div
          data-notepad-panel={exerciseName}
          className="mt-2 space-y-2 rounded-xl border border-line bg-background p-3"
        >
          <StatusBanner
            error={error || saveState.error}
            success={error || saveState.error ? undefined : saveState.success}
          />
          {paywall ? (
            <AiPaywallPrompt
              reason={paywall}
              message={paywallMessage}
              dismissTestId={dismissTestId}
              onDismiss={() => setPaywall(null)}
            />
          ) : null}
          <label className="block">
            <span className="text-xs font-medium text-muted">Note or question</span>
            <textarea
              data-notepad-body={exerciseName}
              value={body}
              onChange={(event) => setBody(event.target.value)}
              rows={3}
              maxLength={2000}
              placeholder="Cue, question, or how this felt."
              className="mt-1 w-full rounded-lg border border-line bg-card px-3 py-2 text-sm"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-notepad-save={exerciseName}
              disabled={pending}
              onClick={() => saveAction(payload())}
              className="inline-flex min-h-9 items-center rounded-full border border-line px-3 text-xs font-semibold text-foreground hover:border-accent disabled:opacity-60"
            >
              {saving ? "Saving…" : "Save note"}
            </button>
            <button
              type="button"
              data-notepad-ask={exerciseName}
              disabled={pending}
              onClick={async () => {
                setLiveReply("");
                const result = await start({
                  kind: "note",
                  message: body,
                  exerciseName,
                  programDayId,
                  logMode,
                  plannedLine,
                });
                if (result.paywall) {
                  setLiveReply("");
                  return;
                }
                if (result.content) setLiveReply(result.content);
              }}
              className="inline-flex min-h-9 items-center rounded-full bg-accent px-3 text-xs text-black disabled:opacity-60"
            >
              {streaming ? "Asking…" : `Ask ${COACH_PUBLIC_NAME}`}
            </button>
            {streaming ? (
              <button
                type="button"
                data-notepad-stop={exerciseName}
                onClick={stop}
                className="inline-flex min-h-9 items-center rounded-full border border-line px-3 text-xs font-semibold"
              >
                Stop
              </button>
            ) : null}
          </div>
          {aiReply || streaming ? (
            <div
              ref={replyRef}
              data-notepad-reply={exerciseName}
              className="mb-24 rounded-lg border border-accent/50 bg-card px-3 py-2"
            >
              <p className="text-[11px] font-semibold uppercase tracking-wide text-accent">
                {COACH_PUBLIC_NAME}
                {streaming && !aiReply ? " · typing" : ""}
              </p>
              {streaming && !partial ? (
                <p className="mt-1 font-display text-xs uppercase tracking-wide">Typing…</p>
              ) : (
                <p className="mt-1 whitespace-pre-wrap text-sm leading-snug">{aiReply}</p>
              )}
            </div>
          ) : null}
        </div>
  ) : null;
}
