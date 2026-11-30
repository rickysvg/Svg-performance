import { redirect } from "next/navigation";

/**
 * Prefetch of a next.config redirect has no page to load, so the console
 * reports a 404. This page is the route the router prefetches.
 */
export default function CoachChatAlias() {
  redirect("/coach");
}
