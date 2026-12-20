"""Infrastructure tests. Annotation examples below are dedicated fixtures, never review answers."""

from zipfile import ZipFile

import pytest

from scripts.phase5b.closeout.annotations import agreement, load_export, pair, review, seal_check
from scripts.phase5b.closeout.package import ARCHIVE, files
from scripts.phase5b.closeout.review import (
    OLD_ID,
    OUT,
    PRIVATE,
    REPO,
    build_packet,
    canonical,
    check_integrity,
    read,
)
from scripts.phase5b.closeout.setup import CONFIG, PROTOCOL, draft
from scripts.phase5b.escrow import verify_snapshot


def test_review_projection_reproduces_all_witnesses_and_sample():
    historic = check_integrity()
    assert len(historic["entrypoints"]) == 20
    packet = review()
    reverse = read(PRIVATE / "review-mapping-v2.json")
    assert build_packet(bytes.fromhex(reverse["aliases_secret"])) == (packet, reverse)
    assert len(packet["records"]) == 27
    payload = canonical(packet).decode()
    for name in (
        "familyId",
        "taskId",
        "primary_stratum",
        "sample_by_stratum",
        "author_rationale",
        "expected",
        "acceptable",
        "answer_gold",
        "gold",
        "lineage",
        "adaptive_opportunity",
        "event",
        "aliases_secret",
    ):
        assert f'"{name}":' not in payload
    assert not OLD_ID.search(payload)
    for item in packet["records"]:
        task = item["task"]
        assert set(task["candidates"]) <= set(task["domain"]) == set(item["baskets"])
        for world in item["worlds"]:
            assert set(world["stock"]) <= set(item["store_kinds"])
            assert all(label["scope"]["sku"] == k for k, label in world["labels"].items())
            assert all(q.split("@")[0] in item["baskets"] for q in world["quotes"])
    with ZipFile(ARCHIVE) as zipped:
        assert set(zipped.namelist()) == files().keys()
        assert all(zipped.read(name) == external for name, external in files().items())
        assert all(b"aliases_secret" not in raw for raw in files().values())


@pytest.fixture
def synthetic_export(tmp_path):
    review_id = "R-000000000123"
    packet = {
        "review_sha256": "0" * 64,
        "records": [
            {
                "review_id": review_id,
                "task": {"target": "", "domain": [], "candidates": []},
                "variants": {},
                "products": {},
                "worlds": [],
                "store_kinds": {},
            }
        ],
    }
    row = {
        "review_id": review_id,
        "goal": "clarify",
        "target": None,
        "hard": {
            "roles": [],
            "units": None,
            "required_skus": [],
            "avoid": None,
            "coupon": None,
            "store": None,
        },
        "soft": {"brand": None, "prefer_sku": None, "minimize_price": False, "notes": None},
        "budget": None,
        "missing_slots": ["budget"],
        "predicates": [
            {
                "basket": None,
                "predicate": "other",
                "sku": None,
                "state": "UNKNOWN",
                "evidence": "Infrastructure fixture",
            }
        ],
        "feasible_d": [],
        "feasible_c": [],
        "optimal_c": [],
        "reference_status": "needs_input",
        "protocol_code": None,
        "required_evidence": "Infrastructure fixture",
        "certificate_scope": None,
        "authorization_privacy": "Infrastructure fixture",
        "notes": None,
        "reviewed": True,
    }
    export = {
        "schema_version": "phase5b-annotation-export-v1",
        "review_version": "phase5b-blind-review-v2",
        "review_sha256": packet["review_sha256"],
        "annotator_id": "TEST-A",
        "records": [row],
    }

    def save(name, value):
        path = tmp_path / (name + ".json")
        path.write_bytes(canonical(value))
        return path

    return packet, export, row, save


def test_import_and_agreement_on_infrastructure_examples_only(synthetic_export):
    packet, export, row, save = synthetic_export
    left = save("left", export)
    same = save("same", export | {"annotator_id": "TEST-B"})
    assert agreement(*pair([left, same], packet))["cohens_kappa_reference_status"] is None
    right = save(
        "right",
        export
        | {
            "annotator_id": "TEST-C",
            "records": [
                row | {"reference_status": "insufficient_evidence", "missing_slots": ["role"]}
            ],
        },
    )
    stats = agreement(*pair([left, right], packet))
    assert stats["raw_agreement_reference_status"] == 0
    assert stats["disagreement_counts"]["missing_slots"] == 1
    for name, altered, error in (
        ("old-version", export | {"review_version": "v1"}, "review_version"),
        ("old-hash", export | {"review_sha256": "1" * 64}, "fingerprint"),
        ("missing-case", export | {"records": []}, "incomplete"),
        ("duplicate", export | {"records": [row, row]}, "Duplicate review record"),
        (
            "bad-witness",
            export | {"records": [row | {"feasible_d": ["B-111111111111"]}]},
            "witness",
        ),
    ):
        with pytest.raises(ValueError, match=error):
            load_export(save(name, altered), packet)
    with pytest.raises(ValueError, match="Duplicate annotator ID"):
        pair([left, left], packet)

    exports = pair([left, same], packet)
    report = agreement(*exports)
    from scripts.phase5b.closeout.review import sha

    adjudication = save(
        "incomplete-adjudication",
        {
            "review_sha256": report["review_sha256"],
            "export_sha256": [sha(x.read_bytes()) for x in (left, same)],
            "adjudicator_id": "TEST-D",
            "decisions": {},
            "gold_review": {},
        },
    )
    with pytest.raises(ValueError, match="must review every case"):
        seal_check(
            [left, same], exports, report, adjudication, left.parent / "missing-lineage.json"
        )


