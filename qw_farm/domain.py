"""Pure farm rules. All time and identity come from the trusted application layer.

State is one small aggregate per farm. Mutate a transaction-local copy only.
An error MUST roll back the whole command in the persistence layer.
"""
from __future__ import annotations
from copy import deepcopy
from hashlib import sha256
import math
import re
from .catalog import (tick, CROPS, ITEMS, BUILDINGS, RECIPES, ANIMALS, QUESTS, WORKSHOP_GOALS, LEVELS, NPCS, VERSION, level, full_level, is_land_size, land_step,
                      MAX_BUILDING_LEVEL, RECIPE_SPEED, EXOTIC_BY_FRUIT, BARN_SELL_BONUS, upgrade_kind, upgrade_cost, effective_level,
                      queue_slots, animal_batch, animal_xp, ANIMAL_XP_LEGACY, land_bound, plot_limit, object_limit, WEARABLE_ITEM_IDS, crop_open)
from . import progression, economy, projects


class FarmError(Exception):
    def __init__(self, code: str, message: str, status: int = 409):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


def need(condition, code, message, status=409):
    if not condition:
        raise FarmError(code, message, status)


def number(value, low=1, high=100):
    need(type(value) is int and low <= value <= high, 'invalid_number', 'Недопустимое количество.', 422)
    return value


def named(values, key):
    need(isinstance(key, str) and key in values, 'unknown_item', 'Этот предмет не найден.', 422)
    return values[key]


def find(values, key):
    item = next((x for x in values if x['id'] == key), None)
    need(item is not None, 'not_found', 'Объект уже изменился. Обнови ферму.', 404)
    return item


def duration(seconds, speed, farm=None):
    """Timer length in seconds. ``farm`` is passed where the PLAYER starts a timer: open upkeep debt makes it 1.2x (stage 14)."""
    if farm is not None:
        seconds = economy.stretch(seconds, farm)
    return max(1, math.ceil(seconds / speed))


def inventory_after(farm, values, direction=1):
    """Validate and return the resulting quantities for the supplied item IDs."""
    updated = {}
    for key, qty in values.items():
        named(ITEMS, key)
        number(qty, 1, 1000000)
        amount = farm['inventory'].get(key, 0) + direction * qty
        need(amount >= 0,
             'missing_goods', f'Не хватает: {ITEMS[key]["name"]}.')
        updated[key] = amount
    return updated


def inventory(farm, values, direction=1):
    farm['inventory'].update(inventory_after(farm, values, direction))


def pay(farm, amount):
    need(farm['coins'] >= amount, 'insufficient_coins', 'Недостаточно монет. Можно продать урожай или выполнить заказ.')
    farm['coins'] -= amount
    credit = farm['starter_credit']
    farm['starter_credit'] = max(0, credit - amount)
    return credit - farm['starter_credit']  # the part paid from the starter gift (a refund must restore it)


def unbound(keys):
    """Goods of the travelling merchant (seed packs, dyes, grafts, vouchers) belong to the farm: they never leave it."""
    need(not any(ITEMS.get(k,{}).get('bound') for k in keys),'bound_item','Эта вещь привязана к ферме: её нельзя передать или продать.',422)


JOURNAL_LIMIT = 80


def event(farm, now, text, kind='info'):
    farm['events'].insert(0, dict(at=now,text=text,kind=kind))
    del farm['events'][JOURNAL_LIMIT:]


def object_cells(obj):
    return {(x,y) for x in range(obj['x'],obj['x']+obj['w']) for y in range(obj['y'],obj['y']+obj['h'])}


def place(farm, x, y, w=1, h=1, ignore=None):
    need(type(x) is int and type(y) is int,'invalid_number','Недопустимое место.',422)
    need(x>=0 and y>=0,'outside_land','Это место за краем участка.')   # a tap off the land's edge, not a bad number
    number(x,0,land_bound()-1); number(y,0,land_bound()-1)
    cells={(a,b) for a in range(x,x+w) for b in range(y,y+h)}
    need(all(a < farm['size'] and b < farm['size'] for a,b in cells), 'outside_land', 'Сначала расширь этот участок земли.')
    used=set()
    for obj in farm['objects']:
        if obj['id'] != ignore:
            used |= object_cells(obj)
    need(not used & cells, 'occupied', 'На этом месте уже что-то стоит.')


def rotatable(typ):
    """Walled buildings drawn in tile space can face either way; decor, plots, roads and the duck pond are screen sprites."""
    return typ in {'house','barn'} or (typ in BUILDINGS and not BUILDINGS[typ].get('decor') and typ!='duckpond')


def barn_sell_bonus(farm):
    """Percent added to the sale price by the best barn; farms without a barn (or older saves) get 0."""
    return max([BARN_SELL_BONUS[effective_level(o.get('level'))] for o in farm['objects'] if o['type']=='barn'] or [0])


def can_visit(me, other):
    if me['id'] == other['id']:
        return True
    if other['id'] in me['blocked'] or me['id'] in other['blocked']:
        return False
    return other['settings']['visibility'] == 'public' or (
        other['settings']['visibility'] == 'friends' and
        me['neighbors'].get(other['id'],{}).get('status') == 'accepted' and
        other['neighbors'].get(me['id'],{}).get('status') == 'accepted')


def social_allowed(me, other, permission=None):
    need(me['id'] != other['id'], 'own_farm', 'Это действие предназначено для соседа.', 422)
    need(can_visit(me,other), 'private_farm', 'Ферма недоступна.', 404)
    need(me['neighbors'].get(other['id'],{}).get('status') == 'accepted' and
         other['neighbors'].get(me['id'],{}).get('status') == 'accepted', 'not_neighbor', 'Сначала нужно стать соседями.', 403)
    need(permission is None or other['settings'][permission], 'permission_denied', 'Хозяин отключил это действие.', 403)


