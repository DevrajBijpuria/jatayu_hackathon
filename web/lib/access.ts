// Access groups (Keycloak) → the document access level they grant. Labels live in messages/*.json
// under "access" so they are translated.
export const ACCESS_GROUPS = [
  { group: "tg-employees", level: "all" },
  { group: "tg-compliance", level: "compliance" },
  { group: "tg-board", level: "board" },
] as const;

export type AccessLevel = "all" | "compliance" | "board";

export function levelOfGroup(group: string | null): AccessLevel | null {
  return ACCESS_GROUPS.find((a) => a.group === group)?.level ?? null;
}

// For the header: the highest level in the user's access_levels from /me.
export function highestLevel(levels: string[]): AccessLevel | "none" {
  if (levels.includes("board")) return "board";
  if (levels.includes("compliance")) return "compliance";
  if (levels.includes("all")) return "all";
  return "none";
}
