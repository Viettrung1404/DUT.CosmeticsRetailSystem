import unittest
from collections import Counter

from corpus.build import DOC, HOME, check, read, reject, rows
from corpus.catalog import catalog
from corpus.release import annotate, validate
from corpus.sources import uid
from corpus.weak import pairs, propose
from scripts.corpus_progress import snapshot, totals


class CorpusTests(unittest.TestCase):
    def test_reused_listing_review_id(self):
        self.assertNotEqual(uid("L1", "A", "7", "first"), uid("L1", "A", "7", "second"))
        self.assertEqual(uid("T4", "B", "7", "first"), uid("T4", "B", "7", "second"))

    def test_veto_and_partial(self):
        self.assertEqual(
            pairs(propose("không thơm lắm nhưng giá rẻ", "hair")),
            {("scent", "neg"), ("price", "pos")},
        )
        self.assertFalse(propose("chưa biết có thấm nhanh", "skin"))
        self.assertFalse(propose("shop giao nhanh lắm", "skin"))
        self.assertFalse(propose("màu đẹp", "body"))
        self.assertTrue(reject("Liên hệ qua zalo để trao đổi thêm"))

    def test_unicode_and_contrast(self):
        row = {"id": "a", "text": "🥰 thơm, thơm nhưng hơi hắc", "group": "fragrance"}
        labeled = annotate(row, "s+1:thơm s-1:hơi_hắc")
        self.assertEqual(labeled["tags"][0]["start"], row["text"].rindex("thơm"))
        labeled["tags"][0]["end"] = 1000
        with self.assertRaises(ValueError):
            validate(labeled)

    def test_keep_families_separate(self):
        a = {"id": "a", "product": "1", "family": "line"}
        b = {"id": "b", "product": "2", "family": "line"}
        with self.assertRaisesRegex(ValueError, "family"):
            check({"train": [a], "test": [b]})

    @unittest.skipUnless((HOME / "test.jsonl").exists(), "private corpus")
    def test_private_snapshot(self):
        queues, active, done = snapshot()
        state = read(DOC / "STATE.json")
        for key, value in totals(queues, active, done).items():
            self.assertEqual(value, state[key])
        self.assertFalse(
            {r["id"] for r in rows("current/context")}
            & {r["id"] for r in rows("current/partial")}
        )
        counts = Counter(r["group"] for r in rows("context"))
        counts.update(
            active[i]["group"]
            for i in queues["train"]
            if done.get(i, {}).get("tier") != "excluded"
        )
        train_ids = {i for i, r in active.items() if r["split"] == "train"}
        original = [r["id"] for r in rows("context")]
        planned = original + queues["train"]
        self.assertEqual(len(planned), len(set(planned)))
        self.assertTrue(set(planned) <= train_ids)
        excluded = {i for i, r in done.items() if r["tier"] == "excluded"}
        self.assertEqual(len(excluded), state["excluded"])
        available = Counter(active[i]["group"] for i in train_ids - excluded)
        self.assertEqual(len(available), 5)
        self.assertEqual(counts, {g: min(700, n) for g, n in available.items()})
        for split, view in [("train", "context"), ("dev", "dev")]:
            expected = {i for i in done if done[i]["split"] == split} - excluded
            if split == "train":
                expected.update(original)
            actual = [r["id"] for r in rows("current/" + view)]
            self.assertEqual(len(actual), len(expected))
            self.assertEqual(set(actual), expected)
            self.assertEqual(state["remaining"][split], len(set(queues[split]) - done.keys()))
        self.assertLessEqual(500, len(queues["dev"]))
        _, families, _ = catalog()
        self.assertEqual(families["L20"], families["T59"])
        self.assertEqual(families["L306"], families["L303"])
        self.assertFalse(set(active) & {r["id"] for r in rows("test")})
        self.assertEqual(len(rows("test")), 1463)
        self.assertTrue(all(r["missing"] == "unknown" for r in rows("partial")))
        self.assertTrue(all("tags" not in r for r in rows("test") + rows("dev")))
