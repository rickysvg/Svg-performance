import { isValidTimeZone } from "@/lib/timezone";

/** Move the chat that just got a message to the top, stamped with that message time. */
export function stampChatActivity<T extends { id: string; updatedAt: string }>(
  chats: T[],
  id: string,
  when: string,
) {
  return chats
    .map((chat) => (chat.id === id ? { ...chat, updatedAt: when } : chat))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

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
