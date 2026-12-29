import { localScores, localRevision } from "./local-cache";
import { hash } from "./policy-source";
test("only complete finite scores for this model and these visible chunks", () => {
  const q = hash("da dau");
  const data = {
    revision: localRevision,
    rows: { [q]: { a: [0.3, 0.8], b: [0.7, 0.2], revoked: [1, 1] } },
  };
  expect(localScores(data, "da dau", ["a", "b"], 0)).toEqual([0.3, 0.7]);
  expect(localScores(data, "da dau", ["b", "a"], 1)).toEqual([0.2, 0.8]);
  expect(localScores(data, "da dau", ["new"], 0)).toBeUndefined();
  expect(
    localScores({ ...data, revision: "old" }, "da dau", ["a"], 1),
  ).toBeUndefined();
  expect(localScores(data, "da kho", ["a"], 0)).toBeUndefined();
  data.rows[q].a[1] = NaN;
  expect(localScores(data, "da dau", ["a"], 1)).toBeUndefined();
});
