const DAY_MS = 86_400_000;

/** Numbers a calendar day as the player's own clock shows it. Daily games pick their puzzle by it and save it. */
export const dayIndex = (now: Date) =>
  Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY_MS);