def test_immutable_snapshot_and_formal_preflight_refuses_without_policy(monkeypatch):
    from research.phase5 import preflight
    from research.phase5_inputs import Admission, Configuration, Protocol, admit, select_blocks

    lock = verify_snapshot(OUT / "offline-candidate-v2.zip")
    assert (len(lock["sources"]), len(lock["artifacts"])) == (71, 34)
    proposed, _, _, _ = draft()
    assert proposed == read(PROTOCOL)
    config = Configuration.model_validate(read(CONFIG))
    protocol = Protocol.model_validate(proposed)
    assert [b.cap for b in select_blocks(config, protocol)] == [14, 7, 10, 100]

    def denied(*_args, **_kwargs):
        pytest.fail("Preflight must never dispatch policy or open the dataset")

    from research import phase5

    real_pinned = phase5.parse_pinned
    monkeypatch.setattr(
        phase5,
        "parse_pinned",
        lambda ref, schema: real_pinned(ref, schema) if schema is Protocol else denied(),
    )
    monkeypatch.setattr(phase5, "run_cell", denied)
    with pytest.raises(ValueError, match="requires an approved protocol"):
        preflight(CONFIG)
    # In-memory approval state only, with the real empty registry kept read-only.
    with pytest.raises(ValueError, match="no matching repository approval"):
        admit(config, "0" * 64, protocol.model_copy(update={"status": "approved"}))
    assert Admission.model_fields["claim"].annotation.__args__ == ("estimation", "confirmatory")


def test_block_v_all_arms_receive_five_candidates_and_same_budget(monkeypatch):
    from app.deterministic import Baseline
    from research.dataset import Manifest
    from research.phase5 import run_cell
    from research.phase5_inputs import Arms
    from scripts.phase5b.build_dataset import materialize

    fixture = Manifest.model_validate(
        materialize(
            [
                {
                    "id": "infrastructure-five",
                    "text": "Một kem tại {store}, dưới 200k.",
                    "products": [{"role": "kem", "brand": "Lab"} for _ in range(5)],
                    "baskets": [[[i, 1]] for i in range(1, 6)],
                    "quotes": [140, 150, 160, 170, 180],
                    "hard": {"roles": {"kem": 1}},
                    "budget": ["LT", 200],
                    "status": "verified",
                    "t1_cap": 2,
                }
            ]
        )
    )
    task = fixture.tasks[0].model_copy(update={"split": "development"})
    fixture = Manifest.model_validate(
        fixture.model_dump(mode="json")
        | {
            "tasks": [task.model_dump(mode="json")],
            "families": [{"id": task.familyId, "split": "development"}],
        }
    )
    fit = read(
        REPO / "docs/ai-agent/05-experimental-evaluation/5a-readiness/frozen-comparators.json"
    )["fit"]
    model = read(
        REPO / "docs/ai-agent/04-proposed-method/4a-evidence-and-estimation/artifacts/model.json"
    )
    seen = []
    baseline_init = Baseline.__init__

    def capture(self, slots, *args, **kwargs):
        seen.append(tuple(b.key() for b in slots.candidates))
        baseline_init(self, slots, *args, **kwargs)

    monkeypatch.setattr(Baseline, "__init__", capture)
    for arm in Arms:
        row = run_cell(fixture, task, arm, 14, fit, model, "infrastructure-five")
        assert row["status"] != "execution_error"
        assert row["scenario_sha256"] is None
        assert (
            row["budget"]["base_logical_cap"] == 14
            and row["budget"]["adapter_attempt_budget"] == 28
        )
        assert row["budget"]["t1_remaining_override"] == 2
    assert seen == [task.candidates] * len(Arms)
    ref = run_cell(fixture, task, "H", 14, fit, model, "infrastructure-five")
    changed_metadata = task.model_copy(update={"adaptive_opportunity": True})
    control = run_cell(fixture, changed_metadata, "H", 14, fit, model, "infrastructure-five")
    assert ref["opportunity"] is False and control["opportunity"] is True
    for field in ("result", "score", "simulated_attempts", "budget", "decisions"):
        assert ref[field] == control[field]


def test_frozen_clarification_oracle_on_development():
    from research.dataset import load_manifest
    from research.phase3b import calibrate, run_one
    from research.runner import DEFAULT

    data = load_manifest(DEFAULT)
    task = next(t for t in data.tasks if t.goal == "clarify")
    fit = calibrate(data)[task.familyId]
    for missing in ("budget", "role"):
        probe = task.model_copy(update={"answer_gold": missing})
        row, _ = run_one(data, probe, "H", 14, fit, "closeout-development-diagnostic")
        assert row["result"]["answer"] == "role,budget" and row["score"]["status_matches_expected"]
        assert not row["score"]["success"] and not row["score"]["status_correct"]
