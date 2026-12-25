/** "Friday 25 December, 20:00" in the viewer's own time zone, from epoch seconds; empty when that isn't known. */
export function formatOwnTime(timestamp?: number | null): string {
  if (!timestamp) return "";
  const date = new Date(timestamp * 1000);
  if (Number.isNaN(date.getTime())) return "";
  const day = date.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  return `${day}, ${date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false })}`;
}

/** "Starts Friday 16:00 UTC", from epoch seconds; empty when that isn't known. */
export function formatSessionTime(timestamp?: number | null): string {
  if (!timestamp) return "";
  const date = new Date(timestamp * 1000);
  if (Number.isNaN(date.getTime())) return "";
  const weekday = date.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  const time = date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" });
  return `Starts ${weekday} ${time} UTC`;
}
