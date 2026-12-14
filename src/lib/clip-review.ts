import { prisma } from "@/lib/prisma";
import {
  COMBAT_LIBRARY,
  combatByName,
  combatWatchUrl,
  memberSwappableWithDecision,
  needsReviewWithDecision,
  needsTrimWithDecision,
  type ClipReviewDecisionKind,
  type CombatExercise,
} from "@/lib/combat-library";

export type { ClipReviewDecisionKind };

export function isClipReviewDecision(value: string): value is ClipReviewDecisionKind {
  return value === "cleared" || value === "held";
}

export function reviewQueueCount(decisions: ReadonlyMap<string, ClipReviewDecisionKind>) {
  return COMBAT_LIBRARY.filter((row) => {
    const decision = decisions.get(row.id) ?? null;
    return needsReviewWithDecision(row, decision) || needsTrimWithDecision(row, decision);
  }).length;
}

export function openReviewRows(decisions: ReadonlyMap<string, ClipReviewDecisionKind>) {
  return COMBAT_LIBRARY.filter((row) => needsReviewWithDecision(row, decisions.get(row.id) ?? null));
}

/** Long clips with no end time that a coach has not looked at yet. */
export function openTrimRows(decisions: ReadonlyMap<string, ClipReviewDecisionKind>) {
  return COMBAT_LIBRARY.filter((row) => needsTrimWithDecision(row, decisions.get(row.id) ?? null));
}

export function releasedClipNames(decisions: ReadonlyMap<string, ClipReviewDecisionKind>) {
  const released: string[] = [];
  const held: string[] = [];
  for (const row of COMBAT_LIBRARY) {
    const decision = decisions.get(row.id) ?? null;
    if (decision === "held") held.push(row.name);
    else if (decision === "cleared" && memberSwappableWithDecision(row, "cleared")) {
      released.push(row.name);
    }
  }
  return { released, held };
}

export type ClipReviewPlay = {
  id: string;
  name: string;
  watchUrl: string;
  videoStart: number;
  channel: string;
  videoTitle: string;
};

export function clipReviewPlay(name: string): ClipReviewPlay | null {
  const row = combatByName(name);
  if (!row) return null;
  return playFromRow(row);
}

function playFromRow(row: CombatExercise): ClipReviewPlay {
  return {
    id: row.id,
    name: row.name,
    watchUrl: combatWatchUrl(row),
    videoStart: row.videoStart,
    channel: row.channel,
    videoTitle: row.videoTitle,
  };
}

export async function listClipReviewDecisions() {
  const rows = await prisma.clipReviewDecision.findMany({
    select: { exerciseId: true, decision: true },
  });
  const map = new Map<string, ClipReviewDecisionKind>();
  for (const row of rows) {
    if (isClipReviewDecision(row.decision)) map.set(row.exerciseId, row.decision);
  }
  return map;
}

export async function saveClipReviewDecision(input: {
  exerciseId: string;
  decision: ClipReviewDecisionKind;
  decidedById: string;
}) {
  const row = COMBAT_LIBRARY.find((item) => item.id === input.exerciseId);
  if (!row) return null;
  return prisma.clipReviewDecision.upsert({
    where: { exerciseId: input.exerciseId },
    create: {
      exerciseId: input.exerciseId,
      decision: input.decision,
      decidedById: input.decidedById,
    },
    update: {
      decision: input.decision,
      decidedById: input.decidedById,
    },
  });
}
