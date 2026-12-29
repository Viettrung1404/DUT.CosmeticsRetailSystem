export function fuse(lex: string[], dense: string[], k = 60, lw = 1, dw = 1) {
  const scores = new Map<string, number>();
  const order = new Map<string, number>();
  for (const [ids, w] of [
    [lex, lw],
    [dense, dw],
  ] as const) {
    [...new Set(ids)].forEach((id, i) => {
      if (ids === lex) order.set(id, i);
      scores.set(id, (scores.get(id) || 0) + w / (k + i + 1));
    });
  }
  return [...scores.keys()].sort(
    (a, b) =>
      scores.get(b)! - scores.get(a)! ||
      (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity) ||
      a.localeCompare(b),
  );
}
