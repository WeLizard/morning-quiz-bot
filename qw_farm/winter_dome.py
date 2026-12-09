"""Bridge from «Алхимия» to the farm: the winter dome blueprint.

The Alchemy expedition «Записки оранжерейщика» (campaign ``paths_camp_glasshouse``) has four riddle notes. Each
note sealed by the server adds one sheet to the farm's dome blueprint (``alchemy_notes.NoteBridge``). With all
sheets the owner may build a dome over any plantation hectare (command ``build_dome`` in ``plantations.py``): a
domed hectare does not sleep through the Moscow winter. Until the blueprint is complete the farm says nothing about
the dome. See docs/tasks/FARM_PLANTATIONS.md §13.1.
"""
from .alchemy_notes import NoteBridge

KEY = 'glasshouse'
CAMPAIGN = 'paths_camp_glasshouse'
NOTES = (
    ('glasshouse_1', 'double_glazing', 'Двойная рама', 'Записка первая. Стекло в два слоя'),
    ('glasshouse_2', 'hotbed', 'Тёплая грядка', 'Записка вторая. Грядка, что греет'),
    ('glasshouse_3', 'heat_stone', 'Тёплый камень', 'Записка третья. Камень, что помнит солнце'),
    ('glasshouse_4', 'winter_dome', 'Зимний купол', 'Записка четвёртая. Лето под стеклом'),
)
BRIDGE = NoteBridge(KEY, CAMPAIGN, NOTES, 'Повреждено состояние чертежа купола.')
COST = 90_000
GOODS = {'wood': 120}


def ready(farm):
    """The whole blueprint is learned: the dome may be built."""
    return BRIDGE.complete(farm)


def public(farm):
    """The dome offer, only once the blueprint is complete; nothing about partial progress."""
    return dict(cost=COST, goods=dict(GOODS)) if ready(farm) else None
