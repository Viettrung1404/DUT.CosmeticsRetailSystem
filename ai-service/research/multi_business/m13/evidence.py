"""Keep retrieval shared and check claim support by confirmed identity in S."""

from dataclasses import dataclass, field

from research.multi_business.m12.catalog import AgentG, AgentS
from research.multi_business.m12.repair import RedundantQueryRecovery
from research.multi_business.scope.support import SupportBook


class IdentitySupport(SupportBook):
    @staticmethod
    def matches(claim, refs, parameters):
        if claim["predicate"] in {"product_name", "available_quantity"}:
            search, detail, *_ = refs
            query = search["requested"].get("query")
            if not query or not any(
                hit["product_id"] == claim["product_id"]
                and hit["slug"] == detail["requested"].get("slug")
                for hit in search["data"].get("candidates", ())
            ):
                return False
            # The executor returns the actual search observation from this path.
            # Compare the result's identity and detail/stock scope, then let the
            # common predicate validator check the value and remaining lineage.
            parameters = (query,)
        return SupportBook.matches(claim, refs, parameters)

    def update(self, branch, claims, observations, stale, params, principal, final_quotes):
        # Query strings are retrieval arguments. Leaving them out of the fact
        # key permits the same valid proof to be kept after a rephrasing.
        parameters = {
            key: value for key, value in params.items() if key not in {"product", "stock"}
        }
        return super().update(
            branch, claims, observations, stale, parameters, principal, final_quotes
        )


class ContextG(RedundantQueryRecovery, AgentG):
    pass


@dataclass
class ContextS(RedundantQueryRecovery, AgentS):
    book: SupportBook = field(default_factory=IdentitySupport)
