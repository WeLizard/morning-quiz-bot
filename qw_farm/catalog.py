"""Versioned original game content. No player data or network access."""
from copy import deepcopy
import math
from .projects import HOME_PROJECTS


def tick(now):
    """The one time normalisation: farm time is whole Unix seconds (floor). Wall clocks are float (time.time()); every entry
    point (service clock, apply, settle, project, new_farm) passes ``now`` through here, so range()/indices/JSON ints/validators
    never see a fraction. Legacy saved float deadlines stay valid: they are only compared and added to, never used as counts."""
    return math.floor(now)

VERSION = 'farm-2026-10-r9'
PLANTATIONS_WIRED = True  # Controls entry and plantation commands. Stock and recipes remain readable if switched off.
PLANTATION_UPKEEP = 1200
PLANTATION_WINTER_UPKEEP = 600
WINE_AGING_STARTS_ENABLED = True
TEA_LEAF_ITEM = dict(id='tea_leaf', name='Свежий чайный лист', price=28, color='#77a654', kind='product')
CROPS = {}
# id, title, seed cost, seconds, yield, unit NPC value, XP, level, tint
for row in [
    ('wheat','Пшеница',2,30,3,2,1,1,'#e4b746'),
    ('carrot','Морковь',4,120,3,5,3,1,'#e99248'),
    ('corn','Кукуруза',7,360,3,8,5,1,'#edcf58'),
    ('clover','Клевер',5,240,3,6,4,2,'#ce8cba'),
    ('strawberry','Клубника',12,1200,3,16,8,3,'#da6e69'),
    ('potato','Картофель',16,2700,4,14,12,4,'#c69f72'),
    ('sunflower','Подсолнух',22,3600,3,24,16,5,'#eeb744'),
    ('pumpkin','Тыква',32,10800,4,35,26,6,'#d88c40'),
    ('lavender','Лаванда',25,7200,3,28,22,7,'#a698cf'),
    ('tomato','Томаты',18,1800,3,19,10,4,'#d96d56'),
]:
    i,n,c,t,q,p,x,l,color=row
    CROPS[i]=dict(id=i,name=n,cost=c,seconds=t,yield_qty=q,price=p,xp=x,level=l,color=color)
ITEMS={k:dict(id=k,name=v['name'],price=v['price'],color=v['color'],kind='crop') for k,v in CROPS.items()}
ITEMS['grass']=dict(id='grass',name='Луговая трава',price=1,color='#78a859',kind='product')
ITEMS['manure']=dict(id='manure',name='Навоз',price=1,color='#795d43',kind='product',bound=True)
ITEMS['compost']=dict(id='compost',name='Компост',price=3,color='#594a38',kind='product',bound=True)
# Humate is bound and has no sale price in the design; 5 is a service placeholder covering future input value.
ITEMS['humate']=dict(id='humate',name='Гумат',price=5,color='#4e5840',kind='product',bound=True)
ITEMS['pumpkin_candy']=dict(id='pumpkin_candy',name='Тыквенная конфета',price=4,color='#e89137',kind='product')
for i,n,p,col in [('flour','Мука',10,'#e8daba'),('feed','Зерносмесь',8,'#ccb977'),('hay','Сено',12,'#bdd17b'),('egg','Яйца',11,'#f0dfc1'),('milk','Молоко',18,'#e3edf0'),('wool','Шерсть',25,'#dcd6ce'),('honey','Мёд',46,'#d6a83a'),('bread','Хлеб',29,'#ca8a50'),('bun','Булочка',39,'#d99b58'),('jam','Варенье',53,'#c56e7d'),('cheese','Сыр',53,'#efd05c'),('oil','Масло',64,'#c0b15c'),('soup','Овощной суп',57,'#bf805d'),('pie','Тыквенный пирог',175,'#dc9f62'),('yarn','Пряжа',67,'#c796b0'),('bouquet','Букет',99,'#b297c7'),('pancake','Оладьи',69,'#ca9457'),('salad','Дачный салат',70,'#7cab65')]:
    ITEMS[i]=dict(id=i,name=n,price=p,color=col,kind='product')
BUILDINGS={}
for i,n,c,l,w,h in [('mill','Мельница',100,1,2,2),('feedmill','Кормоцех',80,2,2,2),('bakery','Пекарня',150,2,2,2),('kitchen','Летняя кухня',240,3,2,2),('dairy','Сыроварня',320,4,2,2),('loom','Мастерская',380,5,2,2),('coop','Курятник',100,1,2,2),('cowshed','Коровник',300,4,2,2),('sheepfold','Овчарня',420,5,2,2),('apiary','Пасека',500,7,2,2),('flowerbed','Клумба',35,1,1,1),('bench','Скамейка',45,1,1,1),('lantern','Фонарь',55,2,1,1),('scarecrow','Пугало',60,2,1,1)]:
    BUILDINGS[i]=dict(id=i,name=n,cost=c,level=l,w=w,h=h,decor=i in {'flowerbed','bench','lantern','scarecrow'})
