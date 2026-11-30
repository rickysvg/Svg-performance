import { isValidTimeZone } from "@/lib/timezone";

/** Date and time for a past-chat row, in the member's zone. */
export function formatChatListWhen(iso: string, timeZone = "") {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const zone = isValidTimeZone(timeZone) ? timeZone : "UTC";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}
