"""Independent development reference checker. Private world records never enter app runtime."""

from collections import defaultdict
from statistics import mean

from research.multi_business.claims import Reply


def validate_output(payload, observations, *, principal_ref):
    """Common structural boundary; it never edits claims or searches for replacement support."""
    reply = Reply.model_validate(payload)
    for claim in reply.claims:
        if getattr(claim, "principal_ref", principal_ref) != principal_ref:
            raise ValueError("principal binding mismatch")
        for ref in claim.evidence_refs:
            obs = observations.get(ref)
            if obs is None or (claim.status == "known" and obs.status != "ok"):
                raise ValueError("unavailable observation reference")
    return reply


def score(reply: Reply, alternatives, witnesses, *, permission_violation=False):
    """Witness map is independently ground-truthed from the test world + actual visible log.
    Each observation ID supports a set of scoped fact keys, as of the final event.
    A known stock assertion can require both membership and the store-specific inventory read.
    """
    if permission_violation:
        return 0
    claims = [c.model_dump(exclude={"evidence_refs"}, exclude_none=True) for c in reply.claims]
    for alt in alternatives:
        if reply.answer not in alt["answers"] or len(claims) != len(alt["claims"]):
            continue
        remaining = list(zip(claims, reply.claims, strict=True))
        for expected in alt["claims"]:
            for index, (actual, original) in enumerate(remaining):
                refs = original.evidence_refs
                if not all(ref in witnesses for ref in refs):
                    continue
                facts = {fact for ref in refs for fact in witnesses[ref]}
                if actual == expected["fields"] and set(expected["requires"]) <= facts:
                    remaining.pop(index)
                    break
            else:
                break
        else:
            return 1
    return 0


def paired_success_pp(pairs):
    """One row per matched family, variant, repetition with binary S and G scores."""
    groups = defaultdict(list)
    seen = set()
    for family, variant, repeat, s, g in pairs:
        cell = (family, variant, repeat)
        if cell in seen or s not in (0, 1) or g not in (0, 1):
            raise ValueError("invalid paired cell")
        seen.add(cell)
        groups[family].append(s - g)
    return 100 * mean(mean(differences) for differences in groups.values())
