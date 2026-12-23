import unittest

import torch

from annotation.g5 import DATA, DOC, load, nonoverlap, parse_tags, sha
from annotation.g5_spans import render
from evaluation.g5_close import LIMITS4, PRIMARY, decision, process, update
from evaluation.g5_train import MODES, BeautyHead, objective


class BlindReviewTests(unittest.TestCase):
    def test_clause_polarities(self):
        r = {"group": "makeup", "text": "màu đẹp nhưng màu khác ảnh"}
        spec = render(r, "k+0:màu_đẹp k-0:màu_khác_ảnh")
        self.assertEqual(
            [t["sent"] for t in parse_tags(r["text"], spec)["tags"]], ["pos", "neg"]
        )
        with self.assertRaises(ValueError):
            render(r, "k-0:không_có")

    @unittest.skipUnless(
        (DOC / "diagnostics.json").exists(), "Local snapshots required"
    )
    def test_blind_sources(self):
        for name in ("p17", "p20"):
            source = load(DOC / (name + "_source.json"))
            self.assertEqual(source["clauses"], sha(DATA / (name + ".clauses")))
            self.assertEqual(source["spec"], sha(DATA / (name + ".txt")))
            self.assertEqual(
                source["spec"], load(DOC / (name + "_labels.json"))["spec"]
            )
        self.assertEqual(load(DOC / "diagnostics.json")["gate"], sha(DOC / "gate.json"))

    def test_alignment_diacritics(self):
        r = {"group": "makeup", "text": "🥰 rất thơm, thơm, hơi hắc"}
        spec = render(r, "s+1 s-2")
        tags = parse_tags(r["text"], spec)["tags"]
        self.assertEqual(tags[0]["start"], r["text"].rindex("thơm"))
        self.assertEqual(tags[-1]["sent"], "neg")

    def test_training_disjoint(self):
        with self.assertRaises(ValueError):
            nonoverlap(
                [{"id": "a", "family": 1, "product": 1}],
                [{"id": "b", "family": 1, "product": 2}],
            )

    def test_padding_and_gradient(self):
        torch.manual_seed(42)
        v = torch.tensor([[True, True, False], [True, True, True]])
        x = torch.randn(2, 3, 12)
        y = torch.zeros(2, 3, 42)
        y[0, 0, 1] = 1
        y[1, 1, 3] = 1
        for mode in MODES:
            m = BeautyHead(12).eval()
            out = m(x, v, mode)
            self.assertEqual(out[0].shape, (2, 42))
            self.assertEqual(out[3][0, 2].sum().item(), 0.0)
            altered = x.clone()
            altered[0, 2] = 500
            torch.testing.assert_close(m(altered, v, mode)[0], out[0])
            loss = objective(
                out, v, torch.ones(2, 42, dtype=torch.bool), y.amax(1), y, mode
            )
            loss.backward()
            self.assertTrue(torch.isfinite(loss))
            self.assertGreater(m.pair.weight.grad.norm().item(), 0)
            if mode != "max":
                self.assertGreater(m.query.weight.grad.norm().item(), 0)

    def test_gate_discriminates_missing_support(self):
        def score(n, upper=0.88, rare=5, pair=0.81):
            return {
                "pairs": [90, rare, 2],
                "families": n,
                "metrics": {
                    PRIMARY: dict(LIMITS4, pair=pair, interval=[0.70, upper]),
                    "full_language": {"delta": [-0.01, 0.04]},
                },
            }

        dev = {"42": score(60), "137": score(60)}
        self.assertEqual(
            decision(dev, {"p17": score(18), "p20": score(12)})["decision"], "GO"
        )
        self.assertEqual(
            decision(dev, {"p17": score(18), "p20": score(12, rare=0)})["decision"],
            "INCONCLUSIVE",
        )
        self.assertEqual(
            decision(dev, {"p17": score(18, 0.79, 5, 0.74), "p20": score(12)})[
                "decision"
            ],
            "NO_GO",
        )

    @unittest.skipUnless(
        (DOC / "gate.json").exists(), "Requires closed Gate 5 snapshots"
    )
    def test_replay(self):
        before = sha(DOC / "ledger.jsonl")
        gate = process()
        update(gate)
        self.assertEqual(before, sha(DOC / "ledger.jsonl"))
        self.assertEqual(gate, load(DOC / "gate.json"))
