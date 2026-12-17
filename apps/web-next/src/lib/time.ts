export const clockTime = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleTimeString(undefined, {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      });
};

export const inputSummary = (input: unknown): string => {
  if (input === null || input === undefined) return "";
  if (typeof input !== "object") return String(input);
  if (Array.isArray(input)) return input.map((item) => inputSummary(item)).join(", ");
  return Object.entries(input)
    .map(([key, value]) =>
      value !== null && typeof value === "object" && !Array.isArray(value)
        ? Object.entries(value)
            .map(
              ([inner, entry]) =>
                `${inner}=${typeof entry === "object" ? JSON.stringify(entry) : String(entry)}`,
            )
            .join(" ")
        : `${key}=${typeof value === "object" ? JSON.stringify(value) : String(value)}`,
    )
    .join(" ");
};
