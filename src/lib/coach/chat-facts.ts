/**
 * Short facts pulled from earlier user turns so a later question
 * cannot ignore an injury, a fight date, or a sparring count.
 */
export function chatFactsFromHistory(
  messages: Array<{ role: string; content: string }>,
): string {
  const said = messages
    .filter((row) => row.role === "user" && row.content.trim())
    .map((row) => row.content.replace(/\s+/g, " ").trim());
  const hits = said.filter((text) =>
    /back|knee|shoulder|ankle|sore|tweak|injur|fight|weeks?\s+out|spar|walking around|\d+\s*(?:lb|lbs)\b/i.test(
      text,
    ),
  );
  const unique = [...new Set(hits)].slice(-6).map((text) => text.slice(0, 220));
  if (!unique.length) return "";
  return [
    "Chat facts already stated. Use them on this turn. They beat a generic stored week.",
    ...unique.map((text) => `- ${text}`),
  ].join("\n");
}
