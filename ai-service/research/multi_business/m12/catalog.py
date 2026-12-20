"""Resolve catalog names from observed candidates and variant attributes."""

from uuid import UUID

from app.multi_business.state import Binding
from research.multi_business.baselines.g import StepError
from research.multi_business.m11.catalog import VolumeG, VolumeS, VolumeWorld
from research.multi_business.m12.intent import fold


class SnapshotWorld(VolumeWorld):
    def __call__(self, method, path, **kwargs):
        # Same products, stock, quotes, IDs and scorer as M11. Normalize search
        # input as a catalog would, using the world's actual display name.
        if path.endswith("/customer/products/suggest"):
            query = kwargs["query"]
            name = self.fixture["product"]["name"]
            phrase = fold(query["q"]).split()
            if phrase and set(phrase) <= set(fold(name).split()):
                kwargs["query"] = {**query, "q": name.casefold()}
        return super().__call__(method, path, **kwargs)


class Catalog:
    def catalog(self, p):
        if not p.query:
            raise StepError("request_understanding", "search", "missing_query")
        search = self.memo("search", p.query, lambda: self.read("search", query=p.query, limit=4))
        hits = search.data["candidates"]
        exact = [h for h in hits if fold(h["name"]) == fold(p.query)]
        if exact:
            hits = exact
        selected = []
        for item in hits:
            pid, slug = item["product_id"], item["slug"]
            detail = self.memo(
                ("detail", pid),
                (pid, slug),
                lambda pid=pid, slug=slug: self.read(
                    "detail", binding=Binding(product=UUID(pid)), slug=slug
                ),
            )
            if set(p.goals) == {"product"}:
                if any(v["active"] for v in detail.data["variants"]):
                    selected.append((detail, None))
                continue
            variants = tuple(
                (v["variant_id"], v["volume_ml"], v["active"]) for v in detail.data["variants"]
            )
            found = self.memo(
                ("variant", pid),
                (variants, p.size),
                lambda variants=variants: [v[0] for v in variants if v[2] and v[1] == p.size],
            )
            selected.extend((detail, v) for v in found)
        if len(selected) != 1:
            raise StepError(
                "candidate_retrieval" if not selected else "initial_entity_resolution",
                "variant",
                "empty_candidates" if not hits else "no_unique_visible_volume",
            )
        detail, var = selected[0]
        # Preserve the canonical search request/provenance when the catalog
        # supplies the same name with its proper spelling.
        name = detail.data["name"].casefold()
        if name != p.query.casefold() and set(fold(p.query).split()) <= set(fold(name).split()):
            canonical = self.memo(
                ("search", name), name, lambda: self.read("search", query=name, limit=4)
            )
            if any(
                r["product_id"] == detail.data["product_id"] for r in canonical.data["candidates"]
            ):
                search = canonical
        return search, detail, var


class AgentG(Catalog, VolumeG):
    pass


class AgentS(Catalog, VolumeS):
    pass
