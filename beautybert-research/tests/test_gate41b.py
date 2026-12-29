import unittest
import numpy as np
from annotation.g41b import DATA, DOC, load, sha, parse_tags
from evaluation.g41b_audit import isolation, verify, update
from evaluation.g41b_freeze import OPTIONS, choose
from evaluation.g41b_sensitivity import independent, check
from evaluation.g41b_final import language, CLASSES
from evaluation.g41b_language import evidence


class Gate41B(unittest.TestCase):
    def test_filter_reused_product(self):
        row = dict(id="a", family="one", product="p")
        for field in ("id", "family", "product"):
            other = dict(id="b", family="two", product="q")
            other[field] = row[field]
            with self.assertRaises(ValueError):
                isolation([[row], [other]])

    def test_better_selection_cannot_bypass_a_floor(self):
        table = {"verify": {k: dict(f1=0.91 if k == "guard" else 0.7) for k in OPTIONS}}
        for seed in ("42", "137"):
            table[seed] = dict(
                metrics={
                    k: dict(pair=0.82, checks={"neutral": k != "guard" or seed == "42"})
                    for k in OPTIONS
                }
            )
        self.assertEqual(choose(table), "joint")
        for name in OPTIONS:
            table["137"]["metrics"][name]["checks"]["neutral"] = False
        with self.assertRaises(ValueError):
            choose(table)

    def test_emoji_and_mixed_evidence(self):
        t = "🌼 Rất thơm nhưng về sau hơi hắc"
        tags = parse_tags(t, "scent+Rất thơm|scent-hơi hắc")["tags"]
        self.assertEqual(
            [t[x["start"] : x["end"]] for x in tags], ["Rất thơm", "hơi hắc"]
        )
        self.assertEqual(
            evidence(dict(text=t, group="hair")), {("scent", "pos"), ("scent", "neg")}
        )

    def test_no_diacritics_and_negation(self):
        r = [
            dict(group="makeup", text="Mau son dep, khong kho moi"),
            dict(group="skin", text="Không gây kích ứng, không bị bết"),
        ]
        x = np.zeros((2, len(CLASSES)))
        y = language(r, x)
        self.assertGreater(y[0, CLASSES.index(("color", "pos"))], 0.38)
        self.assertGreater(y[1, CLASSES.index(("reaction", "pos"))], 0.38)
        self.assertEqual(y[1, CLASSES.index(("reaction", "neg"))], 0)
        self.assertEqual(y[1, CLASSES.index(("feel", "neg"))], 0)
        self.assertFalse(x.any())

    def test_six_metrics(self):
        y = np.zeros((3, 42), bool)
        y[0, 0] = y[1, 1] = y[2, 2] = True
        p = y.copy()
        p[1, 1] = False
        p[1, 0] = True
        m, _ = independent([dict(group=g) for g in ["skin", "hair", "makeup"]], y, p, p)
        self.assertAlmostEqual(m["pair"], 2 / 3)
        self.assertAlmostEqual(m["sentiment"], 5 / 9)
        self.assertEqual(
            [m[k] for k in ["negative", "neutral", "minimum", "aspect"]], [0, 1, 0, 1]
        )

    @unittest.skipUnless((DATA / "return_tags.json").exists(), "Private data required")
    def test_reproduce_frozen_assessment(self):
        before = sha(DOC / "ledger.jsonl")
        tiki, lazada = verify()
        update(tiki, lazada)
        self.assertEqual(sha(DOC / "ledger.jsonl"), before)
        self.assertEqual(check(), load(DOC / "sensitivity.json"))
        self.assertEqual(
            load(DOC / "STATE.json")["platforms"],
            {"Tiki": tiki["decision"], "Lazada": lazada["decision"]},
        )
