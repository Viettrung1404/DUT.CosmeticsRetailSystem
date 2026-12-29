"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  { createHash } = require("node:crypto");
function readCeiling(journal, reviewedMaxCalls = 200) {
  const file = path.join(path.dirname(journal), "ceiling.json");
  const mark = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const data = mark
    ? JSON.parse(mark)
    : { limitNanoUsd: 5e9, maxCalls: 200, frozen: [] };
  function check(v) {
    if (!v) throw Error("INVALID_GLOBAL_CEILING");
  }
  const storefront = reviewedMaxCalls === "storefront";
  if (storefront) reviewedMaxCalls = data.maxCalls;
  check(
    data.limitNanoUsd === 5e9 &&
      (storefront ? [1000, 2000, 2500, 3000] : [200, 1000]).includes(reviewedMaxCalls) &&
      data.maxCalls === reviewedMaxCalls &&
      Array.isArray(data.frozen),
  );
  const seen = new Set();
  let spent = 0,
    held = 0,
    calls = 0;
  for (const f of data.frozen) {
    check(/^frozen-[a-f0-9]{64}\.json$/.test(f.file) && !seen.has(f.file));
    seen.add(f.file);
    check(
      [f.spentNanoUsd, f.heldNanoUsd, f.calls].every(
        (n) => Number.isSafeInteger(n) && n >= 0,
      ),
    );
    const bytes = fs.readFileSync(path.join(path.dirname(journal), f.file));
    check(createHash("sha256").update(bytes).digest("hex") === f.sha256);
    const book = JSON.parse(bytes);
    check(
      book.spent === f.spentNanoUsd &&
        book.held === f.heldNanoUsd &&
        book.receipts.filter((r) => r.state !== "cancelled").length === f.calls,
    );
    spent += f.spentNanoUsd;
    held += f.heldNanoUsd;
    calls += f.calls;
  }
  const allowance = 5e9 - spent - held,
    callAllowance = reviewedMaxCalls - calls;
  check(allowance > 0 && callAllowance > 0);
  const resumeUntil = data.frozen.at(-1)?.resumeUntil
  if (resumeUntil !== undefined) {
    const last = JSON.parse(fs.readFileSync(path.join(path.dirname(journal), data.frozen.at(-1).file)));
    check(Number.isSafeInteger(resumeUntil) && resumeUntil === last.until);
  }
  return {
    maxCalls: reviewedMaxCalls,
    resumeUntil,
    allowance,
    callAllowance,
    spent,
    held,
    calls,
    verify() {
      check(
        (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "") === mark,
      );
    },
  };
}
module.exports = { readCeiling };
