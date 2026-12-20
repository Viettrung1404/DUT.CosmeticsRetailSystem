"""M11 reads labeled volume from the adapter source and keeps the archived executor intact."""

import re
from dataclasses import replace
from decimal import Decimal
from uuid import UUID

from app.multi_business.state import Binding
from app.multi_business.tools import BusinessTools
from research.multi_business.baselines.g import StepError
from research.multi_business.pilot.world import World, uid
from research.multi_business.scope.arms import ScopedClaims, ScopedG

VOLUME = re.compile(r"\s*(\d{1,4}(?:[.,]\d{1,3})?)\s*(ml|mℓ|l|lít)\s*", re.IGNORECASE)
LABELS = {"size", "volume", "capacity", "dung tích", "thể tích", "dung lượng"}


def volume_ml(product, variant):
    values = set()
    for index in (1, 2, 3):
        name = product.get(f"option{index}Name")
        value = variant.get(f"option{index}Value")
        if isinstance(name, str) and name.strip().casefold() in LABELS and isinstance(value, str):
            match = VOLUME.fullmatch(value)
            if match:
                magnitude, unit = match.groups()
                ml = Decimal(magnitude.replace(",", ".")) * (
                    1000 if unit.casefold() in {"l", "lít"} else 1
                )
                if 0 < ml <= 10000 and ml == ml.to_integral_value():
                    values.add(int(ml))
    return next(iter(values)) if len(values) == 1 else None


class VolumeTools(BusinessTools):
    @staticmethod
    def _project(api, op, binding, query, limit, slug, wires):
        data, revision, reason = BusinessTools._project(api, op, binding, query, limit, slug, wires)
        if op == "detail":
            raw = wires[-1]
            by_id = {str(UUID(v["id"])): v for v in raw["variants"]}
            for item in data["variants"]:
                item["volume_ml"] = volume_ml(raw, by_id[item["variant_id"]])
        return data, revision, reason


class VolumeWorld(World):
    def __call__(self, method, path, **kwargs):
        reply = super().__call__(method, path, **kwargs)
        if path.endswith("/kem-duong") and reply.status == 200:
            data = reply.body["data"]
            sizes = {uid(v["id"]): v["size"] for v in self.fixture["product"]["variants"]}
            variants = [
                {**v, "sku": f"PILOT-{index}X", "option1Value": f"{sizes[v['id']]} ml"}
                for index, v in enumerate(data["variants"], start=1)
            ]
            return replace(
                reply,
                body={**reply.body, "data": {**data, "option1Name": "Size", "variants": variants}},
            )
        return reply


class VolumeCatalog:
    def catalog(self, p):
        if not p.query:
            raise StepError("request_understanding", "search", "missing_query")
        search = self.memo("search", p.query, lambda: self.read("search", query=p.query, limit=4))
        usable = []
        failure = None
        for hit in search.data["candidates"]:
            pid, slug = hit["product_id"], hit["slug"]
            try:
                detail = self.memo(
                    ("detail", pid),
                    (pid, slug),
                    lambda pid=pid, slug=slug: self.read(
                        "detail", binding=Binding(product=UUID(pid)), slug=slug
                    ),
                )
            except StepError as exc:
                if exc.reason not in {"not_found", "product_mismatch"}:
                    raise
                failure = exc
                continue
            if set(p.goals) == {"product"}:
                if detail.data["name"].casefold() == p.query.casefold():
                    usable.append((detail, None))
                continue
            variants = tuple(
                (v["variant_id"], v["volume_ml"], v["active"]) for v in detail.data["variants"]
            )
            matches = self.memo(
                ("variant", pid),
                (variants, p.size),
                lambda variants=variants: [
                    v for v in variants if v[2] and v[1] is not None and v[1] == p.size
                ],
            )
            usable.extend((detail, v[0]) for v in matches)
        if len(usable) == 1:
            return search, *usable[0]
        if not usable and failure:
            raise failure
        raise StepError(
            "initial_entity_resolution" if usable else "candidate_retrieval",
            "variant",
            "no_unique_visible_volume" if search.data["candidates"] else "empty_candidates",
        )


class VolumeG(VolumeCatalog, ScopedG):
    pass


class VolumeS(VolumeCatalog, ScopedClaims):
    pass
