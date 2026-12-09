"""Bridge from «Алхимия» to the farm: the dyer's notes.

Each note of the Alchemy expedition «Записки красильщика» (campaign ``paths_camp_dyers``) is a riddle. A note
sealed by the server teaches the farm of the same account the matching dye recipe. The bridge mechanics (server-side
seals, monotonic unlocks, merge, validation) live in ``alchemy_notes.py``. Production itself — the dyeworks building,
raw materials from far trips — plugs into ``unlocked(farm)``; see docs/tasks/FARM_DYEWORKS_AND_ENDGAME.md.
"""
from .alchemy_notes import NoteBridge

KEY = 'dyeworks'
CAMPAIGN = 'paths_camp_dyers'
# Alchemy stage -> farm recipe it unlocks. Order is the order of the notes.
NOTES = (
    ('dyers_1', 'mordant', 'Протрава', 'Записка первая. Замок для цвета'),
    ('dyers_2', 'indigo', 'Индиго', 'Записка вторая. Синий на ветру'),
    ('dyers_3', 'madder', 'Марена', 'Записка третья. Красный под землёй'),
    ('dyers_4', 'saffron', 'Шафран', 'Записка четвёртая. Нити полудня'),
)
BRIDGE = NoteBridge(KEY, CAMPAIGN, NOTES, 'Повреждено состояние красильни.')
RECIPE_OF = BRIDGE.unlock_of
unlocked = BRIDGE.unlocked
learn = BRIDGE.learn


def public(farm):
    """Only the recipes the farm has already learned."""
    return dict(recipes=[dict(recipe=r['id'], name=r['name'], learned_at=r['learned_at']) for r in BRIDGE.learned(farm)])