BUILDINGS['road']=dict(id='road',name='Грунтовая дорога',cost=5,level=1,w=1,h=1,decor=True,ground=True)
RECIPES={}
for i,n,b,ingredients,out,t,l in [
 ('flour','Смолоть муку','mill',{'wheat':2},{'flour':1},60,1),
 ('feed','Смешать корм','mill',{'wheat':2},{'feed':2},45,1),
 ('mixedfeed','Зерносмесь','feedmill',{'corn':1,'wheat':1},{'feed':3},90,2),
 ('hay','Заготовить сено','feedmill',{'clover':2},{'hay':2},120,2),
 ('meadow_hay','Луговое сено','feedmill',{'grass':4},{'hay':1},60,2),
 ('bread','Испечь хлеб','bakery',{'flour':2},{'bread':1},150,2),
 ('bun','Румяная булочка','bakery',{'flour':1,'egg':1},{'bun':1},180,2),
 ('pancake','Дачные оладьи','bakery',{'flour':1,'milk':1,'egg':1},{'pancake':1},480,4),
 ('jam','Клубничное варенье','kitchen',{'strawberry':2},{'jam':1},420,3),
 ('soup','Овощной суп','kitchen',{'potato':2,'carrot':2},{'soup':1},600,4),
 ('salad','Дачный салат','kitchen',{'tomato':2,'carrot':2},{'salad':1},300,4),
 ('cheese','Домашний сыр','dairy',{'milk':2},{'cheese':1},720,4),
 ('oil','Подсолнечное масло','mill',{'sunflower':2},{'oil':1},600,5),
 ('pie','Тыквенный пирог','bakery',{'flour':1,'pumpkin':3,'egg':1},{'pie':1},1200,6),
 ('yarn','Мягкая пряжа','loom',{'wool':2},{'yarn':1},900,5),
 ('bouquet','Ароматный букет','loom',{'lavender':3},{'bouquet':1},600,7),
 ('honeybun','Булочка с мёдом','bakery',{'flour':2,'honey':1},{'bun':3},900,7),
]:
    RECIPES[i]=dict(id=i,name=n,building=b,inputs=ingredients,outputs=out,seconds=t,level=l,xp=max(1,t//45))
# Compost heap recipes are service processing: the AV workshop law does not apply, as for meadow_hay.
# Their 8-hour batch stays fixed across building upgrades to preserve the farm's daily compost cap.
COMPOST_UPGRADE_LEVEL = 2
BUILDINGS['compost_heap']=dict(id='compost_heap',name='Компостная куча',cost=400,level=6,w=1,h=1,decor=False)
for i,n,inputs in [
    ('compost_grass','Компост из травы',{'manure':2,'grass':4}),
    ('compost_manure','Компост без травы',{'manure':3}),
]:
    RECIPES[i]=dict(id=i,name=n,building='compost_heap',inputs=inputs,outputs={'compost':2},seconds=8*60*60,
                    level=6,xp=0,no_level_speedup=True,upgrade_level=COMPOST_UPGRADE_LEVEL,
                    upgrade_inputs={**inputs,'manure':inputs['manure']-1})
ANIMALS={}
for i,n,b,inputs,out,t,l,c in [('chicken','Курочки','coop',{'feed':1},{'egg':2},240,1,65),('cow','Бурёнки','cowshed',{'hay':1},{'milk':2},900,4,180),('sheep','Овечки','sheepfold',{'hay':1},{'wool':2},1200,5,200),('bees','Пчёлы','apiary',{'lavender':1},{'honey':2},1800,7,220)]:
    ANIMALS[i]=dict(id=i,name=n,building=b,inputs=inputs,outputs=out,seconds=t,level=l,cost=c)
LEVELS=[0,20,65,135,240,400,650,1000,1500,2200,3100,4300,5800,7800,10300]
QUESTS=[
 dict(id='q1',name='Знакомство с землёй',text='Собери урожай с четырёх грядок. Он уже ждёт тебя — и никуда не убежит.',stat='harvests',goal=4,coins=45,xp=12),
 dict(id='q2',name='От зерна до дела',text='Получи три партии продукции. Мельница умеет не только красиво крутиться.',stat='crafts',goal=3,coins=70,xp=20),
 dict(id='q3',name='Первые поставки',text='Выполни три заказа для жителей. Филиныч обещал не съесть всё по дороге.',stat='orders',goal=3,coins=90,xp=25),
 dict(id='q4',name='Соседство начинается с тебя',text='Помоги соседу. Хорошие дела не требуют присутствия хозяина.',stat='helps',goal=1,coins=0,xp=15),
 dict(id='q5',name='Маленькая фабрика',text='Получи десять партий продукции и наладь собственные цепочки.',stat='crafts',goal=10,coins=140,xp=35),
 dict(id='q6',name='Свой уголок',text='Поставь три новых объекта: мастерскую, декор или ещё одну грядку.',stat='builds',goal=3,coins=110,xp=30),
 dict(id='q7',name='Завтрак для деревни',text='Доставь десять заказов. Здесь уже узнают твою тележку.',stat='orders',goal=10,coins=180,xp=50),
 dict(id='q8',name='Большой урожай',text='Собери урожай пятьдесят раз. Никаких обязательных серий заходов.',stat='harvests',goal=50,coins=250,xp=70),
 dict(id='q9',name='Ферма, которая дружит',text='Помоги соседям пять раз. Благодарность остаётся в журнале.',stat='helps',goal=5,coins=0,xp=45),
 dict(id='q10',name='Мастер хозяйства',text='Выполни двадцать пять заказов и оставь себе время на отдых.',stat='orders',goal=25,coins=400,xp=100),
]
WORKSHOP_GOALS = [
    dict(id='workshop_bread', name='Первая выпечка',
         text='Сдай две буханки хлеба со склада. Для цели нужна пекарня на твоей ферме.',
         level=2, building='bakery', needs={'bread': 2}, coins=91, xp=11),
    dict(id='workshop_cheese', name='Первый сыр',
         text='Сдай сыр со склада. Для цели нужна сыроварня на твоей ферме.',
         level=4, building='dairy', needs={'cheese': 1}, coins=83, xp=10),
    dict(id='workshop_butter', name='Первое масло',
         text='Сдай сливочное масло со склада. Для цели нужна маслобойня на твоей ферме.',
         level=10, building='oil_press', needs={'butter': 1}, coins=89, xp=11),
    dict(id='workshop_juice', name='Первый сок',
         text='Сдай виноградный сок со склада. Для цели нужна соковарня на твоей ферме.',
         level=13, building='juicery', needs={'grape_juice': 1}, coins=138, xp=18),
    dict(id='workshop_ajvar', name='Первая заготовка',
         text='Сдай баклажанную икру со склада. Для цели нужен консервный цех на твоей ферме.',
         level=14, building='cannery', needs={'ajvar': 1}, coins=231, xp=31),
    dict(id='workshop_smoked_cheese', name='Первое копчение',
         text='Сдай копчёный сыр со склада. Для цели нужна коптильня на твоей ферме.',
         level=15, building='smokehouse', needs={'smoked_cheese': 1}, coins=144, xp=19),
]
NPCS=[('Филиныч','Для вечернего чаепития'),('Агата','На маленький деревенский праздник'),('Почтальон Ёж','В корзинку для дальней дороги'),('Механик Крот','Обед мастерской'),('Кошка Кая','К чаю и мурлыканью'),('Кошка Соня','Для сладкой дремоты на печке'),('Суслик Игорь','В запас на долгую зиму'),('Неведома Зверушка','Угощение для загадочного гостя'),('Медведь Пух','Для бодрости перед работой')]   # Frozen legacy order pool: rng % len(NPCS) must stay stable.
VILLAGE_QUESTS={
 'Лиса Даша':dict(item='carrot',qty=2,coins=12,xp=4,title='Морковка для тайника'),
 'Петух Олег':dict(item='wheat',qty=4,coins=12,xp=4,title='Завтрак перед рассветом'),
}

# Expansion r2. Stable IDs; existing crops/recipes retain their original values.
for row in [
 ('oat','Овёс',5,1800,4,6,5,1,'#cbb56e'),
 ('beet','Свёкла',9,600,3,11,6,2,'#bc667e'),
 ('cucumber','Огурцы',12,900,3,14,7,2,'#75a264'),
 ('cabbage','Капуста',15,2400,3,18,10,3,'#9bbb80'),
 ('peas','Горох',16,1500,4,15,9,3,'#86b56b'),
 ('rye','Рожь',14,7200,5,14,14,3,'#bca471'),
 ('raspberry','Малина',20,3600,4,22,15,4,'#c96785'),
 ('basil','Базилик',14,1800,3,18,10,4,'#83a47b'),
 ('blueberry','Голубика',26,10800,6,25,24,5,'#818bb6'),
 ('flax','Лён',26,14400,5,24,28,6,'#a6bad0'),
 ('rice','Рис',30,21600,6,25,34,7,'#bdd4aa'),
 ('watermelon','Арбуз',45,28800,5,42,42,8,'#659269'),
]:
 i,n,c,t,q,p,x,l,color=row
 CROPS[i]=dict(id=i,name=n,cost=c,seconds=t,yield_qty=q,price=p,xp=x,level=l,color=color)
 ITEMS[i]=dict(id=i,name=n,price=p,color=color,kind='crop')
for i,n,p,col,kind in [
 ('mushroom','Белые грибы',18,'#bc9e79','forest'),
 ('chanterelle','Лисички',23,'#e3b26f','forest'),
 ('wildberry','Лесная земляника',17,'#c56e7d','forest'),
 ('blackberry','Ежевика',24,'#82799e','forest'),
 ('herbs','Душистые травы',14,'#8aaa79','forest'),
 ('wood','Древесина',8,'#a77c52','forest'),
 ('hazelnut','Лесной орех',21,'#b69468','forest'),
 ('duck_egg','Утиные яйца',14,'#d8e3d3','product'),
 ('goat_milk','Козье молоко',24,'#e8e3d1','product'),
 ('rabbit_fluff','Кроличий пух',28,'#e1d6cf','product'),
 ('alpaca_fiber','Волокно альпаки',36,'#ceb797','product'),
 ('feather','Гусиные перья',22,'#deded5','product'),
 ('mushroom_soup','Грибной суп',83,'#b6926e','product'),
 ('berry_jam','Лесной джем',66,'#a4687f','product'),
 ('tea','Травяной чай',53,'#aeb47a','product'),
 ('pickles','Хрустящие огурчики',58,'#99b87f','product'),
 ('goat_cheese','Козий сыр',72,'#dfd09d','product'),
 ('linen','Льняное полотно',94,'#d3c8af','product'),
 ('forest_pie','Пирог лесника',96,'#c8915e','product'),
 ('oat_cookie','Овсяное печенье',65,'#ceac72','product'),
 ('pillow','Пуховая подушка',100,'#d7cbd7','product'),
 ('scarf','Шарф из альпаки',96,'#b49bb6','product'),
 ('vegetable_stew','Рагу с горошком',132,'#aca16d','product'),
 ('berry_milk','Ягодное молоко',117,'#c18ba8','product'),
 ('rice_pudding','Рисовый пудинг',125,'#d9d5b9','product'),
]:
 ITEMS[i]=dict(id=i,name=n,price=p,color=col,kind=kind)
for i,n,c,l,w,h,decor in [
 ('duckpond','Утиный пруд',220,3,2,2,False),
 ('goatshed','Козий домик',340,4,2,2,False),
 ('rabbit_hutch','Крольчатник',270,3,2,2,False),
 ('alpaca_pen','Домик альпак',650,7,2,2,False),
 ('goose_house','Гусиный двор',300,4,2,2,False),
 ('teahouse','Чайная беседка',260,3,2,2,False),
 ('garage','Гараж механика',90,2,2,2,True),
 ('basket','Корзины лесника',40,1,1,1,True),
 ('alchemist_table','Стол алхимика',65,1,1,1,True),
 ('night_lantern','Фонарь Ночного города',65,1,1,1,True),
 ('elements_stone','Камень четырёх стихий',65,1,1,1,True),
 ('detective_scarecrow','Пугало-детектив',65,1,1,1,True),
]:
 BUILDINGS[i]=dict(id=i,name=n,cost=c,level=l,w=w,h=h,decor=decor)
for i,secret in [('alchemist_table','atlas'),('night_lantern','night'),('elements_stone','elements'),('detective_scarecrow','detective')]:
 BUILDINGS[i]['secret']=secret
for i,n,b,inputs,out,t,l,c in [
 ('duck','Уточки','duckpond',{'feed':1},{'duck_egg':2},600,3,120),
 ('goat','Козочки','goatshed',{'hay':1,'carrot':1},{'goat_milk':2},1500,4,180),
 ('rabbit','Пушистые кролики','rabbit_hutch',{'carrot':2},{'rabbit_fluff':2},1800,3,130),
 ('alpaca','Альпаки','alpaca_pen',{'hay':2},{'alpaca_fiber':2},3600,7,280),
 ('goose','Домашние гуси','goose_house',{'feed':1},{'feather':2},1200,4,150),
]: 
 ANIMALS[i]=dict(id=i,name=n,building=b,inputs=inputs,outputs=out,seconds=t,level=l,cost=c)

for i,n,b,inputs,out,t,l in [
 ('mushroom_soup','Грибной суп','kitchen',{'mushroom':2,'potato':2},{'mushroom_soup':1},600,4),
 ('berry_jam','Лесной джем','kitchen',{'wildberry':3},{'berry_jam':1},420,3),
 ('tea','Заварить лесной чай','teahouse',{'herbs':2,'wildberry':1},{'tea':1},240,3),
 ('pickles','Маринованные огурчики','kitchen',{'cucumber':3},{'pickles':1},600,3),
 ('goat_cheese','Нежный козий сыр','dairy',{'goat_milk':2},{'goat_cheese':1},900,4),
 ('linen','Соткать полотно','loom',{'flax':3},{'linen':1},1500,6),
 ('forest_pie','Пирог лесника','bakery',{'flour':2,'chanterelle':2,'egg':1},{'forest_pie':1},900,4),
 ('oat_cookie','Овсяное печенье','bakery',{'oat':3,'egg':1,'flour':1},{'oat_cookie':1},360,2),
 ('pillow','Набить подушку','loom',{'rabbit_fluff':2,'feather':1},{'pillow':1},1500,5),
 ('scarf','Связать тёплый шарф','loom',{'alpaca_fiber':2},{'scarf':1},1800,7),
 ('vegetable_stew','Рагу с горошком','kitchen',{'cabbage':2,'peas':2,'carrot':2},{'vegetable_stew':1},900,3),
 ('berry_milk','Ягодное молоко','dairy',{'milk':2,'raspberry':2},{'berry_milk':1},600,4),
 ('rice_pudding','Нежный рисовый пудинг','kitchen',{'rice':3,'milk':1},{'rice_pudding':1},1200,7),
 ('duck_bun','Булочки на утиных яйцах','bakery',{'flour':2,'duck_egg':1},{'bun':2},600,3),
]:
 RECIPES[i]=dict(id=i,name=n,building=b,inputs=inputs,outputs=out,seconds=t,level=l,xp=max(4,t//90))
# Expansion r3: crops for levels 9-20 and their first products (additive; r1/r2 rows untouched).
# Slow, low-attention crops: profit per hour ~21 -> ~26 and XP per hour ~5.3 -> ~6.3, i.e. the same
# class as rice/watermelon (21 and 5.2 per hour at level 8), so none of them outbids the older rows.
for i,n,c,t,q,p,x,l,color in [
 ('pepper','Перец',50,32400,5,48,48,9,'#d9553f'),
 ('eggplant','Баклажаны',58,36000,5,55,55,10,'#6f5a8c'),
 ('buckwheat','Гречиха',40,39600,6,46,60,11,'#a58f6e'),
 ('mint','Мята',60,43200,5,66,68,12,'#5fae8f'),
 ('grape','Виноград',64,46800,5,72,76,13,'#7b5f9a'),
 ('chamomile','Ромашка',62,50400,6,64,84,14,'#efe3b0'),
 ('hops','Хмель',78,54000,5,86,92,15,'#9fc06a'),
 ('garlic','Чеснок',72,57600,6,74,100,16,'#e6e0cf'),
 ('poppy','Мак',84,64800,6,86,112,17,'#c4506b'),
 ('melon','Дыня',100,72000,5,116,124,18,'#e4c26b'),
 ('cranberry','Клюква',100,79200,6,104,136,19,'#b83f4f'),
 ('saffron','Шафран',96,86400,5,140,150,20,'#9a62b5'),
]:
 CROPS[i]=dict(id=i,name=n,cost=c,seconds=t,yield_qty=q,price=p,xp=x,level=l,color=color)
 ITEMS[i]=dict(id=i,name=n,price=p,color=color,kind='crop')
for i,n,p,col in [
 ('porridge','Гречневая каша',205,'#b79c78'),
 ('mint_tea','Мятный чай',230,'#78b59b'),
 ('grape_roll','Виноградный рулет',230,'#8b6aa5'),
 ('hop_wreath','Хмелевой венок',340,'#a3bf72'),
]:
 ITEMS[i]=dict(id=i,name=n,price=p,color=col,kind='product')
for i,n,b,inputs,out,t,l in [
 ('porridge','Гречневая каша','kitchen',{'buckwheat':3,'milk':1},{'porridge':1},900,11),
 ('mint_tea','Мятный чай','teahouse',{'mint':2,'honey':1},{'mint_tea':1},480,12),
 ('grape_roll','Виноградный рулет','bakery',{'flour':2,'grape':2,'egg':1},{'grape_roll':1},1200,13),
 ('hop_wreath','Сплести хмелевой венок','loom',{'hops':3},{'hop_wreath':1},1500,15),
]:
 RECIPES[i]=dict(id=i,name=n,building=b,inputs=inputs,outputs=out,seconds=t,level=l,xp=max(4,t//90))
# Expansion r4: second-circle livestock for levels 8-22 (additive; older rows untouched).
# Each animal earns ~100-130 coins per hour net of feed, the same class as cow/sheep/bees/goose (74-128);
# only the first, short-cycle animals (chicken, duck) are higher because they need constant attention.
for i,n,p,col in [
 ('truffle','Трюфели',60,'#8d7a66'),
 ('turkey_egg','Яйца индейки',38,'#e6d3b4'),
 ('quail_egg','Перепелиные яйца',24,'#d9cdb4'),
 ('peacock_feather','Павлиньи перья',66,'#5f9a96'),
 ('mohair','Мохер',108,'#d9c9d6'),
 ('swan_down','Лебяжий пух',130,'#f1efe9'),
]:
 ITEMS[i]=dict(id=i,name=n,price=p,color=col,kind='product')
for i,n,p,col in [
 ('truffle_tart','Трюфельный тарт',150,'#b79672'),
 ('truffle_soup','Крем-суп с трюфелем',170,'#b9a68b'),
 ('omelet','Пышный омлет',230,'#e9cc72'),
 ('sponge_cake','Бисквит с мёдом',230,'#e3b86c'),
 ('quail_salad','Салат с перепелиными яйцами',215,'#9bbd83'),
 ('feather_fan','Перьевой веер',280,'#5f9a96'),
 ('plume_bouquet','Букет с перьями',330,'#8aa7b8'),
 ('mittens','Тёплые варежки',190,'#cba0b6'),
 ('mohair_plaid','Мохеровый плед',460,'#cdb3c9'),
 ('down_blanket','Пуховое одеяло',700,'#e9e3ee'),
 ('gingerbread','Медовый пряник',110,'#b9854f'),
]:
 ITEMS[i]=dict(id=i,name=n,price=p,color=col,kind='product')
for i,n,c,l in [
 ('pigsty','Свинарник',900,8),
 ('turkey_yard','Индюшатник',1100,10),
 ('quail_house','Перепелиный домик',1400,12),
 ('peacock_aviary','Павлиний вольер',2000,15),
 ('angora_pen','Ангорский загон',2800,18),
 ('swan_lake','Лебединая заводь',4000,22),
]:
 BUILDINGS[i]=dict(id=i,name=n,cost=c,level=l,w=2,h=2,decor=False)
for i,n,b,inputs,out,t,l,c in [
 ('pig','Поросята-трюфелисты','pigsty',{'feed':1,'potato':1},{'truffle':2},3600,8,360),
 ('turkey','Индюшки','turkey_yard',{'feed':2,'corn':1},{'turkey_egg':3},3000,10,420),
 ('quail','Перепёлки','quail_house',{'feed':1,'buckwheat':1},{'quail_egg':6},3000,12,520),
 ('peacock','Павлины','peacock_aviary',{'hay':1,'grape':1},{'peacock_feather':3},3600,15,800),
 ('angora','Ангорские козочки','angora_pen',{'hay':2,'mint':1},{'mohair':2},3900,18,1100),
 ('swan','Лебеди','swan_lake',{'rice':2,'peas':1},{'swan_down':2},5400,22,1800),
]:
 ANIMALS[i]=dict(id=i,name=n,building=b,inputs=inputs,outputs=out,seconds=t,level=l,cost=c)
for i,n,b,inputs,out,t,l in [
 ('gingerbread','Медовый пряник','bakery',{'flour':2,'honey':1,'oat':1},{'gingerbread':1},900,7),
 ('truffle_tart','Трюфельный тарт','bakery',{'flour':2,'truffle':1,'egg':1},{'truffle_tart':1},1200,8),
 ('truffle_soup','Крем-суп с трюфелем','kitchen',{'truffle':1,'potato':2,'milk':1},{'truffle_soup':1},900,9),
 ('omelet','Пышный омлет','kitchen',{'turkey_egg':3,'milk':1,'herbs':1},{'omelet':1},900,10),
 ('sponge_cake','Бисквит с мёдом','bakery',{'flour':2,'turkey_egg':2,'honey':1},{'sponge_cake':1},1500,10),
 ('quail_salad','Салат с перепелиными яйцами','kitchen',{'quail_egg':4,'cucumber':2,'basil':1},{'quail_salad':1},1200,12),
 ('feather_fan','Перьевой веер','loom',{'peacock_feather':3},{'feather_fan':1},1800,15),
 ('plume_bouquet','Букет с перьями','loom',{'peacock_feather':2,'bouquet':1},{'plume_bouquet':1},1500,16),
 ('mittens','Тёплые варежки','loom',{'rabbit_fluff':2,'yarn':1},{'mittens':1},1500,6),
 ('mohair_plaid','Мохеровый плед','loom',{'mohair':3},{'mohair_plaid':1},2400,18),
 ('down_blanket','Пуховое одеяло','loom',{'swan_down':3,'linen':1},{'down_blanket':1},2400,22),
]:
 RECIPES[i]=dict(id=i,name=n,building=b,inputs=inputs,outputs=out,seconds=t,level=l,xp=max(4,t//90))
EQUIPMENT={
 'tractor':dict(id='tractor',name='Трактор «Росток»',cost=120,level=2,role='sow',icon='tractor',
   description='Засевает выбранной культурой все свободные грядки одной командой. Семена оплачиваются по обычной цене.'),
 'harvester':dict(id='harvester',name='Комбайн «Колос»',cost=280,level=3,role='reap',icon='harvester',
   description='Убирает созревшие зерновые и сохраняет схему посева для повторного рейса.'),
 'robot':dict(id='robot',name='Робот-сборщик Р-01',cost=440,level=4,role='harvest',icon='robot',
   description='Сам собирает готовые культуры во время оплаченной смены — даже при закрытой игре.'),
}
HELPERS={
 'rabbit_gardener':dict(id='rabbit_gardener',name='Заяц Поливай',cost=65,level=2,role='water',icon='helper_rabbit',
   description='Поливает каждую новую посадку один раз: она созревает на 15% быстрее. Не заменяет помощь соседа.'),
 'mole_gardener':dict(id='mole_gardener',name='Крот Корнеич',cost=90,level=3,role='roots',icon='helper_mole',
   description='Собирает созревшие морковь, свёклу и картофель. Другое не трогает.'),
 'raccoon':dict(id='raccoon',name='Енот Кладовщик',cost=100,level=3,role='production',icon='helper_raccoon',
   description='Забирает готовые партии из мастерских и освобождает очереди.'),
 'shepherd':dict(id='shepherd',name='Пёс Пастушок',cost=110,level=3,role='animals',icon='helper_dog',
   description='Собирает продукцию животных и кормит их из твоего склада. При нехватке корма спокойно ждёт.'),
 'watchdog':dict(id='watchdog',name='Пёс Дружок',cost=120,level=2,role='guard',icon='helper_watchdog',
   description='Сторожит ферму без смен. Иногда ловит соседа, который тащит урожай или мелочь со склада: пойманный платит тебе 20 монет.'),
 'hedgehog':dict(id='hedgehog',name='Ёж Лесовичок',cost=60,level=2,role='guide',icon='helper_hedgehog',specialty='mushrooms',
   description='Проводник по грибным тропам: вылазка быстрее на 20%, грибов в корзине немного больше.'),
 'squirrel':dict(id='squirrel',name='Белка Орешка',cost=80,level=2,role='guide',icon='helper_squirrel',specialty='berries',
   description='Проводник по ягодникам и ореховым рощам: быстрее на 20% и дополнительная лесная находка.'),
 'lumberjack':dict(id='lumberjack',name='Лесоруб Степан',cost=180,level=5,role='guide',icon='helper_lumberjack',specialty='wood',bonus=1,
   description='Знает лес и умеет обращаться с бензопилой: проведёт по Лесной тропе быстрее и с запасом брёвен, а на делянке даст пилу тебе или напилит сам.'),
}
SHIFTS={
 'short':dict(id='short',name='На полчаса',seconds=1800,actions=12,cost=4),
 'day':dict(id='day',name='На два часа',seconds=7200,actions=36,cost=10),
 'night':dict(id='night',name='На восемь часов',seconds=28800,actions=96,cost=22),
}
ROUTES={
 'timber_path':dict(id='timber_path',name='Лесная тропа',description='Собери древесину для причала.',level=1,seconds=300,cost=4,inputs={},outputs={'wood':4},xp=6,specialty='wood',icon='wood'),
 'mushroom_wood':dict(id='mushroom_wood',name='Грибная опушка',description='Мягкий мох, пеньки и первые белые грибы.',level=1,seconds=300,cost=4,inputs={},outputs={'mushroom':3,'chanterelle':1},xp=8,specialty='mushrooms',icon='mushroom'),
 'berry_edge':dict(id='berry_edge',name='Ягодная поляна',description='Земляника на солнышке, ежевика у старого забора.',level=1,seconds=600,cost=6,inputs={},outputs={'wildberry':4,'blackberry':1},xp=10,specialty='berries',icon='wildberry'),
 'herb_meadow':dict(id='herb_meadow',name='Луг четырёх стихий',description='На тропинке кто-то оставил страницу необычного атласа.',level=2,seconds=1200,cost=8,inputs={'carrot':1},outputs={'herbs':4,'wildberry':2},xp=15,specialty='herbs',icon='herbs',secret='atlas'),
 'old_grove':dict(id='old_grove',name='Ореховая роща',description='Долгая спокойная прогулка с корзиной орехов и грибов.',level=3,seconds=7200,cost=14,inputs={'bread':1},outputs={'hazelnut':6,'mushroom':4,'blackberry':3},xp=28,specialty='berries',icon='hazelnut'),
 'night_glade':dict(id='night_glade',name='Тропа Ночного города',description='Город спит. У калитки — конверт с совиной печатью. Без опасностей и потерь.',level=3,seconds=3600,cost=12,inputs={'oat_cookie':1},outputs={'chanterelle':8,'herbs':3},xp=22,specialty='mushrooms',icon='night',secret='night'),
 'logging_plot':dict(id='logging_plot',name='Делянка',description='Старый ельник под вырубку. Степан даёт пилу и показывает, куда валить.',level=6,seconds=1200,cost=12,inputs={'bread':1},outputs={'wood':10},xp=18,specialty='wood',icon='logging_plot',helper='lumberjack',guide_bonus=False,game='fell'),
}
# Fishing shares the two activity slots and guide rules with woodland trips.
# Its own category and completion counter keep fish out of the forest quest.
FISHING_LEVEL = 3
for route in ROUTES.values():
    route.update(kind='forest', category='forest')
for i,n,p,col in [
 ('crucian','Карась',18,'#c1a86c'),
 ('perch','Окунь',26,'#93ad82'),
 ('pike','Щука',44,'#839c89'),
]:
    ITEMS[i]=dict(id=i,name=n,price=p,color=col,kind='fish')
ROUTES.update({
 'pond_bank':dict(id='pond_bank',name='Тихий пруд',description='Караси у камышей. Возьми немного зерна для прикормки.',kind='fishing',category='fishing',level=3,seconds=600,cost=6,inputs={'wheat':1},outputs={'crucian':3},xp=10,specialty='fishing',icon='crucian'),
 'lake_inlet':dict(id='lake_inlet',name='Озёрная заводь',description='Окуни и караси в спокойной воде. Хлеб пригодится для прикормки.',kind='fishing',category='fishing',level=5,seconds=1800,cost=10,inputs={'bread':1},outputs={'perch':3,'crucian':2},xp=16,specialty='fishing',icon='perch'),
 'river_bend':dict(id='river_bend',name='Речной поворот',description='Долгая рыбалка на щуку и окуня. Не забудь кукурузную прикормку.',kind='fishing',category='fishing',level=8,seconds=3600,cost=14,inputs={'corn':2},outputs={'pike':2,'perch':3},xp=24,specialty='fishing',icon='pike'),
})


def route_level(route):
    """The same unlock threshold is used by starting trips and generating orders."""
    return max(route['level'], FISHING_LEVEL) if route.get('kind') == 'fishing' else route['level']


def trip_kind(trip):
    """Legacy trips have no kind; derive it from their unchanged route IDs."""
    return trip.get('kind', ROUTES.get(trip['route'], {}).get('kind', 'forest'))


SECRETS={
 'elements':dict(id='elements',name='Четыре стихии — одна грядка',world='Алхимия',hint='Вырасти и собери четыре разных культуры.',text='Земля, вода, воздух и огонь солнца. Филиныч называет это агрономией, а атлас — первым рецептом.',decor='elements_stone',icon='elements'),
 'atlas':dict(id='atlas',name='Страница маленьких чудес',world='Алхимия',hint='Вернись с Луга четырёх стихий.',text='Между травами нашлась страница Атласа маленьких чудес. На полях приписка: «Гриб плюс чайник — ещё не рецепт».',decor='alchemist_table',icon='alchemy'),
 'night':dict(id='night',name='Город спит — фермер не спит',world='Мафия',hint='Прогуляйся по тропе Ночного города.',text='В конверте — приглашение в Ночной город. Никаких настоящих ролей: только фонарь и подозрительно вежливый гусь.',decor='night_lantern',icon='night'),
 'detective':dict(id='detective',name='Дело о пропавшей булочке',world='Мафия',hint='После трёх заказов выполни поручение в кабинете находок.',text='Детектив допросил пугало. Оно молчало, но на шляпе обнаружилась крошка. Дело закрыто: завтрак доставлен.',decor='detective_scarecrow',icon='detective'),
}
LEVELS += [13500,17200,21600,26600,32400,39000,46500,55000,64500,75000,86600,99400,113500,129000,146000]
# r9 (stage 12): levels 31-50 are appended on top; thresholds of levels 1-30 never change, so level(xp) never drops.
LEVELS += [165600,188100,214000,243700,277900,313500,350500,389000,429000,470600,513900,558900,605700,654400,705000,757600,812400,869300,928500,990100]
# «Призвания» (docs/tasks/FARM_CALLINGS.md, owner decision 2026-12-13): levels 51-100, every step 4 % longer than the one before.
# Everything the farm's tables derive from the level (income reference, orders, upkeep, land gates) stops at FARM_TOP: level()
# is that table level, full_level() the one shown to the player and used by the XP curve and the feathers.
FARM_TOP=50
LEVEL_TOP=100
LEVEL_STEP_PCT=4
def _level_tail():
    out,step=[],LEVELS[-1]-LEVELS[-2]
    for _ in range(LEVEL_TOP-FARM_TOP):
        step=step*(100+LEVEL_STEP_PCT)//100
        out.append((out[-1] if out else LEVELS[-1])+step)
    return out
LEVELS += _level_tail()
QUESTS += [
 dict(id='q11',name='Корзинка лесника',text='Вернись из трёх лесных вылазок.',stat='forages',goal=3,coins=55,xp=20),
 dict(id='q12',name='Работа спорится',text='Пусть помощники выполнят двенадцать полезных действий.',stat='automation',goal=12,coins=45,xp=20),
 dict(id='q13',name='Механизация с душой',text='Соверши три рейса на тракторе или комбайне.',stat='machine_runs',goal=3,coins=65,xp=25),
 dict(id='q14',name='Небольшие чудеса',text='Открой две пасхалки соседних миров.',stat='secrets',goal=2,coins=0,xp=30),
 dict(id='q15',name='Первый улов',text='Забери улов с трёх законченных рыбалок.',stat='fishing_trips',goal=3,coins=55,xp=20),
]

# Land expansion: every step opens two more rows and columns. LAND_STEPS[i] is the step that grows the
# plot FROM the previous size TO step['size']; first two steps keep the original prices and need no level.
# Owner decision 2026-10-14: no hard limit of expansions - beyond 20 x 20 a step only gets dearer (until the farm is turned
# into an "agroholding": a separate future transition, NOT implemented - see docs/tasks/FARM_LAND_PROGRESSION.md, variant A).
LAND_START=8
LAND_TABLE=(
 dict(size=10,cost=300,level=1),
 dict(size=12,cost=600,level=1),
 dict(size=14,cost=2500,level=6),
 dict(size=16,cost=6000,level=9),
 dict(size=18,cost=14000,level=13),
 dict(size=20,cost=25000,level=18),
)
LAND_TABLE_END=LAND_TABLE[-1]['size']   # the saved table never changes: prices of sizes 10..20 are fixed
LAND_CEILING=60                         # technical sanity bound (rendering, state size), not a game rule

def _nice(v):
    """Round a positive integer to 3 significant digits (half up) so tail prices look designed."""
    step=10**max(0,len(str(v))-3)
    return (v+step//2)//step*step

LAND_SOFT_FROM=28                       # E27 (2026-10-29): from 28x28 the price follows 26x26 * (s/26)^4 instead of 25000 * (s/20)^6
LAND_SOFT_BASE=26

def _tail_step(size):
    n=(size-LAND_TABLE_END)//2
    # cost = 25000*(s/20)^6 in exact integers up to 26x26, then C26*(s/26)^4; the gate climbs 5 levels per step and stops at the last level (50)
    old=_nice(LAND_TABLE[-1]['cost']*size**6//LAND_TABLE_END**6)
    cost=old if size<LAND_SOFT_FROM else _nice(_tail_step_cost(LAND_SOFT_BASE)*size**4//LAND_SOFT_BASE**4)
    return dict(size=size,cost=cost,level=min(FARM_TOP,LAND_TABLE[-1]['level']+5*n))

def _tail_step_cost(size):
    return _nice(LAND_TABLE[-1]['cost']*size**6//LAND_TABLE_END**6)

LAND_TAIL=tuple(_tail_step(sz) for sz in range(LAND_TABLE_END+2,LAND_CEILING+1,2))
LAND_STEPS=LAND_TABLE+LAND_TAIL
LAND_SIZES=frozenset({LAND_START,*(s['size'] for s in LAND_STEPS)})
LAND_MAX=LAND_STEPS[-1]['size']

# Everything that depends on "which sizes exist" goes through land_step / is_land_size / land_bound / plot_upkeep / plot_limit /
# object_limit. After LAND_MAX land_step() is None ('max_land'): that is the hook for the future agroholding transition.
def land_step(size):
    """The step that expands a plot of ``size``, or None when it is already the maximum (or size is invalid)."""
    return next((s for s in LAND_STEPS if s['size']==size+2),None) if size in LAND_SIZES else None

def is_land_size(size):
    return size in LAND_SIZES

def land_bound():
    return LAND_MAX

def full_level(xp):
    """The player's level, 1..LEVEL_TOP: shown on screen, drives the XP curve, the feathers and the callings."""
    return max(i+1 for i,x in enumerate(LEVELS) if xp>=x)

def level(xp):
    """The level the farm's tables read (gates, income reference, orders, upkeep): the full level, at most FARM_TOP."""
    return min(FARM_TOP,full_level(xp))

# Expansion r6: building upgrades 1 -> 3 (additive; no existing row changes).
# Production workshops: -15% recipe time per level (x1 / x.85 / x.70) and the queue keeps its older
# "2 + level" slots (3 / 4 / 5). Animal houses: capacity x1 / x2 / x3 (feed and product both scale) while the
# cycle grows only x1 / x1.6 / x2.2, i.e. +25% / +36% net per hour and far fewer visits. The barn (склад) has
# no capacity limit, so its upgrades raise the price of «Продать» by +5% / +10%.
# Upgrade price = coins (share of the building price, with a floor) + a few farm goods, level-gated.
MAX_BUILDING_LEVEL = 3
UPGRADE_BASE_COST = 400  # for the barn, which cannot be bought and has no BUILDINGS row
UPGRADES = {
    2: dict(level=4, coin_factor=.5, coin_min=200, items={'hay': 4, 'flour': 4}),
    3: dict(level=8, coin_factor=1.0, coin_min=500, items={'cheese': 2, 'linen': 2}),
}
RECIPE_SPEED = {1: 1.0, 2: .85, 3: .70}
ANIMAL_CAPACITY = {1: dict(mult=1, time=1.0), 2: dict(mult=2, time=1.6), 3: dict(mult=3, time=2.2)}
BARN_SELL_BONUS = {1: 0, 2: 5, 3: 10}  # percent on top of the item price


def upgrade_kind(building_type):
    """'workshop' | 'animals' | 'barn' | 'compost' | None (not upgradable)."""
    if building_type == 'barn':
        return 'barn'
    if building_type == 'compost_heap':
        return 'compost'
    if any(r['building'] == building_type for r in RECIPES.values()):
        return 'workshop'
    if any(a['building'] == building_type for a in ANIMALS.values()):
        return 'animals'
    return None


def upgrade_cost(building_type, to_level):
    """Coins, goods and player level needed to raise a building to ``to_level`` (2..3), or None."""
    spec = UPGRADES.get(to_level)
    kind = upgrade_kind(building_type)
    if spec is None or kind is None or (kind == 'compost' and to_level != COMPOST_UPGRADE_LEVEL):
        return None
    base = BUILDINGS[building_type]['cost'] if building_type in BUILDINGS else UPGRADE_BASE_COST
    coins = max(spec['coin_min'], int(round(base * spec['coin_factor'] / 10.0)) * 10)
    return dict(coins=coins, items=dict(spec['items']), level=spec['level'])


def upgrade_coins(building_type, to_level):
    """Historical upgrade cost for demolition refunds, including level 3 compost heaps."""
    spec = UPGRADES.get(to_level)
    if spec is None or building_type not in BUILDINGS and building_type != 'barn':
        return 0
    base = BUILDINGS[building_type]['cost'] if building_type in BUILDINGS else UPGRADE_BASE_COST
    return max(spec['coin_min'], int(round(base * spec['coin_factor'] / 10.0)) * 10)


def effective_level(raw):
    """Objects saved before r6 have no level (= 1); a legacy level 4 keeps the top effects."""
    return max(1, min(MAX_BUILDING_LEVEL, raw if type(raw) is int else 1))


def queue_slots(raw):
    return min(6, 2 + (raw if type(raw) is int and raw >= 1 else 1))


def animal_batch(spec, raw_level):
    """(inputs, outputs, seconds) of one feeding for a house of this level."""
    cap = ANIMAL_CAPACITY[effective_level(raw_level)]
    m = cap['mult']
    return ({k: q * m for k, q in spec['inputs'].items()}, {k: q * m for k, q in spec['outputs'].items()},
            spec['seconds'] * cap['time'])


ANIMAL_XP_LEGACY = 5  # reward of a batch that was started before r9 stage 13 (no 'xp' in animal_job)


def animal_xp(spec, raw_level):
    """XP of one collected batch: a quarter of the added value of the base batch, times the house multiplier."""
    v_out = sum(ITEMS[k]['price'] * q for k, q in spec['outputs'].items())
    v_in = sum(ITEMS[k]['price'] * q for k, q in spec['inputs'].items())
    return max(2, (v_out - v_in) // 4) * ANIMAL_CAPACITY[effective_level(raw_level)]['mult']


# Expansion r7: helpers and automation for a big farm (additive; no existing row changes).
# A helper does exactly what the owner could do by hand (same transitions, same yields, no bonuses) in a rectangular
# zone, one action per 30 seconds, until the paid time or quota ends. The wage per action is a few coins: it buys
# taps and offline continuity, never extra income. A paid shift never renews and never takes coins by itself.
HELPERS.update({
 'fox_picker':dict(id='fox_picker',name='Лиса Урожайка',cost=150,level=5,role='harvest',icon='helper_fox',
   description='Собирает любые созревшие культуры в своей зоне и складывает урожай на склад. Заново не сажает.'),
 'hamster_reaper':dict(id='hamster_reaper',name='Хомяк Жнец',cost=260,level=11,role='harvest',icon='helper_hamster',
   description='Второй сборщик урожая: назначь ему другой край фермы, и две зоны убираются одновременно.'),
 'cat_keeper':dict(id='cat_keeper',name='Кошка Хозяюшка',cost=160,level=7,role='animals',icon='helper_cat',
   description='Кормит животных в своей зоне и забирает их продукцию. Без корма на складе спокойно ждёт.'),
 'beaver_artisan':dict(id='beaver_artisan',name='Бобёр Мастер',cost=170,level=6,role='craft',icon='helper_beaver',
   description='Забирает готовое в мастерских своей зоны и повторяет запомненные рецепты, пока хватает сырья и смены.'),
 'badger_artisan':dict(id='badger_artisan',name='Барсук Подмастерье',cost=240,level=10,role='craft',icon='helper_badger',
   description='Второй мастер для другой части фермы: повторяет запомненные рецепты мастерских своей зоны.'),
 'beaver_artisan_2':dict(id='beaver_artisan_2',name='Бобёр Подмастерье',cost=360,level=14,role='craft',icon='helper_beaver',
   description='Ещё один мастер для отдельной зоны: забирает готовое и повторяет запомненные рецепты, пока хватает сырья и смены.'),
 'badger_artisan_2':dict(id='badger_artisan_2',name='Барсук Старший',cost=600,level=20,role='craft',icon='helper_badger',
   description='Четвёртый мастер для своей зоны: забирает готовое и повторяет запомненные рецепты, пока хватает сырья и смены.'),
})
SHIFTS.update({
 'estate':dict(id='estate',name='На восемь часов · большая ферма',seconds=28800,actions=240,cost=48,level=8),
 'manor':dict(id='manor',name='На восемь часов · поместье',seconds=28800,actions=480,cost=90,level=14),
})
MAX_SHIFT_ACTIONS=max(p['actions'] for p in SHIFTS.values())
SHIFT_INTERVAL=30  # seconds between two actions of one worker
ROLE_LABELS={'water':'поливает','roots':'корнеплоды','production':'забирает из мастерских','animals':'кормит и собирает',
             'harvest':'собирает урожай','craft':'мастерские: забрать и повторить','guard':'сторожит ферму'}
GROUPS=('plots','animals','workshops')
# Bigger land earns more beds and objects. The old fixed caps (24 beds / 80 objects) fit the 8 x 8 start only.
PLOT_LIMITS={8:24,10:32,12:42,14:54,16:68,18:84,20:120}
OBJECT_LIMITS={8:80,10:92,12:108,14:126,16:146,18:168,20:200}
# Beyond 20 x 20 land is room for buildings, decor and fields rather than for beds (more beds would shorten the ~90-day
# game by ~40%): +5 beds per step, objects keep growing with the area (+0.4 per new cell).
for _s in range(LAND_TABLE_END+2,LAND_CEILING+1,2):
    PLOT_LIMITS[_s]=PLOT_LIMITS[LAND_TABLE_END]+5*((_s-LAND_TABLE_END)//2)
    OBJECT_LIMITS[_s]=OBJECT_LIMITS[LAND_TABLE_END]+2*(_s*_s-LAND_TABLE_END**2)//5


def plot_limit(size):
    return PLOT_LIMITS.get(size,24)


def object_limit(size):
    return OBJECT_LIMITS.get(size,80)


# Expansion r8: residents' reputation, the caravan (big order) and daily contracts. Additive only.
# Extra income of all three systems stays below ~25% of a lower-bound active player's income (see qw_farm/market.py).
REP_NAMES=['Прохожий','Знакомый','Приятель','Друг','Близкий друг','Лучший друг']
REP_POINTS=[0,2,5,10,18,30]          # delivered orders needed for each level
REP_BONUS=5                          # percent of coins/XP per level (max 25)
REP_SPECIAL_LEVEL=2                  # from «Приятель» a resident asks for favourite goods
NPC_TASTES={
 'Филиныч':('tea','mint_tea','jam','honey','pie','cherry_tincture','coffee_beans','espresso'),
 'Агата':('bouquet','pie','gingerbread','berry_jam','bread','charlotte'),
 'Почтальон Ёж':('mushroom_soup','chanterelle','hazelnut','wildberry','pancake','dried_apples'),
 'Механик Крот':('soup','potato','vegetable_stew','bread','pickles','pear_kvass'),
 'Кошка Кая':('milk','cheese','omelet','berry_milk','goat_cheese','latte'),
 'Кошка Соня':('pillow','down_blanket','scarf','mohair_plaid','mittens','wool_plaid','down_shawl','quilt','silk_quilt',
               'cotton_yarn','chintz','shirt','sundress'),
 'Суслик Игорь':('sunflower','oat_cookie','porridge','corn','pumpkin','prunes','dried_apricot'),
 'Неведома Зверушка':('truffle','saffron','lavender','peacock_feather','truffle_tart','apricot_five_star'),
 'Медведь Пух':('berry_charge','honey_charge','forest_charge','honey','gingerbread','mead_zero'),
}
# Residents who order a themed product most of the time (only goods reachable for the player count; see domain.make_order)
NPC_SIGNATURE={'Медведь Пух':('berry_charge','honey_charge','forest_charge'),
 'Кошка Соня':('pillow','mittens','scarf','socks','wool_plaid','down_shawl','quilt','mohair_plaid','down_blanket','silk_quilt')}
SIGNATURE_PCT=70
NPC_SIGNATURE_PCT={'Кошка Соня':50}   # share of a resident's orders that ask for the signature theme; others use SIGNATURE_PCT
SIGNATURE_MAX_VALUE=1500             # a signature order with price * qty above this asks for one piece (as market.special_needs)
MARKET=dict(
 rep_names=REP_NAMES,rep_points=REP_POINTS,rep_bonus=REP_BONUS,special_level=REP_SPECIAL_LEVEL,special_bonus=20,
 tastes={k:list(v) for k,v in NPC_TASTES.items()},
 village_quests=VILLAGE_QUESTS,
 caravan=dict(level=10,min_hours=12,max_hours=24,cooldown_hours=24,premium=45,xp_div=5,decor_chance=15,
              decor=['flowerbed','bench','lantern','scarecrow','basket'],value_share=8,rep_points=3),
 contracts=dict(count=3,level=2,streak_step=4,streak_max=5,tz_offset=10800),
)

def public_catalog(upkeep_config=None):
    from .upkeep_config import defaults as upkeep_defaults, land_plot_rate, validate_values
    configured = validate_values({**upkeep_defaults(), **{
        key: value for key, value in (upkeep_config or {}).items()
        if key in upkeep_defaults()
    }})
    economy_catalog = dict(
        income_ref=INCOME_REF_BANDS,
        upkeep_level=configured['upkeep_level'],
        plot_upkeep={size: land_plot_rate(size, configured) for size in LAND_SIZES},
        upkeep_pct=UPKEEP_PCT,
        land_rate_pct=configured['land_rate_pct'],
        building_rate_pct=configured['building_rate_pct'],
        field_upkeep=configured['field_per_hectare'],
        field_per_hectare=configured['field_per_hectare'],
        tree_rate_per_extra_tree=configured['tree_rate_per_extra_tree'],
        upkeep_revision=int((upkeep_config or {}).get('revision', 0)),
        debt_slow=[DEBT_SLOW,DEBT_SLOW_DEN], fund_level=FUND_LEVEL, season_days=SEASON_DAYS,
        fund_tiers=FUND_TIERS,tier_text=FUND_REWARD_TEXT,markup=FUND_MARKUP,
        min_share_pct=MIN_SHARE_PCT,discount_pct=TIER_DISCOUNT_PCT,
        feast=[FEAST_DAYS,FEAST_PCT],rush=[RUSH_DAYS,RUSH_PCT],decor_tiers=DECOR_TIERS,decor_shop=DECOR_SHOP,
        reward_decor=REWARD_DECOR,
    )
    extensions = {}
    if PLANTATIONS_WIRED:
        from . import plantations
        extensions['plantations'] = plantations.public_catalog()
    from . import kombinat
    extensions['kombinat'] = kombinat.rules()       # «Заводская слобода»: lines, boxes, разряды, the callings' bonuses
    from .decor_buffs import BUFFS as decor_buffs   # every decor's own buff (decor_buffs.py)
    return deepcopy(dict(**extensions,decor_buffs=decor_buffs,home_projects=HOME_PROJECTS,version=VERSION,economy=economy_catalog,invite=INVITE,market=MARKET,lessons=LESSONS,merchant=merchant_catalog(),orchard=orchard_catalog(),crops={**CROPS,**{c['id']:dict(id=c['id'],name=c['name'],cost=0,seconds=c['seconds'],yield_qty=c['yield_qty'],price=ITEMS[c['id']]['price'],xp=c['xp'],level=c['level'],color=c['color'],exotic=True,seed=c['seed']) for c in EXOTIC_CROPS.values()}},crop_classes=dict(slow=CROP_CLASS_SLOW,long=CROP_CLASS_LONG),items=ITEMS,buildings=BUILDINGS,recipes=RECIPES,animals=ANIMALS,levels=LEVELS,quests=QUESTS,workshop_goals=WORKSHOP_GOALS,equipment=EQUIPMENT,fields=field_catalog(configured['field_per_hectare']),helpers=HELPERS,shifts=SHIFTS,automation=dict(roles=ROLE_LABELS,groups=list(GROUPS),interval=SHIFT_INTERVAL,plot_limits=PLOT_LIMITS,object_limits=OBJECT_LIMITS),routes=ROUTES,secrets=SECRETS,callings=CALLINGS,land=dict(start=LAND_START,max=LAND_MAX,steps=LAND_STEPS),upgrades=dict(max=MAX_BUILDING_LEVEL,levels=UPGRADES,recipe_speed=RECIPE_SPEED,animal=ANIMAL_CAPACITY,barn_bonus=BARN_SELL_BONUS,base_cost=UPGRADE_BASE_COST,costs={t:{str(n):upgrade_cost(t,n) for n in UPGRADES} for t in {*(r['building'] for r in RECIPES.values()),*(a['building'] for a in ANIMALS.values()),'barn'}},kinds={t:upgrade_kind(t) for t in {*(r['building'] for r in RECIPES.values()),*(a['building'] for a in ANIMALS.values()),'barn'}})))

def validate():
    for r in RECIPES.values():
        assert r['building'] in BUILDINGS and r['seconds']>0
        assert set(r['inputs'])|set(r['outputs']) <= set(ITEMS)
        assert all(type(n) is int and n>0 for n in [*r['inputs'].values(),*r['outputs'].values()])
        assert sum(ITEMS[k]['price']*q for k,q in r['outputs'].items()) >= sum(ITEMS[k]['price']*q for k,q in r['inputs'].items()), r['id']
    for a in ANIMALS.values():
        assert a['building'] in BUILDINGS and set(a['inputs'])|set(a['outputs']) <= set(ITEMS)
    for r in ROUTES.values():
        assert r['seconds'] > 0 and set(r['inputs'])|set(r['outputs']) <= set(ITEMS)
        assert all(type(q) is int and q>0 for q in r['outputs'].values())
        assert r['kind'] in {'forest', 'fishing', 'expedition', 'land'} and r['category'] == r['kind']
        assert (r['kind'] == 'land') == bool(r.get('land')) and (r['kind'] != 'land' or (
            ROUTES[r['land']]['kind'] == 'expedition' and r['level'] >= ROUTES[r['land']]['level'] and r.get('game') in {'weave', 'root', 'pack', 'split', 'shoal', 'herd', 'cones', 'stars'}))
        assert (r['kind'] == 'expedition') == (r.get('game') == 'trek') and bool(r.get('joint')) >= (r.get('game') == 'pack')
        assert not r.get('joint') or (r['kind'] == 'expedition' or r.get('game') == 'pack') and all(
            q % 2 == 0 for q in [*r['inputs'].values(), *r['outputs'].values(), r['cost']])           # halves
        if r['kind'] == 'expedition':
            assert r['level'] >= EXPEDITION_LEVEL and 8 * 3600 <= r['seconds'] <= 24 * 3600 and set(r['inputs']) == {'bread', 'cheese', 'tea'}
            assert ITEMS[r['rare']]['kind'] == 'find'
        assert not r.get('helper') or (r['helper'] in HELPERS and HELPERS[r['helper']]['role'] == 'guide' and r['kind'] == 'forest')
        if r['kind'] == 'fishing':
            assert r['level'] >= FISHING_LEVEL and not r.get('secret')
            assert all(ITEMS[k]['kind'] == 'fish' for k in r['outputs'])
    assert all(h['role'] in ROLE_LABELS or h['role']=='guide' for h in HELPERS.values())
    assert all(p['actions']>0 and p['seconds']>0 and p['cost']>0 for p in SHIFTS.values())
    assert len(CALLINGS)==9 and len({c['id'] for c in CALLINGS})==9 and all(len(c['titles'])==4 for c in CALLINGS)
    assert set(CALLING_CRAFT)<={r['building'] for r in RECIPES.values()} and set(CALLING_CRAFT.values())<={c['id'] for c in CALLINGS}
    assert len(LEVELS)==LEVEL_TOP and LEVELS==sorted(set(LEVELS)) and LEVELS[29]==146000 and LEVELS[FARM_TOP-1]==990100
    assert all(x['decor'] in BUILDINGS for x in SECRETS.values())
    assert set(NPC_TASTES)=={n for n,_ in NPCS} and all(i in ITEMS for v in NPC_TASTES.values() for i in v)
    assert len(REP_NAMES)==len(REP_POINTS) and REP_POINTS==sorted(set(REP_POINTS)) and all(d in BUILDINGS and BUILDINGS[d].get('decor') for d in MARKET['caravan']['decor'])
    return dict(crops=len(CROPS),items=len(ITEMS),recipes=len(RECIPES),buildings=len(BUILDINGS),animals=len(ANIMALS),quests=len(QUESTS),equipment=len(EQUIPMENT),helpers=len(HELPERS),routes=len(ROUTES),secrets=len(SECRETS))
# Expansion r5: second-circle production chains for levels 10-23 (additive; older rows untouched).
# Six new workshops, 21 recipes in 2-3 stage chains (raw -> intermediate -> luxury). Every recipe earns
# roughly 170-430 coins per hour of workshop time (the existing crafts: 48-390), the top luxury tier stays
# below 1.1x the best existing recipe. A whole chain pays ~250-330 per hour of workshop time overall.
for i,n,p,col in [
 ('butter','Сливочное масло',57,'#f0d878'),
 ('nut_paste','Ореховая паста',197,'#a9825a'),
 ('poppy_oil','Маковое масло',341,'#6b5a73'),
 ('grape_juice','Виноградный сок',91,'#7b5f9a'),
 ('melon_nectar','Дынный нектар',169,'#e4c26b'),
 ('cranberry_morse','Клюквенный морс',209,'#b83f4f'),
 ('ajvar','Баклажанная икра',155,'#8b5a4c'),
 ('marinated_mushrooms','Маринованные грибы',92,'#a98b64'),
 ('preserves_set','Набор домашних заготовок',513,'#c9885a'),
 ('smoked_cheese','Копчёный сыр',95,'#c99a57'),
 ('smoked_quail','Копчёные перепелиные яйца',72,'#a9743f'),
 ('smoke_platter','Фермерская тарелка',546,'#b98a58'),
 ('dyed_linen','Крашеное полотно',252,'#8190b8'),
 ('sundress','Льняное платье',746,'#9fb4d6'),
 ('alpaca_coat','Пальто из альпаки',881,'#a9887f'),
 ('croissant','Масляные круассаны',49,'#dca85d'),
 ('grape_jelly','Виноградное желе',157,'#8d6aa8'),
 ('poppy_roll','Маковый рулет',294,'#6f5a6f'),
 ('praline_cake','Ореховый торт',934,'#8a6244'),
 ('pastila','Ягодная пастила',279,'#b4506a'),
 ('saffron_cake','Шафрановый кекс',702,'#e0a93f'),
]:
 ITEMS[i]=dict(id=i,name=n,price=p,color=col,kind='product')
for i,n,c,l in [
 ('oil_press','Маслобойня',1500,10),
 ('juicery','Соковарня',2100,13),
 ('cannery','Консервный цех',2600,14),
 ('smokehouse','Коптильня',3200,15),
 ('tailor','Швейная мастерская',3800,17),
 ('confectionery','Кондитерская',4800,19),
]:
 BUILDINGS[i]=dict(id=i,name=n,cost=c,level=l,w=2,h=2,decor=False)
for i,n,b,inputs,out,t,l in [
 ('butter','Сбить масло','oil_press',{'milk':4},{'butter':2},900,10),
 ('nut_paste','Растереть ореховую пасту','oil_press',{'hazelnut':4,'honey':1},{'nut_paste':1},1200,11),
 ('poppy_oil','Отжать маковое масло','oil_press',{'poppy':3},{'poppy_oil':1},1500,17),
 ('grape_juice','Отжать виноградный сок','juicery',{'grape':2},{'grape_juice':2},600,13),
 ('melon_nectar','Сварить дынный нектар','juicery',{'melon':2,'honey':1},{'melon_nectar':2},900,18),
 ('cranberry_morse','Клюквенный морс','juicery',{'cranberry':3,'honey':1},{'cranberry_morse':2},900,19),
 ('ajvar','Баклажанная икра','cannery',{'eggplant':2,'pepper':2,'tomato':2},{'ajvar':2},1200,14),
 ('marinated_mushrooms','Замариновать грибы','cannery',{'mushroom':4,'herbs':1,'pepper':1},{'marinated_mushrooms':2},900,15),
 ('preserves_set','Собрать набор заготовок','cannery',{'ajvar':1,'marinated_mushrooms':1,'pickles':2},{'preserves_set':1},1800,18),
 ('smoked_cheese','Копчёный сыр','smokehouse',{'cheese':2,'herbs':1},{'smoked_cheese':2},1200,15),
 ('smoked_quail','Копчёные перепелиные яйца','smokehouse',{'quail_egg':6},{'smoked_quail':3},1200,16),
 ('smoke_platter','Фермерская тарелка','smokehouse',{'smoked_cheese':2,'smoked_quail':1,'marinated_mushrooms':1},{'smoke_platter':1},2100,20),
 ('dyed_linen','Покрасить полотно','tailor',{'linen':1,'blueberry':3},{'dyed_linen':1},1500,17),
 ('sundress','Сшить льняное платье','tailor',{'dyed_linen':2,'yarn':1},{'sundress':1},2100,19),
 ('alpaca_coat','Сшить пальто из альпаки','tailor',{'scarf':1,'mohair':2,'dyed_linen':1},{'alpaca_coat':1},3000,22),
 ('croissant','Испечь круассаны','confectionery',{'flour':2,'butter':1,'egg':1},{'croissant':3},900,19),
 ('grape_jelly','Сварить виноградное желе','confectionery',{'grape_juice':2,'honey':1},{'grape_jelly':2},1200,20),
 ('poppy_roll','Маковый рулет','confectionery',{'flour':2,'poppy_oil':1,'butter':1,'honey':1},{'poppy_roll':2},1500,20),
 ('praline_cake','Ореховый торт','confectionery',{'nut_paste':2,'sponge_cake':1,'butter':1},{'praline_cake':1},2400,21),
 ('pastila','Ягодная пастила','confectionery',{'melon_nectar':1,'cranberry_morse':1,'honey':1},{'pastila':2},1500,21),
 ('saffron_cake','Шафрановый кекс','confectionery',{'saffron':2,'butter':1,'flour':2,'egg':2},{'saffron_cake':1},2700,23),
]:
 RECIPES[i]=dict(id=i,name=n,building=b,inputs=inputs,outputs=out,seconds=t,level=l,xp=max(6,t//80))

# ---- r9 stage 14: upkeep, village fund and paid decor (additive; no existing row changes) ----------------------------
# INCOME_REF: active profile net value added before any sinks. L1-19 retain their existing onboarding reference.
# L20+ recalibrated once after progressive orchard rent + edge placement (150 days, historical visit queues, no helpers,
# one field operation per visit), before the workshop law / full queues / helper measurement. Rounded to 1,000 coins.
# Raw L20+ bands: 45,705 / 63,736 / 75,544 / 82,952 / 87,269 / 88,779; FARM_ECONOMY_AUDIT.md.
INCOME_REF_BANDS=((1,4,1100),(5,9,7000),(10,14,13000),(15,19,19000),(20,24,46000),(25,29,64000),(30,34,76000),(35,39,83000),(40,44,87000),(45,50,89000))

def income_ref(lv):
    lv=max(1,min(50,lv))
    return next(v for lo,hi,v in INCOME_REF_BANDS if lo<=lv<=hi)

# Invitations. INCOME_REF at L1-4 is 1100 coins/day, so the inviter reward is ~1.1 days of early income and the invitee bonus
# ~0.4 day on top of the 250 starter coins. The reward needs a real player: the invited farm must reach INVITE['level'].
INVITE=dict(level=3,reward=1200,bonus=400,per_day=3,total=20,fresh_hours=24)

UPKEEP_LEVEL=10                 # upkeep starts here
PLOT_UPKEEP={8:0,10:0,12:2,14:5,16:10,18:18,20:30}   # coins per bed per bill, by land size
for _s in range(LAND_TABLE_END+2,LAND_CEILING+1,2):  # 30*(s/20)^2, rounded
    PLOT_UPKEEP[_s]=(3*_s*_s+20)//40
def plot_upkeep(size):
    return PLOT_UPKEEP.get(size,0)

UPKEEP_PCT=100                  # a building costs ceil(base cost / 100) per bill; the level does not add to it (E27 B1, 2026-10-29)
FIELD_UPKEEP=1000               # per hectare per bill (fields: stage 15; 1500 before E27 F1, 2026-10-29)
DEBT_SLOW,DEBT_SLOW_DEN=6,5     # new timers take x1.2 while upkeep debt is open
FUND_LEVEL=8
SEASON_DAYS=28
FUND_TIERS=(5,15,20,50,80)      # personal scale thresholds in tenths of INCOME_REF(lv): 0.5 / 1.5 / 2 / 5 / 8 (tier 3 was 3.0 before E27 V1)
FUND_MARKUP=125                 # goods count at price x1.25 (percent)
MIN_SHARE_PCT=10                # minimal personal contribution (percent of INCOME_REF) for the common reward
MAX_CONTRIBUTION=10**9
TIER_DISCOUNT_PCT=25            # personal tier 3: upkeep discount until the season ends
FEAST_DAYS,FEAST_PCT=3,10       # "Праздник": +10% XP for 3 days
RUSH_DAYS,RUSH_PCT=3,125        # «Рывок деревни»: the last 3 days of a season a lagging village goal counts contributions x1.25
FUND_REWARD_TEXT={
 1:'Праздничная гирлянда (декор)',
 2:'«Покупатель Сороки»: +1 к лимиту в её визите',
 3:'−25% содержания до конца сезона',
 4:'Ранний доступ к праздничной ярмарке и вертушка',
 5:'Кубок, титул и «Почётный житель сезона»',
}
VILLAGE_GOAL_FLOOR=120000       # the common goal is never lower than this
VILLAGE_ACTIVE_DAYS=14          # an "active" farm acted within this many Moscow days
DECOR_TIERS={1:(8,1000,3000),2:(15,8000,20000),3:(25,40000,90000),4:(35,150000,300000),5:(45,400000,800000)}
DECOR_SHOP=[
 dict(id='dc_birdbath',name='Поилка для птиц',cost=1200,tier=1,w=1,h=1),
 dict(id='dc_hedge',name='Живая изгородь',cost=1800,tier=1,w=1,h=1),
 dict(id='dc_flowercart',name='Цветочная тележка',cost=2600,tier=1,w=1,h=1),
 dict(id='dc_fountain',name='Каменный фонтан',cost=9000,tier=2,w=2,h=2),
 dict(id='dc_gazebo',name='Садовая беседка',cost=14000,tier=2,w=2,h=2),
 dict(id='dc_toy_mill',name='Игрушечная мельница',cost=18000,tier=2,w=1,h=1),
 dict(id='dc_lily_pond',name='Пруд с кувшинками',cost=45000,tier=3,w=2,h=2),
 dict(id='dc_pergola',name='Увитая пергола',cost=65000,tier=3,w=2,h=2),
 dict(id='dc_garden_clock',name='Садовые часы',cost=88000,tier=3,w=1,h=1),
 dict(id='dc_obelisk',name='Резной обелиск',cost=160000,tier=4,w=1,h=1),
 dict(id='dc_crystal_house',name='Хрустальная оранжерея',cost=230000,tier=4,w=2,h=2),
 dict(id='dc_carousel',name='Карусель',cost=295000,tier=4,w=2,h=2),
 dict(id='dc_golden_scarecrow',name='Золотое пугало',cost=420000,tier=5,w=1,h=1),
 dict(id='dc_harvest_monument',name='Памятник урожаю',cost=600000,tier=5,w=2,h=2),
 dict(id='dc_aurora_tree',name='Дерево северного сияния',cost=780000,tier=5,w=2,h=2),
]
REWARD_DECOR=[   # earned, never sold: placed for free once unlocked by the fund
 dict(id='fd_garland',name='Праздничная гирлянда',w=1,h=1,source='Личная шкала фонда, 1-й порог'),
 dict(id='fd_pinwheel',name='Вертушка',w=1,h=1,source='Личная шкала фонда, 4-й порог (анимированный декор)'),
 dict(id='fd_cup',name='Кубок старосты',w=1,h=1,source='Личная шкала фонда, 5-й порог (трофей)'),
 dict(id='fd_banner',name='Знамя деревни',w=1,h=1,source='Общая цель деревни'),
]
for _d in DECOR_SHOP:
    BUILDINGS[_d['id']]=dict(id=_d['id'],name=_d['name'],cost=_d['cost'],level=DECOR_TIERS[_d['tier']][0],w=_d['w'],h=_d['h'],decor=True,tier=_d['tier'])
for _d in REWARD_DECOR:
    BUILDINGS[_d['id']]=dict(id=_d['id'],name=_d['name'],cost=0,level=FUND_LEVEL,w=_d['w'],h=_d['h'],decor=True,reward=True,source=_d['source'])

def validate_economy():
    assert [v for _,_,v in INCOME_REF_BANDS]==sorted(v for _,_,v in INCOME_REF_BANDS) and INCOME_REF_BANDS[0][0]==1 and INCOME_REF_BANDS[-1][1]==50
    assert all(INCOME_REF_BANDS[i][1]+1==INCOME_REF_BANDS[i+1][0] for i in range(len(INCOME_REF_BANDS)-1))
    assert len(FUND_TIERS)==5 and list(FUND_TIERS)==sorted(set(FUND_TIERS)) and set(PLOT_UPKEEP)==set(LAND_SIZES)
    for d in DECOR_SHOP:
        lv,lo,hi=DECOR_TIERS[d['tier']]
        assert lo<=d['cost']<=hi and BUILDINGS[d['id']]['decor'] and not BUILDINGS[d['id']].get('secret')
    assert {d['tier'] for d in DECOR_SHOP}==set(DECOR_TIERS) and len({d['id'] for d in DECOR_SHOP+REWARD_DECOR})==len(DECOR_SHOP)+len(REWARD_DECOR)
    return dict(decor_shop=len(DECOR_SHOP),reward_decor=len(REWARD_DECOR))

validate_economy()

# ---- r9 crops and production rebalance (docs/tasks/FARM_CROPS_R9_DESIGN.md) ---------------------------------------------------
# Prices of existing ITEMS never change; only seed cost, growth time, yield, XP and (lavender) the level of a crop do.
# Plantings, workshop jobs and animal batches store their own parameters and finish by the old ones.
CROP_TUNING_R9 = {   # id: (cost, seconds, yield_qty, xp, level)
 'wheat':(2,30,3,1,1),'carrot':(4,120,3,3,1),'corn':(9,300,3,4,1),'oat':(5,1800,6,8,1),
 'clover':(8,300,4,4,2),'beet':(9,900,3,6,2),'cucumber':(9,1800,3,8,2),
 'strawberry':(7,900,2,6,3),'peas':(10,1800,3,9,3),'rye':(20,3600,5,12,3),'cabbage':(14,14400,6,24,3),
 'basil':(9,900,2,7,4),'tomato':(18,1800,3,10,4),'potato':(17,3600,5,13,4),'raspberry':(15,7200,4,18,4),
 'sunflower':(16,3600,3,14,5),'blueberry':(23,7200,4,19,5),
 'lavender':(26,900,2,7,6),'pumpkin':(23,7200,3,20,6),'flax':(29,14400,6,29,6),
 'rice':(28,28800,8,43,7),'watermelon':(41,43200,6,53,8),'pepper':(26,3600,2,17,9),'eggplant':(58,28800,5,51,10),
 'buckwheat':(28,43200,6,63,11),'mint':(24,900,1,10,12),'grape':(25,7200,2,30,13),'chamomile':(90,43200,6,73,14),
 'hops':(60,28800,4,67,15),'garlic':(22,900,1,13,16),'poppy':(31,900,1,14,17),'melon':(76,7200,2,39,18),
 'cranberry':(43,7200,2,41,19),'saffron':(213,86400,5,122,20),
}
assert set(CROP_TUNING_R9)==set(CROPS)
for _i,(_c,_t,_q,_x,_l) in CROP_TUNING_R9.items():
    CROPS[_i].update(cost=_c,seconds=_t,yield_qty=_q,xp=_x,level=_l)
CROP_CLASS_SLOW=1800     # fast class: seconds < 1800
CROP_CLASS_LONG=14400    # long class (= field crop): seconds >= 14400

def crop_class(seconds):
    return 'fast' if seconds<CROP_CLASS_SLOW else 'medium' if seconds<CROP_CLASS_LONG else 'long'

for i,n,p,col in [
 ('rye_flour','Ржаная мука',34,'#b8a07c'),('borodinsky','Бородинский хлеб',85,'#7a5a3c'),('baton','Батон',65,'#d9a860'),
 ('bagels','Бублики',23,'#d8a466'),('rye_rusks','Ржаные сушки',26,'#a9855a'),('kvass','Хлебный квас',58,'#9a6a3a'),
 ('borscht','Борщ',103,'#b0453f'),('vinaigrette','Винегрет',123,'#a8506a'),('watermelon_jam','Арбузное варенье',138,'#c9566a'),
 ('watermelon_morse','Арбузный морс',61,'#e0707a'),('chamomile_tea','Ромашковый чай',107,'#e8dc9a'),
 ('barrel_pickles','Бочковые соленья',106,'#7a9a5a'),('adjika','Аджика',111,'#c8402f'),
 ('whey','Сыворотка',12,'#e6eadb'),('kefir','Кефир',39,'#eef2f0'),('curd','Творог',79,'#f5f0dc'),('yogurt','Йогурт',58,'#f1dfe6'),
 ('ryazhenka','Ряженка',63,'#e5c79a'),('smetana','Сметана',72,'#f6f1e2'),('whey_drink','Сывороточный напиток',58,'#e9a9b6'),
 ('brynza','Брынза',92,'#f2efe0'),('syrniki','Сырники',114,'#e2b66c'),('aged_cheese','Выдержанный сыр',254,'#d9a741'),
 ('meat','Мясо',100,'#d98a82'),('mince','Фарш',84,'#c9726a'),('sausages','Сосиски',88,'#d2837a'),
 ('mushroom_cutlets','Грибные котлеты',64,'#b5926a'),('doctor_sausage','Докторская колбаса',152,'#e3a0a0'),
 ('cabbage_rolls','Голубцы',168,'#a9bb7a'),('dumplings','Пельмени',102,'#efe3c4'),('cutlets','Котлеты',97,'#c08a5a'),
 ('servelat','Сервелат',165,'#a9553f'),('kulebyaka','Кулебяка',304,'#d9a05a'),
]:
    ITEMS[i]=dict(id=i,name=n,price=p,color=col,kind='product')
for i,n,c,l in [('creamery','Молокозавод',4500,21),('sausage_shop','Колбасный цех',7000,26),('cattle_barn','Хлев',4000,25)]:   # E27 B2: were 6000 / 9000 / 5000
    BUILDINGS[i]=dict(id=i,name=n,cost=c,level=l,w=2,h=2,decor=False)
# calves: hay + feed + a beet -> a batch of meat, like every other animal (~110 coins per hour of cycle net of feed)
ANIMALS['calf']=dict(id='calf',name='Бычки',building='cattle_barn',inputs={'hay':2,'feed':2,'beet':1},outputs={'meat':2},seconds=4800,level=25,cost=2600)

def _xp_r9(b,t):
    if b == 'cellar' and t > 3600:return max(6, int(45 * math.sqrt(t / 3600)))
    if b in ('creamery','sausage_shop','oil_press','juicery','energy_shop','cannery','smokehouse','tailor','confectionery','syrupery','soapery','noodle_shop','dryer','cellar','dyeworks'):return max(6,t//80)
    if b=='mill':return max(1,t//45)
    return max(4,t//90)

_R9_ROWS = [
 ('rye_flour','Смолоть ржаную муку','mill',{'rye':2},{'rye_flour':1},120,3),
 ('borodinsky','Бородинский хлеб','bakery',{'rye_flour':2},{'borodinsky':1},360,3),
 ('baton','Батон','bakery',{'flour':3,'milk':1},{'baton':1},360,4),
 ('bagels','Бублики','bakery',{'flour':2,'egg':1},{'bagels':2},300,4),
 ('rye_rusks','Ржаные сушки','bakery',{'rye_flour':1,'flour':1,'egg':1},{'rye_rusks':3},480,5),
 ('kvass','Хлебный квас','teahouse',{'borodinsky':1},{'kvass':2},600,5),
 ('borscht','Борщ','kitchen',{'beet':2,'cabbage':1,'potato':1,'carrot':1},{'borscht':1},900,4),
 ('vinaigrette','Винегрет','kitchen',{'beet':2,'potato':1,'pickles':1},{'vinaigrette':1},600,4),
 ('watermelon_jam','Арбузное варенье','kitchen',{'watermelon':1,'honey':1},{'watermelon_jam':1},900,8),
 ('watermelon_morse','Арбузный морс','juicery',{'watermelon':2},{'watermelon_morse':2},600,13),
 ('chamomile_tea','Ромашковый чай','teahouse',{'chamomile':2,'honey':1},{'chamomile_tea':2},600,14),
 ('barrel_pickles','Бочковые соленья','cannery',{'cucumber':3,'garlic':1,'herbs':1},{'barrel_pickles':2},1200,16),
 ('adjika','Аджика','cannery',{'tomato':2,'pepper':1,'garlic':1},{'adjika':2},900,16),
 ('kefir','Кефир','dairy',{'milk':3},{'kefir':2},480,6),
 ('curd','Творог','dairy',{'milk':4},{'curd':1,'whey':2},600,6),
 ('yogurt','Йогурт','creamery',{'milk':2,'strawberry':2},{'yogurt':2},600,22),
 ('ryazhenka','Ряженка','creamery',{'milk':3},{'ryazhenka':2},900,23),
 ('smetana','Сметана','creamery',{'milk':4},{'smetana':2},900,23),
 ('whey_drink','Сывороточный напиток','creamery',{'whey':3,'raspberry':2,'honey':1},{'whey_drink':3},600,24),
 ('brynza','Брынза','dairy',{'milk':4,'herbs':1},{'brynza':2},1200,24),
 ('syrniki','Сырники','kitchen',{'curd':2,'flour':1,'egg':1},{'syrniki':2},600,25),
 ('aged_cheese','Выдержанный сыр','dairy',{'cheese':3},{'aged_cheese':2},3600,33),
 ('mince','Фарш','sausage_shop',{'meat':2},{'mince':3},600,26),
 ('sausages','Сосиски','sausage_shop',{'mince':2,'milk':1},{'sausages':3},900,27),
 ('mushroom_cutlets','Грибные котлеты','sausage_shop',{'mushroom':3,'flour':1,'egg':1},{'mushroom_cutlets':2},600,27),
 ('doctor_sausage','Докторская колбаса','sausage_shop',{'mince':2,'egg':1,'milk':1},{'doctor_sausage':2},1200,28),
 ('cabbage_rolls','Голубцы','kitchen',{'mince':2,'cabbage':2,'rice':1},{'cabbage_rolls':2},1200,28),
 ('dumplings','Пельмени','sausage_shop',{'mince':2,'flour':2,'egg':1},{'dumplings':3},1200,29),
 ('cutlets','Котлеты','sausage_shop',{'mince':2,'bread':1,'egg':1},{'cutlets':3},900,30),
 ('servelat','Сервелат','smokehouse',{'sausages':2,'herbs':1},{'servelat':2},1500,31),
 ('kulebyaka','Кулебяка','bakery',{'flour':2,'mince':1,'cabbage':1,'egg':1},{'kulebyaka':1},1800,32),
]
R9_RECIPE_IDS=frozenset(r[0] for r in _R9_ROWS)      # recipes added by r9 (earlier-stage tests describe only their own rows)
R9_ITEM_IDS=frozenset(k for r in _R9_ROWS for k in r[4])|{'meat'}
for i,n,b,inputs,out,t,l in _R9_ROWS:
    RECIPES[i]=dict(id=i,name=n,building=b,inputs=inputs,outputs=out,seconds=t,level=l,xp=_xp_r9(b,t))
# recipe corrections: no recipe asks for more beds than a batch of the long crop gives
RECIPES['linen']['inputs']={'flax':2}
RECIPES['rice_pudding']['inputs']={'rice':2,'milk':1}
RECIPES['hop_wreath'].update(inputs={'hops':2},seconds=1800,xp=max(4,1800//90))

# ---- r9 stage 16: content of levels 17-50 (docs/tasks/FARM_R9_DESIGN.md section 2, FARM_CROPS_R9_DESIGN.md law) -------------
# Crop value law: up to L20 XP = 11 * 1.055^(L-1) * k(t), profit = 4 * XP.  From L21 the XP of NEW content may grow at most +2% per level and
# the profit at most +5% per level (the law is anchored at L20); the pace of the whole game is carried by PACE and the tail of LEVELS, not by crops.
CROP_K = {30: .091, 120: .183, 300: .289, 900: .5, 1800: .707, 3600: 1.0, 7200: 1.414, 14400: 2.0, 28800: 2.83, 43200: 3.3, 86400: 4.0}
CROP_XP_STEP, CROP_PROFIT_STEP = 1.02, 1.05


def crop_law(level, seconds):
    """(xp, profit) of one harvest of a crop of ``level`` that grows ``seconds`` by the corrected value law (the ceiling for L21+)."""
    k = CROP_K[seconds]
    if level <= 20:
        b = 11 * 1.055 ** (level - 1)
        return b * k, 4 * b * k
    b = 11 * 1.055 ** 19
    return b * CROP_XP_STEP ** (level - 20) * k, 4 * b * CROP_PROFIT_STEP ** (level - 20) * k


# <<R16 DATA>>
# Generated by the stage 16 content script; edit the numbers by hand only together with tests/test_farm_content_r9.py.
# id, name, seed cost, seconds, yield, unit value, xp, level, colour
R16_CROP_ROWS = [
 ('zucchini', 'Кабачок', 68, 28800, 5, 68, 68, 18, '#8fb86a'),
 ('beans', 'Фасоль', 76, 43200, 6, 62, 74, 19, '#a9c079'),
 ('currant', 'Смородина', 41, 7200, 2, 105, 42, 21, '#4b3f6b'),
 ('ginger', 'Имбирь', 122, 86400, 5, 123, 122, 22, '#d9b87a'),
 ('broccoli', 'Брокколи', 69, 28800, 5, 69, 68, 23, '#6fa65a'),
 ('turnip', 'Репа', 76, 43200, 6, 63, 74, 24, '#e6d9a8'),
 ('gooseberry', 'Крыжовник', 43, 7200, 2, 108, 42, 26, '#a8c96a'),
 ('barley', 'Ячмень', 125, 86400, 5, 126, 122, 27, '#d7bf74'),
 ('celery', 'Сельдерей', 72, 28800, 5, 71, 68, 28, '#8fc07a'),
 ('apple', 'Яблоня', 75, 43200, 6, 64, 74, 29, '#d9534f'),
 ('cherry', 'Вишня', 45, 7200, 2, 111, 42, 31, '#b3263e'),
 ('millet', 'Просо', 128, 86400, 5, 129, 122, 32, '#e2c35a'),
 ('leek', 'Лук-порей', 70, 28800, 5, 72, 68, 33, '#a7cf8a'),
 ('pear', 'Груша', 79, 43200, 6, 66, 74, 34, '#c6cf5a'),
 ('rosehip', 'Шиповник', 45, 7200, 2, 113, 42, 36, '#d0453c'),
 ('chickpea', 'Нут', 131, 86400, 5, 132, 122, 37, '#d8b878'),
 ('kohlrabi', 'Кольраби', 74, 28800, 5, 74, 68, 38, '#b7d68a'),
 ('plum', 'Слива', 84, 43200, 6, 68, 74, 39, '#6b4a8c'),
 ('sea_buckthorn', 'Облепиха', 46, 7200, 2, 116, 42, 41, '#f09a2a'),
 ('ginseng', 'Женьшень', 133, 86400, 5, 135, 122, 42, '#d8c49a'),
 ('asparagus', 'Спаржа', 77, 28800, 5, 76, 68, 43, '#9bc872'),
 ('apricot', 'Абрикос', 82, 43200, 6, 69, 74, 44, '#f0a64a'),
 ('viburnum', 'Калина', 46, 7200, 2, 118, 42, 46, '#c4232f'),
 ('pomegranate', 'Гранат', 136, 86400, 5, 138, 122, 47, '#b3262f'),
 ('artichoke', 'Артишок', 80, 28800, 5, 78, 68, 48, '#8fae6a'),
 ('peach', 'Персик', 87, 43200, 6, 71, 74, 49, '#f2a07a'),
]
# id, name, unit value, colour (animal goods and recipe outputs)
R16_ITEM_ROWS = [
 ('ostrich_egg', 'Страусиное яйцо', 268, '#efe3c4'),
 ('silk', 'Шёлковая нить', 235, '#efe6f0'),
 ('yak_wool', 'Шерсть яка', 341, '#8a6f5a'),
 ('golden_feather', 'Фазанье перо', 185, '#e4b84a'),
 ('zucchini_fritters', 'Кабачковые оладьи', 100, '#cfa660'),
 ('bean_soup', 'Фасолевый суп', 223, '#c98a5a'),
 ('currant_morse', 'Смородиновый морс', 204, '#5a3f7a'),
 ('ginger_tea', 'Имбирный чай', 170, '#e6c27a'),
 ('broccoli_soup', 'Крем-суп из брокколи', 256, '#8fc27a'),
 ('turnip_pie', 'Пирог «Репка»', 318, '#d9a05a'),
 ('gooseberry_jam', 'Крыжовниковое варенье', 277, '#b6d27a'),
 ('barley_porridge', 'Перловая каша', 202, '#e6d29a'),
 ('celery_salad', 'Салат с сельдереем', 148, '#a7cf8a'),
 ('apple_pie', 'Яблочный пирог', 351, '#d9a05a'),
 ('giant_omelet', 'Гигантский омлет', 133, '#f0d060'),
 ('cherry_dumplings', 'Вареники с вишней', 149, '#f1e4c0'),
 ('millet_porridge', 'Пшённая каша с тыквой', 216, '#e8a94a'),
 ('leek_pie', 'Пирог с луком-пореем', 196, '#d9a05a'),
 ('silk_scarf', 'Шёлковый шарфик', 644, '#efd4e6'),
 ('cherry_syrup', 'Вишнёвый сироп', 289, '#9c1c34'),
 ('pear_compote', 'Грушевый компот', 133, '#dfe39a'),
 ('syrup_set', 'Набор сиропов', 776, '#d9475e'),
 ('rosehip_tea', 'Чай из шиповника', 280, '#e0603c'),
 ('hummus', 'Хумус', 248, '#e6cf9a'),
 ('felt_boots', 'Валенки', 1338, '#a98a6a'),
 ('lavender_soap', 'Лавандовое мыло', 81, '#b8a6dc'),
 ('kohlrabi_salad', 'Салат из кольраби', 146, '#d4e8aa'),
 ('plum_jam', 'Сливовое повидло', 189, '#6b4a8c'),
 ('chamomile_soap', 'Ромашковое мыло', 96, '#f4ecb0'),
 ('plum_cake', 'Сливовый пирог', 386, '#d9a05a'),
 ('honey_candle', 'Медовая свеча', 158, '#e8b84a'),
 ('sea_buckthorn_tea', 'Облепиховый чай', 288, '#f09a2a'),
 ('ginseng_tea', 'Женьшеневый чай', 192, '#c9a86a'),
 ('golden_fan', 'Золотой веер', 823, '#e4b84a'),
 ('noodles', 'Домашняя лапша', 40, '#efd89a'),
 ('asparagus_omelet', 'Омлет со спаржей', 147, '#f0d060'),
 ('noodle_soup', 'Суп с лапшой', 104, '#f0c070'),
 ('apricot_jam', 'Абрикосовое варенье', 196, '#f0a64a'),
 ('broccoli_pasta', 'Паста с брокколи', 206, '#efd89a'),
 ('viburnum_jelly', 'Калиновое желе', 312, '#c4232f'),
 ('pomegranate_juice', 'Гранатовый сок', 174, '#9c1c34'),
 ('artichoke_snack', 'Закуска из артишока', 166, '#b3c98a'),
 ('peach_tart', 'Персиковый тарт', 415, '#f2a07a'),
 ('harvest_cake', 'Торт урожая', 1247, '#f6d8a8'),
]
# id, name, cost, level (workshops, then animal houses)
R16_WORKSHOPS = [('syrupery', 'Сироповарня', 10000, 34), ('soapery', 'Мыловарня', 14000, 38), ('noodle_shop', 'Макаронная мастерская', 18000, 43)]   # E27 B2: were 15000 / 22000 / 30000
R16_HOUSES = [('ostrich_farm', 'Страусиная ферма', 7000, 29), ('silk_house', 'Шёлковый дом', 10000, 33), ('yak_pen', 'Горный загон', 14000, 37), ('pheasantry', 'Фазанник', 20000, 42)]   # E27 B2: were 9000 / 14000 / 22000 / 32000
# id, name, house, inputs, outputs, seconds, level, cost
R16_ANIMAL_ROWS = [
 ('ostrich', 'Страусы', 'ostrich_farm', {'feed': 2, 'hay': 1}, {'ostrich_egg': 1}, 7200, 29, 3000),
 ('silkworm', 'Шелкопряды', 'silk_house', {'hay': 2, 'celery': 1}, {'silk': 2}, 10800, 33, 4500),
 ('yak', 'Яки', 'yak_pen', {'hay': 3, 'barley': 1}, {'yak_wool': 2}, 14400, 37, 7000),
 ('pheasant', 'Золотые фазаны', 'pheasantry', {'feed': 2, 'millet': 1}, {'golden_feather': 3}, 10800, 42, 10000),
]
# id, name, building, inputs, outputs, seconds, level
R16_RECIPE_ROWS = [
 ('zucchini_fritters', 'Кабачковые оладьи', 'kitchen', {'zucchini': 2, 'flour': 1, 'egg': 1}, {'zucchini_fritters': 2}, 600, 18),
 ('bean_soup', 'Фасолевый суп', 'kitchen', {'beans': 2, 'potato': 2, 'carrot': 1}, {'bean_soup': 1}, 900, 19),
 ('currant_morse', 'Смородиновый морс', 'juicery', {'currant': 3, 'honey': 1}, {'currant_morse': 2}, 600, 21),
 ('ginger_tea', 'Имбирный чай', 'teahouse', {'ginger': 2, 'honey': 1}, {'ginger_tea': 2}, 600, 22),
 ('broccoli_soup', 'Крем-суп из брокколи', 'kitchen', {'broccoli': 2, 'potato': 2, 'milk': 1}, {'broccoli_soup': 1}, 900, 23),
 ('turnip_pie', 'Пирог «Репка»', 'bakery', {'flour': 2, 'turnip': 3, 'egg': 1}, {'turnip_pie': 1}, 1200, 24),
 ('gooseberry_jam', 'Крыжовниковое варенье', 'kitchen', {'gooseberry': 4, 'honey': 1}, {'gooseberry_jam': 2}, 900, 26),
 ('barley_porridge', 'Перловая каша', 'kitchen', {'barley': 2, 'milk': 1, 'butter': 1}, {'barley_porridge': 2}, 900, 27),
 ('celery_salad', 'Салат с сельдереем', 'kitchen', {'celery': 2, 'cucumber': 2, 'smetana': 1}, {'celery_salad': 2}, 600, 28),
 ('apple_pie', 'Яблочный пирог', 'bakery', {'flour': 2, 'apple': 2, 'butter': 1, 'egg': 1}, {'apple_pie': 1}, 1500, 29),
 ('giant_omelet', 'Гигантский омлет', 'kitchen', {'ostrich_egg': 1, 'milk': 2, 'herbs': 1}, {'giant_omelet': 3}, 900, 29),
 ('cherry_dumplings', 'Вареники с вишней', 'kitchen', {'cherry': 3, 'flour': 2, 'egg': 1}, {'cherry_dumplings': 3}, 900, 31),
 ('millet_porridge', 'Пшённая каша с тыквой', 'kitchen', {'millet': 2, 'pumpkin': 2, 'milk': 1}, {'millet_porridge': 2}, 900, 32),
 ('leek_pie', 'Пирог с луком-пореем', 'bakery', {'flour': 2, 'leek': 2, 'smetana': 1, 'egg': 1}, {'leek_pie': 2}, 1500, 33),
 ('silk_scarf', 'Шёлковый шарфик', 'tailor', {'silk': 2}, {'silk_scarf': 1}, 1800, 33),
 ('cherry_syrup', 'Вишнёвый сироп', 'syrupery', {'cherry': 4, 'honey': 1}, {'cherry_syrup': 2}, 900, 34),
 ('pear_compote', 'Грушевый компот', 'syrupery', {'pear': 2, 'honey': 1}, {'pear_compote': 2}, 900, 34),
 ('syrup_set', 'Набор сиропов', 'syrupery', {'cherry_syrup': 1, 'pear_compote': 1, 'currant_morse': 1}, {'syrup_set': 1}, 1500, 35),
 ('rosehip_tea', 'Чай из шиповника', 'teahouse', {'rosehip': 4, 'honey': 1}, {'rosehip_tea': 2}, 600, 36),
 ('hummus', 'Хумус', 'kitchen', {'chickpea': 2, 'oil': 1, 'garlic': 1}, {'hummus': 2}, 900, 37),
 ('felt_boots', 'Валенки', 'tailor', {'yak_wool': 3, 'yarn': 1}, {'felt_boots': 1}, 2400, 37),
 ('lavender_soap', 'Лавандовое мыло', 'soapery', {'lavender': 3, 'oil': 1}, {'lavender_soap': 3}, 900, 38),
 ('kohlrabi_salad', 'Салат из кольраби', 'kitchen', {'kohlrabi': 2, 'carrot': 2, 'smetana': 1}, {'kohlrabi_salad': 2}, 600, 38),
 ('plum_jam', 'Сливовое повидло', 'kitchen', {'plum': 3, 'honey': 1}, {'plum_jam': 2}, 1200, 39),
 ('chamomile_soap', 'Ромашковое мыло', 'soapery', {'chamomile': 2, 'oil': 1}, {'chamomile_soap': 3}, 900, 39),
 ('plum_cake', 'Сливовый пирог', 'bakery', {'flour': 2, 'plum': 2, 'butter': 1, 'egg': 1}, {'plum_cake': 1}, 1500, 40),
 ('honey_candle', 'Медовая свеча', 'soapery', {'honey': 2, 'linen': 1}, {'honey_candle': 2}, 1200, 40),
 ('sea_buckthorn_tea', 'Облепиховый чай', 'teahouse', {'sea_buckthorn': 4, 'honey': 1}, {'sea_buckthorn_tea': 2}, 600, 41),
 ('ginseng_tea', 'Женьшеневый чай', 'teahouse', {'ginseng': 2, 'honey': 1}, {'ginseng_tea': 2}, 600, 42),
 ('golden_fan', 'Золотой веер', 'loom', {'golden_feather': 3}, {'golden_fan': 1}, 2400, 42),
 ('noodles', 'Домашняя лапша', 'noodle_shop', {'flour': 3, 'egg': 2}, {'noodles': 3}, 600, 43),
 ('asparagus_omelet', 'Омлет со спаржей', 'kitchen', {'asparagus': 2, 'egg': 2, 'milk': 1}, {'asparagus_omelet': 2}, 900, 43),
 ('noodle_soup', 'Суп с лапшой', 'noodle_shop', {'noodles': 2, 'carrot': 2, 'herbs': 1}, {'noodle_soup': 2}, 900, 44),
 ('apricot_jam', 'Абрикосовое варенье', 'kitchen', {'apricot': 3, 'honey': 1}, {'apricot_jam': 2}, 1200, 44),
 ('broccoli_pasta', 'Паста с брокколи', 'noodle_shop', {'noodles': 2, 'broccoli': 2, 'cheese': 1}, {'broccoli_pasta': 2}, 1200, 45),
 ('viburnum_jelly', 'Калиновое желе', 'confectionery', {'viburnum': 4, 'honey': 1}, {'viburnum_jelly': 2}, 900, 46),
 ('pomegranate_juice', 'Гранатовый сок', 'juicery', {'pomegranate': 2}, {'pomegranate_juice': 2}, 600, 47),
 ('artichoke_snack', 'Закуска из артишока', 'kitchen', {'artichoke': 2, 'cheese': 1, 'herbs': 1}, {'artichoke_snack': 2}, 900, 48),
 ('peach_tart', 'Персиковый тарт', 'confectionery', {'flour': 2, 'peach': 2, 'butter': 1, 'egg': 1}, {'peach_tart': 1}, 1500, 49),
 ('harvest_cake', 'Торт урожая', 'confectionery', {'peach_tart': 1, 'viburnum_jelly': 1, 'pomegranate_juice': 1, 'honey': 1}, {'harvest_cake': 1}, 2400, 50),
]
# id, name, cost, level, w, h, trophy
R16_DECOR_ROWS = [('dc_well', 'Деревенский колодец', 55000, 28, 2, 2, False), ('dc_weathervane', 'Флюгер-петушок', 48000, 30, 1, 1, False), ('dc_flower_arch', 'Цветочная арка', 160000, 36, 2, 2, False), ('dc_swing', 'Садовые качели', 190000, 38, 2, 2, False), ('tr_bronze_ear', 'Бронзовый колос', 240000, 40, 1, 1, True), ('tr_gold_sickle', 'Золотой серп', 380000, 43, 1, 1, True), ('tr_silver_plough', 'Серебряный плуг', 620000, 47, 2, 2, True), ('tr_gold_sheaf', 'Золотой сноп', 900000, 50, 1, 1, True)]
# <<END R16 DATA>>
for i,n,c,t,q,p,x,l,color in R16_CROP_ROWS:
    CROPS[i]=dict(id=i,name=n,cost=c,seconds=t,yield_qty=q,price=p,xp=x,level=l,color=color)
    ITEMS[i]=dict(id=i,name=n,price=p,color=color,kind='crop')
for i,n,p,col in R16_ITEM_ROWS:
    ITEMS[i]=dict(id=i,name=n,price=p,color=col,kind='product')
for i,n,c,l in [*R16_WORKSHOPS,*R16_HOUSES]:
    BUILDINGS[i]=dict(id=i,name=n,cost=c,level=l,w=2,h=2,decor=False)
for i,n,b,inputs,out,t,l,c in R16_ANIMAL_ROWS:
    ANIMALS[i]=dict(id=i,name=n,building=b,inputs=inputs,outputs=out,seconds=t,level=l,cost=c)
for i,n,b,inputs,out,t,l in R16_RECIPE_ROWS:
    RECIPES[i]=dict(id=i,name=n,building=b,inputs=inputs,outputs=out,seconds=t,level=l,xp=_xp_r9(b,t))
# ---- energy corner: «Бодрильня» and the berry-and-honey charges (additive; ordered by Медведь Пух, see docs/tasks/FARM_PUKH_ENERGY.md) ----
# price = inputs + minutes * (2.5 + 0.1 * level), like the neighbouring workshops
for i,n,p,col in [('berry_charge','Ягодный энергетос',85,'#d9475e'),('honey_charge','Медовый энергетос',108,'#e0a93a'),('forest_charge','Лесной энергетос',79,'#6f9a55')]:
    ITEMS[i]=dict(id=i,name=n,price=p,color=col,kind='product')
BUILDINGS['energy_shop']=dict(id='energy_shop',name='Бодрильня',cost=1800,level=11,w=2,h=2,decor=False)
for i,n,b,inputs,out,t,l in [
 ('berry_charge','Ягодный заряд','energy_shop',{'raspberry':4,'honey':1},{'berry_charge':2},600,11),
 ('forest_charge','Лесной заряд','energy_shop',{'wildberry':4,'blackberry':1,'herbs':2},{'forest_charge':2},600,12),
 ('honey_charge','Медовый заряд','energy_shop',{'honey':2,'mint':1},{'honey_charge':2},900,13),
]:
    RECIPES[i]=dict(id=i,name=n,building=b,inputs=inputs,outputs=out,seconds=t,level=l,xp=_xp_r9(b,t))
ENERGY_ITEM_IDS=frozenset({'berry_charge','honey_charge','forest_charge'})

# ---- textile chain: spinnery, weavery, new cloth and clothes (additive, variant «a» of docs/tasks/FARM_TEXTILE_CHAIN.md) ----------------
# price = (inputs + minutes * (2.5 + 0.1 * level)) / output; the old yarn/linen/scarf rows stay as they are. No farm state migration.
TEXTILE_ITEM_ROWS = [
 ('down_yarn', 'Пуховая пряжа', 80, '#e3d4d8'),
 ('linen_thread', 'Льняная нить', 40, '#cdbf9b'),
 ('alpaca_yarn', 'Пряжа альпаки', 52, '#c2a98b'),
 ('wool_cloth', 'Шерстяное сукно', 196, '#a9a3b8'),
 ('wool_plaid', 'Шерстяной плед', 300, '#c98f8f'),
 ('quilt', 'Стёганое одеяло', 445, '#e4cfa3'),
 ('silk_cloth', 'Шёлковое полотно', 618, '#e8dfe9'),
 ('down_shawl', 'Пуховый платок', 226, '#ece3e6'),
 ('socks', 'Шерстяные носки', 50, '#b79aa8'),
 ('robe', 'Уютный халат', 598, '#9fb0c8'),
 ('silk_quilt', 'Шёлковое одеяло', 1122, '#d8c7e3'),
]
TEXTILE_BUILDING_ROWS = [('spinnery', 'Прядильня', 300, 5), ('weavery', 'Ткацкая', 500, 6)]
# id, name, building, inputs, outputs, seconds, level
TEXTILE_RECIPE_ROWS = [
 ('spin_yarn', 'Спрясть пряжу', 'spinnery', {'wool': 4}, {'yarn': 2}, 720, 5),
 ('down_yarn', 'Спрясть пуховую пряжу', 'spinnery', {'rabbit_fluff': 4}, {'down_yarn': 2}, 960, 5),
 ('linen_thread', 'Спрясть льняную нить', 'spinnery', {'flax': 2}, {'linen_thread': 2}, 600, 6),
 ('alpaca_yarn', 'Спрясть пряжу альпаки', 'spinnery', {'alpaca_fiber': 2}, {'alpaca_yarn': 2}, 600, 7),
 ('weave_linen', 'Соткать полотно из нити', 'weavery', {'linen_thread': 2}, {'linen': 1}, 300, 6),
 ('wool_cloth', 'Соткать сукно', 'weavery', {'yarn': 2}, {'wool_cloth': 1}, 1200, 6),
 ('wool_plaid', 'Соткать шерстяной плед', 'weavery', {'yarn': 3}, {'wool_plaid': 1}, 1800, 8),
 ('quilt', 'Простегать одеяло', 'weavery', {'wool_cloth': 1, 'linen': 1, 'feather': 2}, {'quilt': 1}, 1800, 12),
 ('silk_cloth', 'Соткать шёлковое полотно', 'weavery', {'silk': 2}, {'silk_cloth': 1}, 1500, 34),
 ('knit_scarf', 'Связать шарф из пряжи альпаки', 'loom', {'alpaca_yarn': 1}, {'scarf': 1}, 840, 7),
 ('down_shawl', 'Связать пуховый платок', 'loom', {'down_yarn': 2}, {'down_shawl': 1}, 1200, 8),
 ('socks', 'Связать носки', 'loom', {'yarn': 1}, {'socks': 2}, 600, 9),
 ('robe', 'Сшить уютный халат', 'tailor', {'wool_cloth': 2, 'down_yarn': 1}, {'robe': 1}, 1800, 17),
 ('silk_quilt', 'Сшить шёлковое одеяло', 'tailor', {'silk_cloth': 1, 'swan_down': 2}, {'silk_quilt': 1}, 2400, 36),
]
for i,n,p,col in TEXTILE_ITEM_ROWS:
    ITEMS[i]=dict(id=i,name=n,price=p,color=col,kind='product')
for i,n,c,l in TEXTILE_BUILDING_ROWS:
    BUILDINGS[i]=dict(id=i,name=n,cost=c,level=l,w=2,h=2,decor=False)
for i,n,b,inputs,out,t,l in TEXTILE_RECIPE_ROWS:
    RECIPES[i]=dict(id=i,name=n,building=b,inputs=inputs,outputs=out,seconds=t,level=l,xp=_xp_r9(b,t))
# the one edit of an old row: the pillow is stuffed with feathers only (queued batches keep their own inputs/outputs/xp)
RECIPES['pillow'].update(inputs={'feather':3},seconds=660,xp=_xp_r9('loom',660))
TEXTILE_ITEM_IDS=frozenset(r[0] for r in TEXTILE_ITEM_ROWS)
TEXTILE_RECIPE_IDS=frozenset(r[0] for r in TEXTILE_RECIPE_ROWS)
TEXTILE_BUILDING_IDS=frozenset(r[0] for r in TEXTILE_BUILDING_ROWS)
# TODO(textile factory, FARM_TEXTILE_CHAIN.md section 12 / step 7): 'textile_mill' (L30, 45000, hopper lines, 'factory' upgrade kind) is a separate
# project that waits for the owner's answers (question 4); nothing of it is defined here on purpose, so that no empty building is for sale.
# Finished clothes, blankets and decorations (not food): the special-request caption of a resident reads «любимая вещь» for them.
WEARABLE_ITEM_IDS=frozenset({'pillow','scarf','mittens','mohair_plaid','down_blanket','wool_plaid','down_shawl','socks','quilt','robe','silk_quilt',
                             'sundress','shirt','chintz','cotton_yarn','alpaca_coat','felt_boots','silk_scarf',
                             'bouquet','plume_bouquet','feather_fan','golden_fan','hop_wreath'})
# Lessons of «Кошка Соня» (FARM_VILLAGE_MINIGAMES.md 3.3): a delivered step lets listed recipes open ``early`` levels sooner.
# The base chain never needs a lesson; recipes with ``teach`` are also opened by their plain level. The dyeing recipes with Сорока's dyes (dye_*) are defined in the merchant block
# at the end of this file; the PATTERN recipes of Соня (rugs, tapestries) are still NOT defined (FARM_TEXTILE_CHAIN.md section 8, FARM_VILLAGE_MINIGAMES.md 3.3).
LESSONS={'weaving':dict(id='weaving',npc='Кошка Соня',name='Уроки ткачества',steps=(
    dict(step=1,level=6,text='Спрясть шесть мотков пряжи',items={'yarn':6},reward={'yarn':1}),
    dict(step=2,level=8,text='Соткать два куска сукна',items={'wool_cloth':2},reward={'down_yarn':1}),
))}
for _r,_step,_early in (('wool_plaid',1,2),('down_shawl',1,1),('quilt',2,2)):
    RECIPES[_r]['teach']=dict(npc='Кошка Соня',track='weaving',step=_step,early=_early)

# Paid decor and trophies that fill the levels between the five shop tiers (separate from DECOR_SHOP: its tier levels are pinned).
DECOR_EXTRA=[dict(id=i,name=n,cost=c,level=l,w=w,h=h,trophy=tr) for i,n,c,l,w,h,tr in R16_DECOR_ROWS]
for _d in DECOR_EXTRA:
    BUILDINGS[_d['id']]=dict(id=_d['id'],name=_d['name'],cost=_d['cost'],level=_d['level'],w=_d['w'],h=_d['h'],decor=True,extra=True,trophy=_d['trophy'])
R16_CROP_IDS=frozenset(r[0] for r in R16_CROP_ROWS)
R16_ITEM_IDS=R16_CROP_IDS|frozenset(r[0] for r in R16_ITEM_ROWS)
R16_RECIPE_IDS=frozenset(r[0] for r in R16_RECIPE_ROWS)
R16_ANIMAL_IDS=frozenset(r[0] for r in R16_ANIMAL_ROWS)

# ---- r9 stage 15: fields and special machinery (additive; the minigame is replayed by the server, see fields.py) ----------
FIELD_MIN_LEVEL=22
FIELD_W=8                      # a hectare is an 8 x 8 grid; a field of N ha is 8 x (8 N)
FIELD_STEPS=(                  # buy_field {step}: index into this table, each step once
 dict(step=0,level=22,ha=1,cost=60000),
 dict(step=1,level=27,ha=1,cost=120000),
 dict(step=2,level=32,ha=2,cost=250000),
 dict(step=3,level=38,ha=2,cost=450000),
 dict(step=4,level=44,ha=3,cost=800000),
)
FIELD_MACHINES={               # four machines, one per operation; tier = width of the swath (1 -> 2 -> 3)
 'cultivator':dict(id='cultivator',name='Культиватор',op='cultivate',icon='cultivator',costs=(5000,15000,45000),levels=(22,27,38),
   description='Культивация: срезает сорняки, объезжает камни. Чем чище работа, тем быстрее растёт урожай (до -30% времени).'),
 'seeder':dict(id='seeder',name='Сеялка',op='sow',icon='seeder',costs=(7500,15000,45000),levels=(22,27,38),
   description='Посев по разметке рядов. От аккуратности зависит урожай.'),
 'combine':dict(id='combine',name='Комбайн',op='harvest',icon='combine',costs=(12500,15000,45000),levels=(22,27,38),
   description='Уборка полосами с выгрузкой бункера у края поля. Переполнение бункера — потери урожая.'),
 'sprayer':dict(id='sprayer',name='Опрыскиватель',op='spray',icon='sprayer',costs=(7000,15000,45000),levels=(22,27,38),
   description='Опрыскивание созревшего поля: прибавка к урожаю до +20%. Ветер сносит распыл, бак наполняется у цистерны.'),
}
FIELD_OPS={                    # operation -> (machine, state before, state after)
 'cultivate':dict(machine='cultivator',src='wild',dst='ready'),
 'sow':dict(machine='seeder',src='ready',dst='growing'),
 'harvest':dict(machine='combine',src='ripe',dst='wild'),
 'spray':dict(machine='sprayer',src='ripe',dst='ripe'),
}
FIELD_FUEL=200                 # coins per hectare for every operation
FIELD_YIELD_MULT=16            # one hectare ~ 16 beds: yield_qty * 16, seeds cost * 16, XP crop.xp * 8
FIELD_SEED_MULT=16
FIELD_XP_MULT=8
FIELD_MIN_GROW=14400           # a field crop grows at least this long (catalog seconds)
FIELD_RUN_TTL=1800             # an unfinished run is closed by settle as the autopilot after this many seconds (runs opened before: 900, stored in expires_at)
FIELD_FULL_K=250               # percent of the autopilot time A = 90 s * ha / width: finishing within it keeps the whole manual bonus over the autopilot
FIELD_ZERO_K=600               # percent of A: from here on the manual bonus over the autopilot is 0; in between it falls linearly (docs/tasks/FARM_FIELD_TIME_QUALITY.md)
FIELD_STEP_CS=12               # honest play cannot be faster than 0.12 s per path character
FIELD_MAX_PATH=2000
FIELD_AUTO_S=90                # autopilot: 90 s * ha / width
FIELD_MOVE_S=1                 # the run's time base: 1 s per move of the honest planner on THIS field (owner 2026-12-19), never below the autopilot's
Q_AUTO=950                     # permille: autopilot quality of the old economy (open runs keep it)
Q_BASE,Q_SPAN=850,250          # permille: old manual q = 850 + 250 * score -> 0.85 .. 1.10
GROW_CUT=300                   # permille: best cultivation shortens growth by 30% (q 1250 -> 700)
HOPPER=18                      # hopper capacity of the combine = 18 * width * ha cells (two lanes and a little slack)
FIELD_UNLOAD_CENTER=500        # hundredths of a cell: fixed grain truck / sprayer tanker on the top road at 0.62 * 8 cells
FIELD_UNLOAD_HALF=115          # hundredths of a cell: machine centre may stand this far from the supply when transferring
FIELD_RULES=3                  # new runs: T + per-cell sow + spray + damage + partial transfer + the full economy
Q_AUTO_FULL=900                # permille: autopilot quality of the full test economy (rules >= 3)
Q_BASE_FULL,Q_SPAN_FULL=850,400  # permille: full manual q = 850 + 400 * score -> 0.85 .. 1.25
FIELD_TANK=48                  # sprayer tank in half-litres: 24 L shown, one half-litre per treated cell
FIELD_TANK_CHUNKS=4            # X events needed for a full tanker refill / hopper unload (partial transfer)
FIELD_HIT_DAMAGE=3             # condition points lost when a bump actually damages the machine
FIELD_HIT_REPAIR=15            # coins charged per damaging bump
FIELD_COND_PENALTY=4           # permille of quality lost for every missing condition point
FIELD_SPRAY_BONUS_BASE=850     # q below this gives no spray bonus
FIELD_SPRAY_BONUS_SPAN=2000    # +20% yield at q=1250: (q-850)*1000/2000 permille (+2.5% at 900)
FIELD_SPRAY_BONUS_MAX=1200     # permille: the spray yield multiplier is 1.00 .. 1.20
for _c in CROPS.values():
    _c['field']=_c['seconds']>=FIELD_MIN_GROW

def field_catalog(upkeep=FIELD_UPKEEP):
    return deepcopy(dict(min_level=FIELD_MIN_LEVEL,w=FIELD_W,steps=FIELD_STEPS,machines=FIELD_MACHINES,ops=FIELD_OPS,fuel=FIELD_FUEL,
        yield_mult=FIELD_YIELD_MULT,seed_mult=FIELD_SEED_MULT,xp_mult=FIELD_XP_MULT,min_grow=FIELD_MIN_GROW,run_ttl=FIELD_RUN_TTL,
        run_full_k=FIELD_FULL_K,run_zero_k=FIELD_ZERO_K,
        step_cs=FIELD_STEP_CS,max_path=FIELD_MAX_PATH,auto_s=FIELD_AUTO_S,q_auto=Q_AUTO,q_base=Q_BASE,q_span=Q_SPAN,grow_cut=GROW_CUT,
        q_auto_full=Q_AUTO_FULL,q_base_full=Q_BASE_FULL,q_span_full=Q_SPAN_FULL,tank=FIELD_TANK,tank_chunks=FIELD_TANK_CHUNKS,
        hit_damage=FIELD_HIT_DAMAGE,hit_repair=FIELD_HIT_REPAIR,cond_penalty=FIELD_COND_PENALTY,
        spray_bonus_base=FIELD_SPRAY_BONUS_BASE,spray_bonus_span=FIELD_SPRAY_BONUS_SPAN,spray_bonus_max=FIELD_SPRAY_BONUS_MAX,
        hopper=HOPPER,unload_center=FIELD_UNLOAD_CENTER,unload_half=FIELD_UNLOAD_HALF,field_rules=FIELD_RULES,upkeep=upkeep,crops=sorted(k for k,c in CROPS.items() if c['field'])))

def validate_fields():
    assert [s['step'] for s in FIELD_STEPS]==list(range(len(FIELD_STEPS))) and [s['level'] for s in FIELD_STEPS]==sorted(s['level'] for s in FIELD_STEPS)
    assert FIELD_STEPS[0]['level']==FIELD_MIN_LEVEL and all(s['ha'] in (1,2,3) for s in FIELD_STEPS)
    assert {m['op'] for m in FIELD_MACHINES.values()}==set(FIELD_OPS) and all(FIELD_OPS[m['op']]['machine']==k for k,m in FIELD_MACHINES.items())
    assert all(len(m['costs'])==3 and len(m['levels'])==3 and list(m['costs'])==sorted(m['costs']) for m in FIELD_MACHINES.values())
    assert 0 < FIELD_UNLOAD_CENTER < FIELD_W * 200 and 0 < FIELD_UNLOAD_HALF < FIELD_W * 100
    assert FIELD_RULES == 3 and FIELD_TANK > 0 and FIELD_TANK_CHUNKS > 0 and FIELD_HIT_DAMAGE > 0
    assert Q_BASE_FULL + Q_SPAN_FULL == 1250 and Q_AUTO_FULL == 900 and GROW_CUT == 300
    assert FIELD_SPRAY_BONUS_BASE == Q_BASE_FULL and FIELD_SPRAY_BONUS_MAX >= 1000
    assert 100<=FIELD_FULL_K<FIELD_ZERO_K and FIELD_RUN_TTL>=FIELD_AUTO_S*max(s['ha'] for s in FIELD_STEPS)*FIELD_ZERO_K//100   # the slowest bonus still fits into a run
    assert any(c['field'] for c in CROPS.values())
    return dict(field_steps=len(FIELD_STEPS),field_machines=len(FIELD_MACHINES),field_crops=sum(c['field'] for c in CROPS.values()))

validate_fields()

# ---- Сорока-коробейница (FARM_VILLAGE_MINIGAMES.md section 2; rules: qw_farm/merchant.py) -----------------------------------
# Everything she sells is data here and BOUND to the farm (``bound``): it is never gifted, listed, sold, put into the fund or the caravan.
# Foreign crops are NOT in CROPS (not in the seed shop, orders, contracts, fields); they live in EXOTIC_CROPS and are planted from a seed unit.
PACK_PLANTINGS = 3                # plantings in one seed pack
PACK_EDGE_PCT = 110               # net profit of a pack vs the plain crop of the same level and time (target 108-112)
EXOTIC_PROFIT_PCT = 120           # the foreign fruit pays x1.2 of the crop value law (decision 3, 7.2 item 4)


def _merchant_catalog():
    # id, name, level, seconds, yield, colour
    crop_rows = [
        ('fire_pepper', 'Огненный перец', 3, 3600, 3, '#d9442b'),
        ('blue_corn', 'Голубая кукуруза', 6, 7200, 3, '#6f86c6'),
        ('moon_pumpkin', 'Лунная тыква', 14, 28800, 5, '#c9d4e8'),
        ('honey_melon', 'Медовая дыня', 18, 43200, 6, '#e8c25a'),
        ('stripe_melon', 'Полосатый арбуз', 22, 28800, 5, '#5f9a4e'),
        ('pearl_rice', 'Жемчужный рис', 26, 86400, 5, '#ece6d8'),
    ]
    exotic = {}
    for cid, name, lv, secs, qty, color in crop_rows:
        xp_f, profit_f = crop_law(lv, secs)
        xp, profit = max(1, round(xp_f)), round(profit_f)
        # law revenue = seed cost (~ xp) + profit; the foreign fruit earns EXOTIC_PROFIT_PCT percent of the law profit
        price = max(1, math.ceil((xp + profit * EXOTIC_PROFIT_PCT / 100) / qty))
        exotic[cid] = dict(id='exo_' + cid, name=name, level=lv, seconds=secs, yield_qty=qty, xp=xp, seed='seed_' + cid, color=color,
                           exotic=True, law_profit=profit)
        # Pack price (owner decision 2026-10-22): the net profit of a whole pack (3 plantings, fruit at x1.2) is PACK_EDGE_PCT percent of the
        # plain crop's net profit for the same plantings, so the pack pays; the limits per visit keep the gain small.
        revenue = qty * price
        exotic[cid]['pack_price'] = max(1, round(PACK_PLANTINGS * (revenue - profit * PACK_EDGE_PCT / 100)))
        # the fund (x1.25) takes the foreign fruit at the plain law value of its level and time, never at the x1.2 price (section 2.6)
        ITEMS['exo_' + cid] = dict(id='exo_' + cid, name=name, price=price, color=color, kind='crop', exotic=True,
                                   fund_price=max(1, math.ceil((xp + profit) / qty)))
        ITEMS['seed_' + cid] = dict(id='seed_' + cid, name='Заморские семена: ' + name.lower(), price=0, color=color, kind='exotic_seed', bound=True)
    return exotic


EXOTIC_CROPS = _merchant_catalog()
EXOTIC_BY_FRUIT = {c['id']: c for c in EXOTIC_CROPS.values()}
EXOTIC_BY_SEED = {c['seed']: c for c in EXOTIC_CROPS.values()}


def _av(seconds, lv):
    """Workshop value law (FARM_TEXTILE_CHAIN.md section 4): AV = minutes * (2.5 + 0.1 * L)."""
    return math.ceil(seconds / 60 * (2.5 + 0.1 * lv))


# Dyes (only from Сорока) and the dyeing recipes of the tailor, modelled on dyed_linen.
# id, name, price (workshop law, FARM_TEXTILE_CHAIN.md), level, colour, (result id, result name, recipe name)
DYE_ROWS = [
    ('dye_indigo', 'Индиго', 100, 17, '#3b4f8f', ('indigo_linen', 'Индиго-полотно', 'Окрасить в индиго')),
    ('dye_madder', 'Мареновая краска', 120, 19, '#b0463c', ('madder_linen', 'Мареновое полотно', 'Окрасить мареной')),
    ('dye_saffron', 'Шафранная краска', 150, 22, '#e0a93f', ('saffron_linen', 'Шафрановое полотно', 'Окрасить шафраном')),
]
DYES = tuple(r[0] for r in DYE_ROWS)
for _id, _n, _p, _l, _col, (_oid, _on, _rn) in DYE_ROWS:
    ITEMS[_id] = dict(id=_id, name=_n, price=_p, color=_col, kind='dye', bound=True, level=_l)
    _t = 1500
    ITEMS[_oid] = dict(id=_oid, name=_on, price=ITEMS['linen']['price'] + _p + _av(_t, _l), color=_col, kind='product')
    RECIPES[_oid] = dict(id=_oid, name=_rn, building='tailor', inputs={'linen': 1, _id: 1}, outputs={_oid: 1}, seconds=_t, level=_l,
                         xp=_xp_r9('tailor', _t), exclusive='merchant')


# ---- Красильня (docs/tasks/FARM_DYEWORKS_AND_ENDGAME.md §3.4) --------------------------------------------------------------------------
# The dyeworks cooks the dyes that the Alchemy campaign «Записки красильщика» teaches: a recipe is open only by its seal,
# never by the plain level (the gate lives in textile.recipe_level, the single place that answers «from which level»).
# The dye prices above are the magpie's and stay untouched: the baskets below are solved backwards from the workshop law
# (value_out = value_in + _av(seconds, level)), so a sealed batch pays like a workshop and still costs less than buying the dye.
# The mordant is cooked from the forest of «За околицей»; the dyes from the raw plants of the far expeditions (§3.3):
# woad from «Заливные луга», madder root from «Степной курган», saffron stigmas from the «Южный караван» (only with a
# neighbour, §3.5). Raw prices are solved backwards from the dye prices: 4 woad + 1 mordant + AV = 2 indigo, and so on.
for _id, _n, _p, _col in (('woad', 'Вайда', 14, '#5f7a9a'), ('madder_root', 'Корень марены', 24, '#a8503f'),
                          ('saffron_stigma', 'Рыльца шафрана', 65, '#d8552f')):
    ITEMS[_id] = dict(id=_id, name=_n, price=_p, color=_col, kind='expedition', level=30)
# Own beds of woad and madder (owner's decision 2026-12-10): a farm that has come back from BED_EXPEDITIONS expeditions grows
# them on its beds. Two hours and thin on purpose: the beds are a steady trickle for the dyeworks, the expeditions stay the
# rich source with finds and notes. Medium class, so not a field crop (the field loop above has run: ``field`` is set here). Saffron stays an expedition-only good (the caravan with a neighbour).
# A crop with ``expeditions`` opens by crop_open, never by the plain level.
# Seeds from the expeditions (owner's decision 2026-12-17): every bed planting of woad or madder spends one seed besides the
# coins, and the seeds come only from the far expedition of that plant. Unlimited beds had made the expedition pointless;
# now the beds multiply what an expedition brought instead of replacing it. Bound: never sold, gifted or listed.
BED_EXPEDITIONS = 10
BED_SEED_ROUTE = {'woad': 'flood_meadows', 'madder_root': 'steppe_kurgan'}
BED_SEEDS_PER_TRIP = 6
for _id, _n, _c, _q, _x, _col, _sn in (('woad', 'Вайда', 22, 3, 5, '#5f7a9a', 'Семена вайды'),
                                       ('madder_root', 'Марена', 24, 2, 6, '#a8503f', 'Семена марены')):
    _seed = _id.split('_')[0] + '_seed'
    ITEMS[_seed] = dict(id=_seed, name=_sn, price=0, color=_col, kind='bed_seed', bound=True, level=30)
    CROPS[_id] = dict(id=_id, name=_n, cost=_c, seconds=7200, yield_qty=_q, price=ITEMS[_id]['price'], xp=_x, level=30, color=_col,
                      field=False, expeditions=BED_EXPEDITIONS, seed=_seed)


def crop_open(crop, lv, expeditions=0):
    """Whether a farm of level ``lv`` that has come back from ``expeditions`` expeditions may sow ``crop``."""
    return lv >= crop['level'] and expeditions >= crop.get('expeditions', 0)
ITEMS['mordant'] = dict(id='mordant', name='Протрава', price=19, color='#cfc7b2', kind='product', bound=True, level=25)
BUILDINGS['dyeworks'] = dict(id='dyeworks', name='Красильня', cost=8000, level=25, w=2, h=2, decor=False)
# recipe id (the note that teaches it), name, inputs, outputs, seconds
DYEWORKS_RECIPE_ROWS = [
    ('mordant', 'Сварить протраву', {'wood': 3, 'herbs': 1}, {'mordant': 6}, 900),
    ('indigo', 'Сварить индиго', {'woad': 4, 'mordant': 1}, {'dye_indigo': 2}, 1500),
    ('madder', 'Настоять марену', {'madder_root': 4, 'mordant': 1}, {'dye_madder': 2}, 1500),
    ('saffron', 'Выжать шафран', {'saffron_stigma': 2, 'mordant': 1}, {'dye_saffron': 2}, 1800),
]
for _i, _n, _inp, _out, _t in DYEWORKS_RECIPE_ROWS:
    RECIPES[_i] = dict(id=_i, name=_n, building='dyeworks', inputs=_inp, outputs=_out, seconds=_t, level=25,
                       xp=_xp_r9('dyeworks', _t), dyeworks=_i)
# The quarry's raw (§4а.4): alum and clay from the «Каменный карьер», stone for the village. Prices solved by the workshop law
# from the second mordant recipe below: 8 mordant (152) = alum + clay (30) + AV of 25 min at L25 (125), within the 10% of the law.
for _id, _n, _p, _col in (('alum', 'Квасцы', 22, '#e6e1ee'), ('clay', 'Глина', 8, '#b8794e'),
                          ('rubble_stone', 'Бутовый камень', 7, '#9c968a'), ('cut_stone', 'Тёсаный камень', 32, '#d6cdb9')):
    ITEMS[_id] = dict(id=_id, name=_n, price=_p, color=_col, kind='expedition', level=33)
# A second mordant opened by the same seal ``mordant`` (one note teaches the dyer both ways): no wood, more mordant, slower.
RECIPES['mordant_alum'] = dict(id='mordant_alum', name='Протрава на квасцах', building='dyeworks', inputs={'alum': 1, 'clay': 1},
                               outputs={'mordant': 8}, seconds=1500, level=25, xp=_xp_r9('dyeworks', 1500), dyeworks='mordant')
# The sea's raw (§4а.5): salt, kelp and herring from the «Морское побережье», and the three workshops that take them.
# Product prices by the workshop law: (value in + AV of the time at L35) / qty.
for _id, _n, _p, _col in (('salt', 'Соль', 8, '#eef0f2'), ('seaweed', 'Водоросли', 12, '#4f8a5b'), ('herring', 'Сельдь', 30, '#7f9cab')):
    ITEMS[_id] = dict(id=_id, name=_n, price=_p, color=_col, kind='expedition', level=35)
for _id, _n, _b, _inp, _out, _t, _p, _col in (
        ('smoked_herring', 'Копчёная сельдь', 'smokehouse', {'herring': 3, 'wood': 1}, 2, 1500, 124, '#c08a4a'),
        ('sea_kale', 'Морская капуста', 'cannery', {'seaweed': 3, 'carrot': 1}, 2, 900, 65, '#5d8f52'),
        ('brine_cheese', 'Рассольный сыр', 'dairy', {'milk': 4, 'salt': 1}, 2, 1200, 100, '#f4f1e6')):
    ITEMS[_id] = dict(id=_id, name=_n, price=_p, color=_col, kind='product')
    RECIPES[_id] = dict(id=_id, name=_n, building=_b, inputs=_inp, outputs={_id: _out}, seconds=_t, level=35, xp=_xp_r9(_b, _t))
# The mountain's raw (§4а.6): yak milk and mountain herbs from the «Горное пастбище» (the yaks of «Горный загон» stay for wool).
# Product prices by the workshop law at L36; the salt of the coast goes into the cheese and the salted tea.
for _id, _n, _p, _col in (('yak_milk', 'Молоко яка', 26, '#f3ead6'), ('mountain_herbs', 'Горные травы', 16, '#7fa36a')):
    ITEMS[_id] = dict(id=_id, name=_n, price=_p, color=_col, kind='expedition', level=36)
for _id, _n, _b, _inp, _out, _t, _p, _col in (
        ('highland_cheese', 'Высокогорный сыр', 'dairy', {'yak_milk': 4, 'salt': 1}, 2, 1200, 117, '#f0d58c'),
        ('mountain_tea', 'Горный чай', 'teahouse', {'mountain_herbs': 3, 'honey': 1}, 2, 600, 78, '#b5793a'),
        ('salt_tea', 'Чай по-горному', 'teahouse', {'tea': 1, 'yak_milk': 2, 'salt': 1}, 2, 600, 87, '#d9b98a')):
    ITEMS[_id] = dict(id=_id, name=_n, price=_p, color=_col, kind='product')
    RECIPES[_id] = dict(id=_id, name=_n, building=_b, inputs=_inp, outputs={_id: _out}, seconds=_t, level=36, xp=_xp_r9(_b, _t))
# The taiga's raw (§4а.7): cedar nuts, cloudberries and resin from the «Северная тайга». Product prices by the workshop law;
# the pine soap waits for the soap works (L38).
for _id, _n, _p, _col in (('cedar_nuts', 'Кедровые орехи', 24, '#8a5a3c'), ('cloudberry', 'Морошка', 22, '#f2a03a'),
                          ('resin', 'Смола', 18, '#d99a2b')):
    ITEMS[_id] = dict(id=_id, name=_n, price=_p, color=_col, kind='expedition', level=37)
for _id, _n, _b, _inp, _out, _t, _p, _lv, _col in (
        ('cedar_oil', 'Кедровое масло', 'oil_press', {'cedar_nuts': 4}, 1, 1200, 220, 37, '#d8b24a'),
        ('cloudberry_jam', 'Морошковое варенье', 'kitchen', {'cloudberry': 3, 'honey': 1}, 2, 1200, 118, 37, '#f0a03c'),
        ('pine_soap', 'Хвойное мыло', 'soapery', {'resin': 2, 'oil': 1}, 3, 900, 65, 38, '#6f9a6a')):
    ITEMS[_id] = dict(id=_id, name=_n, price=_p, color=_col, kind='product')
    RECIPES[_id] = dict(id=_id, name=_n, building=_b, inputs=_inp, outputs={_id: _out}, seconds=_t, level=_lv, xp=_xp_r9(_b, _t))
# The observatory's raw (§4а.8): meteor dust and star chart sheets from the «Старая обсерватория». Product prices by the workshop
# law; the sky shawl takes the star yarn made just before it.
for _id, _n, _p, _col in (('meteor_dust', 'Метеоритная пыль', 28, '#7d7f9c'), ('star_sheet', 'Лист звёздной карты', 36, '#e7d9b0')):
    ITEMS[_id] = dict(id=_id, name=_n, price=_p, color=_col, kind='expedition', level=38)
for _id, _n, _b, _inp, _out, _t, _p, _lv, _col in (
        ('star_yarn', 'Звёздная пряжа', 'dyeworks', {'yarn': 2, 'meteor_dust': 1}, 2, 1200, 145, 38, '#4b5a9c'),
        ('star_candle', 'Звёздная свеча', 'soapery', {'honey': 2, 'meteor_dust': 1}, 2, 1200, 124, 38, '#e9d27a'),
        ('sky_shawl', 'Небесный платок', 'tailor', {'star_yarn': 2, 'star_sheet': 1}, 1, 1800, 516, 39, '#34407a')):
    ITEMS[_id] = dict(id=_id, name=_n, price=_p, color=_col, kind='product')
    RECIPES[_id] = dict(id=_id, name=_n, building=_b, inputs=_inp, outputs={_id: _out}, seconds=_t, level=_lv, xp=_xp_r9(_b, _t))

# Dye consumers (FARM_DYEWORKS_AND_ENDGAME.md §3.4): dyed yarn in the dyeworks (open from its level, the dye may come from
# Сорока), festive flags, ribbons and costumes in the tailor's shop. Prices follow the workshop law (value in + AV) / qty.
# Flags and ribbons are what the third stage of «Ярмарочное поле» asks for; costumes go to festival tasks; one crate of a
# caravan of a dyer's farm is a «цветной» crate (``market.COLOR_GOODS``).
def _dye_good(rid, name, recipe_name, building, inputs, qty, seconds, lv, color):
    value_in = sum(ITEMS[k]['price'] * q for k, q in inputs.items())
    ITEMS[rid] = dict(id=rid, name=name, price=math.ceil((value_in + _av(seconds, lv)) / qty), color=color, kind='product', level=lv)
    RECIPES[rid] = dict(id=rid, name=recipe_name, building=building, inputs=inputs, outputs={rid: qty}, seconds=seconds,
                        level=lv, xp=_xp_r9(building, seconds), **({'exclusive': 'merchant'} if any(k in DYES for k in inputs) else {}))


_dye_good('indigo_yarn', 'Синяя пряжа', 'Окрасить пряжу в индиго', 'dyeworks', {'yarn': 2, 'dye_indigo': 1}, 2, 1200, 25, '#46609c')
_dye_good('madder_yarn', 'Красная пряжа', 'Окрасить пряжу мареной', 'dyeworks', {'yarn': 2, 'dye_madder': 1}, 2, 1200, 25, '#bd4d42')
_dye_good('saffron_yarn', 'Золотая пряжа', 'Окрасить пряжу шафраном', 'dyeworks', {'yarn': 2, 'dye_saffron': 1}, 2, 1200, 25, '#e3a83a')
_dye_good('festive_flags', 'Праздничные флажки', 'Сшить праздничные флажки', 'tailor', {'madder_linen': 1, 'indigo_linen': 1}, 3, 1800, 26, '#c9604f')
_dye_good('festive_ribbons', 'Праздничные ленты', 'Сплести праздничные ленты', 'tailor', {'madder_yarn': 1, 'saffron_yarn': 1}, 4, 1200, 26, '#e0a93f')
_dye_good('festive_costume', 'Праздничный костюм', 'Сшить праздничный костюм', 'tailor',
          {'saffron_linen': 1, 'indigo_yarn': 1, 'madder_yarn': 1}, 1, 2400, 27, '#7d5aa6')
DYE_GOODS = ('indigo_linen', 'madder_linen', 'saffron_linen', 'indigo_yarn', 'madder_yarn', 'saffron_yarn',
             'festive_flags', 'festive_ribbons', 'festive_costume')

# ---- Дальние экспедиции (FARM_DYEWORKS_AND_ENDGAME.md §3.3, §3.5; rules in qw_farm/expeditions.py) ------------------------------------
# A route of kind ``expedition`` shares the two trip places with the forest and the lake. Provisions (bread, cheese, tea) and a fee
# go along; the base haul is raw dye plants, a rare find may come on top, and the notes of the dyer turn up with a growing chance.
# The «Южный караван» is ``joint``: only two neighbours together, each pays half and gets half (``expeditions.caravan_*``).
EXPEDITION_LEVEL = 30
for _id, _n, _p, _col in (('river_pearl', 'Речная жемчужина', 1500, '#e6e2f0'), ('kurgan_bead', 'Бусина из кургана', 2400, '#4f9e9a'),
                          ('silk_skein', 'Моток шёлка-сырца', 3200, '#efe3c2'), ('ammonite', 'Аммонит', 2000, '#c9a77c'),
                          ('amber', 'Янтарь', 2600, '#e9a23b'), ('edelweiss', 'Эдельвейс', 2800, '#eef0e6'),
                          ('birch_letter', 'Берестяная грамота', 3000, '#e6cf9c'), ('astrolabe', 'Астролябия', 3200, '#c9a35a')):
    ITEMS[_id] = dict(id=_id, name=_n, price=_p, color=_col, kind='find', level=EXPEDITION_LEVEL)
ROUTES.update({
 'flood_meadows': dict(id='flood_meadows', name='Заливные луга', kind='expedition', category='expedition', level=30, seconds=8 * 3600, cost=400,
    description='Весной река разливается до самого леса. На отмелях синеет вайда, в протоках прячутся ракушки.',
    inputs={'bread': 3, 'cheese': 2, 'tea': 2}, outputs={'woad': 12, 'herbs': 6, 'woad_seed': 6}, xp=160, specialty='expedition', icon='woad',
    game='trek', rare='river_pearl'),
 'steppe_kurgan': dict(id='steppe_kurgan', name='Степной курган', kind='expedition', category='expedition', level=32, seconds=12 * 3600, cost=600,
    description='Ковыль до горизонта и старый курган. Корень марены сидит глубоко: копать придётся долго.',
    inputs={'bread': 4, 'cheese': 3, 'tea': 2}, outputs={'madder_root': 10, 'hay': 6, 'madder_seed': 6}, xp=240, specialty='expedition', icon='madder_root',
    game='trek', rare='kurgan_bead'),
 'stone_quarry': dict(id='stone_quarry', name='Каменный карьер', kind='expedition', category='expedition', level=33, seconds=10 * 3600,
    cost=500, description='Старый карьер за холмами. Камень там колют клиньями, в отвалах белеют квасцы, а под ногами — жирная глина.',
    inputs={'bread': 3, 'cheese': 2, 'tea': 2}, outputs={'alum': 6, 'clay': 8, 'rubble_stone': 6}, xp=200, specialty='expedition',
    icon='alum', game='trek', rare='ammonite'),
 'south_caravan': dict(id='south_caravan', name='Южный караван', kind='expedition', category='expedition', level=34, seconds=24 * 3600, cost=1600,
    description='Сутки пути с купцами на юг, к шафрановым полям. Одного не берут: идут двое соседей, провиант пополам.',
    inputs={'bread': 6, 'cheese': 4, 'tea': 4}, outputs={'saffron_stigma': 8}, xp=480, specialty='expedition', icon='saffron_stigma',
    game='trek', rare='silk_skein', joint=True),
})
# Work on the lands already reached (§4а.2): a short route of kind ``land`` opens after the first expedition to its land comes
# back (``expeditions.trips[land] >= 1``). Going yourself is the land's minigame (``land_games``, up to x1.6); any guide goes
# without a game for the base haul.
ROUTES.update({
 'sea_coast': dict(id='sea_coast', name='Морское побережье', kind='expedition', category='expedition', level=35, seconds=12 * 3600,
    cost=700, description='За дюнами — море. Соль выпаривают в лиманах, водоросли выносит прибой, а сельдь ходит косяками у самой косы.',
    inputs={'bread': 3, 'cheese': 2, 'tea': 2}, outputs={'salt': 8, 'seaweed': 6, 'herring': 4}, xp=220, specialty='expedition',
    icon='herring', game='trek', rare='amber'),
 'mountain_pasture': dict(id='mountain_pasture', name='Горное пастбище', kind='expedition', category='expedition', level=36,
    seconds=12 * 3600, cost=800, description='Над перевалом — летние пастбища. Яков доят прямо на склоне, а травы там пахнут сильнее, чем в долине.',
    inputs={'bread': 3, 'cheese': 2, 'tea': 2}, outputs={'mountain_herbs': 8, 'yak_milk': 6}, xp=230, specialty='expedition',
    icon='yak_milk', game='trek', rare='edelweiss'),
 'north_taiga': dict(id='north_taiga', name='Северная тайга', kind='expedition', category='expedition', level=37,
    seconds=12 * 3600, cost=900, description='За болотами — тайга. Кедры роняют шишки, на мху горит морошка, со стволов течёт смола.',
    inputs={'bread': 3, 'cheese': 2, 'tea': 2}, outputs={'cedar_nuts': 6, 'cloudberry': 6, 'resin': 4}, xp=240,
    specialty='expedition', icon='cedar_nuts', game='trek', rare='birch_letter'),
 'old_observatory': dict(id='old_observatory', name='Старая обсерватория', kind='expedition', category='expedition', level=38,
    seconds=12 * 3600, cost=950, description='На голом холме — башня со ржавым куполом. Звездочёт ушёл, а записки и телескоп остались.',
    inputs={'bread': 3, 'cheese': 2, 'tea': 2}, outputs={'meteor_dust': 6, 'star_sheet': 5}, xp=250,
    specialty='expedition', icon='star_sheet', game='trek', rare='astrolabe'),
 'meadow_weaving': dict(id='meadow_weaving', name='Отмели с вайдой', kind='land', category='land', land='flood_meadows', level=30,
    seconds=2 * 3600, cost=30, inputs={'bread': 1}, outputs={'woad': 4, 'herbs': 2}, xp=30, specialty='land', icon='woad',
    description='Знакомые отмели Заливных лугов. Вайду носят в плетёных корзинах: сплетёшь крепкую — унесёшь больше.', game='weave'),
 'kurgan_madder': dict(id='kurgan_madder', name='Склон кургана', kind='land', category='land', land='steppe_kurgan', level=32,
    seconds=3 * 3600, cost=45, inputs={'bread': 1, 'tea': 1}, outputs={'madder_root': 4, 'hay': 2}, xp=45, specialty='land',
    icon='madder_root', description='Марена растёт у старого кургана. Корень тянется глубоко: порвёшь — половина останется в земле.',
    game='root'),
 'quarry_split': dict(id='quarry_split', name='Забой карьера', kind='land', category='land', land='stone_quarry', level=33,
    seconds=3 * 3600, cost=45, inputs={'bread': 1, 'tea': 1}, outputs={'cut_stone': 3, 'clay': 2}, xp=45, specialty='land',
    icon='cut_stone', description='Глыбу колют клиньями на блоки для стройки деревни. Прочитай прожилки — и блоки выйдут ровными.',
    game='split'),
 'caravan_camp': dict(id='caravan_camp', name='Шафрановая стоянка', kind='land', category='land', land='south_caravan', level=34,
    seconds=4 * 3600, cost=60, inputs={'bread': 2, 'tea': 2}, outputs={'saffron_stigma': 4}, xp=60, specialty='land',
    icon='saffron_stigma', description='Стоянка купцов у шафрановых полей. Верблюда грузят вдвоём: один бок твой, другой соседа.',
    game='pack', joint=True),
 'coast_net': dict(id='coast_net', name='Рыбацкая коса', kind='land', category='land', land='sea_coast', level=35,
    seconds=3 * 3600, cost=50, inputs={'bread': 1, 'tea': 1}, outputs={'herring': 4, 'salt': 2}, xp=50, specialty='land',
    icon='herring', description='С лодки у косы ловят сельдь. Косяк не ждёт: бросай сеть туда, где он будет, а не где он сейчас.',
    game='shoal'),
 'pasture_drive': dict(id='pasture_drive', name='Летовка', kind='land', category='land', land='mountain_pasture', level=36,
    seconds=3 * 3600, cost=50, inputs={'bread': 1, 'tea': 1}, outputs={'yak_milk': 4, 'mountain_herbs': 2}, xp=50, specialty='land',
    icon='yak_milk', description='Яков сводят со склона на дойку. Собака гонит стадо, а ворота в каменных оградах стоят вразнобой.',
    game='herd'),
 'taiga_cones': dict(id='taiga_cones', name='Кедровник', kind='land', category='land', land='north_taiga', level=37,
    seconds=3 * 3600, cost=55, inputs={'bread': 1, 'tea': 1}, outputs={'cedar_nuts': 4, 'resin': 1}, xp=55, specialty='land',
    icon='cedar_nuts', description='Шишки бьют колотом по стволу. Ударишь в такт качанию — посыплются, только успевай ловить коробом.',
    game='cones'),
 'observatory_stars': dict(id='observatory_stars', name='Купол', kind='land', category='land', land='old_observatory', level=38,
    seconds=3 * 3600, cost=60, inputs={'bread': 1, 'tea': 1}, outputs={'star_sheet': 2, 'meteor_dust': 2}, xp=60, specialty='land',
    icon='star_sheet', description='Под куполом лежит записка звездочёта. Найди её созвездия на вращающемся небе — и перерисуй карту.',
    game='stars'),
})


# Recipe scrolls: buying one opens the recipe for good (``farm['merchant']['scrolls']``); the plain level never opens it.
def _scroll_recipe(rid, name, building, inputs, out_name, out_qty, seconds, lv, color):
    value_in = sum(ITEMS[k]['price'] * q for k, q in inputs.items())
    ITEMS[rid] = dict(id=rid, name=out_name, price=math.ceil((value_in + _av(seconds, lv)) / out_qty), color=color, kind='product')
    RECIPES[rid] = dict(id=rid, name=name, building=building, inputs=inputs, outputs={rid: out_qty}, seconds=seconds, level=lv,
                        xp=_xp_r9(building, seconds), exclusive='merchant', scroll=rid)


_scroll_recipe('pumpkin_latte', 'Заварить тыквенный латте', 'teahouse', {'exo_moon_pumpkin': 1, 'milk': 2, 'honey': 1}, 'Тыквенный латте', 1, 900, 14, '#c9a06b')
_scroll_recipe('pepper_gingerbread', 'Испечь пряник с перцем', 'bakery', {'flour': 2, 'honey': 1, 'exo_fire_pepper': 1}, 'Пряник с перцем', 2, 600, 9, '#a8603a')
_scroll_recipe('watermelon_zero', 'Отжать арбузный морс 0%', 'juicery', {'exo_stripe_melon': 2}, 'Арбузный морс 0%', 2, 600, 22, '#e0707a')
SCROLL_RECIPES = ('pumpkin_latte', 'pepper_gingerbread', 'watermelon_zero')

# Curios: five seasonal series (a series returns after five seasons, i.e. not earlier than four), four pieces each; one piece once per farm, ever.
CURIO_RARITY_K = (15, 25, 40, 60)
CURIO_SERIES = [
    ('overseas', 'Заморский уголок', 8, ['Заморский фонарик', 'Глобус-флюгер', 'Самовар с петушком', 'Часы с кукушкой-сорокой']),
    ('fair', 'Ярмарочная', 12, ['Ковёр-самолёт (не летает)', 'Карусель-шкатулка', 'Бубенцы на дугу', 'Расписной сундучок']),
    ('road', 'Дорожная', 16, ['Фонарь-компас', 'Подзорная труба на штативе', 'Почтовый рожок', 'Флюгер-ветрогон']),
    ('stars', 'Звёздная', 20, ['Звёздный глобус', 'Лунная лампа', 'Хрустальный шар на подставке', 'Кукушкин телескоп']),
    ('tea', 'Чайная', 24, ['Чайный столик на колёсиках', 'Самовар-великан', 'Чашка-аквариум', 'Паровой чайник-паровоз']),
]
CURIOS = {}
for _sid, _sname, _slv, _names in CURIO_SERIES:
    for _i, _n in enumerate(_names):
        _cid = f'curio_{_sid}_{_i}'
        CURIOS[_cid] = dict(id=_cid, name=_n, series=_sid, series_name=_sname, level=_slv, k=CURIO_RARITY_K[_i])
        BUILDINGS[_cid] = dict(id=_cid, name=_n, cost=0, level=_slv, w=1, h=1, decor=True, curio=True, series=_sid,
                               source='Сорока-коробейница: диковинка сезона')

# «Карта звездочёта» (star_map.py): the keepsakes of the far lands' residents and Луня's globe. Free 1×1 decor, owned by
# reading a land's fourth chapter (the globe: the finale), placed once, never sold or given by rewards.
KEEPSAKE_DECOR = [
    ('ks_basket', 'Корзина Варвары', 'flood_meadows'), ('ks_stone_baba', 'Каменная баба', 'steppe_kurgan'),
    ('ks_star_stone', 'Межевой камень со звездой', 'stone_quarry'), ('ks_kumgan', 'Медный кумган', 'south_caravan'),
    ('ks_anchor', 'Якорь с косы', 'sea_coast'), ('ks_yak_bell', 'Колокольчик яка', 'mountain_pasture'),
    ('ks_tuesok', 'Кедровый туесок', 'north_taiga'), ('ks_sundial', 'Солнечные часы', 'old_observatory'),
    ('ks_globe', 'Глобус звездочёта', None),
]
for _ks, _n, _land in KEEPSAKE_DECOR:
    BUILDINGS[_ks] = dict(id=_ks, name=_n, cost=0, level=1, w=1, h=1, decor=True, keepsake=True,
                          source=f'«Карта звездочёта»: подарок жителя земли «{ROUTES[_land]["name"]}»' if _land else
                          '«Карта звездочёта»: подарок Луни за всю карту')
# Филиныч's statue («Неделя Филиныча», qw_farm/login_week.py STATUE): free, one per farm, opens at 30 claimed days;
# its look (plaque, bronze, silver, gold) follows the day total, the projection puts it on the object as ``tier``.
BUILDINGS['owl_statue'] = dict(id='owl_statue', name='Статуя Филиныча', cost=0, level=1, w=1, h=1, decor=True, statue=True,
                               source='Неделя Филиныча: 30 дней на ферме')
# «Лавка Филиныча» (qw_farm/feather_shop.py): looks bought for golden feathers, once per account. The decor is placed
# for free once bought, one of each per farm; the outfits are worn by Филиныч in the hint bubble and in the village.
FEATHER_SHOP = {
    'outfit_scarf':    dict(name='Вязаный шарф', price=15, kind='outfit', look='scarf', slot='neck'),
    'outfit_glasses':  dict(name='Круглые очки', price=15, kind='outfit', look='glasses', slot='eyes'),
    'outfit_top_hat':  dict(name='Цилиндр с золотым пером', price=20, kind='outfit', look='top_hat', slot='head'),
    'outfit_star_hat': dict(name='Колпак звездочёта', price=20, kind='outfit', look='star_hat', slot='head'),
    'dog_statue':      dict(name='Статуя Пса Дружка', price=40, kind='decor', w=1, h=1),
    'bear_statue':     dict(name='Статуя Медведя Пуха', price=40, kind='decor', w=1, h=1),
    'golden_peacock':  dict(name='Золотой павлин', price=50, kind='decor', w=1, h=1),
    'golden_fountain': dict(name='Золотой фонтан', price=60, kind='decor', w=2, h=2),
}
for _id, _it in FEATHER_SHOP.items():
    if _it['kind'] == 'decor':
        BUILDINGS[_id] = dict(id=_id, name=_it['name'], cost=0, level=1, w=_it['w'], h=_it['h'], decor=True, shop=True,
                              source=f'«Лавка Филиныча»: {_it["price"]} золотых перьев')

# «События земель» (land_fests.py): the festival decor of the far lands. Free 1×1 decor, owned by finishing the chain of the
# land's festival once, placed once, never sold or given by rewards. (id, name, land, festival id of festivals.py)
LAND_FEST_DECOR = [
    ('lf_telescope', 'Телескоп Луни', 'old_observatory', 'cosmonautics'),
    ('lf_planter', 'Каменная клумба', 'stone_quarry', 'spring_sowing'),
    ('lf_wreath', 'Купальский венок на шесте', 'flood_meadows', 'kupala'),
    ('lf_lifebuoy', 'Спасательный круг', 'sea_coast', 'fisher_day'),
    ('lf_spice_chest', 'Сундучок пряностей', 'south_caravan', 'spas'),
    ('lf_cheese', 'Сырная голова на бочке', 'mountain_pasture', 'harvest_fair'),
    ('lf_pouf', 'Войлочный пуф', 'steppe_kurgan', 'posidelki'),
    ('lf_cedar', 'Кедровая ёлочка в кадке', 'north_taiga', 'new_year'),
]
for _lf, _n, _land, _fid in LAND_FEST_DECOR:
    BUILDINGS[_lf] = dict(id=_lf, name=_n, cost=0, level=1, w=1, h=1, decor=True, land_fest=True,
                          source=f'«События земель»: подарок жителя земли «{ROUTES[_land]["name"]}» за праздник')

# Festival goods that stand on the farm (festivals.py): free decor owned by buying it at the fair, by its task or by a won battle;
# as many stand as the farm owns (one a year). Never sold or given by rewards. (festival item id, name, side in cells, festival id)
FESTIVAL_DECOR = [
    ('fest_ny_fir', 'Ёлочка в кадке', 1, 'new_year'), ('fest_ny_snowman', 'Снеговик', 1, 'new_year'),
    ('fest_ny_sleigh', 'Сани с подарками', 1, 'new_year'), ('fest_ny_ball', 'Заморский шар-диковинка', 1, 'new_year'),
    ('fest_ny_krampus_bell', 'Колокольчик Крампуса', 1, 'new_year'), ('fest_ny_santa_sack', 'Мешок Санты', 1, 'new_year'),
    ('fest_ny_santa_visit', 'Санта и Крампус в гостях', 2, 'new_year'), ('fest_ny_year_toy', 'Ёлочная игрушка года', 1, 'new_year'),
    ('fest_posid_tower', 'Пирог-башня', 1, 'posidelki'),
]
FESTIVAL_DECOR_SOURCE = {'new_year': 'Новый год: ярмарка, задания и «Битва с Сантой»', 'posidelki': 'Посиделки: общая башня «Пирог до небес»'}
for _fd, _n, _side, _fid in FESTIVAL_DECOR:
    BUILDINGS[_fd] = dict(id=_fd, name=_n, cost=0, level=1, w=_side, h=_side, decor=True, festival=_fid, source=FESTIVAL_DECOR_SOURCE[_fid])

# «Призвания» (callings.py, docs/tasks/FARM_CALLINGS.md): the nine paths after level 50. ``feeds`` says what raises the rank,
# ``bonus`` what the ranks add, {p} standing for the percent (1 % per rank of the main calling, half for the second), ``titles`` the farm's title for ranks
# 1-3, 4-6, 7-9 and 10.
CALLINGS = [
    dict(id='breeder', name='Селекционер', role='грядки, сад и плантации', feeds='урожай грядок, сада и плантаций',
         bonus='+{p} к урожаю грядок, сада и плантаций', titles=('Юный селекционер', 'Селекционер', 'Мастер сортов', 'Академик полей')),
    dict(id='rancher', name='Заводчик', role='животные и молочные мастерские', feeds='животные; сыроварня, молокозавод, колбасный цех, коптильня',
         bonus='+{p} к продукции животных и их мастерских', titles=('Юный заводчик', 'Заводчик', 'Мастер пород', 'Хозяин выставки')),
    dict(id='dyer', name='Красильщик-ткач', role='Красильня и ткачество', feeds='Красильня, прядильня, мастерская, ткацкая, швейная мастерская',
         bonus='+{p} к выходу Красильни и ткачества', titles=('Подмастерье-красильщик', 'Красильщик-ткач', 'Мастер узоров', 'Хранитель красок')),
    dict(id='innkeeper', name='Трактирщик', role='кухня и пекарня', feeds='летняя кухня, пекарня, чайная, кондитерская, погребок и другие пищевые мастерские',
         bonus='+{p} к выходу кухни, пекарни и пищевых мастерских', titles=('Поварёнок', 'Трактирщик', 'Мастер застолий', 'Душа праздника')),
    dict(id='cartographer', name='Картограф', role='поездки и Дальние земли', feeds='поездки, экспедиции и заказы Дальних земель',
         bonus='−{p} времени поездок и экспедиций', titles=('Следопыт', 'Путешественник', 'Картограф', 'Открыватель земель')),
    dict(id='builder', name='Мастер-строитель', role='постройки и стройки деревни', feeds='монеты в постройки, улучшения, землю и стройки деревни',
         bonus='{p} цены построек и улучшений возвращается', titles=('Подмастерье', 'Плотник', 'Мастер-строитель', 'Зодчий')),
    dict(id='mechanic', name='Механизатор', role='поле и техника', feeds='работа на поле',
         bonus='+{p} к урожаю поля', titles=('Юный механик', 'Механизатор', 'Мастер машин', 'Главный механик')),
    dict(id='energy', name='Энергетик', role='мельница и Бодрильня', feeds='мельница, кормоцех, маслобойня, Бодрильня',
         bonus='+{p} к выходу мельницы, кормоцеха, маслобойни и Бодрильни', titles=('Мельник', 'Энергетик', 'Мастер ветра и воды', 'Хозяин мельниц')),
    dict(id='trader', name='Торговец', role='заказы, обозы и контракты', feeds='заказы жителей, обозы и контракты',
         bonus='+{p} к монетам за заказы жителей', titles=('Коробейник', 'Торговец', 'Купец', 'Купец первой гильдии')),
]
# workshop -> the calling whose rank its recipes raise (soapery and the compost heap belong to none)
CALLING_CRAFT = {**dict.fromkeys(('dairy', 'creamery', 'sausage_shop', 'smokehouse'), 'rancher'),
                 **dict.fromkeys(('dyeworks', 'spinnery', 'loom', 'weavery', 'tailor', 'tapestry_house'), 'dyer'),
                 **dict.fromkeys(('kitchen', 'bakery', 'teahouse', 'confectionery', 'cellar', 'juicery', 'cannery', 'dryer',
                                  'syrupery', 'noodle_shop', 'tea_factory', 'coffee_roastery'), 'innkeeper'),
                 **dict.fromkeys(('mill', 'feedmill', 'oil_press', 'energy_shop'), 'energy')}

# «Призвания», stage 2, part 1 (FARM_CALLINGS.md, owner's decision 2026-12-13): every calling makes its own good from rank
# CALLING_CRAFT_RANK of the main or the second calling (callings.opens). A recipe, a crop or an item with ``calling`` is open
# only to that calling; for everybody else it is closed by textile.recipe_level / need_crop_open and hidden in the client.
# Prices: the workshop law (value in + AV of the time at L50) plus 10 % for a good of one's own, rounded to 5.
# Goods with ``use`` are spent by the command ``calling_use`` (callings.use); the trail map works by itself on a trip start.
CALLING_CRAFT_RANK = 3
for _id, _n, _p, _col, _cid, _use in (
        ('medal_cheese', 'Сыр-медальон', 800, '#e9c46a', 'rancher', None),
        ('pattern_cloth', 'Узорная скатерть', 1820, '#c8503f', 'dyer', None),
        ('feast_loaf', 'Праздничный каравай', 420, '#d79a4a', 'innkeeper', None),
        ('trail_map', 'Карта короткой тропы', 150, '#c9b27c', 'cartographer', None),
        ('carved_frame', 'Резной наличник', 900, '#a8743f', 'builder', 'Украсить дом'),
        ('machine_grease', 'Смазка «Ход»', 630, '#4f5d66', 'mechanic', 'Смазать технику'),
        ('first_oil', 'Масло первого отжима', 350, '#e8c547', 'energy', None),
        ('fair_box', 'Ярмарочный короб', 365, '#b5874f', 'trader', None)):
    ITEMS[_id] = dict(id=_id, name=_n, price=_p, color=_col, kind='product', level=50, calling=_cid, **({'use': _use} if _use else {}))
for _id, _n, _b, _inp, _out, _t in (
        ('medal_cheese', 'Сыр-медальон', 'dairy', {'highland_cheese': 2, 'honey': 1}, {'medal_cheese': 1}, 3600),
        ('pattern_cloth', 'Узорная скатерть', 'weavery', {'chintz': 1, 'madder_yarn': 1, 'saffron_yarn': 1}, {'pattern_cloth': 1}, 7200),
        ('feast_loaf', 'Праздничный каравай', 'bakery', {'flour': 3, 'butter': 1, 'egg': 2, 'honey': 1}, {'feast_loaf': 1}, 1800),
        ('carved_frame', 'Резной наличник', 'loom', {'wood': 4, 'poppy_oil': 1}, {'carved_frame': 1}, 3600),
        ('machine_grease', 'Смазка «Ход»', 'loom', {'oil': 2, 'cedar_oil': 1}, {'machine_grease': 1}, 1800),
        ('first_oil', 'Масло первого отжима', 'oil_press', {'sunflower': 3, 'flax': 1}, {'first_oil': 1}, 1800),
        # three boxes of the same price: a dairy good, a treat and a textile good, about 1.2 of the three sold apart
        ('fair_box_brynza', 'Короб: брынза, пряник, подушка', 'loom', {'brynza': 1, 'gingerbread': 1, 'pillow': 1}, {'fair_box': 1}, 300),
        ('fair_box_smoked', 'Короб: копчёный сыр, соленья, букет', 'loom', {'smoked_cheese': 1, 'barrel_pickles': 1, 'bouquet': 1}, {'fair_box': 1}, 300),
        ('fair_box_brine', 'Короб: рассольный сыр, аджика, шарф', 'loom', {'brine_cheese': 1, 'adjika': 1, 'scarf': 1}, {'fair_box': 1}, 300)):
    RECIPES[_id] = dict(id=_id, name=_n, building=_b, inputs=_inp, outputs=_out, seconds=_t, level=50, xp=_xp_r9(_b, _t),
                        calling=ITEMS[next(iter(_out))]['calling'])
# The breeder's own sort: a bed crop of the medium class (two hours, like woad), one heavy pumpkin a bed.
ITEMS['giant_pumpkin'] = dict(id='giant_pumpkin', name='Тыква-великан', price=260, color='#e07b2e', kind='crop', level=50, calling='breeder')
CROPS['giant_pumpkin'] = dict(id='giant_pumpkin', name='Тыква-великан', cost=46, seconds=7200, yield_qty=1, price=260, xp=48, level=50,
                              color='#e07b2e', field=False, calling='breeder')
# What a good gives by itself: the calling screen and the item's info read it (one text for both).
for _id, _about in (
        ('giant_pumpkin', 'Свой сорт: грядка за 2 часа даёт тыкву-великана — дороже любой культуры того же времени.'),
        ('medal_cheese', 'Выставочный сыр — один из самых дорогих товаров фермы: для заказов, подарков и лавки.'),
        ('pattern_cloth', 'Скатерть с узором — дорогой товар для продажи и подарков.'),
        ('feast_loaf', 'Праздничный каравай — дорогой гостинец соседу.'),
        ('trail_map', 'Каждая третья экспедиция приносит карту. Подаренная соседу, она сокращает его ближайшую поездку на четверть.'),
        ('carved_frame', 'Резные наличники украшают окна дома на ферме, их видят и гости. Лишние можно продать или подарить.'),
        ('machine_grease', 'Сутки камни на поле не портят технику, и ремонт не нужен. Можно подарить соседу.'),
        ('first_oil', 'Масло первого отжима — дорогой товар маслобойни.'),
        ('fair_box', 'Короб из трёх товаров разных мастерских: жители платят за него примерно на 20 % больше, чем за три товара порознь.')):
    ITEMS[_id]['about'] = _about
CALLING_GOODS = {cid: [k for k, v in ITEMS.items() if v.get('calling') == cid] for cid in (c['id'] for c in CALLINGS)}

# «Призвания», stage 2, part 2 (FARM_CALLINGS.md §2, owner 2026-12-18): a building of one's own from CALLING_BUILDING_RANK of
# the main or the second calling, one per farm, drawn by scene_buildings.js. Only buildings whose effect works are here; the
# show yard waits for its mechanics. The innkeeper has no building of his
# own: the village already has its «Трактир». ``passive``: no recipes, the effect works while the building stands
# (callings.py: helper_seconds, workshop_seconds, stage_cut, stall_lots).
CALLING_BUILDING_RANK = 6
CALLING_BUILDINGS = {}
for _id, _n, _cid, _about in (
        ('smithy', 'Кузница', 'mechanic', 'Кузнец куёт инструмент помощникам: всё, что помощники ставят на смене, — работы мастерских '
                                          'и кормление животных — идёт на 10 % быстрее.'),
        ('joinery', 'Столярный двор', 'builder', 'Этап стройки деревни, в который ты вложился, идёт на 10 % быстрее, когда начнёт работу.'),
        ('vigor_lab', 'Лаборатория бодрости', 'energy', 'Мельница, кормоцех и маслобойня на этой ферме работают на 15 % быстрее.'),
        ('trade_house', 'Торговый дом', 'trader', 'В твоей лавке на Торговых рядах пять мест вместо трёх.'),
        ('map_tower', 'Башня картографа', 'cartographer', 'Дружба с жителями дальних земель растёт в полтора раза быстрее: '
         'заказы жителей дают поочерёдно два очка дружбы и одно.')):
    BUILDINGS[_id] = dict(id=_id, name=_n, cost=150_000, level=50, w=2, h=2, decor=False, calling=_cid,
                          calling_rank=CALLING_BUILDING_RANK, passive=True, about=_about)
    CALLING_BUILDINGS[_cid] = _id

# The dyer's «Гобеленная» (FARM_CALLINGS.md §2, owner 2026-12-19) is no passive building: it weaves two tapestries, one of them
# in the builder's carved frame. A tapestry is a good of the store: sold, given to a neighbour, given to a resident of the far
# lands (land_guides.gift: friendship once a week) or hung on the farm as the decor of the same id with its own buff
# (decor_buffs.TABLE). Hanging takes the piece from the store (domain build), taking it down gives it back (undo.demolish).
# The breeder's «Питомник» (owner 2026-12-19): no recipes, its panel crosses two crops a day into a pack of sort seeds
# (qw_farm/nursery.py); a second cross the same day takes the cartographer's trail map. The pack is a good of the store,
# priced below the cheapest cross (ten wheat and ten carrots), so selling packs prints no coins.
BUILDINGS['nursery'] = dict(id='nursery', name='Питомник', cost=150_000, level=50, w=2, h=2, decor=False,
                            calling='breeder', calling_rank=CALLING_BUILDING_RANK,
                            about='Раз в день скрещивает две культуры со склада: пакет сортовых семян. Посыпанная им грядка '
                                  'даёт на 30 % больше урожая. Второе скрещивание за день — за карту короткой тропы.')
CALLING_BUILDINGS['breeder'] = 'nursery'
ITEMS['sort_seeds'] = dict(id='sort_seeds', name='Сортовые семена', price=60, color='#8fae5a', kind='product', level=50,
                           about='Посыпь растущую грядку (кнопка в её карточке): урожай с неё будет на 30 % больше. '
                                 'Можно подарить соседу.')
TAPESTRY_SECONDS = 14400
BUILDINGS['tapestry_house'] = dict(id='tapestry_house', name='Гобеленная', cost=150_000, level=50, w=2, h=2, decor=False,
                                   calling='dyer', calling_rank=CALLING_BUILDING_RANK,
                                   about='Ткёт гобелены. Гобелен можно повесить на ферме — он помогает соседям, — '
                                         'подарить соседу или жителю дальних земель.')
CALLING_BUILDINGS['dyer'] = 'tapestry_house'
TAPESTRIES = ('tapestry_meadow', 'tapestry_lands')
for _id, _n, _inp, _col, _about in (
        ('tapestry_meadow', 'Луговой гобелен', {'madder_yarn': 2, 'saffron_yarn': 2, 'wool_cloth': 1}, '#c8503f',
         'Луг в цвету, вытканный мареной и шафраном. На ферме соседние грядки льна, вайды и марены иногда дают штуку сверх урожая.'),
        ('tapestry_lands', 'Гобелен «Дальние земли»', {'indigo_yarn': 2, 'star_yarn': 2, 'carved_frame': 1}, '#46609c',
         'Карта дальних земель в резной раме. На ферме соседняя овчарня иногда даёт шерсть сверху.')):
    _value = sum(ITEMS[k]['price'] * q for k, q in _inp.items()) + _av(TAPESTRY_SECONDS, 50)
    ITEMS[_id] = dict(id=_id, name=_n, price=-(-_value * 11 // 50) * 5, color=_col, kind='product', level=50, tapestry=True,
                      about=_about + ' Жителю дальних земель гобелен дарят раз в неделю: +3 к дружбе.')
    RECIPES[_id] = dict(id=_id, name=_n, building='tapestry_house', inputs=_inp, outputs={_id: 1}, seconds=TAPESTRY_SECONDS,
                        level=50, xp=_xp_r9('tapestry_house', TAPESTRY_SECONDS))   # the house itself is the dyer's lock
    BUILDINGS[_id] = dict(id=_id, name=_n, cost=0, level=1, w=1, h=1, decor=True, tapestry=True,
                          source='Гобеленная Красильщика-ткача: повесь гобелен со склада')

# Orchard hooks (FARM_ORCHARD.md; rules in qw_farm/orchard.py): bound goods of the merchant, live since the orchard exists.
ORCHARD_WIRED = True
ORCHARD_ROWS = [
    ('graft_apple_paradise', 'Прививка «Райская яблоня»', 'graft', 16, 10),
    ('graft_pear_bergamot', 'Прививка «Груша-бергамот»', 'graft', 16, 10),
    ('voucher_orchard', 'Скидочный талон сада −25%', 'voucher', 16, 2),
]
for _id, _n, _kind, _l, _k in ORCHARD_ROWS:
    ITEMS[_id] = dict(id=_id, name=_n, price=0, color='#8fb86a', kind=_kind, bound=True, orchard=True, wired=ORCHARD_WIRED, level=_l)

MERCHANT = dict(
    visits_per_week=2, visit_hours=24, slots=6,                            # 2 visits a week, 24 h each (Moscow day), 6 slots
    rarity_weights=dict(common=60, uncommon=30, rare=10),
    rarity_by_kind=dict(exotic_seed='common', dye='common', scroll='uncommon', graft='uncommon', voucher='uncommon', curio='rare'),
    restock_hours=12, restock_slots=3, lot_day_chance_pct=25,
    scroll_k=12, orchard_k={r[0]: r[4] for r in ORCHARD_ROWS},
    limits=dict(exotic_seed=2, dye=10, graft=1, voucher=1, scroll=1, curio=1),
    pack=PACK_PLANTINGS,                                                                # plantings in one seed pack
    buyback=dict(bonus_pct=30, cap_pct=2, items=('honey', 'jam', 'peacock_feather', 'bouquet', 'pastila', 'grape_jelly')),
    curio_series=[s[0] for s in CURIO_SERIES],
)
assert all(i in ITEMS for i in MERCHANT['buyback']['items'])


def validate_merchant():
    assert len(EXOTIC_CROPS) == 6
    for c in EXOTIC_CROPS.values():
        assert c['seconds'] in CROP_K and c['id'] in ITEMS and c['seed'] in ITEMS and ITEMS[c['seed']]['bound']
    assert all(ITEMS[k].get('bound') for k in ITEMS if ITEMS[k]['kind'] in ('exotic_seed', 'bed_seed', 'dye', 'graft', 'voucher'))
    assert all(ITEMS[CROPS[c]['seed']]['kind'] == 'bed_seed' and ROUTES[r]['outputs'][CROPS[c]['seed']] == BED_SEEDS_PER_TRIP
               for c, r in BED_SEED_ROUTE.items())
    assert all(r.get('exclusive') == 'merchant' for r in RECIPES.values() if r['id'] in SCROLL_RECIPES or any(k in DYES for k in r['inputs']))
    assert len(CURIOS) == 20 and len(CURIO_SERIES) >= 5
    return dict(exotic=len(EXOTIC_CROPS), curios=len(CURIOS))


validate_merchant()


def merchant_catalog():
    return deepcopy(dict(exotic_crops=EXOTIC_CROPS, curios=CURIOS, scrolls=list(SCROLL_RECIPES), config=MERCHANT, orchard_wired=ORCHARD_WIRED))
# ---- Fruit orchard (docs/tasks/FARM_ORCHARD.md; rules: qw_farm/orchard.py) ------------------------------------------------------
# A tree is a 1x1 object that bears fruit again and again ("garden year" = one cycle of TREE_CYCLE seconds). Fruit rows of CROPS stay (price,
# old plantings, fields and recipes keep working); their NEW plantings on beds and fields are closed (``orchard`` = the species, ``field`` False).
TREE_RENT_STEP = 25                 # progressive daily rent for each tree beyond the land allowance
TREE_RENT_FREE_OFFSET = 13          # the first size - 13 trees pay only plot_upkeep
TREE_CYCLE = 86400                  # a garden year: 24 hours (one visit a day; the fruit waits ripe, nothing spoils). Revised 2026-10-23, was 20 h
TREE_YOUNG_HARVESTS, TREE_ADULT_HARVESTS, TREE_CENTURY_HARVESTS = 5, 20, 100   # harvest n: Y up to 5, Y+1 up to 20, Y+2 later; "century" from the 100th
TREE_PEST_PCT = 20                  # per cycle, deterministic (hash of farm, tree and harvests); a pest never lowers the yield
TREE_GOLD_PERMILLE = (20, 40)       # golden fruit per harvest of an adult tree / a century tree
TREE_PRUNE_EVERY = 7                # dry branches every 7 harvests; pruning gives wood x2 and +1 fruit for the next 7 harvests
TREE_PRUNE_WOOD = 2
TREE_WATER_CUT = 150                # permille: a helper's watering shortens the sapling phase by 15%
TREE_HELP_PCT = 20                  # a neighbour's help: -20% of the time left in the current cycle
TREE_BIRDHOUSE_RADIUS = 2           # a birdhouse within 2 cells treats a pest by itself
TREE_VOUCHER_DISCOUNT_PCT = 25      # a discount voucher (the merchant's, a festival's)
TREE_REFUND_WOOD = 2
TREE_PESTS = (('caterpillar', 'Гусеница в кепке'), ('aphid', 'Тля'), ('moth', 'Плодожорка'))
# species, name, sapling name, fruit id, level, juvenile cycles, ADULT yield A, XP per cycle, sapling price (revised 2026-10-23 on player feedback)
# A = clamp(round(640 / fruit price), 5, 10): cheaper fruit, more pieces; a tree earns A * price = 610-700 coins a day, within +-20% of the best bed of its era (2 visits a day). A young tree gives 60% of A, a century tree 125%. The first harvest comes after
# juvenile + 1 cycles. Sapling = 3 days of an adult tree's fruit sales at the warehouse price (3 * A * price, rounded to 10). XP per cycle is 1-2
# on purpose: the orchard is a coin and fruit source, not a levelling engine (balance simulator, FARM_ORCHARD.md section 9).
_TREE_ROWS = [
    ('apple', 'Яблоня', 'Саженец яблони', 'apple', 16, 1, 10, 1, 1920),
    ('cherry', 'Вишня', 'Саженец вишни', 'cherry', 20, 1, 6, 1, 2000),
    ('pear', 'Груша', 'Саженец груши', 'pear', 24, 1, 10, 1, 1980),
    ('plum', 'Слива', 'Саженец сливы', 'plum', 28, 1, 9, 1, 1840),
    ('apricot', 'Абрикос', 'Саженец абрикоса', 'apricot', 36, 2, 9, 2, 1860),
    ('peach', 'Персик', 'Саженец персика', 'peach', 44, 1, 9, 2, 1920),
    ('pomegranate', 'Гранат', 'Саженец граната (в кадке)', 'pomegranate', 47, 2, 5, 2, 2070),
]
# Sapling prices before the revision: planted trees paid them, the farms get the difference back once (orchard.reprice).
OLD_SAPLING_COSTS = {'apple': 2300, 'cherry': 2700, 'pear': 2400, 'plum': 2400, 'apricot': 2500, 'peach': 2600, 'pomegranate': 3300}
TREES = {}
for _sp, _n, _sn, _fruit, _l, _j, _y, _x, _c in _TREE_ROWS:
    TREES[_sp] = dict(id=_sp, name=_n, sapling=_sn, fruit=_fruit, level=_l, juvenile=_j, yield_qty=_y, xp=_x, cost=_c, potted=_sp == 'pomegranate')
    CROPS[_fruit]['orchard'] = _sp
    CROPS[_fruit]['field'] = False
TREE_BY_FRUIT = {t['fruit']: t['id'] for t in TREES.values()}
# There is no separate tree limit (owner decision 2026-10-23): a tree takes one free cell, the only limits are free space and object_limit.


# Grafts change only the look of a planted tree (``obj['look']``). More grafts (festivals) register here: item id -> species, look, look name.
GRAFTS = {
    'graft_apple_paradise': dict(species='apple', look='paradise', name='Райская яблоня'),
    'graft_pear_bergamot': dict(species='pear', look='bergamot', name='Груша-бергамот'),
}

def register_graft(item_id, species, look, name, level=16):
    """A graft (merchant, festival) is a bound warehouse item that changes only the ``look`` of a planted tree of ``species``."""
    GRAFTS[item_id] = dict(species=species, look=look, name=name)
    ITEMS.setdefault(item_id, dict(id=item_id, name=f'Прививка «{name}»', price=0, color='#8fb86a', kind='graft', bound=True, orchard=True, wired=True, level=level))


# Festival grafts (qw_farm/festivals.py lots with the same ids): the look names are the drawing slots of the artist.
for _gid, _gname, _glook in [('fest_posid_graft', 'Яблоня в уютном чехле', 'cozy'), ('fest_ny_graft', 'Яблоня в инее', 'frost'), ('fest_flw_graft', 'Яблоня в цвету', 'bloom')]:
    register_graft(_gid, 'apple', _glook, _gname)
register_graft('fest_cosm_graft', 'pear', 'starry', 'Звёздная груша')   # День космонавтики: light specks in the leaves at night

ITEMS['rejuvenating_apple'] = dict(id='rejuvenating_apple', name='Молодильное яблочко', price=500, color='#e8c04a', kind='product')
BUILDINGS['dryer'] = dict(id='dryer', name='Сушильня', cost=6000, level=20, w=2, h=2, decor=False)
BUILDINGS['cellar'] = dict(id='cellar', name='Погребок «Ноль градусов»', cost=8500, level=24, w=2, h=2, decor=False)
BUILDINGS['birdhouse'] = dict(id='birdhouse', name='Скворечник', cost=1500, level=16, w=1, h=1, decor=True)
CELLAR_MOTTO = 'Безалкогольно. Градус — только в названии'
# id, recipe name, building, inputs, output qty, minutes, level, colour, item name. Price = (inputs + AV) / output by the workshop value law.
_ORCHARD_RECIPES = [
    ('garden_infusion', 'Заварить садовый настой', 'teahouse', {'garlic': 1, 'chamomile': 2}, 3, 10, 16, '#7aa86a', 'Садовый настой «Гусеницам вход воспрещён»'),
    ('charlotte', 'Испечь шарлотку', 'bakery', {'apple': 2, 'flour': 1, 'egg': 2}, 1, 20, 16, '#d9a05a', 'Шарлотка'),
    ('apple_juice', 'Отжать яблочный сок', 'juicery', {'apple': 2}, 2, 10, 16, '#e0b84a', 'Яблочный сок'),
    ('caramel_apples', 'Яблоки в карамели', 'confectionery', {'apple': 2, 'honey': 1}, 2, 15, 19, '#b5452f', 'Яблоки в карамели'),
    ('cherry_jam_5min', 'Сварить варенье «Пятиминутка»', 'kitchen', {'cherry': 2, 'honey': 1}, 2, 5, 20, '#8f1c32',
     'Вишнёвое варенье «Пятиминутка» (варится пять минут, честно)'),
    ('cherry_juice', 'Отжать вишнёвый сок', 'juicery', {'cherry': 2}, 2, 10, 20, '#9c1c34', 'Вишнёвый сок'),
    ('dried_apples', 'Насушить яблок', 'dryer', {'apple': 3}, 2, 30, 20, '#e6c88a', 'Сушёные яблоки'),
    ('dried_cherry', 'Навялить вишни', 'dryer', {'cherry': 2}, 1, 30, 22, '#7a1a2c', 'Вяленая вишня'),
    ('pear_juice', 'Отжать грушевый сок', 'juicery', {'pear': 2}, 2, 10, 24, '#d6d98a', 'Грушевый сок'),
    ('apple_pear_puree', 'Протереть яблочно-грушевое пюре', 'kitchen', {'apple': 2, 'pear': 1}, 2, 15, 24, '#e2c98a', 'Яблочно-грушевое пюре'),
    ('cider_zero', 'Выдержать сидр «Ноль процентов»', 'cellar', {'apple_juice': 3}, 2, 60, 24, '#e6c25a', 'Сидр «Ноль процентов»'),
    ('pear_kvass', 'Заквасить грушевый квас', 'cellar', {'pear': 2, 'kvass': 1}, 2, 40, 25, '#cdbf6a', 'Грушевый квас'),
    ('mead_zero', 'Настоять медовуху-безградуху', 'cellar', {'honey': 3, 'apple_juice': 1}, 2, 60, 26, '#d6a83a', 'Медовуха-безградуха'),
    ('belev_pastila', 'Высушить белёвскую пастилу', 'dryer', {'apple_pear_puree': 2, 'egg': 1}, 2, 60, 26, '#e8d6a8', 'Белёвская пастила'),
    ('cherry_tincture', 'Настоять вишнёвую настойку', 'cellar', {'cherry_juice': 2, 'honey': 1}, 2, 120, 27, '#7a1a2c', 'Вишнёвая настойка «На честном слове»'),
    ('prunes', 'Высушить чернослив', 'dryer', {'plum': 3}, 2, 40, 28, '#3f2a4f', 'Чернослив'),
    ('plum_liqueur', 'Настоять сливянку', 'cellar', {'plum': 3, 'honey': 1}, 2, 120, 30, '#5a3a7a', 'Сливянка «Сливки общества»'),
    ('uzvar', 'Сварить узвар', 'kitchen', {'dried_apples': 1, 'prunes': 1, 'honey': 1}, 3, 20, 30, '#a8703a', 'Узвар'),
    ('mulled_nevein', 'Сварить глинтвейн-невейн', 'cellar', {'cider_zero': 1, 'cherry_juice': 1, 'ginger': 1, 'honey': 1}, 2, 30, 32, '#a8323a', 'Глинтвейн-невейн'),
    ('pear_sparkle', 'Взбодрить шипучку «Игристая груша»', 'cellar', {'pear_juice': 3, 'honey': 1}, 2, 90, 34, '#e0e6a0', 'Шипучка «Игристая груша»'),
    ('dried_apricot', 'Насушить курагу', 'dryer', {'apricot': 3}, 2, 40, 36, '#e0963a', 'Курага'),
    ('apricot_five_star', 'Выдержать «Пять звёздочек»', 'cellar', {'dried_apricot': 2, 'honey': 1}, 1, 240, 38, '#e8a850', 'Абрикосовый «Пять звёздочек» 0%'),
    ('cellar_chest', 'Собрать погребной сундучок', 'cellar', {'cider_zero': 1, 'pear_kvass': 1, 'cherry_tincture': 1, 'plum_liqueur': 1}, 1, 60, 40, '#8a6a4a',
     'Погребной сундучок «Ноль градусов»'),
    ('rejuvenating_elixir', 'Выдержать эликсир «Молодильный»', 'cellar', {'rejuvenating_apple': 1, 'mead_zero': 1}, 1, 120, 40, '#f0d878', 'Эликсир «Молодильный» 0%'),
    ('peach_punch', 'Смешать персиковый пунш', 'cellar', {'peach': 2, 'pear_juice': 1, 'mint': 1}, 2, 60, 45, '#f2a07a', 'Персиковый пунш «Бархатный сезон»'),
]
ORCHARD_RECIPE_IDS = frozenset(r[0] for r in _ORCHARD_RECIPES)
ORCHARD_ITEM_IDS = ORCHARD_RECIPE_IDS | {'rejuvenating_apple'}
# Exact pre-audit prices are needed to preserve refunds for caravans already in progress.
OLD_ORCHARD_PRICES = {}
for _i, _rn, _b, _inp, _q, _min, _l, _col, _name in _ORCHARD_RECIPES:
    _t = _min * 60
    _old_vin = sum(OLD_ORCHARD_PRICES.get(k, ITEMS[k]['price']) * q for k, q in _inp.items())
    _old_av = math.ceil(round(_t / 60 * (2.5 + 0.1 * _l), 6))
    OLD_ORCHARD_PRICES[_i] = math.ceil((_old_vin + _old_av) / _q)
    _vin = sum(ITEMS[k]['price'] * q for k, q in _inp.items())
    # Only the sandbox-era orchard rows use the new law; older recipes retain their prices and XP.
    _value_minutes = 60 * math.sqrt(_min / 60) if _min > 60 else _min
    _value_added = math.ceil(round(_value_minutes * (2.5 + 0.1 * _l), 6))
    ITEMS[_i] = dict(id=_i, name=_name, price=math.ceil((_vin + _value_added) / _q), color=_col, kind='product')
    RECIPES[_i] = dict(id=_i, name=_rn, building=_b, inputs=_inp, outputs={_i: _q}, seconds=_t, level=_l, xp=_xp_r9(_b, _t))
# Shop-window texts (the drinks of the cellar: «0%» is always in the name or in this line; no drunkenness mechanics anywhere).
ORCHARD_TEXT = dict(
    garden_infusion='Гусеницам вход воспрещён. Тля читает плохо, но понимает.',
    cider_zero='Ноль процентов алкоголя, сто процентов яблок, двести процентов шипения.',
    pear_kvass='Квасили грушу. Груша не возражала.',
    mead_zero='Медведь Пух: «Градусов ноль, мёда — все».',
    cherry_tincture='Настояна на честном слове. Слово крепче, чем настойка: в ней 0%.',
    plum_liqueur='Подаётся в приличном обществе: курицам, гусям и одному павлину.',
    mulled_nevein='Горячий и пряный. Вина в нём нет — и вины тоже.',
    pear_sparkle='Пузырьки настоящие, повод придумайте сами.',
    apricot_five_star='Звёздочки поставила Неведома Зверушка в отзыве. Выдержка — четыре часа, градусов — ноль.',
    cellar_chest='Дегустация без последствий: наутро стыдно только за съеденную пастилу.',
    rejuvenating_elixir='Молодит на один день. Проверено на петухе: кукарекал на час раньше.',
    peach_punch='Бархатный, как персик. Сезон — как повезёт.',
    rejuvenating_apple='Выросло на груше. Садовники не объясняют.',
)


def validate_orchard():
    assert all(t['fruit'] in CROPS and CROPS[t['fruit']]['orchard'] == t['id'] and not CROPS[t['fruit']]['field'] for t in TREES.values())
    assert [t['level'] for t in TREES.values()] == sorted(t['level'] for t in TREES.values())
    assert all(g['species'] in TREES for g in GRAFTS.values()) and all(i in ITEMS for i in GRAFTS)
    assert all(RECIPES[r]['level'] >= BUILDINGS[RECIPES[r]['building']]['level'] for r in ORCHARD_RECIPE_IDS)
    assert all(t['cost'] <= 3.5 * t['yield_qty'] * ITEMS[t['fruit']]['price'] and t['cost'] < OLD_SAPLING_COSTS[t['id']] for t in TREES.values())
    return dict(trees=len(TREES), recipes=len(ORCHARD_RECIPE_IDS))


validate_orchard()


def orchard_catalog():
    return deepcopy(dict(trees=TREES, grafts=GRAFTS, texts=ORCHARD_TEXT, motto=CELLAR_MOTTO,
                         pests=[dict(id=i, name=n) for i, n in TREE_PESTS],
                         rules=dict(cycle=TREE_CYCLE, young=TREE_YOUNG_HARVESTS, adult=TREE_ADULT_HARVESTS, century=TREE_CENTURY_HARVESTS,
                                    prune_every=TREE_PRUNE_EVERY, birdhouse_radius=TREE_BIRDHOUSE_RADIUS, help_pct=TREE_HELP_PCT,
                                    discount_pct=TREE_VOUCHER_DISCOUNT_PCT, gold_permille=list(TREE_GOLD_PERMILLE))))


def _register_plantation_processing():
    lv = 32
    ITEMS['tea_leaf'] = TEA_LEAF_ITEM
    BUILDINGS['tea_factory'] = dict(id='tea_factory', name='Чайная фабрика', cost=12_000, level=lv, w=2, h=2, decor=False)
    for item, name, recipe_name, building, inputs, qty, minutes, color in (
        ('wine_zero', 'Вино 0%', 'Выдержать безалкогольное вино', 'cellar', {'grape': 4}, 2, 45, '#873e60'),
        ('raisin', 'Изюм', 'Высушить виноград', 'dryer', {'grape': 4}, 2, 30, '#79535f'),
        ('green_tea', 'Зелёный чай', 'Свернуть и высушить зелёный чай', 'tea_factory', {'tea_leaf': 5}, 2, 20, '#729549'),
        ('black_tea', 'Чёрный чай', 'Завялить и высушить чёрный чай', 'tea_factory', {'tea_leaf': 8}, 3, 35, '#82533d'),
    ):
        seconds = minutes * 60
        value_in = sum(ITEMS[k]['price'] * n for k, n in inputs.items())
        price = math.ceil((value_in + _av(seconds, lv)) / qty)
        ITEMS[item] = dict(id=item, name=name, price=price, color=color, kind='product')
        RECIPES[item] = dict(id=item, name=recipe_name, building=building, inputs=inputs, outputs={item: qty},
                             seconds=seconds, level=lv, xp=_xp_r9(building, seconds))


_register_plantation_processing()

for _wine_id, _wine_name in (
    ('wine_aged', 'Выдержанное вино 0%'),
    ('wine_reserve', 'Погребной резерв 0%'),
    ('wine_collectors', 'Коллекционное вино 0%'),
):
    ITEMS[_wine_id] = {**ITEMS['wine_zero'], 'id': _wine_id, 'name': _wine_name}

_chest = RECIPES['cellar_chest']
RECIPES['cellar_chest_reserve'] = {
    **_chest, 'id': 'cellar_chest_reserve', 'name': 'Собрать сундучок с погребным резервом',
    'inputs': {**{item: qty for item, qty in _chest['inputs'].items() if item != 'cider_zero'}, 'wine_reserve': 1},
}

# Coffee and cotton. Recipes use the standard workshop value law and never change existing item prices.
ITEMS['coffee_cherry'] = dict(id='coffee_cherry', name='Кофейные ягоды', price=60, color='#b84347', kind='product')
ITEMS['cotton'] = dict(id='cotton', name='Хлопок-сырец', price=35, color='#ece2c8', kind='product')
BUILDINGS['coffee_roastery'] = dict(id='coffee_roastery', name='Обжарочная', cost=18_000, level=38, w=2, h=2, decor=False)
for _item, _name, _recipe, _building, _inputs, _qty, _minutes, _lv, _color in (
    ('coffee_beans', 'Кофе в зёрнах', 'Обжарить кофейные зёрна', 'coffee_roastery', {'coffee_cherry': 4}, 2, 20, 38, '#80533b'),
    ('espresso', 'Эспрессо', 'Сварить эспрессо', 'teahouse', {'coffee_beans': 1}, 1, 10, 38, '#684235'),
    ('latte', 'Латте', 'Сварить латте', 'teahouse', {'coffee_beans': 1, 'milk': 2}, 1, 15, 38, '#c39a72'),
    ('cotton_yarn', 'Хлопковая пряжа', 'Спрясть хлопковую пряжу', 'spinnery', {'cotton': 4}, 2, 12, 41, '#dac9a8'),
    ('chintz', 'Ситец', 'Соткать ситец', 'weavery', {'cotton_yarn': 2}, 1, 25, 41, '#9db3ba'),
    ('shirt', 'Рубашка', 'Сшить ситцевую рубашку', 'tailor', {'chintz': 1}, 1, 30, 41, '#a9bec4'),
):
    _seconds = _minutes * 60
    _value_in = sum(ITEMS[key]['price'] * quantity for key, quantity in _inputs.items())
    # Round AV in tenths to avoid overcharging when a whole-coin AV lands above the float boundary.
    _value_added = (_minutes * (25 + _lv) + 9) // 10
    _price = (_value_in + _value_added + _qty - 1) // _qty
    ITEMS[_item] = dict(id=_item, name=_name, price=_price, color=_color, kind='product')
    RECIPES[_item] = dict(id=_item, name=_recipe, building=_building, inputs=_inputs, outputs={_item: _qty},
                          seconds=_seconds, level=_lv, xp=_xp_r9(_building, _seconds))

# «Кофе в Обжарочной» (docs/tasks/FARM_COFFEE.md, owner 2026-12-19): four drinks of the roastery by the same value law;
# with the Чайная беседка's espresso they are drunk for an hour's boost (qw_farm/coffee.py, «Выпить» = calling_use).
for _item, _name, _recipe, _inputs, _minutes, _color in (
    ('cappuccino', 'Капучино', 'Сварить капучино', {'coffee_beans': 1, 'milk': 1}, 10, '#cfa27a'),
    ('honey_raf', 'Медовый р-рраф', 'Взбить медовый р-рраф', {'coffee_beans': 1, 'milk': 1, 'honey': 1}, 15, '#e0b25e'),
    ('cherry_coffee', 'Вишнёвый кофе', 'Сварить вишнёвый кофе', {'coffee_beans': 1, 'cherry_syrup': 1}, 15, '#8e2f3c'),
    ('ginger_coffee', 'Имбирный кофе', 'Сварить имбирный кофе', {'coffee_beans': 1, 'ginger': 1}, 15, '#b98a4a'),
):
    _value_in = sum(ITEMS[key]['price'] * quantity for key, quantity in _inputs.items())
    _price = _value_in + (_minutes * (25 + 38) + 9) // 10
    ITEMS[_item] = dict(id=_item, name=_name, price=_price, color=_color, kind='product')
    RECIPES[_item] = dict(id=_item, name=_recipe, building='coffee_roastery', inputs=_inputs, outputs={_item: 1},
                          seconds=_minutes * 60, level=38, xp=_xp_r9('coffee_roastery', _minutes * 60))
for _item, _about in (('espresso', 'Час мастерские фермы работают на 10 % быстрее.'),
                      ('cappuccino', 'Час грядки растут на 10 % быстрее.'),
                      ('honey_raf', 'Час заказы жителей приносят на 10 % больше монет.'),
                      ('cherry_coffee', 'Час животные дают продукцию на 10 % быстрее.'),
                      ('ginger_coffee', 'Экспедиция, отправленная в этот час, на 10 % короче.')):
    ITEMS[_item].update(use='Выпить', about=_about + ' Действует одна чашка.')

# The shared output keeps its original price. This cotton route earns the same AV as any L41 workshop.
RECIPES['sundress_chintz'] = dict(id='sundress_chintz', name='Сшить ситцевый сарафан', building='tailor',
                                inputs={'chintz': 1, 'cotton_yarn': 1}, outputs={'sundress': 1},
                                seconds=38 * 60, level=41, xp=_xp_r9('tailor', 38 * 60))

# «Заводская слобода», stage 1 (docs/tasks/FARM_KOMBINAT.md, owner approval 2026-12-18): the boxes of the factory lines,
# goods of the catalog (the farm's store keeps them, neighbours can be given them). A box costs its raw goods plus a fifth
# of the added value of an 8-hour shift at the line's level (the workshop law); qw_farm/kombinat.py runs the lines.
KOMBINAT_LINE_LEVEL = {'canning': 71, 'dairy': 74, 'textile': 78}
KOMBINAT_SHIFT_SECONDS = 8 * 3600
KOMBINAT_BOXES = 5
KOMBINAT_BOX_ROWS = (     # box id, line, name, raw goods of one box, colour
    ('tomato_paste_box', 'canning', 'Ящик томатной пасты', {'tomato': 60}, '#c8452f'),
    ('cucumber_jar_box', 'canning', 'Ящик огурцов в банках', {'cucumber': 80}, '#5f9a48'),
    ('apricot_compote_box', 'canning', 'Ящик абрикосового компота', {'apricot': 20}, '#e59a3a'),
    ('condensed_milk_box', 'dairy', 'Ящик сгущёнки', {'milk': 90}, '#4f7fb0'),
    ('cheese_head_box', 'dairy', 'Ящик сыра головами', {'milk': 110}, '#e2b347'),
    ('cottage_cheese_box', 'dairy', 'Ящик творога', {'milk': 70, 'egg': 10}, '#e9e3d0'),
    ('chintz_roll', 'textile', 'Рулон ситца', {'chintz': 4}, '#d9667a'),
    ('linen_roll', 'textile', 'Рулон льна', {'linen': 15}, '#c9b48a'),
    ('wool_roll', 'textile', 'Рулон шерсти', {'yarn': 30}, '#9a7bb0'),
)
for _id, _line, _n, _raw, _col in KOMBINAT_BOX_ROWS:
    ITEMS[_id] = dict(id=_id, name=_n, color=_col, kind='product', level=KOMBINAT_LINE_LEVEL[_line], kombinat=_line,
                      price=sum(ITEMS[k]['price'] * q for k, q in _raw.items())
                            + math.ceil(_av(KOMBINAT_SHIFT_SECONDS, KOMBINAT_LINE_LEVEL[_line]) / KOMBINAT_BOXES),
                      about='Товар Заводской слободы: город берёт его по заказам, жители — с грузовика; годится в фонд '
                            'деревни и в подарок.')
