const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  { createHash } = require("node:crypto");
const { readCeiling } = require("./agent-demo-ceiling.cjs");
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "glowup-ceiling-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const book = {
    until: 1893456000000,
    spent: 423180,
    held: 1044480,
    receipts: Array.from({ length: 9 }, () => ({ state: "paid" })),
  };
  const raw = JSON.stringify(book),
    sha256 = createHash("sha256").update(raw).digest("hex"),
    file = "frozen-" + sha256 + ".json";
  fs.writeFileSync(path.join(dir, file), raw);
  const ceiling = {
    limitNanoUsd: 5e9,
    maxCalls: 200,
    frozen: [
      {
        file,
        sha256,
        spentNanoUsd: book.spent,
        heldNanoUsd: book.held,
        calls: 9,
      },
    ],
  };
  const save = () =>
    fs.writeFileSync(path.join(dir, "ceiling.json"), JSON.stringify(ceiling));
  save();
  return {
    dir,
    book,
    ceiling,
    save,
    file,
    journal: path.join(dir, "budget.json"),
  };
}
test("unknown costs and every old send remain deducted across restart", (t) => {
  const f = fixture(t),
    r = readCeiling(f.journal);
  assert.equal(r.allowance, 5e9 - 423180 - 1044480);
  assert.equal(r.callAllowance, 191);
  assert.equal(readCeiling(f.journal).allowance, r.allowance);
});
test("tampered frozen journal cannot admit a new model call", (t) => {
  const f = fixture(t);
  fs.appendFileSync(path.join(f.dir, f.file), " ");
  assert.throws(() => readCeiling(f.journal));
});
test("duplicate pool cannot corrupt the global count", (t) => {
  const f = fixture(t);
  f.ceiling.frozen.push(f.ceiling.frozen[0]);
  f.save();
  assert.throws(() => readCeiling(f.journal));
});
test("changing the total 5 USD authorization is rejected", (t) => {
  const f = fixture(t);
  f.ceiling.limitNanoUsd++;
  f.save();
  assert.throws(() => readCeiling(f.journal));
});

test("reviewed 1000-call main cap preserves the same money and frozen liabilities", (t) => {
  const f = fixture(t);
  f.ceiling.maxCalls = 1000;
  f.save();
  assert.throws(() => readCeiling(f.journal));
  const r = readCeiling(f.journal, 1000);
  assert.equal(r.allowance, 5e9 - 423180 - 1044480);
  assert.equal(r.callAllowance, 991);
  assert.throws(() => readCeiling(f.journal, 1001));
});
test("changing ceiling during an active run freezes admission", (t) => {
  const f = fixture(t),
    r = readCeiling(f.journal);
  fs.appendFileSync(path.join(f.dir, "ceiling.json"), " ");
  assert.throws(() => r.verify());
});
test("storefront accepts only reviewed tiers and preserves liabilities", t=>{
 const f=fixture(t);
 assert.throws(()=>readCeiling(f.journal,"storefront"));
 for(const count of [1000,2000,2500,3000]){
  f.ceiling.maxCalls=count; f.save();
  const c=readCeiling(f.journal,"storefront");
  assert.equal(c.maxCalls,count);
  assert.equal(c.callAllowance,count-9);
  assert.equal(c.allowance,5e9-423180-1044480);
 }
 for (const count of [2001,2499,2501,2999,3001]) {
  f.ceiling.maxCalls=count; f.save();
  assert.throws(()=>readCeiling(f.journal,"storefront"));
 }
});
test("recovery cannot extend the frozen provider window", t => {
 const f = fixture(t)
 f.ceiling.frozen[0].resumeUntil=f.book.until
 f.save()
 assert.equal(readCeiling(f.journal).resumeUntil,f.book.until)
 f.ceiling.frozen[0].resumeUntil++
 f.save()
 assert.throws(()=>readCeiling(f.journal))
})
