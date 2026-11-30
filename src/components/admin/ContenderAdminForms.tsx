"use client";

import { useActionState } from "react";
import {
  assignContenderBlockAction,
  setContenderPauseAction,
  setVipCandidateAction,
  type AdminActionState,
} from "@/app/actions/admin";
import { StatusBanner } from "@/components/StatusBanner";
import { MESO_BLOCKS, mesoBlockLabel } from "@/lib/mesocycle";

export function ContenderPauseForm({ paused }: { paused: boolean }) {
  const [state, action, pending] = useActionState(setContenderPauseAction, {} as AdminActionState);
  return (
    <form action={action} className="mt-3 space-y-2">
      <StatusBanner error={state.error} success={state.success} />
      <input type="hidden" name="paused" value={paused ? "0" : "1"} />
      <button
        type="submit"
        disabled={pending}
        data-contender-pause={paused ? "resume" : "pause"}
        className="touch-target rounded-full border border-line px-4 text-sm disabled:opacity-60"
      >
        {pending ? "Saving…" : paused ? "Resume Contender signups" : "Pause Contender signups"}
      </button>
    </form>
  );
}

export function ContenderBlockForm({
  userId,
  current,
}: {
  userId: string;
  current: string;
}) {
  const [state, action, pending] = useActionState(assignContenderBlockAction, {} as AdminActionState);
  return (
    <form action={action} className="mt-3 space-y-2">
      <StatusBanner error={state.error} success={state.success} />
      <input type="hidden" name="targetUserId" value={userId} />
      <label className="block text-sm">
        Coach-picked block
        <select
          name="block"
          defaultValue={current}
          className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3"
        >
          <option value="">Calendar block</option>
          {MESO_BLOCKS.map((block) => (
            <option key={block} value={block}>
              {mesoBlockLabel(block)}
            </option>
          ))}
        </select>
      </label>
      <button
        type="submit"
        disabled={pending}
        className="touch-target rounded-full border border-line px-4 text-sm disabled:opacity-60"
      >
        {pending ? "Saving…" : "Assign block"}
      </button>
    </form>
  );
}

export function VipCandidateForm({ userId, flagged }: { userId: string; flagged: boolean }) {
  const [state, action, pending] = useActionState(setVipCandidateAction, {} as AdminActionState);
  return (
    <form action={action} className="mt-3 space-y-2">
      <StatusBanner error={state.error} success={state.success} />
      <input type="hidden" name="targetUserId" value={userId} />
      <input type="hidden" name="flagged" value={flagged ? "0" : "1"} />
      <button
        type="submit"
        disabled={pending}
        data-vip-candidate={flagged ? "clear" : "flag"}
        className="touch-target rounded-full border border-line px-4 text-sm disabled:opacity-60"
      >
        {pending ? "Saving…" : flagged ? "Clear VIP candidate" : "Flag as VIP candidate"}
      </button>
    </form>
  );
}
