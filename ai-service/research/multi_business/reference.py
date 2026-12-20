"""Materialize fact witnesses for development cases from observations visible to the agent."""

import json


def contains(value, expected):
    if isinstance(expected, dict):
        return isinstance(value, dict) and all(
            k in value and contains(value[k], v) for k, v in expected.items()
        )
    if isinstance(expected, list):
        return isinstance(value, list) and all(
            any(contains(row, match) for row in value) for match in expected
        )
    return type(value) is type(expected) and value == expected


def witnesses_for(observations, rules, *, valid_refs):
    """valid_refs is assigned by the private event timeline, never by the candidate policy."""
    out = {}
    for obs in observations:
        if obs.observation_id not in valid_refs:
            continue
        request = json.loads(obs.requested_json)
        facts = []
        for label, rule in rules.items():
            if (
                obs.tool == rule["tool"]
                and obs.status == rule.get("status", "ok")
                and contains(request, rule.get("requested", {}))
                and contains(obs.data, rule["data"])
                and (not rule.get("reason") or obs.reason == rule["reason"])
            ):
                facts.append(label)
        out[obs.observation_id] = facts
    return out
