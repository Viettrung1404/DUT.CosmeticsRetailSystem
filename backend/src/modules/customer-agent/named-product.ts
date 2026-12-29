import {
  attributes,
  budget,
  clean,
  order,
  shade,
  type Filters,
} from "./advisor-language";
type Title = { id: string; name: string; brand?: string };
const words = (text: string) =>
  clean(text)
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ");

// Match only a unique, contiguous public title or a distinctive long tail.
// The title index is for candidate IDs only. PublicCatalog must recheck each result.
export function matchNames(message: string, titles: Title[]) {
  const tokens = words(message);
  const candidates: { id: string; start: number; end: number }[] = [];
  for (const p of titles) {
    const name = words(p.name);
    const maker = p.brand ? words(p.brand) : [];
    // Suffixes such as PA+++ and a parenthesized pack size are optional
    // in a query, but an explicit different SPF must never be discarded.
    const core = words(
      p.name.replace(/\s*\((?:\d+\s*ml(?:x\d+)?|gz)\)\s*$/i, ""),
    );
    const ends = new Set([core.length]);
    if (core.at(-1) === "pa") ends.add(core.length - 1);
    for (const end of [...ends]) {
      if (/^spf\d+$/.test(core[end - 1])) ends.add(end - 1);
    }
    if (name.length < 3) continue;
    for (let start = 0; start < tokens.length; start++) {
      // A distinctive three-word tail plus the explicitly named maker may appear in reverse order.
      if (
        name.length > 3 &&
        tokens[start + 3] === "cua" &&
        name.slice(-3).every((w, j) => w === tokens[start + j]) &&
        name.slice(0, -3).includes(tokens[start + 4]) &&
        tokens[start + 4]?.length >= 3 &&
        !/^(minh|toi|ban|shop|chi|anh|hang)$/.test(tokens[start + 4])
      ) {
        candidates.push({ id: p.id, start, end: start + 5 });
      }
      for (const end of ends) {
        const part = core.slice(0, end);
        const branded =
          maker.length === 1 &&
          maker[0].length >= 3 &&
          maker[0] === part.at(-3);
        for (
          let length = Math.min(end, tokens.length - start);
          length >= Math.min(branded ? 3 : 4, name.length);
          length--
        ) {
          if (!part.slice(-length).every((w, j) => w === tokens[start + j]))
            continue;
          if (
            end < core.length &&
            /^spf\d*$/.test(tokens[start + length] ?? "")
          )
            continue;
          candidates.push({ id: p.id, start, end: start + length });
          break;
        }
      }
      // Resolve a named brand and its line even with descriptive words
      // in between. Do not remove any customer-supplied constraint.
      if (
        maker.length === 1 &&
        maker[0].length >= 3 &&
        maker[0] === tokens[start]
      ) {
        for (const n of [3, 2]) {
          if (
            name.slice(0, -n).includes(maker[0]) &&
            name.at(-n - 1) !== maker[0] &&
            name.slice(-n).every((w, j) => w === tokens[start + 1 + j])
          ) {
            candidates.push({ id: p.id, start, end: start + n + 1 });
            break;
          }
        }
      }
    }
  }
  if (!candidates.length) return;
  // The reversed maker can overlap the longer title ending at "của".
  // Extend that span without swallowing any other product or its constraints.
  const spansByTitle: typeof candidates = [];
  for (const c of candidates) {
    const prior = spansByTitle.find(
      (x) =>
        x.id === c.id &&
        x.end === c.end - 2 &&
        x.start <= c.start &&
        x.end > c.start &&
        tokens[x.end] === "cua",
    );
    if (prior) prior.end = c.end;
    else spansByTitle.push({ ...c });
  }
  const matches = spansByTitle
    .filter(
      (x) =>
        !spansByTitle.some(
          (y) =>
            x.start >= y.start &&
            x.end <= y.end &&
            (x.start > y.start || x.end < y.end),
        ),
    )
    .sort((a, b) => a.start - b.start);
  if (
    matches.length > 2 ||
    matches.some(
      (m, i) =>
        i > 0 && (m.start < matches[i - 1].end || m.id === matches[i - 1].id),
    )
  )
    return { ids: [], rest: "" };
  let rest = message;
  // Remove matched words only, keeping numbers, currency punctuation and negation outside the title.
  const spans = [...message.matchAll(/[\p{L}\p{M}\d]+/gu)];
  if (spans.length !== tokens.length) return;
  for (const m of [...matches].reverse()) {
    const end = spans[m.end - 1];
    rest =
      rest.slice(0, spans[m.start].index) +
      " " +
      rest.slice(end.index! + end[0].length);
  }
  return { ids: matches.map((x) => x.id), rest: clean(rest) };
}
export function namedFilters(q: string): Filters | null {
  const { min, max, invalid } = budget(q);
  const { avoid, needs } = attributes(q);
  const color = shade(q),
    sizes = [...q.matchAll(/\b(\d+)\s*ml\b/g)];
  if (
    invalid ||
    sizes.length > 1 ||
    /\b(khong (lay|mua|chon|muon|phai)|ngoai tru|tru mau|tranh mau|bo mau|khong mau|ngoai|khac hang|khac mau|doi sang)\b/.test(
      q,
    )
  )
    return null;
  if (
    /\b(mau|tone|shade)\b/.test(q) &&
    !color &&
    !/\bmau (nay|do|dau|sau|thu|nao|gi|so|cua(?= (?:duoi|tren|toi da|khong qua) |$))\b/.test(
      q,
    )
  )
    return null;
  if (/\b(tranh|loai tru|khong co|khong chua)\b/.test(q) && !avoid.length)
    return null;
  if (
    /\b(duoi|tren|toi da|ngan sach)\b/.test(q) &&
    max === undefined &&
    min === undefined
  )
    return null;
  return {
    min,
    max,
    size: sizes.length ? Number(sizes[0][1]) : undefined,
    shade: color,
    avoid,
    needs,
    sort: order(q),
  };
}

export function referenceFilters(previous: Filters, q: string): Filters | null {
  const fresh = namedFilters(
    q.replace(/\bmau (thu |so )?(nhat|hai|dau|sau|[12])\b/g, "loai"),
  );
  if (!fresh) return null;
  if (fresh.size && previous.size && fresh.size !== previous.size) return null;
  if (fresh.shade && previous.shade && fresh.shade !== previous.shade)
    return null;
  const merged = { ...previous };
  if (fresh.min !== undefined)
    merged.min = Math.max(previous.min ?? 0, fresh.min);
  if (fresh.max !== undefined)
    merged.max = Math.min(previous.max ?? Infinity, fresh.max);
  if ((merged.min ?? 0) > (merged.max ?? Infinity)) return null;
  if (fresh.size) merged.size = fresh.size;
  if (fresh.shade) merged.shade = fresh.shade;
  if (fresh.sort) merged.sort = fresh.sort;
  for (const k of ["avoid", "needs"] as const) {
    merged[k] = [...new Set([...(previous[k] ?? []), ...(fresh[k] ?? [])])];
  }
  return merged;
}
