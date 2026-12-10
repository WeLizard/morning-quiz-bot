"""Pure expedition rules. A stage counts by everything the player has opened."""
from dataclasses import dataclass
from hashlib import sha256
import json


@dataclass(frozen=True)
class ExpeditionStage:
    id: str
    campaign_id: str
    previous: tuple[str, ...]
    goals: frozenset[str]
    craft: frozenset[str]
    points: int
    seal: str
    riddle: tuple[str, ...] = ()


def catalog_revision(raw):
    return sha256(json.dumps(raw, sort_keys=True, separators=(',', ':'),
                             ensure_ascii=False).encode('utf-8')).hexdigest()


def expedition_stages(raw):
    result = {}
    elements = {item['id'] for item in raw['elements']}
    craft_results = {item['result'] for item in raw['recipes']}
    for campaign in raw.get('campaigns', []):
        previous = []
        for item in campaign['stages']:
            goals, craft = frozenset(item['goals']), frozenset(item.get('craft', []))
            riddle = tuple(item.get('riddle', []))
            points, seal = item['reward']['points'], item['reward']['seal']
            if (item['id'] in result or not goals or not goals <= elements
                    or not craft <= craft_results or type(points) is not int
                    or not 0 <= points <= 100000 or not isinstance(seal, str)
                    or not set(riddle) <= goals):
                raise ValueError('Invalid expedition catalog')
            result[item['id']] = ExpeditionStage(item['id'], campaign['id'],
                tuple(previous), goals, craft, points, seal, riddle)
            previous.append(item['id'])
    return result


def validate_stage(stage, *, claimed, discovered, crafted, recipes):
    """A stage counts by the player's whole collection: an opened element stays opened."""
    if not set(stage.previous) <= set(claimed):
        raise ValueError('Сначала заверши предыдущие этапы экспедиции')
    if not stage.goals <= set(discovered):
        raise ValueError('Открытия этапа ещё не сделаны')
    results = {recipes[key][2] for key in crafted if key in recipes}
    if not stage.craft <= results:
        raise ValueError('Опыт этапа ещё не сделан')


def riddle_step(answer, opened, recipes):
    """One recipe toward ``answer`` whose two ingredients the player already has.

    It lies on a shortest path from the collection, so each key brings the answer
    one experiment closer without naming it. ``None`` when the collection cannot
    reach the answer at all. ``recipes`` maps key -> (a, b, result)."""
    depth, how = {item: 0 for item in opened}, {}
    changed = True
    while changed:
        changed = False
        for key in sorted(recipes):
            a, b, result = recipes[key]
            if a in depth and b in depth:
                step = max(depth[a], depth[b]) + 1
                if result not in depth or step < depth[result]:
                    depth[result], how[result] = step, key
                    changed = True
    if answer in opened or answer not in how:
        return None
    current = answer
    while True:
        key = how[current]
        a, b, _ = recipes[key]
        missing = sorted((x for x in (a, b) if x not in opened), key=lambda x: -depth[x])
        if not missing:
            return key
        current = missing[0]
