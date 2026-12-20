import pytest
from pydantic import ValidationError

from research.dataset import Manifest, load_manifest
from research.oracle import enumerate_domain
from research.runner import validate_gold


def test_seed_ids_and_boundary(manifest, task):
    validate_gold(manifest)
    assert {t.taskId for t in manifest.tasks} == {f"U{i:02d}" for i in range(1, 25)} | {"U04-LT"}
    assert len(manifest.families) == 24
    assert task("U04").familyId == task("U04-LT").familyId
    assert enumerate_domain(manifest, task("U04"))[1] == {"D2+R1", "D2+R2"}
    assert enumerate_domain(manifest, task("U04-LT"))[1] == {"D2+R2"}


@pytest.mark.parametrize(
    "issue",
    [
        "duplicate",
        "badref",
        "quantity",
        "currency",
        "operator",
        "stage",
        "role",
        "store",
        "quote",
        "certificate",
        "leak",
        "provenance",
        "event",
    ],
)
def test_invalid_bundle(manifest, issue):
    obj = manifest.model_dump(mode="json")
    t = obj["tasks"][15]
    w = obj["worlds"][t["snapshots"][1]]
    if issue == "duplicate":
        obj["tasks"].append(t)
    if issue == "badref":
        t["familyId"] = "missing"
    if issue == "quantity":
        obj["baskets"]["R1"]["items"][0]["quantity"] = 0
    if issue == "currency":
        obj["currency"] = "USD"
    if issue == "operator":
        t["budget"]["op"] = "near"
    if issue == "stage":
        t["snapshots"].reverse()
    if issue == "role":
        t["hard"]["roles"] = {"fiction": 1}
    if issue == "store":
        t["store"] = "missing"
    if issue == "quote":
        del w["quotes"]["D2+R2"]
    if issue == "certificate":
        t["budget"]["amount"] = 800000
    if issue == "leak":
        w["labels"]["R1"]["expected"] = "verified"
    if issue == "provenance":
        t["provenance"] = " "
    if issue == "event":
        t["event"]["kind"] = "price_change"
    with pytest.raises((ValidationError, ValueError)):
        validate_gold(Manifest.model_validate(obj))


def test_repeated_json_keys(tmp_path):
    path = tmp_path / "bad.json"
    path.write_text('{"tasks":[],"tasks":[]}')
    with pytest.raises(ValueError, match="duplicate JSON key"):
        load_manifest(path)
