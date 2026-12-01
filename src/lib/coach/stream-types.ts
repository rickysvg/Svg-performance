export const STREAM_STOPPED_MARKER =
  "\n\n[Stopped — this reply was cut off.]";

export const STREAM_FAIL_COPY =
  "SVG Coach could not finish that reply. Check your connection and try again.";

export type CoachStreamKind = "chat" | "note";

export type CoachStreamRequest = {
  kind?: CoachStreamKind;
  message?: string;
  topic?: string;
  art?: string;
  threadId?: string;
  mentionedUserId?: string;
  exerciseName?: string;
  programDayId?: string;
  logMode?: string;
  plannedLine?: string;
  experienceLevel?: string;
  coachingTone?: string;
  coachingStyle?: string;
  coachName?: string;
  /** Coach shown on screen. The stream route uses this when it is a real id. */
  coachId?: string;
};

export type FallbackReason =
  | "no_key"
  | "http_401"
  | "http_403"
  | "http_404"
  | "http_429"
  | "http_4xx"
  | "http_5xx"
  | "network"
  | "timeout"
  | "empty";

export type CoachStreamEvent =
  | {
      type: "meta";
      threadId?: string;
      messageId?: string;
      exerciseName?: string;
      offline: boolean;
      refused: boolean;
      fallbackReason?: FallbackReason;
      /** Pro count after this send. Null when more than 5 remain. Omitted on note streams. */
      remainingLabel?: string | null;
    }
  | { type: "delta"; text: string }
  | {
      type: "done";
      content: string;
      offline: boolean;
      refused: boolean;
      fallbackReason?: FallbackReason;
      remainingLabel?: string | null;
    }
  | { type: "error"; message: string }
  /** Over the AI cap or the plan does not include it. The client shows a paywall prompt. */
  | {
      type: "paywall";
      reason: "locked" | "ai_limit" | "ai_daily_cap" | "voice" | "read_aloud";
      message: string;
    };