def daily(farm, key, now, limit):
    day=int(now//86400)
    if farm['daily']['day'] != day:
        farm['daily']={'day':day,'counts':{}}
    counts=farm['daily']['counts']
    need(counts.get(key,0) < limit, 'daily_limit', 'На сегодня хватит — продолжим завтра.', 429)
    counts[key]=counts.get(key,0)+1


def expeditions_done(farm):
    """Expeditions the farm has come back from (expeditions.on_collect counts them per route)."""
    return sum(((farm.get('expeditions') or {}).get('trips') or {}).values())


def need_crop_open(farm, crop, lv, locked_text):
    """The sowing gate of a bed crop: the level, then (woad, madder) the expeditions the farm has come back from."""
    need(lv >= crop['level'], 'locked', locked_text)
    done = expeditions_done(farm)
    need(crop_open(crop, lv, done), 'locked',
         f'{crop["name"]} растёт на своей грядке после {crop.get("expeditions", 0)} экспедиций: пока {done}.')
    if crop.get('calling'):
        from . import callings
        need(callings.opens(farm, crop), 'locked', f'{crop["name"]} — свой сорт призвания «{callings.CALLINGS_BY_ID[crop["calling"]]["name"]}» '
             f'с {callings.CRAFT_RANK}-го ранга.')


def reachable(farm):
    from .textile import recipe_level
    lv=level(farm['xp'])
    from . import catalog, orchard, plantations
    done=expeditions_done(farm)
    from .callings import opens
    result={k for k,v in CROPS.items() if crop_open(v,lv,done) and not v.get('orchard') and opens(farm,v)}|orchard.fruits_in_reach(farm)   # fruit: only from a bearing tree or an old bed planting
    if catalog.PLANTATIONS_WIRED:
        result.update(plantations.products_in_reach(farm))
    from .catalog import ROUTES, route_level
    types={b['type'] for b in farm['objects']}
    for _ in range(20):
        old=len(result)
        for route in ROUTES.values():
            if route_level(route)<=lv and not route.get('joint') and set(route['inputs'])<=result:   # a joint caravan needs a neighbour
                result.update(route['outputs'])
        for a in ANIMALS.values():
            if any(o.get('animal')==a['id'] for o in farm['objects']) and a['level']<=lv and set(a['inputs'])<=result:
                result.update(a['outputs'])
        for r in RECIPES.values():
            if r['building'] in types and recipe_level(farm,r)<=lv and set(r['inputs'])<=result:
                result.update(r['outputs'])
        if len(result)==old: break
    return sorted(result)


def orderable(farm):
    """Goods residents and the caravan may ask for: what the farm can make, minus bound goods (mordant, dyes, merchant
    wares). Bound goods never leave the farm (``unbound``), so an order for them would pay coins for them and a crate
    of them could never be loaded."""
    return [item for item in reachable(farm) if not ITEMS[item].get('bound')]


def order_recent(farm, commit=True):
    """Keep the last four item sets per resident, including active legacy orders."""
    if 'order_recent' not in farm:
        recent={}
        for order in sorted(farm.get('orders', []), key=lambda o: int(o['id'].rsplit('_', 1)[-1])):
            entries=recent.setdefault(order['npc'], [])
            entries.append(list(order['needs']))
            del entries[:-4]
        if commit:
            farm['order_recent']=recent
        return recent
    return farm['order_recent']


def make_order(farm, slot, now):
    seq=farm['order_seq']
    rng=int(sha256(f'{farm["id"]}:{seq}:{slot}'.encode()).hexdigest()[:16],16)
    products=orderable(farm)
    recent=order_recent(farm, commit=False)
    active=[o for o in farm['orders'] if o['slot']!=slot]
    occupied={item for order in active for item in order['needs']}
    available=[item for item in products if item not in occupied]
    counts={name:sum(o['npc']==name for o in active) for name,_ in NPCS}
    from .catalog import NPC_SIGNATURE, SIGNATURE_PCT, NPC_SIGNATURE_PCT, SIGNATURE_MAX_VALUE
    sigs={name:[i for i in NPC_SIGNATURE.get(name,()) if i in available] for name,_ in NPCS}   # signature goods ignore the cooldown
    candidates={}
    for name,_ in NPCS:
        cooling={item for items in recent.get(name, []) for item in items}
        goods=[item for item in available if item not in cooling]
        if counts[name]<2 and (goods or sigs[name]):
            candidates[name]=goods or sigs[name]
    relaxed=not candidates
    if relaxed:
        # Ignore cooldowns while keeping goods unique across active slots.
        pool=available
        candidates={name:pool for name,_ in NPCS if counts[name]<2 and pool}
    need(any(candidates.values()),'no_order_goods','Пока нет доступных товаров для нового заказа.')
    start=rng % len(NPCS)
    npc,subtitle=next((name,title) for name,title in (NPCS[(start+i)%len(NPCS)] for i in range(len(NPCS))) if candidates.get(name))
    eligible=candidates[npc]
    a=eligible[rng % len(eligible)]
    needs={a:1+(rng//17)%3}
    if seq>2 and len(eligible)>1:
        b=eligible[(rng//31) % len(eligible)]
        if a!=b: needs[b]=1+(rng//73)%2
    if seq==0: needs={'wheat':6}
    if seq==1: needs={'carrot':3}
    if seq==2: needs={'flour':1,'egg':2}
    price=sum(ITEMS[k]['price']*q for k,q in needs.items())
    if seq>2 and not relaxed:   # a resident with a signature theme (Медведь Пух: energy drinks) mostly asks for it, when it is reachable
        sig=sigs[npc]
        if sig and (rng//41)%100<NPC_SIGNATURE_PCT.get(npc,SIGNATURE_PCT):
            pick=sig[(rng//43)%len(sig)];qty=1+(rng//47)%3
            needs={pick:1 if ITEMS[pick]['price']*qty>SIGNATURE_MAX_VALUE else qty}
            price=sum(ITEMS[k]['price']*q for k,q in needs.items())
    special=None
    if seq>2 and not relaxed and not any(o.get('special') for o in active):
        from . import market
        special=market.special_needs(farm,rng,npc,eligible)
    if special:
        needs=special;price=sum(ITEMS[k]['price']*q for k,q in needs.items());subtitle='Особая просьба: любимая вещь' if set(needs)<=WEARABLE_ITEM_IDS else 'Особая просьба: любимое лакомство'
    coins=math.ceil(price*1.45)+6
    if special:coins=math.ceil(coins*1.2)
    farm['order_recent']=recent
    farm['order_seq']+=1
    history=recent.setdefault(npc, [])
    history.append(list(needs))
    del history[:-4]
    return dict(id=f'order_{seq}',slot=slot,npc=npc,title=subtitle,needs=needs,
                coins=coins,xp=max(5,price//5),skip_at=now+15,**({'special':True} if special else {}))


def new_farm(farm_id, name, now):
    now=tick(now)
    from . import meadow
    farm=dict(id=farm_id,name=f'Ферма {name}'[:28],catalog=VERSION,created_at=now,revision=0,
        coins=250,starter_credit=250,xp=0,size=8,inventory={'wheat':6,'feed':2},
        settings={'visibility':'friends','allow_help':True,'allow_gifts':True,'allow_pranks':False,'allow_trade':True},
        objects=[],neighbors={},blocked=[],events=[],pranks=[],listings=[],orders=[],order_seq=0,order_recent={},
        stats={'harvests':0,'crafts':0,'orders':0,'helps':0,'builds':0,'gifts':0},
        home_projects=projects.initial_state(),
        claimed_quests=[],daily={'day':int(now//86400),'counts':{}},
        meadow={'v':1,'epoch':int((now + 10800) // meadow.EPOCH),'patches':{}})
    for i,(typ,x,y) in enumerate([('house',0,0),('barn',0,3),('mill',3,0),('coop',6,0)]):
        building=dict(id=f'building_{i}',type=typ,x=x,y=y,w=2,h=2,revision=0,level=1,jobs=[],
                      animal='chicken' if typ=='coop' else None,animal_job=None)
        if typ=='coop':
            building['animal_repeat']=False
        farm['objects'].append(building)
    for i,(x,y) in enumerate([(3,4),(4,4),(5,4),(3,5),(4,5),(5,5)]):
        plot=dict(id=f'plot_{i}',type='plot',x=x,y=y,w=1,h=1,revision=0,crop=None)
        if i<2:
            plot['crop']=dict(id='wheat',planted_at=now-30,ready_at=now,yield_qty=3,xp=2,helped=False,version=VERSION,cost=0,gift=0)
        if i==2:
            plot['crop']=dict(id='carrot',planted_at=now-100,ready_at=now+20,yield_qty=3,xp=3,helped=False,version=VERSION,cost=0,gift=0)
        farm['objects'].append(plot)
    from . import market
    market.upgrade_market(farm);market.make_contracts(farm,market.moscow_day(now))  # r8: nothing left to settle on day one
    farm['orders']=[make_order(farm,i,now) for i in range(3)]
    event(farm,now,'Филиныч оставил семена, корм и 250 монет на обустройство. Добро пожаловать!','welcome')
    return farm


# Per-command schemas reject client-supplied rewards, prices or ready_at.
SCHEMAS={
 'plant':{'object','crop','revision'},'dig_up':{'object','revision'},'harvest':{'object','revision'},'collect_all':set(),
 'queue':{'object','recipe'},'set_recipe_repeat':{'object','recipe','enabled'},
 'set_animal_repeat':{'object','enabled'},'collect':{'object','job'},'cancel_job':{'object','job'},
 'feed':{'object'},'collect_animal':{'object'},'buy_animal':{'object','animal'},
 'mow':{'cell'},
 'build':{'type','x','y'},'move':{'object','x','y','revision'},'relayout':{'moves'},'rotate':{'object','revision'},'demolish':{'object','revision'},'upgrade':{'object','revision'},
 'rescue':set(),'expand':set(),'sell':{'item','qty'},'order':{'order'},'skip_order':{'order'},'quest':{'quest'},
 'village_quest':{'npc','action'},
 'settings':{'name','visibility','allow_help','allow_gifts','allow_trade'},
 'request_neighbor':set(),'accept_neighbor':set(),'claim_neighbor_reward':set(),'remove_neighbor':set(),'block':set(),'unblock':set(),
 'help':{'object','revision'},'prank':set(),'clear_prank':set(),'steal':{'object','revision'},'pinch':set(),'gift':{'item','qty'},
 'list':{'item','qty','unit_price'},'buy':{'listing'},'cancel_listing':{'listing'},
 'pay_upkeep':set(),'fund_contribute':{'coins','items'},
}
SCHEMAS.update(caravan_invite=set(),caravan_join=set(),caravan_cancel=set(),pack_move={'trip','bundle','col'})
OPTIONAL_KEYS={'caravan_invite':{'route','play'},'field_start':{'width'},'build':{'gift'},'settings':{'allow_pranks','allow_requests','notify_requests'},'prank':{'kind'}}
SOCIAL={'request_neighbor','accept_neighbor','claim_neighbor_reward','remove_neighbor','block','unblock','help','prank','steal','pinch','gift','buy',
        'caravan_invite','caravan_join','caravan_cancel','pack_move'}  # the last four: joint caravan work of neighbours (expeditions.py)


def apply(me, other, kind, data, now, command_id, speed=1, form='n', upkeep_config=None):
    """Apply one strictly validated command to locked copies of farm aggregates."""
    now=tick(now)
    from . import expansion
    expansion.upgrade_state(me,now)
    if other is not me: expansion.upgrade_state(other,now)
    schema=expansion.command_schema(kind)
    if schema is not None:
        need(isinstance(data,dict) and schema<=set(data)<=schema|OPTIONAL_KEYS.get(kind,set()), 'invalid_command', 'Некорректные параметры действия.',422)
        need(me['id']==other['id'], 'not_owner', 'Это не твоя ферма.',403)
        text=expansion.apply_extension(me,kind,data,now,command_id,speed,form,upkeep_config)
        progression.touch(me,now)  # r9: a successful command of the actor is activity (M2 pool, Moscow-day roll)
        if kind not in {'claim_horseman_gift', 'claim_farm_reward'}:
            economy.bill(me,now,upkeep_config)   # Free gifts do not trigger a bill.
        return text
    need(kind in SCHEMAS, 'unknown_command', 'Неизвестное действие.', 422)
    need(isinstance(data,dict) and SCHEMAS[kind]<=set(data)<=SCHEMAS[kind]|OPTIONAL_KEYS.get(kind,set()), 'invalid_command', 'Некорректные параметры действия.',422)
    need(kind in SOCIAL or me['id']==other['id'], 'not_owner', 'Это не твоя ферма.',403)
    if kind in {'help','gift','buy'}:
        social_allowed(me, other, {'help':'allow_help','gift':'allow_gifts','buy':'allow_trade'}[kind])
    elif kind in {'prank','steal','pinch'}:
        social_allowed(me, other)   # owner 2026-12-12: mischief needs no consent; the guard dog is the only protection
    obj=None
    if 'object' in data:
        obj=find((other if kind in {'help','steal'} else me)['objects'],data['object'])
        if 'revision' in data:
            need(type(data['revision']) is int and obj['revision']==data['revision'], 'stale_object','Объект изменился. Попробуй ещё раз.')
    lv=level(me['xp']); text='Готово.'
    if kind in {'caravan_invite','caravan_join','caravan_cancel','pack_move'}:
        from . import expeditions
        text=expeditions.apply_social(me,other,kind,data,now,command_id,speed)
    elif kind=='plant' and isinstance(data['crop'],str) and data['crop'] in EXOTIC_BY_FRUIT:
        spec=EXOTIC_BY_FRUIT[data['crop']]   # a foreign crop: one planting from a merchant's seed pack, no coins
        need(obj['type']=='plot' and obj['crop'] is None,'busy_plot','Эта грядка занята.')
        need(lv>=spec['level'],'locked','Эта культура откроется на следующем уровне.')
        inventory(me,{spec['seed']:1},-1)
        expansion.plant(me,obj,dict(spec,cost=0),now,speed,seed=spec['seed'],manual=True)
        text=f'{spec["name"]}: посажено.'
    elif kind=='plant':
        crop=named(CROPS,data['crop'])
        need(obj['type']=='plot' and obj['crop'] is None,'busy_plot','Эта грядка занята.')
        need_crop_open(me,crop,lv,'Эта культура откроется на следующем уровне.')
        need(not crop.get('orchard'),'orchard_crop','Плодовые деревья теперь растут в саду: посади саженец во вкладке «Сад».')
        expansion.plant(me,obj,crop,now,speed,manual=True)
        text=f'{crop["name"]}: посажено.'
    elif kind=='dig_up':
        from . import undo
        text=undo.dig_up(me,obj,now)
    elif kind in {'harvest','collect_all'}:
        from . import orchard
        plots=[obj] if kind=='harvest' else [p for p in me['objects'] if (p['type']=='plot' and p['crop'] and p['crop']['ready_at']<=now) or orchard.ripe(p,now)]
        need(bool(plots),'nothing_ready','Пока ничего не созрело.')
        for p in plots:
            if p['type']=='tree':orchard.harvest(me,p,now,True,speed);continue
            c=p.get('crop'); need(c is not None and c['ready_at']<=now,'not_ready','Урожай ещё растёт.')
            expansion.harvest(me,p,now,True,speed)
        trees=sum(p['type']=='tree' for p in plots)
        text=f'Урожай собран: {len(plots)-trees} гряд.' if not trees else f'Урожай собран: {len(plots)-trees} гряд., деревьев: {trees}.' if len(plots)>trees else f'Урожай собран: деревьев {trees}.'
    elif kind=='queue':
        r=named(RECIPES,data['recipe'])
        need(obj['type']==r['building'] and expansion.textile.recipe_level(me,r)<=lv,'wrong_building','Этот рецепт здесь пока недоступен.')
        need(len(obj['jobs']) < queue_slots(obj.get('level')),'queue_full','Очередь заполнена. Забери готовые товары.')
        job=expansion.make_job(obj,r,now,speed,command_id,me);job['manual']=True
        inventory(me,job['inputs'],-1)
        obj['jobs'].append(job)
        obj['revision']+=1;text='Производство поставлено в очередь.'
    elif kind=='set_recipe_repeat':
        from . import expansion as ex
        need(obj['type'] in ex.WORKSHOP_TYPES,'wrong_object','Автоповтор доступен только в мастерской.')
        recipe=named(RECIPES,data['recipe'])
        need(recipe['building']==obj['type'],'wrong_recipe','Этот рецепт здесь не готовят.',422)
        need(type(data['enabled']) is bool,'invalid_command','Неверный режим автоповтора.',422)
        memory=ex.recipe_memory(obj)
        if data['enabled']:
            need(recipe['id'] in memory or any(j.get('recipe')==recipe['id'] for j in obj.get('jobs',[])),
                 'no_job','Сначала поставь эту партию в очередь.')
            if recipe['id'] not in memory:
                need(len(memory)<ex.memory_cap(obj),'repeat_limit','Автоповтор настроен для максимума рецептов. Сначала отключи другой рецепт.')
                ex._own_memory(obj).append(recipe['id'])
                ex._sync_memory(obj)
                obj['revision']+=1
            text=f'Автоповтор включён: {recipe["name"]}.'
        else:
            if recipe['id'] in memory:
                ex.forget_recipe_id(obj,recipe['id'])
                obj['revision']+=1
            text=f'Автоповтор выключен: {recipe["name"]}. Текущие партии завершатся.'
    elif kind=='set_animal_repeat':
        need(bool(obj.get('animal')),'wrong_object','В этом домике нет животных.')
        need(type(data['enabled']) is bool,'invalid_command','Неверный режим автокормления.',422)
        old=obj.get('animal_repeat',True)  # legacy saves keep automatic feeding enabled
        if old!=data['enabled']:
            obj['animal_repeat']=data['enabled']
            obj['revision']+=1
        text='Автокормление включено.' if data['enabled'] else 'Автокормление выключено. Готовая порция будет собрана.'
    elif kind=='cancel_job':
        from . import undo
        job=find(obj.get('jobs',[]),data['job'])
        text=undo.cancel_job(me,obj,job,now)
    elif kind=='collect':
        job=find(obj.get('jobs',[]),data['job'])
        need(job['ready_at']<=now,'not_ready','Продукция ещё не готова.')
        inventory(me,job['outputs']);expansion.market.count_outputs(me,expansion.market.uncredited_outputs(job));expansion.craft_bonus(me,obj,job);progression.grant_xp(me,job['xp'],'craft',now,True,RECIPES[job['recipe']]['seconds'] if job.get('recipe') in RECIPES else None,tag=obj['type']);me['stats']['crafts']+=1;text='Готовая продукция на складе.'
        obj['jobs'].remove(job);obj['revision']+=1
    elif kind=='buy_animal':
        a=named(ANIMALS,data['animal'])
        need(obj['type']==a['building'] and not obj.get('animal'),'animal_exists','Этот домик уже занят или не подходит.')
        need(lv>=a['level'],'locked','Нужен более высокий уровень.')
        pay(me,a['cost']);obj['animal']=a['id'];obj['animal_repeat']=False;obj['revision']+=1;text='Животные поселились на ферме.'
    elif kind=='feed':
        a=named(ANIMALS,obj.get('animal'))
        need(not obj.get('animal_job'),'animal_busy','Сначала забери готовую продукцию.')
        need(expansion.can_feed(me,obj),'missing_goods','Не хватает корма или луговой травы.')
        expansion.start_feed(me,obj,now,speed,player=True)
        text='Животные накормлены. Можно заниматься другими делами.'
    elif kind=='mow':
        from . import meadow
        preview=deepcopy(me)
        meadow.update(preview,now)
        cell=data['cell']
        need(isinstance(cell,str) and re.fullmatch(r'\d+,\d+',cell),'invalid_command','Неверная клетка.',422)
        qty=meadow.mow(preview,cell,now)
        need(qty>0,'meadow_not_ready','Трава ещё растёт или укрыта снегом.')
        text=f'Скошено: луговая трава ×{qty}.'
        me['meadow']=preview['meadow'];me['inventory']=preview['inventory']
    elif kind=='collect_animal':
        j=obj.get('animal_job');need(j and j['ready_at']<=now,'not_ready','Животные ещё не приготовили продукцию.')
        expansion.take_animal(me,obj,now,owner=True);text='Продукция животных собрана.'
    elif kind=='build':
        from . import farm_rewards
        typ=data['type']
        if typ=='plot':
            c=dict(cost=35,level=1,w=1,h=1)
            need(sum(o['type']=='plot' for o in me['objects'])<plot_limit(me['size']),'plot_limit',f'На таком участке доступно до {plot_limit(me["size"])} грядок. Расширь землю.')
        else: c=named(BUILDINGS,typ)
        if typ=='compost_heap':
            need(not any(o['type']=='compost_heap' for o in me['objects']),
                 'compost_heap_limit','На ферме может быть только одна компостная куча.')
        # a tapestry is hung from the store: the piece in the store stands for the gift credit (catalog.TAPESTRIES)
        gift_credit = me['inventory'].get(typ,0)>0 if c.get('tapestry') else typ in farm_rewards.decor_credits(me)
        gift_only = data.get('gift',False)
        need(type(gift_only) is bool,'invalid_command','Некорректный режим размещения.',422)
        need(not gift_only or gift_credit,'farm_reward_decor_unavailable','Этот подарок уже размещён.')
        need(gift_credit or lv>=c['level'],'locked',f'Нужен уровень {c["level"]}.')
        if c.get('calling'):    # «Призвания», stage 2: a building of one's own from rank 6 of the main or the second calling
            from . import callings
            spec=callings.CALLINGS_BY_ID[c['calling']]
            need(callings.has_rank(me,c['calling'],c['calling_rank']),'calling_locked',
                 f'«{c["name"]}» строит {spec["name"]} с {c["calling_rank"]}-го ранга.')
            need(not any(o['type']==typ for o in me['objects']),'calling_building_placed',f'«{c["name"]}» уже стоит на ферме.')
        need(not c.get('secret') or c['secret'] in me['secrets'],'secret_locked','Этот декор нужно сначала найти в кабинете находок.')
        need(gift_credit or not c.get('reward') or economy.reward_allowed(me,typ),
             'reward_locked','Этот декор выдаётся наградой фонда деревни.')
        if c.get('curio'):
            from . import merchant
            need(merchant.owns_curio(me,typ),'curio_locked','Эту диковинку продаёт Сорока-коробейница.')
            need(not any(o['type']==typ for o in me['objects']),'curio_placed','Эта диковинка уже стоит на ферме.')
        if c.get('keepsake'):
            from . import star_map
            need(star_map.owns_keepsake(me,typ),'keepsake_locked','Эту вещь дарят жители дальних земель в «Карте звездочёта».')
            need(not any(o['type']==typ for o in me['objects']),'keepsake_placed','Эта вещь уже стоит на ферме.')
        if c.get('statue'):
            from . import login_week
            need(login_week.statue_tier(me),'statue_locked','Статуя Филиныча откроется на 30-й день недели Филиныча.')
            need(not any(o['type']==typ for o in me['objects']),'statue_placed','Статуя Филиныча уже стоит на ферме.')
        if c.get('land_fest'):
            from . import land_fests
            need(land_fests.owns(me,typ),'land_fest_locked','Эту вещь дарят жители дальних земель за праздник своей земли.')
            need(not any(o['type']==typ for o in me['objects']),'land_fest_placed','Эта вещь уже стоит на ферме.')
        if c.get('festival'):
            from . import festivals
            mine=festivals.owned_total(me,typ)
            need(mine,'festival_locked',f'«{c["name"]}» достаётся на празднике: {c["source"]}.')
            need(sum(o['type']==typ for o in me['objects'])<mine,'festival_placed',f'«{c["name"]}» уже стоит на ферме.')
        if c.get('shop'):
            from . import feather_shop
            need(feather_shop.owns(me,typ),'shop_locked',f'«{c["name"]}» продаётся в «Лавке Филиныча» за золотые перья.')
            need(not any(o['type']==typ for o in me['objects']),'shop_placed',f'«{c["name"]}» уже стоит на ферме.')
        need(len(me['objects'])<object_limit(me['size']),'object_limit','Достигнут лимит объектов для этого участка.')
        place(me,data['x'],data['y'],c['w'],c['h'])
        free_caravan = not gift_credit and c.get('decor') and not c.get('secret') and expansion.market.free_decor(me,typ)
        if gift_credit:
            if c.get('tapestry'):inventory(me,{typ:1},-1)
            else:farm_rewards.take_decor(me,typ)
            paid_gift=0
        elif free_caravan:
            expansion.market.take_decor(me,typ)
            paid_gift=0
        else:
            paid_gift=pay(me,c['cost'])
            economy.note_decor_spend(me,typ,c['cost'])
        from . import callings
        bought=0 if gift_credit or free_caravan else c['cost']
        rebate,rebate_text=callings.refund(me,bought)
        built=dict(id=command_id,type=typ,x=data['x'],y=data['y'],w=c['w'],h=c['h'],
           revision=0,level=1,jobs=[],animal=None,animal_job=None,**({'crop':None} if typ=='plot' else {}))
        # E27 D1: what was paid (0 for a caravan gift), when and from which part of the starter gift, so that a demolition gives back exactly that
        built.update(paid=bought-rebate,built_at=now,gift=paid_gift)
        pts=callings.invest(me,bought-rebate,now)
        if pts:built['calling_pts']=pts
        me['objects'].append(built)
        me['stats']['builds']+=1;built_xp=progression.grant_xp(me,5,'build',now,True)
        built['build_xp']=built_xp
        text='Постройка готова.'+rebate_text
    elif kind=='move':
        place(me,data['x'],data['y'],obj['w'],obj['h'],obj['id'])
        obj['x']=data['x'];obj['y']=data['y'];obj['revision']+=1;text='Новое место сохранено.'
    elif kind=='relayout':
        from . import relayout
        text=relayout.apply(me,data)
    elif kind=='rotate':
        need(rotatable(obj['type']),'cannot_rotate','Эту постройку поворачивать не нужно.')
        try:place(me,obj['x'],obj['y'],obj['h'],obj['w'],obj['id'])
        except FarmError as error:
            if error.code not in {'occupied','outside_land'}:raise
            raise FarmError(error.code,'Для поворота не хватает места.',error.status) from None
        obj['w'],obj['h']=obj['h'],obj['w']
        obj['orientation']=1-obj.get('orientation',0);obj['revision']+=1;text='Постройка повёрнута.'
    elif kind=='demolish' and obj['type']=='tree':
        from . import orchard
        text=orchard.uproot(me,obj,now,speed)
    elif kind=='demolish':
        need(obj['type'] not in {'house','barn'},'cannot_demolish','Дом и склад нельзя снести.')
        if obj['type']=='cellar' and (me.get('wine_aging') or {}).get('batch'):
            need(any(b['type']=='cellar' and b['id']!=obj['id'] for b in me['objects']),
                 'wine_shelf_busy','Сначала забери партию с полки «Семейный запас».')
        need(not (obj.get('crop') or obj.get('jobs') or obj.get('animal_job') or obj.get('animal')),
             'object_busy','Сначала освободи объект от урожая, производства или животных.')
        from . import undo
        text=undo.demolish(me,obj,now)
    elif kind=='upgrade':
        effect=upgrade_kind(obj['type'])
        need(effect is not None,'cannot_upgrade','Эту постройку улучшать не нужно.')
        cur=obj.get('level',1)
        need(type(cur) is int and cur<MAX_BUILDING_LEVEL,'max_level','Уже максимальный уровень постройки.')
        target=cur+1;cost=upgrade_cost(obj['type'],target)
        need(cost is not None,'max_level','Уже максимальный уровень постройки.')
        need(lv>=cost['level'],'locked',f'Улучшение до {target} уровня открывается с {cost["level"]} уровня фермы.')
        need(me['coins']>=cost['coins'],'insufficient_coins','Недостаточно монет для улучшения.')
        inventory(me,cost['items'],-1)  # validates every good before anything is spent
        paid_gift=pay(me,cost['coins']);obj['level']=target;obj['revision']+=1
        if paid_gift:obj['gift']=obj.get('gift',0)+paid_gift   # E27 D1: the starter gift part comes back with a refund
        from . import callings
        rebate,rebate_text=callings.refund(me,cost['coins'])
        if rebate:obj['rebate']=obj.get('rebate',0)+rebate
        pts=callings.invest(me,cost['coins']-rebate,now)
        if pts:obj['calling_pts']=obj.get('calling_pts',0)+pts
        text={'workshop':f'Мастерская улучшена до {target} уровня: очередь длиннее, работа быстрее.',
              'animals':f'Домик улучшен до {target} уровня: животные помещаются в большем количестве.',
              'barn':f'Склад улучшен до {target} уровня: торговля идёт выгоднее.',
              'compost':'Компостная куча улучшена: на каждую новую партию нужно на 1 навоз меньше.'}[effect]+rebate_text
    elif kind=='expand':
        step=land_step(me['size'])
        need(step,'max_land','Весь участок уже открыт.')
        need(level(me['xp'])>=step['level'],'level_required',f"Расширение до {step['size']} × {step['size']} открывается с {step['level']} уровня.")
        previous_size=me['size']
        pay(me,step['cost']);me['size']=step['size'];progression.grant_xp(me,20,'expand',now,True)
        from . import callings
        callings.invest(me,step['cost'],now)
        from . import meadow
        meadow.seed_new_land(me,previous_size,now)
        text='Новый участок открыт.'
    elif kind=='rescue':
        has_resources=any(me['inventory'].values()) or projects.has_reserved(me) or bool(me['listings']) or any(
            o.get('crop') or o.get('jobs') or o.get('animal_job') for o in me['objects'])
        need(me['coins']<2 and not has_resources,'no_rescue_needed','Сначала используй или продай оставшиеся ресурсы.')
        me['coins']+=2;me['starter_credit']+=2;text='Филиныч выдал монеты на один посев пшеницы. Начнём снова!'
    elif kind=='pay_upkeep':
        text=f'Долг по содержанию погашен: −{economy.pay_debt(me)} монет.'
    elif kind=='fund_contribute':
        coins,items=data['coins'],data['items']
        need(isinstance(items,dict) and all(type(q) is int for q in items.values()),'invalid_command','Некорректный вклад.',422)
        value,text,_=economy.contribute(me,coins,items,now)
    elif kind=='sell':
        item=named(ITEMS,data['item']);qty=number(data['qty'],1,999);unbound([item['id']])
        inventory(me,{item['id']:qty},-1);bonus=barn_sell_bonus(me);gain=item['price']*qty*(100+bonus)//100;me['coins']+=gain
        text=f'Продано: +{gain} монет.'+(f' (склад: +{bonus}%)' if bonus else '')
    elif kind in {'order','skip_order'}:
        order=find(me['orders'],data['order'])
        if kind=='order':
            inventory(me,order['needs'],-1);coins,xp=expansion.market.order_reward(me,order)
            from . import callings, coffee
            coins+=callings.order_coins(me,coins)+coffee.more_coins(me,coins,now)   # the trader; the honey r-rraf
            me['coins']+=coins;progression.grant_xp(me,xp,'order',now,True);me['stats']['orders']+=1;expansion.market.after_order(me,order,now)
            text=f'{order["npc"]} благодарит! +{coins} монет.'
        else:
            need(order['skip_at']<=now,'skip_wait','Подожди немного перед заменой заказа.');text='На доске новый заказ.'
        slot=order['slot'];me['orders'][slot]=make_order(me,slot,now)
    elif kind=='village_quest':
        from . import village_quests
        text=village_quests.act(me,data['npc'],data['action'],now)
    elif kind=='quest':
        quest = find(QUESTS + WORKSHOP_GOALS, data['quest'])
        need(quest['id'] not in me['claimed_quests'], 'already_claimed', 'Награда уже получена.')
        if 'building' in quest:
            need(lv >= quest['level'], 'locked', f'Цель откроется с {quest["level"]} уровня.')
            building = quest['building']
            need(any(obj['type'] == building for obj in me['objects']),
                 'building_required', f'Нужна постройка на твоей ферме: {BUILDINGS[building]["name"]}.')
            inventory(me, quest['needs'], -1)
        else:
            need(me['stats'][quest['stat']] >= quest['goal'], 'quest_incomplete', 'Задание ещё не выполнено.')
        me['claimed_quests'].append(quest['id'])
        me['coins'] += quest['coins']
        progression.grant_xp(me, quest['xp'], 'quest', now, True)
        text = f'«{quest["name"]}»: награда получена!'
    elif kind=='settings':
        name=data['name'];need(isinstance(name,str) and 2<=len(name.strip())<=28 and not any(ord(c)<32 for c in name),'invalid_name','Название: от 2 до 28 символов.',422)
        need(isinstance(data['visibility'],str) and data['visibility'] in {'private','friends','public'},'invalid_privacy','Недопустимая приватность.',422)
        for k in ['allow_help','allow_gifts','allow_trade']:
            need(type(data[k]) is bool,'invalid_flag','Настройка должна быть логической.',422)
        for k in ['allow_pranks','allow_requests','notify_requests']:
            need(k not in data or type(data[k]) is bool,'invalid_flag','Настройка должна быть логической.',422)
        me['name']=name.strip();me['settings']={k:data.get(k,me['settings'][k]) for k in me['settings']};text='Настройки сохранены.'
    elif kind=='claim_neighbor_reward':
        need(me['id']!=other['id'],'own_farm','Это твоя ферма.',422)
        need(other['id'] not in me['blocked'] and me['id'] not in other['blocked'] and
             me['neighbors'].get(other['id'],{}).get('status')=='accepted' and
             other['neighbors'].get(me['id'],{}).get('status')=='accepted',
             'not_neighbor','Награда доступна только действующим соседям.',403)
        text='Забрать награду за соседство.'
    elif kind in {'request_neighbor','accept_neighbor','remove_neighbor','block','unblock'}:
        need(me['id']!=other['id'],'own_farm','Это твоя ферма.',422)
        a,b=me['id'],other['id']
        if kind=='block':
            if b not in me['blocked']:me['blocked'].append(b)
            me['neighbors'].pop(b,None);other['neighbors'].pop(a,None);text='Сосед заблокирован. Доступ закрыт.'
        elif kind=='unblock':
            if b in me['blocked']:me['blocked'].remove(b)
            text='Блокировка снята. Для соседства нужно новое приглашение.'
        else:
            need(b not in me['blocked'] and a not in other['blocked'],'blocked','Взаимодействие недоступно.',403)
            if kind=='request_neighbor':
                need(b not in me['neighbors'],'already_requested','Приглашение уже отправлено или соседство принято.')
                need(len(me['neighbors'])<100 and len(other['neighbors'])<100,'neighbors_full','Список соседей заполнен.')
                daily(me,'invites',now,20)
                me['neighbors'][b]={'name':other['name'],'status':'outgoing'}
                other['neighbors'][a]={'name':me['name'],'status':'incoming'}
                event(other,now,f'{me["name"]}: приглашение в соседи.','social');text='Приглашение отправлено.'
            elif kind=='accept_neighbor':
                need(me['neighbors'].get(b,{}).get('status')=='incoming' and other['neighbors'].get(a,{}).get('status')=='outgoing','no_invite','Приглашение не найдено.')
                me['neighbors'][b]={'name':other['name'],'status':'accepted','accepted_at':now}
                other['neighbors'][a]={'name':me['name'],'status':'accepted','accepted_at':now}
                event(other,now,f'{me["name"]} принимает приглашение. Теперь вы соседи!','social');text='Теперь вы соседи!'
            else:
                me['neighbors'].pop(b,None);other['neighbors'].pop(a,None);text='Соседство отменено.'
    elif kind=='help':
        social_allowed(me,other,'allow_help')
        if obj['type']=='tree':
            from . import orchard
            orchard.check_help(obj,now)   # the same limits as a bed: 3 per neighbour and 10 per day
            daily(me,f'help:{other["id"]}',now,3);daily(me,'help_total',now,10);orchard.help_tree(obj,now)
            me['stats']['helps']+=1;event(other,now,f'{me["name"]} поливает дерево. Урожай созреет раньше.','social');text='Дерево полито. Спасибо за помощь!'
        else:
            c=obj.get('crop');need(c and c['ready_at']>now and not c['helped'],'cannot_help','Эта грядка уже готова или ей уже помогли.')
            daily(me,f'help:{other["id"]}',now,3);daily(me,'help_total',now,10)
            c['ready_at']=max(now,c['ready_at']-max(1,math.ceil((c['ready_at']-c['planted_at'])*0.2)));c['helped']=True;obj['revision']+=1
            me['stats']['helps']+=1;event(other,now,f'{me["name"]} поливает грядку. Урожай созреет раньше.','social');text='Грядка полита. Спасибо за помощь!'
    elif kind in {'prank','steal','pinch'}:
        from . import mischief
        if kind=='prank':text=mischief.prank(me,other,data.get('kind','goose'),now)
        elif kind=='steal':text=mischief.steal(me,other,obj,now)
        else:text=mischief.pinch(me,other,now)
    elif kind=='clear_prank':
        gone={'raccoon':'Енот убежал в лес.','goat':'Коза вернулась к себе домой.'}
        text=gone.get(next((p['kind'] for p in me['pranks'] if p['until']>now),'goose'),'Гусь проводил сам себя за калитку.');me['pranks']=[]
    elif kind=='gift':
        social_allowed(me,other,'allow_gifts')
        item=named(ITEMS,data['item']);qty=number(data['qty'],1,10);unbound([item['id']])
        need(me['stats']['orders']>=1 and me['stats']['harvests']>=4,'gift_locked','Подарки откроются после первого заказа и четырёх сборов.')
        from .request_rules import gift_daily
        gift_daily(me,other['id'],now)
        inventory(me,{item['id']:qty},-1);inventory(other,{item['id']:qty});me['stats']['gifts']+=1
        event(other,now,f'{me["name"]} дарит {item["name"]} ×{qty}.','social');text='Подарок уже у соседа.'
    elif kind=='list':
        need(me['stats']['orders']>=3,'trade_locked','Лавка откроется после трёх заказов.')
        item=named(ITEMS,data['item']);qty=number(data['qty'],1,20);unbound([item['id']]);price=number(data['unit_price'],item['price'],item['price']*2)
        need(len(me['listings'])<3,'stall_full','В лавке три места. Продай или убери один лот.')
        inventory(me,{item['id']:qty},-1)
        me['listings'].append(dict(id=command_id,item=item['id'],qty=qty,unit_price=price,created_at=now));text='Товар выставлен для соседей.'
    elif kind=='buy':
        social_allowed(me,other,'allow_trade')
        need(me['stats']['orders']>=3,'trade_locked','Покупки у соседей открываются после трёх заказов.')
        lot=find(other['listings'],data['listing']);cost=lot['qty']*lot['unit_price']
        need(me['coins']-me['starter_credit']>=cost,'earned_coins','На рынке используются только заработанные монеты, не стартовый подарок.')
        me['coins']-=cost;fee=max(1,math.ceil(cost*0.03));other['coins']+=cost-fee
        inventory(me,{lot['item']:lot['qty']});other['listings'].remove(lot)
        event(other,now,f'{me["name"]} покупает товар: +{cost-fee} монет (комиссия {fee}).','trade');text=f'Покупка получена за {cost} монет.'
    elif kind=='cancel_listing':
        lot=find(me['listings'],data['listing']);inventory(me,{lot['item']:lot['qty']});me['listings'].remove(lot);text='Товар возвращён на склад.'
    # No irreversible poverty: emergency wheat planting is handled by an explicit
    # free starter option below, not by silently granting currency.
    expansion.detect_secrets(me,now)
    progression.touch(me,now)  # r9: successful command = activity; failed ones leave the state untouched
    if kind not in {'rescue','pay_upkeep'}:economy.bill(me,now,upkeep_config)  # r9 stage 14: one bill per active Moscow day, after the command
    event(me,now,text,kind)
    from . import meadow
    meadow.update(me,now)  # construction and expansion can invalidate or unlock patch cells
    return text


def validate_state(farm):
    from .expansion import validate_expansion
    from . import minigames, oleg, daily_bonus, alchemy_notes, farm_rewards
    validate_expansion(farm)
    alchemy_notes.validate(farm)
    minigames.validate(farm)
    oleg.validate(farm)
    daily_bonus.validate(farm)
    farm_rewards.validate(farm)
    from application import farm_village_games
    farm_village_games.validate(farm)
    progression.validate(farm)
    economy.validate(farm)
    from . import village_quests
    village_quests.validate(farm)
    from . import feather_shop
    feather_shop.validate(farm)
    from . import fair_weekend
    fair_weekend.validate(farm)
    from . import coop
    coop.validate(farm)
    from . import meadow
    record=farm.get('meadow')
    if record is not None:
        need(type(record) is dict and record.get('v') == 1 and type(record.get('epoch')) is int and
             type(record.get('patches')) is dict and len(record['patches']) <= 12 and
             all(type(cell) is str and re.fullmatch(r'\d+,\d+',cell) and type(cut) is int
                 for cell,cut in record['patches'].items()),
             'invalid_meadow','Некорректное состояние луговины.',500)
        coords=[tuple(map(int,cell.split(','))) for cell in record['patches']]
        need(len(coords)==len(set(coords)) and all(0<=x<farm['size'] and 0<=y<farm['size'] for x,y in coords),
             'invalid_meadow','Некорректное состояние луговины.',500)
    need(type(farm['coins']) is int and 0<=farm['coins']<=10**12,'invalid_balance','Некорректное состояние баланса.',500)
    need(0<=farm['starter_credit']<=farm['coins'],'invalid_credit','Некорректное состояние средств.',500)
    need(farm['xp']>=0 and is_land_size(farm['size']),'invalid_state','Некорректное состояние фермы.',500)
    need(all(k in ITEMS and type(q) is int and 0<=q<=10**9 for k,q in farm['inventory'].items()),'invalid_inventory','Некорректное состояние склада.',500)
    recent=farm.get('order_recent',{})
    need(type(recent) is dict and all(type(n) is str and type(v) is list and len(v)<=4 and all(type(e) is list and all(type(i) is str and i in ITEMS for i in e) for e in v) for n,v in recent.items()),'invalid_order_recent','Некорректная история заказов.',500)
    used=set()
    for obj in farm['objects']:
        need(type(obj.get('level',1)) is int and 1<=obj.get('level',1)<=4,'invalid_level','Некорректный уровень постройки.',500)
        if 'animal_repeat' in obj:
            need(type(obj['animal_repeat']) is bool and bool(obj.get('animal')),
                 'invalid_animal_repeat','Некорректный режим автокормления.',500)
        need(type(obj.get('orientation',0)) is int and obj.get('orientation',0) in (0,1),'invalid_orientation','Некорректная ориентация постройки.',500)
        cells=object_cells(obj)
        need(not cells&used and all(0<=x<farm['size'] and 0<=y<farm['size'] for x,y in cells),'invalid_layout','Некорректная планировка.',500)
        used|=cells


def project(farm, visitor, now, upkeep_config=None, tower=None):
    now=tick(now)
    own=farm['id']==visitor['id']
    need(can_visit(visitor,farm),'private_farm','Ферма недоступна.',404)
    if own:
        result=deepcopy(farm)
        from . import daily_bonus, farm_rewards
        result['daily_cash_bonus']=daily_bonus.public(farm,now)
        result['farm_rewards']=farm_rewards.pending(farm)
        result['farm_reward_decor']=farm_rewards.decor_credits(farm)
        reward_events=farm_rewards.journal_events(farm)
        result['farm_reward_history']=sorted(reward_events,key=lambda entry:entry['at'],reverse=True)
        if reward_events:
            other_events=[entry for entry in result['events'] if entry['kind']!='claim_farm_reward']
            result['events']=sorted(reward_events+other_events,key=lambda entry:entry['at'],reverse=True)[:JOURNAL_LIMIT]
        from . import dyeworks, winter_dome, expeditions
        result['dyeworks']=dyeworks.public(farm)
        result['expeditions']=expeditions.public(farm,now)   # only the notes already found; the invitation of a caravan
        result.pop(expeditions.CARAVAN,None)
        from . import land_guides
        result['land_guides']=land_guides.public(farm,now)   # residents of the far lands met so far
        from . import star_map
        result['star_map']=star_map.public(farm)            # «Карта звездочёта»: the chapters opened so far
        from . import land_fests
        result['land_fests']=land_fests.public(farm,now)    # «События земель»: the festival of a far land going now
        from . import callings
        result['callings']=callings.public(farm,now)         # «Призвания»: the path after level 50
        from . import coffee
        from . import nursery
        result['nursery']=nursery.public(farm,now)           # the breeder's «Питомник»: today's crosses
        from . import kombinat
        result['kombinat']=kombinat.public(farm,now)         # «Заводская слобода»: the land, the lines, the store, the orders
        result['coffee']=coffee.public(farm,now)             # «Кофе в Обжарочной»: the cup working now (the HUD shows it)
        result.pop(winter_dome.KEY,None)  # partial blueprint progress stays hidden
        dome=winter_dome.public(farm)
        if dome is not None:
            result['winter_dome']=dome
        result.pop('tavern',None)  # exposed only as the current-day village_build projection
        from . import village_quests
        result['village_errands']=village_quests.public(farm,now)
        from . import minigames, oleg, expansion as _ex
        result['minigames']=minigames.public(farm,now)
        result['oleg_game']=oleg.public(farm,now)
        from application import farm_village_games
        result['village_games']=farm_village_games.public(farm,now)
        from . import swans
        result['swans']=swans.public(farm,now)
        from . import finds
        result['finds']=finds.public(farm,now)
        from . import rows_market
        market_rows=rows_market.public(farm,now)   # the residents' stalls, once the rows are built
        if market_rows:result['rows_market']=market_rows
        from . import login_week
        result['login_week']=login_week.public(farm,now)
        from . import festivals
        result['festival']=festivals.owner_view(farm,now,tower=tower)
        from . import horseman
        result['horseman']=horseman.owner_view(farm,now)
        from . import merchant
        result['merchant_view']=merchant.owner_view(farm,now)
        from . import orchard
        result['orchard_view']=orchard.owner_view(farm,now)
        from . import catalog, plantations
        if catalog.PLANTATIONS_WIRED:
            result['plantations']=plantations.owner_view(farm,now)
            result['plantation_winter']=list(plantations.winter_window(now))
            vintage=plantations.vintage_view(farm,now)
            if vintage is not None:
                result['plantation_vintage']=vintage
            else:
                result.pop('plantation_vintage',None)
        else:
            result.pop('plantations',None)
            result.pop('plantation_vintage',None)
        from . import wine_aging
        result.pop('wine_aging',None)
        aging=wine_aging.public(farm,now)
        if aging is not None:
            result['wine_aging']=aging
        from . import meadow
        result['meadow_view']=meadow.view(farm,now)
        result['home_projects']=projects.owner_state(farm)
        result.setdefault('fert_beds',False);result.setdefault('fert_trees',False);result.setdefault('fert_carry',{})
    else:
        result={k:deepcopy(farm[k]) for k in ['id','name','size','revision','objects']}
        # Only visual progress and ready flags, never production contents or economy.
        for obj in result['objects']:
            obj['jobs']=[{'ready_at':j['ready_at']} for j in obj.get('jobs',[])]
            for k in ('last_recipe','recipes_memory','recipe_cursor','animal_repeat'):obj.pop(k,None)
            if obj.get('animal_job'):obj['animal_job']={'ready_at':obj['animal_job']['ready_at']}
            for k in ('paid','built_at','build_xp','gift','rebate','calling_pts'):obj.pop(k,None)   # a visitor never sees what a building cost
            if obj['type']=='tree':   # a visitor sees the look and the ripeness, never the price, the voucher or the care state
                for k in ('cost','gift','paid_with','pruned_until','prune_at'):obj.pop(k,None)
                if obj.get('fruit'):obj['fruit']={'ready_at':obj['fruit']['ready_at'],'helped':obj['fruit']['helped'],**({'fert':1} if obj['fruit'].get('fert')==1 else {})}   # fert: look only
            elif obj.get('crop'):obj['crop'].pop('fert_item',None)
        result['equipment']={k:{'active':bool(v.get('shift') and v['shift']['status']=='working'),'last_run_at':v.get('last_run_at',0)} for k,v in farm.get('equipment',{}).items()}
        result['helpers']={k:{'active':bool(v.get('shift') and v['shift']['status']=='working')} for k,v in farm.get('helpers',{}).items()}
        result['pranks']=[{'kind':p['kind'],'until':p['until']} for p in farm['pranks'] if p['until']>now]
        result['listings']=deepcopy(farm['listings']) if farm['settings']['allow_trade'] and visitor['neighbors'].get(farm['id'],{}).get('status')=='accepted' else []
        result['home_projects']=projects.public_state(farm)
        from . import festivals
        result['festival']=festivals.public_calendar(farm,now)
    from . import login_week, callings
    login_week.dress_statue(farm,result['objects'])   # owner and guests see the same tier
    result['calling_title']=callings.farm_title(farm)   # «Призвания»: the title under the farm's name, seen by guests too
    result['house_frames']=bool(callings.boons(farm).get('frames'))   # the builder's carved frames on the house, a look
    if own:
        from . import feather_shop
        result['feather_shop']=feather_shop.public(farm)   # «Лавка Филиныча»: what is bought, what Филиныч wears
    result.update(is_owner=own,level=full_level(farm['xp']),server_time=now)
    if own:result.setdefault('fields',[]);result.setdefault('field_machines',{})
    if own:result['xp_bonus']=progression.status(farm,now);result['economy_status']=economy.status(farm,now,upkeep_config)
    accepted=visitor['neighbors'].get(farm['id'],{}).get('status')=='accepted'
    result['permissions']={p:own or (accepted and farm['settings'][p]) for p in ['allow_help','allow_gifts','allow_trade']}
    result['permissions']['mischief']=accepted and not own   # pranks and theft need no consent (owner, 2026-12-12)
    if not own:
        from .mischief import guarded
        result['guarded']=guarded(farm)
    return result
