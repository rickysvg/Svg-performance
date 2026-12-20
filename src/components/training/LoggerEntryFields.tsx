"use client";

import { useState } from "react";
import { nextLoadEntry, nextRepsEntry, nextSecondsEntry, withLoggedEntry } from "@/lib/logged-work";

export type DraftParse = {
  display: string;
  commit: number | null;
  error: string;
};

/**
 * Reps and lbs stay text fields with their own draft.
 * A controlled type="number" input re-renders when the set auto-checks, and
 * the browser then drops the keystrokes into the next field. "12" then "45"
 * was landing in lbs as 1245 while reps stayed empty.
 * The draft is what the member typed. Parent state does not replace it
 * until the field blurs.
 */
export function LoggerDraftInput({
  value,
  name,
  label,
  testId,
  inputMode,
  parse,
  onCommit,
  invalid,
  setField,
  placeholder,
}: {
  value: string;
  name: string;
  label: string;
  testId?: string;
  inputMode: "numeric" | "decimal";
  parse: (raw: string) => DraftParse;
  onCommit: (commit: number | null, error: string) => void;
  invalid?: boolean;
  setField?: string;
  placeholder?: string;
}) {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const text = focused && draft != null ? draft : value;

  return (
    <label className="block w-[60px] max-w-full">
      <span className="sr-only">{label}</span>
      <input
        name={name}
        data-testid={testId}
        data-set-field={setField}
        type="text"
        inputMode={inputMode}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="next"
        aria-label={label}
        placeholder={placeholder}
        aria-invalid={invalid || undefined}
        value={text}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          const invalid = draft != null && parse(draft).error.length > 0;
          setFocused(false);
          setDraft(null);
          if (invalid) onCommit(parse(value).commit, "");
        }}
        onChange={(event) => {
          const next = parse(event.target.value);
          setDraft(next.display);
          onCommit(next.commit, next.error);
        }}
        className="h-[30px] w-full min-w-0 scroll-mt-52 rounded-md border border-line bg-background px-1 py-0 text-center text-base leading-none"
      />
    </label>
  );
}

export function parseRepsDraft(raw: string): DraftParse {
  const next = nextRepsEntry(raw);
  return { display: next.display, commit: next.reps, error: next.error };
}

export function parseLoadDraft(raw: string): DraftParse {
  const next = nextLoadEntry(raw);
  return { display: next.display, commit: next.load, error: next.error };
}

export function parseSecondsDraft(raw: string): DraftParse {
  const next = nextSecondsEntry(raw);
  return { display: next.display, commit: next.seconds, error: next.error };
}

type EntryRow = {
  reps: number | null;
  loadValue: number | null;
  completed: boolean;
  skipped: boolean;
  logMode: "load_reps";
  durationSeconds: null;
};

/** The reps-then-lbs row the logger uses, small enough to type into in a test. */
export function LoadRepsEntry({
  forced = null,
}: {
  /** A late autosave snapshot. Focused drafts must ignore it. */
  forced?: { reps: number | null; loadValue: number | null } | null;
}) {
  const [loadError, setLoadError] = useState("");
  const [row, setRow] = useState<EntryRow>({
    reps: null,
    loadValue: null,
    completed: false,
    skipped: false,
    logMode: "load_reps",
    durationSeconds: null,
  });
  const [applied, setApplied] = useState(forced);
  if (forced !== applied) {
    setApplied(forced);
    if (forced) {
      setRow((current) => ({ ...current, reps: forced.reps, loadValue: forced.loadValue }));
    }
  }

  return (
    <div>
      <LoggerDraftInput
        label="Reps"
        testId="logger-reps"
        name="reps"
        inputMode="numeric"
        value={row.reps == null ? "" : String(row.reps)}
        parse={parseRepsDraft}
        onCommit={(reps) => setRow((current) => withLoggedEntry({ ...current, reps }))}
      />
      <LoggerDraftInput
        label="Lbs"
        testId="logger-lbs"
        name="loadValue"
        inputMode="decimal"
        value={row.loadValue == null ? "" : String(row.loadValue)}
        parse={parseLoadDraft}
        onCommit={(loadValue, error) => {
          setLoadError(error);
          setRow((current) => {
            const next = { ...current, loadValue };
            if (error) return { ...next, completed: false };
            return withLoggedEntry(next);
          });
        }}
      />
      {loadError ? (
        <p role="alert" data-testid="logger-lbs-error">
          {loadError}
        </p>
      ) : null}
      <input type="checkbox" readOnly checked={row.completed} data-testid="logger-done" />
      <span data-testid="logger-committed">
        {`${row.reps ?? ""}|${row.loadValue ?? ""}|${row.completed ? "1" : "0"}`}
      </span>
    </div>
  );
}
