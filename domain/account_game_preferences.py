"""Shared optional sound, motion and reminder preferences for account-owned game settings."""

# night_case_notifications: «Ночной город» messages in Telegram (application/night_case_nudges.py); absent = all, 'main' = only the main ones, False = none.
GAME_PREFERENCE_KEYS = frozenset({'sound_effects', 'music', 'music_volume', 'animations', 'night_case_notifications'})


# game_plays: {game: [weight, when]}, written by the server alone. An opening adds one and what was before halves every two weeks,
# so the order follows what the player plays now. Going in and out within the pause is one visit.
GAMES = ('farm', 'classic', 'photo', 'night', 'atlas')
PLAYS = 'game_plays'
PLAYS_HALF_LIFE = 14 * 86400
PLAYS_PAUSE = 30 * 60


def _weight(play, now):
    return play[0] * 0.5 ** (max(0, now - play[1]) / PLAYS_HALF_LIFE)


def note_game_opened(preferences, game, now):
    if game not in GAMES:
        raise ValueError('game')
    result = dict(preferences or {})
    plays = dict(result.get(PLAYS) or {})
    before = plays.get(game)
    if before is None or now - before[1] >= PLAYS_PAUSE:
        plays[game] = [round((_weight(before, now) if before else 0) + 1, 4), int(now)]
        result[PLAYS] = plays
    return result


def game_order(preferences, now):
    """The games this player opens, the favourite first; those never opened are not here and keep their usual places."""
    plays = (preferences or {}).get(PLAYS) or {}
    return sorted((game for game in GAMES if game in plays), key=lambda game: -_weight(plays[game], now))


def parse_game_preferences_patch(value):
    """Validate a sparse patch. A null value removes that account override."""
    if not isinstance(value, dict) or not set(value) <= GAME_PREFERENCE_KEYS:
        raise ValueError('game_preferences')
    result = {}
    for key, item in value.items():
        if item is None:
            result[key] = None
        elif key in {'sound_effects', 'music', 'animations', 'night_case_notifications'}:
            if not isinstance(item, bool) and not (key == 'night_case_notifications' and item == 'main'):
                raise ValueError('game_preferences')
            result[key] = item
        elif key == 'music_volume':
            if type(item) is not int or not 0 <= item <= 100:
                raise ValueError('game_preferences')
            result[key] = item
    return result


def apply_game_preferences_patch(current, patch):
    """Return the whole sparse profile object after applying a validated patch."""
    result = dict(current or {})
    for key, value in patch.items():
        if value is None:
            result.pop(key, None)
        else:
            result[key] = value
    return result


def merge_game_preferences(primary, secondary):
    """Preserve explicit primary values and fill only absent keys from secondary."""
    result = dict(secondary or {})
    result.update(primary or {})
    mine, other = ((row or {}).get(PLAYS) or {} for row in (primary, secondary))
    if mine and other:
        now = max(play[1] for plays in (mine, other) for play in plays.values())
        result[PLAYS] = {game: [round(sum(_weight(plays[game], now) for plays in (mine, other) if game in plays), 4), now] for game in GAMES if game in mine or game in other}
    return result
