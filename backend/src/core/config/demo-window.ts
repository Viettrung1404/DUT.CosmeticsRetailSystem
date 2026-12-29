type ReadSetting = (key: string) => string | undefined;
type Window = { day: string; until: number; pool: string; freeVerified: true };

// Only explicit, operator-reviewed UTC dates. This code never creates a book or moves a deadline.
export function demoWindow(
  get: ReadSetting = (key) => process.env[key],
  now = Date.now(),
): Window | undefined {
  if (get("DEPLOYMENT_TIER") !== "demo") return;
  const raw = get("AI_DEMO_WINDOWS");
  if (!raw) return;
  try {
    const rows: Window[] = JSON.parse(raw);
    if (!Array.isArray(rows) || rows.length > 2) return;
    const dates = new Set<string>();
    const pools = new Set<string>();
    let current: Window | undefined;
    for (const row of rows) {
      const start = Date.parse(row.day + "T00:00:00Z");
      if (
        !Number.isFinite(start) ||
        new Date(start).toISOString().slice(0, 10) !== row.day ||
        !Number.isSafeInteger(row.until) ||
        row.until <= start ||
        row.until > start + 86400000 ||
        row.freeVerified !== true ||
        typeof row.pool !== "string" ||
        !/^[a-zA-Z0-9_-]{1,80}$/.test(row.pool) ||
        dates.has(row.day) ||
        pools.has(row.pool)
      )
        return;
      dates.add(row.day);
      pools.add(row.pool);
      if (now >= start && now < row.until) current = row;
    }
    return current;
  } catch {
    return;
  }
}
