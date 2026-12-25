"""Who sat down at a running case: read from its public chronicle, the only record of a late seat."""
from __future__ import annotations


def joined_windows(state_doc):
    """Heroes the game played until a late player took them over: {character: the window of it}."""
    return {e["payload"]["character_id"]: e["window_idx"] for e in state_doc["public"]["chronicle"] if e["kind"] == "player_joined"}


def late_accounts(state_doc):
    """{account: the window in which it sat down}; the players of the start are not in it."""
    joined = joined_windows(state_doc)
    return {p["account_id"]: joined[p["character_id"]] for p in state_doc["players"] if p["character_id"] in joined}
