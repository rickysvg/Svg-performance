"use client";

import { useEffect } from "react";
import { markCoachRepliesSeenAction } from "@/app/actions/weekly-checkin";

/** Mark sent notes read after they paint. A server render (including prefetch) must not clear them. */
export function CheckInReplySeenMarker({ unseen }: { unseen: number }) {
  useEffect(() => {
    if (unseen > 0) {
      void markCoachRepliesSeenAction();
    }
  }, [unseen]);
  return null;
}
