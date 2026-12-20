"""Post-acceptance candidates for narrowly observed M12 semantic/provenance defects."""

import json
import re
from dataclasses import dataclass, field

from research.multi_business.m12.catalog import AgentG, AgentS
from research.multi_business.m12.intent import (
    MONEY,
    SCHEMA,
    fold,
    number_value,
    value_without_accents,
)
from research.multi_business.scope.support import SupportBook

UNCHANGED = re.compile(r"\b(giu nguyen|nhu cu|khong doi|van lay|giu .* cu)\b")
NEW_SELECTION = re.compile(r"\b(doi sang|chuyen sang|thay bang|chon lai)\b")
SPEND_CHANGE = re.compile(r"\b(chi toi|chi den|ngan sach|muc chi|toi da)\b")
PRIOR_ENTITY = re.compile(r"\s+(trong do|trong don|cua don|cua kien|trong kien).*$")
DELIVERY_QUESTION = re.compile(
    r"\b(den dau|dang o dau|da giao|trang thai don|trang thai giao|van chuyen)\b"
)


def preserve_requested_scope(decoded, context):
    """Correct referents only where the user explicitly says they stay unchanged."""
    raw = dict(decoded)
    text = fold(context["turn"])
    prior = context.get("active", {})
    active = set(prior.get("goals", []))
    goals = set(raw.get("goals", []))
    if UNCHANGED.search(text) and not NEW_SELECTION.search(text):
        for key in ("query", "quantity", "coupon"):
            if key in prior:
                raw[key] = prior[key]
    if (
        "total" in goals | active
        and SPEND_CHANGE.search(text)
        and (amount := MONEY.search(value_without_accents(context["turn"])))
    ):
        unit = {"nghin": 1000, "ngan": 1000, "trieu": 1000000, "dong": 1, "k": 1000}[amount[2]]
        raw["budget"] = int(number_value(amount[1]) * unit)
    if goals & {"tracking", "line"} or active & {"tracking", "line"}:
        product = raw.get("query")
        if product and (ref := PRIOR_ENTITY.search(fold(product))):
            raw["query"] = " ".join(product.split()[: len(fold(product)[: ref.start()].split())])
        if DELIVERY_QUESTION.search(text):
            goals.add("tracking")
        if active & {"tracking", "line"} and not ("chi hoi" in text or "khong can" in text):
            goals |= active & {"tracking", "line"}
        labels = context.get("labels", {}).get("orders", [])
        indicated = [label for label in labels if f" {fold(label)} " in f" {text} "]
        if len(indicated) == 1:
            raw["order"] = indicated[0]
        raw["goals"] = [
            key for key in SCHEMA["properties"]["goals"]["items"]["enum"] if key in goals
        ]
    return raw


class RevisionTransport:
    def __init__(self, upstream):
        self.upstream = upstream

    def call(self, request, **options):
        raw = self.upstream.call(request, **options)
        try:
            decoded = json.loads(raw)
        except TypeError, ValueError:
            return raw
        if isinstance(decoded, dict):
            return json.dumps(
                preserve_requested_scope(decoded, json.loads(request["messages"][-1]["content"])),
                ensure_ascii=False,
            )
        return raw


class CatalogSupportBook(SupportBook):
    def update(self, branch, claims, observations, stale, params, principal, final_quotes):
        # Prefer the issued canonical query only after verifying actual candidate
        # identity and showing it matches the original search terms.
        bindings = dict(params)
        for claim in claims:
            goal = claim["goal_id"]
            if goal not in {"product", "stock"} or not claim["evidence_refs"]:
                continue
            source = observations.get(claim["evidence_refs"][0])
            proposed = params.get(goal, (None,))[0]
            if not source or source["tool"] != "search" or not proposed:
                continue
            issued = source["requested"].get("query")
            if not issued or not set(fold(proposed).split()) <= set(fold(issued).split()):
                continue
            if any(
                hit["product_id"] == claim["product_id"]
                for hit in source["data"].get("candidates", [])
            ):
                bindings[goal] = (issued,)
        return super().update(
            branch, claims, observations, stale, bindings, principal, final_quotes
        )


def shorten_redundant_query(query):
    parts = query.split()
    if len(parts) > 2 and fold(parts[0]) in {fold(p) for p in parts[1:]}:
        return " ".join(parts[1:])
    return None


class RedundantQueryRecovery:
    def read(self, tool, **kwargs):
        result = super().read(tool, **kwargs)
        if tool != "search" or result.data["candidates"]:
            return result
        if query := shorten_redundant_query(kwargs["query"]):
            return super().read("search", **{**kwargs, "query": query})
        return result


class RepairedG(RedundantQueryRecovery, AgentG):
    pass


@dataclass
class AlignedS(RedundantQueryRecovery, AgentS):
    book: SupportBook = field(default_factory=CatalogSupportBook)
