import pytest

from research.multi_business.m12.intent import Slots
from research.multi_business.m12.transport import Stop
from research.multi_business.m13.context import Context, clean_query
from research.multi_business.m13.evidence import ContextG, ContextS, IdentitySupport
from research.multi_business.m13.replay import case

LABELS = {"stores": ["A", "B"], "orders": ["hôm qua", "tháng trước"]}


def slots(goals=(), **options):
    initial = dict.fromkeys(["query", "size", "store", "quantity", "coupon", "budget", "order"])
    return Slots.model_validate({**initial, "goals": list(goals), "clear_coupon": False, **options})


def purchase(memory):
    return memory.apply(
        slots(["total"], query="Kem Lá", size=30, store="A", quantity=2, coupon="SAVE20"),
        "Tính tiền hàng hai lọ Kem Lá 30 ml tại A dùng mã SAVE20.",
        LABELS,
    )[0]


@pytest.mark.parametrize("budget", [10000, 200000, 1000000])
def test_budget_delta_preserves_purchase_selection(budget):
    ctx = Context()
    first = purchase(ctx)
    (changed,) = ctx.apply(
        slots(["total"], budget=budget, query="món cũ", size=41, store="B", quantity=5),
        f"Hạn mức ngân sách là {budget} đồng, món cũ giữ nguyên.",
        LABELS,
    )
    assert changed.model_dump(exclude={"budget"}) == first.model_dump(exclude={"budget"})
    assert changed.budget == budget


def test_explicit_coupon_remove_and_independent_branches():
    ctx = Context()
    purchase(ctx)
    ctx.apply(
        slots(["stock"], query="Dầu Dừa", size=50, store="B"),
        "Dầu Dừa 50 ml ở B còn mấy chai?",
        LABELS,
    )
    initial_discovery = ctx.plans["discovery"].copy()
    (updated,) = ctx.apply(
        slots(["total"], coupon="SAVE20"), "Bỏ mã và tính lại tiền hàng.", LABELS
    )
    assert (updated.query, updated.size, updated.store, updated.quantity, updated.coupon) == (
        "Kem Lá",
        30,
        "A",
        2,
        None,
    )
    assert ctx.plans["discovery"] == initial_discovery


def test_order_switch_preserves_goals_but_uses_new_order_and_denies_unknown():
    ctx = Context()
    (prior,) = ctx.apply(
        slots(["line"], query="Kem Lá trong đó", order="hôm qua"),
        "Kiện hôm qua đến đâu và Kem Lá trong đó gửi trả được chứ?",
        LABELS,
    )
    assert (set(prior.goals), prior.query, prior.ask) == (
        {"tracking", "line"},
        "Kem Lá",
        "line_size",
    )
    (first,) = ctx.apply(
        slots(["line"], size=10, order="tháng trước"), "Ba mươi ml.", LABELS, question="line_size"
    )
    assert (first.order, first.size) == ("hôm qua", 30)
    (second,) = ctx.apply(
        slots(["line"], order="hôm qua"), "À mình nói kiện tháng trước, cùng món vừa hỏi.", LABELS
    )
    assert (second.order, second.size, set(second.goals)) == (
        "tháng trước",
        30,
        {"tracking", "line"},
    )
    (restored,) = ctx.apply(slots(["tracking"]), "Vậy quay lại đơn trước.", LABELS)
    assert restored.order == "hôm qua"
    with pytest.raises(Stop, match="order_not_available"):
        ctx.apply(slots(["tracking"], order="hôm qua"), "Đơn PRIVATE-OTHER đã giao chưa?", LABELS)


def test_ambiguous_relative_volume_asks_and_does_not_change_store():
    ctx = Context()
    ctx.apply(
        slots(["stock"], query="Kem Lá", size=30, store="A"), "Kem Lá 30 ml ở A còn không?", LABELS
    )
    observed = {
        "tool": "detail",
        "status": "ok",
        "data": {
            "name": "Kem Lá",
            "variants": [{"volume_ml": volume, "active": True} for volume in (30, 45, 50)],
        },
    }
    (plan,) = ctx.apply(
        slots(["stock"], size=50, store="B"),
        "Đổi sang loại lớn hơn.",
        LABELS,
        observations=[observed],
    )
    assert (plan.ask, plan.size, plan.store) == ("size", None, "A")


def test_identity_support_rejects_wrong_search_hit_or_detail_slug():
    claim = {"predicate": "product_name", "product_id": "p1", "value": "Kem Lá", "status": "known"}
    search = {
        "status": "ok",
        "requested": {"query": "kem la"},
        "data": {"candidates": [{"product_id": "p1", "slug": "kem-la"}]},
    }
    detail = {
        "status": "ok",
        "requested": {"slug": "kem-la"},
        "data": {"product_id": "p1", "name": "Kem Lá"},
    }
    assert IdentitySupport.matches(claim, [search, detail], ("Kem Lá",))
    assert not IdentitySupport.matches(
        claim, [search, {**detail, "requested": {"slug": "other"}}], ()
    )
    assert not IdentitySupport.matches(
        claim, [search, {**detail, "data": {"product_id": "p2", "name": "Kem Lá"}}], ()
    )


def test_same_catalog_implementation_in_both_arms():
    assert ContextG.catalog is ContextS.catalog


def test_quote_intent_survives_mistaken_stock_goal_without_stock_request():
    (plan,) = Context().apply(
        slots(["stock", "product"], query="Dầu Lá", size=40, store="A"),
        "Một chai Dầu Lá 40 ml tại A, tiền hàng là bao nhiêu?",
        LABELS,
    )
    assert set(plan.goals) == {"total"}
    assert plan.quantity == 1


@pytest.mark.parametrize("extracted", ["ngắm Dầu Lá lọ 30 ml", "đang xem Dầu Lá"])
def test_extracted_shopping_verbs_do_not_become_catalog_terms(extracted):
    assert clean_query(extracted) == "Dầu Lá"


def test_post_v4_d1_support_runs_through_original_judge_without_provider():
    from research.multi_business.m12.repair import RevisionTransport

    class DecodedSlots:
        def call(self, request, **options):
            return slots(
                ["stock", "product"], query="kem duong", store="A", size=30
            ).model_dump_json()

    result = case("D1", "changed", "S", RevisionTransport(DecodedSlots()), "offline-d1", "offline")
    assert result["score"]["strict_success"] == 1
    assert result["support"]


@pytest.mark.parametrize("arm,agent", [("G", ContextG), ("S", ContextS)])
def test_m13_resolves_canonical_search_under_unchanged_old_judge(arm, agent):
    from research.multi_business.m13.context import ContextPlanner

    class DecodedSlots:
        def call(self, request, **options):
            return slots(["stock"], query="ngắm kem duong", store="A", size=30).model_dump_json()

    result = case(
        "D1",
        "stable",
        arm,
        DecodedSlots(),
        "offline-d1",
        "offline",
        planner_type=ContextPlanner,
        agents=(agent, agent),
    )
    assert result["score"]["strict_success"] == 1
