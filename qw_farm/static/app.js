import './address.js';
import {mountDashaGame,dashaReasonText,localizeWagerNotice} from './dasha-game.js';
import {mountOlegGame} from './oleg-game.js?v=20261126-exit';
import {mountBallistaGame} from './ballista-game.js?v=20261126-exit';
import {mountPieGame} from './pie-game.js?v=20261126-exit';
import {mountSantaBattle,playerLook} from './santa-battle.js?v=20261230-layers';
import {FarmScene,farmLightingAt} from './scene.js?v=20261218-callings6';
import {CATEGORIES,categoryOf,swansLeft,readyInfo,listObjects,countByCategory,pushToast,expireToasts,toastText,wheelScrollDelta,buildingPurpose} from './scene_map.js';
import {openFieldGame} from './field_overlay.js?v=20261219-repeat';
import {openPlantationGame} from './plantation_overlay.js?v=20261124-plantation-work';
import {yieldQty,growthPermille,sprayBonus} from './tractor_game.js?v=20261219-repeat';
import * as FEST from './festivals.js?v=20261212-settings';
import {emblemSvg,CALLING_ORDER} from './calling_art.js?v=20261213-callings';
import {horsemanDisplay,openHorsemanDialog,renderHorsemanCard} from './horseman.js';
import * as MERCH from './merchant.js';
import * as DECOR from './decor_buffs.js?v=20261217-buffs';
import * as ORCH from './orchard.js';
const REFUND=ORCH;   // demolition / cancel-sowing refund helpers live in orchard.js (the ASSETS list of qw_farm/api.py)
import {createFriendRequests} from './friend_requests.js';
import {createConstruction,clearOfHeader,cashBonusText} from './construction.js?v=20261219-hover';
import {VILLAGE_BUILDING_EFFECTS} from './village_building_effects_manifest.js?v=20261223-plate';
import {renderBulletin} from './village_bulletin.js';
import * as NAV from './farm_nav.js?v=20261219-kombinat';
import {renderCooperative,coopFacts,createCoopMap,COOP_MAP_CENTER} from './coop_view.js?v=20261219-coopmap';
import {renderKombinat,kombinatFacts,createKombinatMap,KOMBINAT_MAP_CENTER} from './kombinat_view.js?v=20261219-coopmap';
import {FIGURE as OUTFIT_FIGURE,AVATAR as OUTFIT_AVATAR} from './feather_outfits.js?v=20261213-feather-shop';
import {WINTER as WINTER_CLOTHES} from './winter_outfits.js?v=20261213-winter';
import {drawPlotCard} from './lumberjack_art.js';
import {createFarLands,landOf,tractStage,FAR_LANDS} from './far_lands_map.js?v=20261223-post';
import {openTripGame,canPlay,finalOutputs,bonusLine,grams as tripGrams} from './trip_game.js?v=20261212-stars';
import {LONG_HINT,cropLock,callingOpen,seedStats,sortSeeds,planMachine,planRepeat,planTap,remember} from './farm_runs.js?v=20261213-goods';
import * as LAYOUT from './layout_edit.js?v=20261217-relayout';
import {parseInvite,parseInviteHint,incomingInvite,clearInvite,openTelegram,shareLink,mailtoUrl} from './invite.js';
import {BULLFINCH_SVG} from './festival_art.js';
import {boardName,writeBoard} from './name_board.js';
// The Telegram bridge (SDK, safe-area, fullscreen, BackButton, header colors) is the shared shell: window.QW from /app/shell/qw-shell.js.
const QW=globalThis.QW;
const inTelegram=()=>Boolean(QW?.isTelegram?.());
let lightingMode='auto',lightingTimer=null,chromeColor='';
try{const stored=localStorage.getItem('qw-farm.lighting');if(['auto','day','night'].includes(stored))lightingMode=stored;}catch{}
function updateFarmLighting(){
 const state=farmLightingAt(new Date(),lightingMode),dark=state.darkness>=.5,root=document.documentElement;
 root.dataset.farmTheme=dark?'night':'day';root.dataset.farmPhase=state.phase;
 root.style.colorScheme=dark?'dark':'light';
 const toggle=$('lighting-toggle'),labels={auto:'по времени',day:'всегда день',night:'всегда ночь'};
 if(toggle){toggle.dataset.mode=lightingMode;toggle.dataset.dark=String(dark);toggle.setAttribute('aria-label',`Свет: ${labels[lightingMode]}. Нажми, чтобы сменить режим`);toggle.title=`Свет: ${labels[lightingMode]}`;}
 const color=dark?'#172821':'#efeee4';
 document.querySelector('meta[name="theme-color"]')?.setAttribute('content',color);
 document.querySelector('meta[name="color-scheme"]')?.setAttribute('content',dark?'dark':'light');
 scene.setLighting(state);
 if(color!==chromeColor){chromeColor=color;try{QW?.configure({color});}catch{}}
}
// «Контрастный режим» is an Account setting (UI_RULES §16): /start and /me carry `contrast_mode`, and QW.prefs.applyAccount
// (called where address_form is read) lets the server value win over the device cache. A response without the field (demo
// stand) changes nothing; the shell alone sets <html data-qw-contrast> and fires qw:contrast, which the scene listens to.
function setLightingMode(value){
 lightingMode=['auto','day','night'].includes(value)?value:'auto';
 try{localStorage.setItem('qw-farm.lighting',lightingMode);}catch{}
 updateFarmLighting();
}
const $=id=>document.getElementById(id);
const S={form:'n',me:null,farm:null,catalog:null,tab:'orders',seed:'wheat',selected:null,config:null,speed:1,busy:false,pending:null,placing:null,find:{category:'all',ready:false},inv:{q:'',cat:'all',shop:'all'},lastRun:null};
function lastRunKey(id){return `qw-farm.lastRun.${id}`;}
function loadLastRun(id){try{const v=JSON.parse(localStorage.getItem(lastRunKey(id))||'null');return v&&typeof v==='object'&&['tractor','harvester'].includes(v.machine)?v:null;}catch{return null;}}
function rememberMachineCommand(payload){
 if(payload.kind!=='machine_run')return;
 const last=remember(S.me?.id===payload.actor?S.lastRun:loadLastRun(payload.actor),payload.data);
 try{localStorage.setItem(lastRunKey(payload.actor),JSON.stringify(last));}catch{}
 if(S.me?.id===payload.actor)S.lastRun=last;
}
let mode=new URLSearchParams(location.search).get('identity');
S.invite=incomingInvite();
document.body.classList.add('compact');
const API='/api/farm/v1';
// Account-level form of address (он / она / не указывать); unknown means neutral wording. See static/address.js.
const gf=(m,f,n)=>globalThis.QWAddress?globalThis.QWAddress.g(S.form,m,f,n):n;
const VILLAGE_VOICES={
 'Филиныч':['Рад знакомству! Хороший урожай начинается с маленькой грядки.','Твоя ферма радует глаз. Поможешь собрать угощения для соседей?','Тебе здесь всегда рады. Без твоего урожая наши посиделки уже не те!'],
 'Агата':['Заходи к столу! Я как раз подбираю продукты для нового рецепта.','С твоими продуктами даже простой обед получается праздничным.','Я уже поставила для тебя чашку. Сегодня снова готовим вместе?'],
 'Почтальон Ёж':['Письма доставлены! А вот за вкусностями пришлось зайти к тебе.','Твоя посылка всегда приходит вовремя. На тебя можно положиться!','У меня для тебя добрые вести. И место в сумке для нашего заказа!'],
 'Механик Крот':['Шестерёнки готовы. Теперь бы перекусить перед работой!','С твоей помощью мастерская работает как часы.','Заходи, друг! Лучшие идеи приходят после хорошего обеда.'],
 'Кошка Кая':['Я выбираю самые свежие продукты. Покажешь свой урожай?','Мне нравится твой вкус. У тебя всегда найдётся что-то особенное.','Я оставила тебе лучшее место на площади. Расскажешь, что вырастило хозяйство?'],
 'Кошка Соня':['Можно я ещё немного посплю? Только сначала погрею лапки о тёплый плед.','Узнаю твои шаги. Ради мягкого пледа и тёплых носков даже приятно просыпаться.','Для тебя я уже проснулась! Давай устроим тихий вечер: чай, одеяло и немного пряжи.'],
 'Суслик Игорь':['Запасы сами себя не соберут! Проверим, что сегодня на складе?','Вот это надёжный поставщик! С тобой моя кладовая не пустует.','Я припас для тебя добрые слова. А для кладовой — ещё одну просьбу!'],
 'Неведома Зверушка':['Из-за кустов кто-то любопытно смотрит на твой урожай…','Зверушка узнаёт тебя и смело выходит на площадь.','Зверушка радостно машет лапкой: ты теперь свой!'],
 'Медведь Пух':['Утро только началось, а мне уже мало бодрости! Найдётся у тебя что-нибудь на заряд?','С твоими зарядами я за день успеваю втрое больше! Давай ещё баночку-другую?','Для тебя у бочки всегда тёплое место. А для моей кружки — ещё один заказ!']
 ,'Лиса Даша':['Ой, это у тебя выпало? Я как раз искала морковку для своего тайника.','Ты меня поймал! Лучше принеси морковку сам — всё честно.','Карман проверил? Шучу. Почти.']
 ,'Петух Олег':['Ку-ка-ре-ку! До рассвета нужен завтрак для всей площади.','Спасибо за зерно! Завтра снова разбужу деревню.','Порядок в деревне начинается с хорошего утра!']
};
const VOICE_FORMS={'Заходи, друг!':['Заходи, подруга!','Заходи, не стесняйся!'],'Вот это надёжный поставщик!':['Вот это надёжная поставщица!','Вот это надёжные поставки!'],'ты теперь свой!':['ты теперь своя!','теперь ты в нашей компании!']};
const voiceFor=t=>{for(const[m,[f,n]]of Object.entries(VOICE_FORMS))if(t.includes(m))return t.replace(m,gf(m,f,n));return t;};
let merchantToastKey='',villageResident=null,villageSheet=null,villageBulletinSource=null,villageSceneSignature='',villageVisitor=null,dashaGame=null,dashaGameOpen=false,olegGame=null,olegGameOpen=false,ballistaGame=null,ballistaGameOpen=false,pieGame=null,pieGameOpen=false,santaGame=null,santaGameOpen=false;
let villageSession=null,villagePulseTimer=null,villagePresenceBound=false,villageEnterPending=null,villageTalkPending=false;
const VILLAGE_POOH='Медведь Пух';
const VILLAGE_CREW_NAMES=['Механик Крот',VILLAGE_POOH,'Кошка Кая'];
const VILLAGE_CREW_KEYS=['krot','pooh','kaya'];
// Generated by scripts/art/village/build_village.py. Each entry contains the ground anchor and approved SVG.
const VILLAGE_RESIDENT_FIGURES={"Филиныч":[[1052,771],"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-18 -50 36 54\" class=\"bc-art\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M-7.6 0.6A8.6 2.6 0 1 0 9.6 0.6A8.6 2.6 0 1 0 -7.6 0.6Z\" fill=\"#41623530\"/><path d=\"M-3 -4L-3 -1.1\" fill=\"none\" stroke=\"#c78f4d\" stroke-width=\"1.9\" stroke-linecap=\"round\"/><path d=\"M3 -4L3 -1.1\" fill=\"none\" stroke=\"#c78f4d\" stroke-width=\"1.9\" stroke-linecap=\"round\"/><path d=\"M-5 -0.8L-1 -0.8\" fill=\"none\" stroke=\"#b47d43\" stroke-width=\"1.3\" stroke-linecap=\"round\"/><path d=\"M1 -0.8L5 -0.8\" fill=\"none\" stroke=\"#b47d43\" stroke-width=\"1.3\" stroke-linecap=\"round\"/><path d=\"M-8.4 -12A8.4 10.7 0 1 0 8.4 -12A8.4 10.7 0 1 0 -8.4 -12Z\" fill=\"#a58b65\"/><path d=\"M-4.7 -11.4A5.7 8.5 0 1 0 6.7 -11.4A5.7 8.5 0 1 0 -4.7 -11.4Z\" fill=\"#d5c49c\"/><path d=\"M-9.2 -13.7A2.7 7 0 1 0 -3.8 -13.7A2.7 7 0 1 0 -9.2 -13.7Z\" fill=\"#947950\"/><path d=\"M4.4 -13.7A2.1 6.8 0 1 0 8.6 -13.7A2.1 6.8 0 1 0 4.4 -13.7Z\" fill=\"#a58b65\"/><path d=\"M-7.2 -13L-6.1 -8\" fill=\"none\" stroke=\"#b69c73\" stroke-width=\"0.8\" stroke-linecap=\"round\"/><path d=\"M-5.8 -14L-4.9 -9\" fill=\"none\" stroke=\"#b69c73\" stroke-width=\"0.8\" stroke-linecap=\"round\"/><path d=\"M-1.7 -15.5L-0.1 -15.5L-0.9 -14Z\" fill=\"#b7a077\"/><path d=\"M1.7 -14.5L3.3 -14.5L2.5 -13Z\" fill=\"#b7a077\"/><path d=\"M-1 -10.5L0.6 -10.5L-0.2 -9Z\" fill=\"#b7a077\"/><path d=\"M1.8 -9.5L3.4 -9.5L2.6 -8Z\" fill=\"#b7a077\"/><path d=\"M0.2 -6.5L1.8 -6.5L1 -5Z\" fill=\"#b7a077\"/><path d=\"M-7.9 -24.9A8.2 7.4 0 1 0 8.5 -24.9A8.2 7.4 0 1 0 -7.9 -24.9Z\" fill=\"#a58b65\"/><path d=\"M-7.3 -27L-7.6 -33.8L-1.8 -30.2Z\" fill=\"#a58b65\"/><path d=\"M3 -30.4L7.7 -33.2L7.9 -26.7Z\" fill=\"#a58b65\"/><path d=\"M-7.5 -25.2A4.5 5 0 1 0 1.5 -25.2A4.5 5 0 1 0 -7.5 -25.2Z\" fill=\"#ebe1bd\"/><path d=\"M0 -25.2A4.1 4.8 0 1 0 8.2 -25.2A4.1 4.8 0 1 0 0 -25.2Z\" fill=\"#ebe1bd\"/><path d=\"M-4.3 -25.2A2.1 2.6 0 1 0 -0.1 -25.2A2.1 2.6 0 1 0 -4.3 -25.2Z\" fill=\"#344e40\"/><path d=\"M2.7 -25.2A2 2.6 0 1 0 6.7 -25.2A2 2.6 0 1 0 2.7 -25.2Z\" fill=\"#344e40\"/><path d=\"M-2.25 -26.1A0.65 0.65 0 1 0 -0.95 -26.1A0.65 0.65 0 1 0 -2.25 -26.1Z\" fill=\"#fff\"/><path d=\"M4.65 -26.1A0.65 0.65 0 1 0 5.95 -26.1A0.65 0.65 0 1 0 4.65 -26.1Z\" fill=\"#fff\"/><path d=\"M0.3 -22.2L3.7 -22.2L2.2 -18.7Z\" fill=\"#c78f4d\"/></svg>"],"Агата":[[1502,891],"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-18 -50 36 54\" class=\"bc-art\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M-7.3 0.6A8.3 2.6 0 1 0 9.3 0.6A8.3 2.6 0 1 0 -7.3 0.6Z\" fill=\"#41623530\"/><path d=\"M-2.6 -6L-2.6 -1.5\" fill=\"none\" stroke=\"#f1cfae\" stroke-width=\"2.4\" stroke-linecap=\"round\"/><path d=\"M2.7 -6L2.7 -1.5\" fill=\"none\" stroke=\"#f1cfae\" stroke-width=\"2.4\" stroke-linecap=\"round\"/><path d=\"M-5 -1A2.7 1.1 0 1 0 0.4 -1A2.7 1.1 0 1 0 -5 -1Z\" fill=\"#876750\"/><path d=\"M0.4 -1A2.7 1.1 0 1 0 5.8 -1A2.7 1.1 0 1 0 0.4 -1Z\" fill=\"#876750\"/><path d=\"M-4.6 -19L-7.1 -11.4\" fill=\"none\" stroke=\"#c9747c\" stroke-width=\"3.1\" stroke-linecap=\"round\"/><path d=\"M-8.55 -10.6A1.55 1.8 0 1 0 -5.45 -10.6A1.55 1.8 0 1 0 -8.55 -10.6Z\" fill=\"#f1cfae\"/><path d=\"M-5.5 -19A5.5 4.8 0 1 0 5.5 -19A5.5 4.8 0 1 0 -5.5 -19Z\" fill=\"#c9747c\"/><path d=\"M-4.8 -18L4.8 -18L7.5 -4.4L3.5 -3.7L-3.6 -3.7L-7.1 -4.6Z\" fill=\"#c9747c\"/><path d=\"M-3.5 -17.8L3.7 -17.8L5.2 -5.4L-5 -5.4Z\" fill=\"#f3e3d3\"/><path d=\"M-3.4 -16.6L3.6 -16.6\" fill=\"none\" stroke=\"#e4c8aa\" stroke-width=\"1\" stroke-linecap=\"round\"/><path d=\"M-1.9 -11.6L2.8 -11.6L2.4 -8.5L-1.4 -8.5Z\" fill=\"#e4c8aa\"/><path d=\"M4.7 -19L7.1 -12.1\" fill=\"none\" stroke=\"#c9747c\" stroke-width=\"3.1\" stroke-linecap=\"round\"/><path d=\"M5.55 -11.3A1.55 1.8 0 1 0 8.65 -11.3A1.55 1.8 0 1 0 5.55 -11.3Z\" fill=\"#f1cfae\"/><path d=\"M-5.4 -26.2A6.1 6.7 0 1 0 6.8 -26.2A6.1 6.7 0 1 0 -5.4 -26.2Z\" fill=\"#f1cfae\"/><path d=\"M-5.6 -26.7C-6.6 -37.4 7.6 -37.4 7 -26.7C3.7 -32.9 -2.5 -32.9 -5.6 -26.7Z\" fill=\"#c9747c\"/><path d=\"M-5.6 -27.4L-7.1 -20.6L-2.9 -22.8Z\" fill=\"#c9747c\"/><path d=\"M6.7 -27.4L8.1 -20.8L4.6 -22.8Z\" fill=\"#c9747c\"/><path d=\"M-0.5 -33.4A1 1 0 1 0 1.5 -33.4A1 1 0 1 0 -0.5 -33.4Z\" fill=\"#f3d9a6\"/><path d=\"M-2.55 -26.3A0.75 0.85 0 1 0 -1.05 -26.3A0.75 0.85 0 1 0 -2.55 -26.3Z\" fill=\"#3b3a36\"/><path d=\"M2.75 -26.3A0.75 0.85 0 1 0 4.25 -26.3A0.75 0.85 0 1 0 2.75 -26.3Z\" fill=\"#3b3a36\"/><path d=\"M-4.45 -24.1A1.35 0.8 0 1 0 -1.75 -24.1A1.35 0.8 0 1 0 -4.45 -24.1Z\" fill=\"#f0a9a0\"/><path d=\"M3.5 -24.1A1.3 0.8 0 1 0 6.1 -24.1A1.3 0.8 0 1 0 3.5 -24.1Z\" fill=\"#f0a9a0\"/><path d=\"M-0.5 -22.7Q1.4 -21.2 3.2 -22.8\" fill=\"none\" stroke=\"#a5605a\" stroke-width=\"0.7\" stroke-linecap=\"round\"/></svg>"],"Почтальон Ёж":[[797,1012],"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-18 -50 36 54\" class=\"bc-art\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M-7.5 0.6A8.5 2.6 0 1 0 9.5 0.6A8.5 2.6 0 1 0 -7.5 0.6Z\" fill=\"#41623530\"/><path d=\"M-6.1 -1.3A2.7 1.3 0 1 0 -0.7 -1.3A2.7 1.3 0 1 0 -6.1 -1.3Z\" fill=\"#8b7961\"/><path d=\"M0.7 -1.3A2.7 1.3 0 1 0 6.1 -1.3A2.7 1.3 0 1 0 0.7 -1.3Z\" fill=\"#8b7961\"/><path d=\"M-7 -5L-10 -9L-8.5 -12L-11 -17L-8.7 -18L-10 -23L-6.5 -22L-7 -28L-3.6 -25L-2 -31L2 -26L5.7 -29L6.2 -22L8 -19L6 -7Z\" fill=\"#8b7961\"/><path d=\"M-7.5 -12A7 9 0 1 0 6.5 -12A7 9 0 1 0 -7.5 -12Z\" fill=\"#e3c9a3\"/><path d=\"M-6.5 -12A6.5 8 0 1 0 6.5 -12A6.5 8 0 1 0 -6.5 -12Z\" fill=\"#5f7fa6\"/><path d=\"M-5.2 -24A6.3 6.5 0 1 0 7.4 -24A6.3 6.5 0 1 0 -5.2 -24Z\" fill=\"#e3c9a3\"/><path d=\"M1.4 -22.8A4.3 2.7 0 1 0 10 -22.8A4.3 2.7 0 1 0 1.4 -22.8Z\" fill=\"#e8d3b3\"/><path d=\"M8.15 -23.1A1.25 1.25 0 1 0 10.65 -23.1A1.25 1.25 0 1 0 8.15 -23.1Z\" fill=\"#3b3a36\"/><path d=\"M2.3 -25.7A0.9 1.05 0 1 0 4.1 -25.7A0.9 1.05 0 1 0 2.3 -25.7Z\" fill=\"#3b3a36\"/><path d=\"M-5.4 -26.4A1.8 2.1 0 1 0 -1.8 -26.4A1.8 2.1 0 1 0 -5.4 -26.4Z\" fill=\"#e3c9a3\"/><path d=\"M-4.5 -26.4A0.9 1.1 0 1 0 -2.7 -26.4A0.9 1.1 0 1 0 -4.5 -26.4Z\" fill=\"#c7aa85\"/><path d=\"M-7 -29.1A7.2 2 0 1 0 7.4 -29.1A7.2 2 0 1 0 -7 -29.1Z\" fill=\"#4c6c92\"/><path d=\"M-6.3 -30.3A6.5 2.7 0 1 0 6.7 -30.3A6.5 2.7 0 1 0 -6.3 -30.3Z\" fill=\"#5f7fa6\"/><path d=\"M-0.6 -28.7A4.7 1 0 1 0 8.8 -28.7A4.7 1 0 1 0 -0.6 -28.7Z\" fill=\"#4c6c92\"/><path d=\"M1.1 -30.5A0.9 0.9 0 1 0 2.9 -30.5A0.9 0.9 0 1 0 1.1 -30.5Z\" fill=\"#f3d27a\"/><path d=\"M4 -18.6L-4 -7.5\" fill=\"none\" stroke=\"#b18c60\" stroke-width=\"1.6\" stroke-linecap=\"round\"/><path d=\"M4.8 -17.6L7.4 -11.1\" fill=\"none\" stroke=\"#5f7fa6\" stroke-width=\"2.8\" stroke-linecap=\"round\"/><path d=\"M5.8 -10.6A1.6 1.8 0 1 0 9 -10.6A1.6 1.8 0 1 0 5.8 -10.6Z\" fill=\"#e3c9a3\"/><path d=\"M-7.6 -12.3L-1.2 -12.3L-0.5 -5.8L-7.7 -5.8Z\" fill=\"#9d7753\"/><path d=\"M-7.6 -12.4L-1.2 -12.4L-2 -9.5L-7.4 -9.5Z\" fill=\"#b18c60\"/><path d=\"M-6.8 -13.7L-2.1 -13.7L-2.1 -10.7L-6.8 -10.7Z\" fill=\"#f3e8d1\"/><path d=\"M-6.6 -13.4L-4.5 -11.9\" fill=\"none\" stroke=\"#baaa88\" stroke-width=\"0.55\" stroke-linecap=\"round\"/><path d=\"M-4.5 -11.9L-2.3 -13.4\" fill=\"none\" stroke=\"#baaa88\" stroke-width=\"0.55\" stroke-linecap=\"round\"/></svg>"],"Механик Крот":[[1745,1055],"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-18 -50 36 54\" class=\"bc-art\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M-7.5 0.6A9 2.8 0 1 0 10.5 0.6A9 2.8 0 1 0 -7.5 0.6Z\" fill=\"#41623530\"/><path d=\"M-6.2 -1.2A3.2 1.8 0 1 0 0.2 -1.2A3.2 1.8 0 1 0 -6.2 -1.2Z\" fill=\"#4f4540\"/><path d=\"M-0.2 -1.2A3.2 1.8 0 1 0 6.2 -1.2A3.2 1.8 0 1 0 -0.2 -1.2Z\" fill=\"#4f4540\"/><path d=\"M-7.6 -11A7.6 9.4 0 1 0 7.6 -11A7.6 9.4 0 1 0 -7.6 -11Z\" fill=\"#6f6259\"/><path d=\"M-5.6 -15L5.6 -15L6.4 -5L-6.4 -5Z\" fill=\"#e8a83a\"/><path d=\"M-5.6 -11L5.6 -11\" fill=\"none\" stroke=\"#f4ede0\" stroke-width=\"1.4\" stroke-linecap=\"round\"/><path d=\"M-6.4 -26A6.4 6 0 1 0 6.4 -26A6.4 6 0 1 0 -6.4 -26Z\" fill=\"#6f6259\"/><path d=\"M1.8 -24.6A2.8 2 0 1 0 7.4 -24.6A2.8 2 0 1 0 1.8 -24.6Z\" fill=\"#e7a8b5\"/><path d=\"M5.7 -24.4A1.1 1 0 1 0 7.9 -24.4A1.1 1 0 1 0 5.7 -24.4Z\" fill=\"#c97a8a\"/><path d=\"M0.8 -27.2A0.8 0.7 0 1 0 2.4 -27.2A0.8 0.7 0 1 0 0.8 -27.2Z\" fill=\"#2f3338\"/><path d=\"M-5.6 -16L-8.6 -9\" fill=\"none\" stroke=\"#6f6259\" stroke-width=\"2.6\" stroke-linecap=\"round\"/><path d=\"M5.4 -16L8 -9\" fill=\"none\" stroke=\"#6f6259\" stroke-width=\"2.6\" stroke-linecap=\"round\"/></svg>"],"Кошка Кая":[[595,832],"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-18 -50 36 54\" class=\"bc-art\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M-7.1 0.6A8.6 2.8 0 1 0 10.1 0.6A8.6 2.8 0 1 0 -7.1 0.6Z\" fill=\"#41623530\"/><path d=\"M-5.4 -1.2A2.8 1.8 0 1 0 0.2 -1.2A2.8 1.8 0 1 0 -5.4 -1.2Z\" fill=\"#8d8a84\"/><path d=\"M-0.2 -1.2A2.8 1.8 0 1 0 5.4 -1.2A2.8 1.8 0 1 0 -0.2 -1.2Z\" fill=\"#8d8a84\"/><path d=\"M-4.6 -6L-10.6 -14\" fill=\"none\" stroke=\"#a9a7a0\" stroke-width=\"2.4\" stroke-linecap=\"round\"/><path d=\"M-10.6 -14L-9 -19\" fill=\"none\" stroke=\"#a9a7a0\" stroke-width=\"2.4\" stroke-linecap=\"round\"/><path d=\"M-6.4 -11A6.4 8.6 0 1 0 6.4 -11A6.4 8.6 0 1 0 -6.4 -11Z\" fill=\"#a9a7a0\"/><path d=\"M-5 -16L5 -16L5.8 -4.6L-5.8 -4.6Z\" fill=\"#8fae6f\"/><path d=\"M-6 -23.4A6 5.6 0 1 0 6 -23.4A6 5.6 0 1 0 -6 -23.4Z\" fill=\"#a9a7a0\"/><path d=\"M-5.4 -26L-4.4 -32L-1.4 -27.6Z\" fill=\"#a9a7a0\"/><path d=\"M5.4 -26L4.4 -32L1.4 -27.6Z\" fill=\"#a9a7a0\"/><path d=\"M-4.6 -26.4L-4.2 -30.2L-2.4 -27.6Z\" fill=\"#e7a8b5\"/><path d=\"M-3 -27L-1.4 -25.6\" fill=\"none\" stroke=\"#7c7a74\" stroke-width=\"1\" stroke-linecap=\"round\"/><path d=\"M0 -28L0 -26\" fill=\"none\" stroke=\"#7c7a74\" stroke-width=\"1\" stroke-linecap=\"round\"/><path d=\"M-2.8 -23.6A0.8 1 0 1 0 -1.2 -23.6A0.8 1 0 1 0 -2.8 -23.6Z\" fill=\"#3d4a3f\"/><path d=\"M1.4 -23.6A0.8 1 0 1 0 3 -23.6A0.8 1 0 1 0 1.4 -23.6Z\" fill=\"#3d4a3f\"/><path d=\"M-0.7 -21.6A0.9 0.6 0 1 0 1.1 -21.6A0.9 0.6 0 1 0 -0.7 -21.6Z\" fill=\"#e7a8b5\"/><path d=\"M-4.6 -16L-7 -10\" fill=\"none\" stroke=\"#a9a7a0\" stroke-width=\"2.4\" stroke-linecap=\"round\"/><path d=\"M4.6 -15L7 -9.6\" fill=\"none\" stroke=\"#a9a7a0\" stroke-width=\"2.4\" stroke-linecap=\"round\"/></svg>"],"Кошка Соня":[[1334,1094],"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-18 -50 36 54\" class=\"bc-art\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M-7.1 0.6A8.6 2.8 0 1 0 10.1 0.6A8.6 2.8 0 1 0 -7.1 0.6Z\" fill=\"#41623530\"/><path d=\"M-4.6 -6L-10.2 -12\" fill=\"none\" stroke=\"#a9afbb\" stroke-width=\"2.5\" stroke-linecap=\"round\"/><path d=\"M-10.2 -12L-10.6 -17\" fill=\"none\" stroke=\"#a9afbb\" stroke-width=\"2.5\" stroke-linecap=\"round\"/><path d=\"M-5.4 -1.2A2.8 1.8 0 1 0 0.2 -1.2A2.8 1.8 0 1 0 -5.4 -1.2Z\" fill=\"#878e9d\"/><path d=\"M-0.2 -1.2A2.8 1.8 0 1 0 5.4 -1.2A2.8 1.8 0 1 0 -0.2 -1.2Z\" fill=\"#878e9d\"/><path d=\"M-6.4 -11A6.4 8.6 0 1 0 6.4 -11A6.4 8.6 0 1 0 -6.4 -11Z\" fill=\"#a9afbb\"/><path d=\"M-5 -16L5 -16L6 -4.6L-6 -4.6Z\" fill=\"#8a94b5\"/><path d=\"M-5.7 -18L5.7 -18L6.6 -12L0 -9.8L-6.6 -12Z\" fill=\"#c97a8a\"/><path d=\"M-4.5 -13.1L0 -11.8\" fill=\"none\" stroke=\"#e0c4c9\" stroke-width=\"0.8\" stroke-linecap=\"round\"/><path d=\"M0 -11.8L4.5 -13.1\" fill=\"none\" stroke=\"#e0c4c9\" stroke-width=\"0.8\" stroke-linecap=\"round\"/><path d=\"M-6 -23.4A6 5.6 0 1 0 6 -23.4A6 5.6 0 1 0 -6 -23.4Z\" fill=\"#a9afbb\"/><path d=\"M-5.4 -26L-4.4 -32L-1.4 -27.6Z\" fill=\"#a9afbb\"/><path d=\"M5.4 -26L4.4 -32L1.4 -27.6Z\" fill=\"#a9afbb\"/><path d=\"M-4.6 -26.4L-4.2 -30.2L-2.4 -27.6Z\" fill=\"#e0c4c9\"/><path d=\"M4.6 -26.4L4.2 -30.2L2.4 -27.6Z\" fill=\"#e0c4c9\"/><path d=\"M-3.1 -20.8A3.2 2 0 1 0 3.3 -20.8A3.2 2 0 1 0 -3.1 -20.8Z\" fill=\"#f4f4f4\"/><path d=\"M-3 -23.7L-2 -23.2\" fill=\"none\" stroke=\"#3b3a36\" stroke-width=\"0.8\" stroke-linecap=\"round\"/><path d=\"M-2 -23.2L-1 -23.7\" fill=\"none\" stroke=\"#3b3a36\" stroke-width=\"0.8\" stroke-linecap=\"round\"/><path d=\"M1.2 -23.7L2.2 -23.2\" fill=\"none\" stroke=\"#3b3a36\" stroke-width=\"0.8\" stroke-linecap=\"round\"/><path d=\"M2.2 -23.2L3.2 -23.7\" fill=\"none\" stroke=\"#3b3a36\" stroke-width=\"0.8\" stroke-linecap=\"round\"/><path d=\"M-0.6 -21.7A0.8 0.5 0 1 0 1 -21.7A0.8 0.5 0 1 0 -0.6 -21.7Z\" fill=\"#d98f8a\"/><path d=\"M-4.6 -16L-6.8 -10\" fill=\"none\" stroke=\"#a9afbb\" stroke-width=\"2.4\" stroke-linecap=\"round\"/><path d=\"M4.6 -15L7 -10.3\" fill=\"none\" stroke=\"#a9afbb\" stroke-width=\"2.4\" stroke-linecap=\"round\"/><path d=\"M4.3 -10.5A2.7 2.7 0 1 0 9.7 -10.5A2.7 2.7 0 1 0 4.3 -10.5Z\" fill=\"#e0c4c9\"/><path d=\"M5.1 -11.5L8.3 -8.9\" fill=\"none\" stroke=\"#a85d6c\" stroke-width=\"0.6\" stroke-linecap=\"round\"/><path d=\"M5.4 -12.3L9 -10\" fill=\"none\" stroke=\"#a85d6c\" stroke-width=\"0.6\" stroke-linecap=\"round\"/><path d=\"M5 -10L7.5 -8.3\" fill=\"none\" stroke=\"#a85d6c\" stroke-width=\"0.6\" stroke-linecap=\"round\"/><path d=\"M3.8 -9.5A1.3 1 0 1 0 6.4 -9.5A1.3 1 0 1 0 3.8 -9.5Z\" fill=\"#a9afbb\"/></svg>"],"Суслик Игорь":[[1010,1109],"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-18 -50 36 54\" aria-hidden=\"true\"><path d=\"M-11 -11A4 7 0 1 0 -3 -11A4 7 0 1 0 -11 -11Z\" fill=\"#b08a5f\"/><path d=\"M-7.5 -12A7.5 10 0 1 0 7.5 -12A7.5 10 0 1 0 -7.5 -12Z\" fill=\"#c39a68\"/><path d=\"M-4 -11A5 6.5 0 1 0 6 -11A5 6.5 0 1 0 -4 -11Z\" fill=\"#ead7b3\"/><path d=\"M-3.8 -6L-4.5 -2.2\" fill=\"none\" stroke=\"#b08a5f\" stroke-width=\"4\" stroke-linecap=\"round\"/><path d=\"M3.5 -6L4 -2.2\" fill=\"none\" stroke=\"#c39a68\" stroke-width=\"4\" stroke-linecap=\"round\"/><path d=\"M-8.5 -1.1A3.5 1.1 0 1 0 -1.5 -1.1A3.5 1.1 0 1 0 -8.5 -1.1Z\" fill=\"#b08a5f\"/><path d=\"M1 -1.1A3.5 1.1 0 1 0 8 -1.1A3.5 1.1 0 1 0 1 -1.1Z\" fill=\"#c39a68\"/><path d=\"M-9.5 -29.6A2.7 2.9 0 1 0 -4.1 -29.6A2.7 2.9 0 1 0 -9.5 -29.6Z\" fill=\"#b08a5f\"/><path d=\"M3.3 -29.6A2.7 2.9 0 1 0 8.7 -29.6A2.7 2.9 0 1 0 3.3 -29.6Z\" fill=\"#b08a5f\"/><path d=\"M-8.1 -29.6A1.3 1.5 0 1 0 -5.5 -29.6A1.3 1.5 0 1 0 -8.1 -29.6Z\" fill=\"#ead7b3\"/><path d=\"M4.7 -29.6A1.3 1.5 0 1 0 7.3 -29.6A1.3 1.5 0 1 0 4.7 -29.6Z\" fill=\"#ead7b3\"/><path d=\"M-8.5 -24.8A8.5 8.4 0 1 0 8.5 -24.8A8.5 8.4 0 1 0 -8.5 -24.8Z\" fill=\"#c39a68\"/><path d=\"M-5 -21.8A6 4.5 0 1 0 7 -21.8A6 4.5 0 1 0 -5 -21.8Z\" fill=\"#ead7b3\"/><path d=\"M-4.9 -25.8A1.2 1.5 0 1 0 -2.5 -25.8A1.2 1.5 0 1 0 -4.9 -25.8Z\" fill=\"#3b3a36\"/><path d=\"M2.8 -25.8A1.2 1.5 0 1 0 5.2 -25.8A1.2 1.5 0 1 0 2.8 -25.8Z\" fill=\"#3b3a36\"/><path d=\"M-3.75 -26.3A0.35 0.4 0 1 0 -3.05 -26.3A0.35 0.4 0 1 0 -3.75 -26.3Z\" fill=\"#fff\"/><path d=\"M3.95 -26.3A0.35 0.4 0 1 0 4.65 -26.3A0.35 0.4 0 1 0 3.95 -26.3Z\" fill=\"#fff\"/><path d=\"M-1 -23.5L2 -23.5L0.5 -21.8Z\" fill=\"#7a5538\"/><path d=\"M0.5 -21.8L0.5 -20.5\" fill=\"none\" stroke=\"#7a5538\" stroke-width=\"0.6\" stroke-linecap=\"round\"/><path d=\"M-1 -20.8L0.2 -20.8L0.2 -18.7L-1 -18.7Z\" fill=\"#fff\"/><path d=\"M0.7 -20.8L1.9 -20.8L1.9 -18.7L0.7 -18.7Z\" fill=\"#fff\"/><path d=\"M-6 -18Q0 -15.5 6 -18L4 -15L-4 -15Z\" fill=\"#7fa56a\"/><path d=\"M3 -16L5 -16L6 -10L2 -12Z\" fill=\"#6b9058\"/><path d=\"M-6 -15L-5 -10\" fill=\"none\" stroke=\"#b08a5f\" stroke-width=\"3.5\" stroke-linecap=\"round\"/><path d=\"M6 -15L5 -10\" fill=\"none\" stroke=\"#c39a68\" stroke-width=\"3.5\" stroke-linecap=\"round\"/><path d=\"M-3 -10A3 3.5 0 1 0 3 -10A3 3.5 0 1 0 -3 -10Z\" fill=\"#a7774d\"/><path d=\"M0 -12L0 -8\" fill=\"none\" stroke=\"#7a5538\" stroke-width=\"0.6\" stroke-linecap=\"round\"/><path d=\"M-5.1 -9.3A2.2 1.7 0 1 0 -0.7 -9.3A2.2 1.7 0 1 0 -5.1 -9.3Z\" fill=\"#c39a68\"/><path d=\"M0.9 -9.3A2.2 1.7 0 1 0 5.3 -9.3A2.2 1.7 0 1 0 0.9 -9.3Z\" fill=\"#c39a68\"/></svg>"],"Неведома Зверушка":[[1874,452],"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-18 -50 36 54\" aria-hidden=\"true\"><path d=\"M-6.8 -3.5A2.6 3.5 0 1 0 -1.6 -3.5A2.6 3.5 0 1 0 -6.8 -3.5Z\" fill=\"#9d88c4\"/><path d=\"M1.6 -3.5A2.6 3.5 0 1 0 6.8 -3.5A2.6 3.5 0 1 0 1.6 -3.5Z\" fill=\"#b9a6d8\"/><path d=\"M-8.1 -1.1A3.3 1.1 0 1 0 -1.5 -1.1A3.3 1.1 0 1 0 -8.1 -1.1Z\" fill=\"#9d88c4\"/><path d=\"M1.5 -1.1A3.3 1.1 0 1 0 8.1 -1.1A3.3 1.1 0 1 0 1.5 -1.1Z\" fill=\"#b9a6d8\"/><path d=\"M-7.4 -12A7.4 9.5 0 1 0 7.4 -12A7.4 9.5 0 1 0 -7.4 -12Z\" fill=\"#b9a6d8\"/><path d=\"M-4 -10.8A4.6 5.8 0 1 0 5.2 -10.8A4.6 5.8 0 1 0 -4 -10.8Z\" fill=\"#d9ccee\"/><path d=\"M-6 -15L-8 -9\" fill=\"none\" stroke=\"#9d88c4\" stroke-width=\"3.5\" stroke-linecap=\"round\"/><path d=\"M-10.2 -8.5A2.2 2.4 0 1 0 -5.8 -8.5A2.2 2.4 0 1 0 -10.2 -8.5Z\" fill=\"#b9a6d8\"/><path d=\"M6 -15L8.5 -18\" fill=\"none\" stroke=\"#b9a6d8\" stroke-width=\"3.5\" stroke-linecap=\"round\"/><path d=\"M6.7 -19A2.3 2.6 0 1 0 11.3 -19A2.3 2.6 0 1 0 6.7 -19Z\" fill=\"#b9a6d8\"/><path d=\"M-6 -28L-7 -34L-2 -30Z\" fill=\"#9d88c4\"/><path d=\"M6 -28L7 -34L2 -30Z\" fill=\"#9d88c4\"/><path d=\"M-8.4 -25A8.4 8.7 0 1 0 8.4 -25A8.4 8.7 0 1 0 -8.4 -25Z\" fill=\"#b9a6d8\"/><path d=\"M-6 -21.5A6 4.6 0 1 0 6 -21.5A6 4.6 0 1 0 -6 -21.5Z\" fill=\"#d9ccee\"/><path d=\"M-6.7 -26A2.9 3.2 0 1 0 -0.9 -26A2.9 3.2 0 1 0 -6.7 -26Z\" fill=\"#fff\"/><path d=\"M0.9 -26A2.9 3.2 0 1 0 6.7 -26A2.9 3.2 0 1 0 0.9 -26Z\" fill=\"#fff\"/><path d=\"M-4.5 -25.5A1.4 1.5 0 1 0 -1.7 -25.5A1.4 1.5 0 1 0 -4.5 -25.5Z\" fill=\"#3b3550\"/><path d=\"M1.6 -26.5A1.6 1.8 0 1 0 4.8 -26.5A1.6 1.8 0 1 0 1.6 -26.5Z\" fill=\"#3b3550\"/><path d=\"M-3.15 -26A0.45 0.5 0 1 0 -2.25 -26A0.45 0.5 0 1 0 -3.15 -26Z\" fill=\"#fff\"/><path d=\"M3.2 -27.1A0.5 0.55 0 1 0 4.2 -27.1A0.5 0.55 0 1 0 3.2 -27.1Z\" fill=\"#fff\"/><path d=\"M-1.7 -20.6L0 -19.8\" fill=\"none\" stroke=\"#6b5a8e\" stroke-width=\"0.7\" stroke-linecap=\"round\"/><path d=\"M0 -19.8L1.7 -20.6\" fill=\"none\" stroke=\"#6b5a8e\" stroke-width=\"0.7\" stroke-linecap=\"round\"/><path d=\"M-0.7 -30.3L0.4 -30.8\" fill=\"none\" stroke=\"#7e6aa8\" stroke-width=\"0.7\" stroke-linecap=\"round\"/><path d=\"M0.4 -30.8L1 -30\" fill=\"none\" stroke=\"#7e6aa8\" stroke-width=\"0.7\" stroke-linecap=\"round\"/><path d=\"M1 -30L0 -29.1\" fill=\"none\" stroke=\"#7e6aa8\" stroke-width=\"0.7\" stroke-linecap=\"round\"/><path d=\"M-0.4 -28A0.4 0.4 0 1 0 0.4 -28A0.4 0.4 0 1 0 -0.4 -28Z\" fill=\"#7e6aa8\"/></svg>"],"Медведь Пух":[[865,1415.4],"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-18 -50 36 54\" class=\"bc-art\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M-8.5 0.6A10 3 0 1 0 11.5 0.6A10 3 0 1 0 -8.5 0.6Z\" fill=\"#41623530\"/><path d=\"M-7 -1.4A3.6 2.2 0 1 0 0.2 -1.4A3.6 2.2 0 1 0 -7 -1.4Z\" fill=\"#8a5f3a\"/><path d=\"M-0.2 -1.4A3.6 2.2 0 1 0 7 -1.4A3.6 2.2 0 1 0 -0.2 -1.4Z\" fill=\"#8a5f3a\"/><path d=\"M-9 -12A9 10.4 0 1 0 9 -12A9 10.4 0 1 0 -9 -12Z\" fill=\"#b5814f\"/><path d=\"M-5.6 -10A5.6 6.6 0 1 0 5.6 -10A5.6 6.6 0 1 0 -5.6 -10Z\" fill=\"#e3c08a\"/><path d=\"M-7.4 -9L7.4 -9L7.8 -6.6L-7.8 -6.6Z\" fill=\"#7fa3c4\"/><path d=\"M-4.4 -7.8A1.4 1.8 0 1 0 -1.6 -7.8A1.4 1.8 0 1 0 -4.4 -7.8Z\" fill=\"#9c9e9a\"/><path d=\"M-7 -31.4A2.6 2.6 0 1 0 -1.8 -31.4A2.6 2.6 0 1 0 -7 -31.4Z\" fill=\"#b5814f\"/><path d=\"M1.8 -31.4A2.6 2.6 0 1 0 7 -31.4A2.6 2.6 0 1 0 1.8 -31.4Z\" fill=\"#b5814f\"/><path d=\"M-7 -26A7 6.6 0 1 0 7 -26A7 6.6 0 1 0 -7 -26Z\" fill=\"#b5814f\"/><path d=\"M-1.6 -23.6A3.4 2.6 0 1 0 5.2 -23.6A3.4 2.6 0 1 0 -1.6 -23.6Z\" fill=\"#e3c08a\"/><path d=\"M1.2 -24.6A1.2 0.9 0 1 0 3.6 -24.6A1.2 0.9 0 1 0 1.2 -24.6Z\" fill=\"#3d2f26\"/><path d=\"M-2.4 -27.4A0.8 0.9 0 1 0 -0.8 -27.4A0.8 0.9 0 1 0 -2.4 -27.4Z\" fill=\"#2f3338\"/><path d=\"M2.8 -27.6A0.8 0.9 0 1 0 4.4 -27.6A0.8 0.9 0 1 0 2.8 -27.6Z\" fill=\"#2f3338\"/><path d=\"M-7 -17L-9.4 -10\" fill=\"none\" stroke=\"#b5814f\" stroke-width=\"3.4\" stroke-linecap=\"round\"/><g class=\"roaming-arm\"><path d=\"M6.6 -17L9 -10.5\" fill=\"none\" stroke=\"#b5814f\" stroke-width=\"3.4\" stroke-linecap=\"round\"/></g></svg>"],"Лиса Даша":[[1656,1325],"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-18 -50 36 54\" aria-hidden=\"true\"><path d=\"M-4 -4C-16 -3 -18 -13 -13 -20Q-8 -24 -6 -20C-13 -14 -9 -10 -3 -12Z\" fill=\"#d97849\"/><path d=\"M-13 -20Q-9 -24 -6 -20Q-11 -16 -11 -13L-15 -14Q-15 -17 -13 -20Z\" fill=\"#fff0d5\"/><path d=\"M-3.3 -7L-4 -2\" fill=\"none\" stroke=\"#c96f43\" stroke-width=\"4\" stroke-linecap=\"round\"/><path d=\"M4 -7L4.7 -2\" fill=\"none\" stroke=\"#d7834e\" stroke-width=\"4\" stroke-linecap=\"round\"/><path d=\"M-7.5 -1.1A3 1.1 0 1 0 -1.5 -1.1A3 1.1 0 1 0 -7.5 -1.1Z\" fill=\"#98563d\"/><path d=\"M2 -1.1A3 1.1 0 1 0 8 -1.1A3 1.1 0 1 0 2 -1.1Z\" fill=\"#98563d\"/><path d=\"M-6.8 -12.5A6.8 9 0 1 0 6.8 -12.5A6.8 9 0 1 0 -6.8 -12.5Z\" fill=\"#db824b\"/><path d=\"M-4 -19Q0 -17 4 -19L5.5 -5Q0 -3.5 -5.5 -5Z\" fill=\"#f4e8c5\"/><path d=\"M-3 -8L3.5 -8\" fill=\"none\" stroke=\"#8eac7b\" stroke-width=\"0.8\" stroke-linecap=\"round\"/><path d=\"M-5.5 -17L-7 -10\" fill=\"none\" stroke=\"#c96f43\" stroke-width=\"3.4\" stroke-linecap=\"round\"/><path d=\"M5.5 -17L8 -11\" fill=\"none\" stroke=\"#db824b\" stroke-width=\"3.4\" stroke-linecap=\"round\"/><path d=\"M-9 -9A2 2 0 1 0 -5 -9A2 2 0 1 0 -9 -9Z\" fill=\"#d7834e\"/><path d=\"M6 -10A2 2 0 1 0 10 -10A2 2 0 1 0 6 -10Z\" fill=\"#d7834e\"/><path d=\"M-7 -25L-7.5 -36L-2 -30Z\" fill=\"#d57a47\"/><path d=\"M7 -25L7.5 -36L2 -30Z\" fill=\"#d57a47\"/><path d=\"M-6 -29L-6.3 -33.5L-3.5 -30Z\" fill=\"#efb28b\"/><path d=\"M6 -29L6.3 -33.5L3.5 -30Z\" fill=\"#efb28b\"/><path d=\"M-8 -26A8 7.8 0 1 0 8 -26A8 7.8 0 1 0 -8 -26Z\" fill=\"#ed9b58\"/><path d=\"M-7.5 -26Q-3 -25 0 -20Q-7 -20 -7.5 -26Z\" fill=\"#fff1d9\"/><path d=\"M7.5 -26Q3 -25 0 -20Q7 -20 7.5 -26Z\" fill=\"#fff1d9\"/><path d=\"M-4.5 -27A1 1.4 0 1 0 -2.5 -27A1 1.4 0 1 0 -4.5 -27Z\" fill=\"#4b3831\"/><path d=\"M2.5 -27A1 1.4 0 1 0 4.5 -27A1 1.4 0 1 0 2.5 -27Z\" fill=\"#4b3831\"/><path d=\"M-4.6 -29L-2.5 -29.5\" fill=\"none\" stroke=\"#603f35\" stroke-width=\"0.6\" stroke-linecap=\"round\"/><path d=\"M2.5 -29.5L4.6 -29\" fill=\"none\" stroke=\"#603f35\" stroke-width=\"0.6\" stroke-linecap=\"round\"/><path d=\"M-1.5 -23L1.5 -23L0 -21.5Z\" fill=\"#5d3e37\"/><path d=\"M0 -21.5L0 -20.4\" fill=\"none\" stroke=\"#7d4b3d\" stroke-width=\"0.6\" stroke-linecap=\"round\"/><path d=\"M-5 -19L0 -17.7L5 -19L1 -15.5L-1 -15.5Z\" fill=\"#688e7a\"/><path d=\"M0 -16L2 -15L2 -10L-1 -12Z\" fill=\"#779c86\"/><path d=\"M-1.2 -16A1.2 1.1 0 1 0 1.2 -16A1.2 1.1 0 1 0 -1.2 -16Z\" fill=\"#a6bc91\"/></svg>"],"Петух Олег":[[1176,605],"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-18 -50 36 54\" aria-hidden=\"true\"><path d=\"M-2 -7L-3 -0.8\" fill=\"none\" stroke=\"#dba556\" stroke-width=\"1.5\" stroke-linecap=\"round\"/><path d=\"M4 -7L5 -0.8\" fill=\"none\" stroke=\"#dba556\" stroke-width=\"1.5\" stroke-linecap=\"round\"/><path d=\"M-3 -0.8L-5 -0.4\" fill=\"none\" stroke=\"#dba556\" stroke-width=\"1\" stroke-linecap=\"round\"/><path d=\"M-3 -0.8L-1 -0.4\" fill=\"none\" stroke=\"#dba556\" stroke-width=\"1\" stroke-linecap=\"round\"/><path d=\"M5 -0.8L3 -0.4\" fill=\"none\" stroke=\"#dba556\" stroke-width=\"1\" stroke-linecap=\"round\"/><path d=\"M5 -0.8L7 -0.4\" fill=\"none\" stroke=\"#dba556\" stroke-width=\"1\" stroke-linecap=\"round\"/><path d=\"M-5 -12C-15 -17 -15 -25 -11 -29Q-11 -21 -3 -17Z\" fill=\"#6fa483\"/><path d=\"M-5 -10C-16 -11 -17 -17 -16 -22Q-11 -16 -3 -15Z\" fill=\"#88b591\"/><path d=\"M-3 -15Q-10 -27 -6 -30Q-4 -24 -1 -18Z\" fill=\"#dd9466\"/><path d=\"M-8 -14A8 7.6 0 1 0 8 -14A8 7.6 0 1 0 -8 -14Z\" fill=\"#f4eed6\"/><path d=\"M-2 -21Q4 -23 7 -19L7 -8Q2 -5 -2 -8Z\" fill=\"#dc8e64\"/><path d=\"M4 -17L5 -8\" fill=\"none\" stroke=\"#c87a52\" stroke-width=\"0.6\" stroke-linecap=\"round\"/><path d=\"M4.1 -12.8A0.6 0.6 0 1 0 5.3 -12.8A0.6 0.6 0 1 0 4.1 -12.8Z\" fill=\"#f6d98c\"/><path d=\"M4.4 -10A0.6 0.6 0 1 0 5.6 -10A0.6 0.6 0 1 0 4.4 -10Z\" fill=\"#f6d98c\"/><path d=\"M2 -20L4 -28L9 -27L8 -19L5 -16Z\" fill=\"#f7f1dc\"/><path d=\"M2.1 -33A1.9 2.5 0 1 0 5.9 -33A1.9 2.5 0 1 0 2.1 -33Z\" fill=\"#de6b61\"/><path d=\"M4.5 -34A2 2.6 0 1 0 8.5 -34A2 2.6 0 1 0 4.5 -34Z\" fill=\"#de6b61\"/><path d=\"M7.2 -33A1.8 2.2 0 1 0 10.8 -33A1.8 2.2 0 1 0 7.2 -33Z\" fill=\"#de6b61\"/><path d=\"M1.3 -28.7A5.2 5.6 0 1 0 11.7 -28.7A5.2 5.6 0 1 0 1.3 -28.7Z\" fill=\"#f8f2df\"/><path d=\"M9.4 -24A1.1 2 0 1 0 11.6 -24A1.1 2 0 1 0 9.4 -24Z\" fill=\"#de6b61\"/><path d=\"M10.8 -29L15 -27.5L10.8 -26.5Z\" fill=\"#edb85e\"/><path d=\"M10.8 -26.5L14 -27L11 -25.5Z\" fill=\"#d99c48\"/><path d=\"M7.1 -29.8A0.9 1.1 0 1 0 8.9 -29.8A0.9 1.1 0 1 0 7.1 -29.8Z\" fill=\"#3d4b3e\"/><path d=\"M8 -30.2A0.3 0.35 0 1 0 8.6 -30.2A0.3 0.35 0 1 0 8 -30.2Z\" fill=\"#fff\"/><path d=\"M-6 -13A5 4.5 0 1 0 4 -13A5 4.5 0 1 0 -6 -13Z\" fill=\"#ece0bf\"/><path d=\"M-3 -12L1 -11\" fill=\"none\" stroke=\"#ddcfa8\" stroke-width=\"0.6\" stroke-linecap=\"round\"/><path d=\"M2 -12L10 -17\" fill=\"none\" stroke=\"#a87b52\" stroke-width=\"1\" stroke-linecap=\"round\"/><path d=\"M9.2 -17.5A1.3 1.3 0 1 0 11.8 -17.5A1.3 1.3 0 1 0 9.2 -17.5Z\" fill=\"#e9c58c\"/></svg>"]};
// «Лавка Филиныча»: Филиныч wears what the player bought, in the hint bubble, on the cards and in the village
// (feather_outfits.js: SVG overlays in the avatar's own viewBox 0 0 40 40 and in the resident figure's).
const filinychLooks=()=>S.me?.feather_shop?.wear||[];
// New Year (FARM_GOLDEN_FEATHERS.md): while the festival decoration is on, the residents in the village wear their winter
// clothes (winter_outfits.js, overlays in the figure's viewBox). Филиныч's festival hat and scarf take the place of a
// bought hat and scarf for those days; his glasses stay, and after the festival he wears what he wore before.
const winterOn=()=>{const d=globalThis.document?.documentElement?.dataset;return d?.festivalDecor==='on'&&d?.festival==='new_year';};
const WINTER_SWAP=['scarf','top_hat','star_hat'];
// What Филиныч wears from the shop right now (the hint avatar has no winter hat, so on those days it shows the glasses only).
const filinychWorn=()=>filinychLooks().filter(l=>!winterOn()||!WINTER_SWAP.includes(l));
const dressResident=(npc,svg)=>{
 const winter=winterOn()&&WINTER_CLOTHES[npc]||'';
 const looks=npc==='Филиныч'?filinychWorn():[];
 const add=looks.map(l=>OUTFIT_FIGURE[l]||'').join('')+winter;
 return add?svg.replace('</svg>',add+'</svg>'):svg;
};
const VILLAGE_SPOTS={'Филиныч':[44.0,41.0],'Агата':[62.6,47.9],'Почтальон Ёж':[33.2,54.6],'Механик Крот':[72.7,57.0],'Кошка Кая':[24.8,44.6],'Кошка Соня':[55.6,59.2],'Суслик Игорь':[42.1,60.0],'Неведома Зверушка':[78.1,23.5],'Медведь Пух':[36.041667,78.633333],'Лиса Даша':[69.0,72.0],'Петух Олег':[49.0,32.0]};
// VILLAGE_SPOTS supplies the generator's original approach percentages; the live figures use their approved foot anchors above.
// The world is 2400x1800 art units. VILLAGE_C is the back corner of the plaza.
const VILLAGE_C=[1200,716],VILLAGE_START=[42,77.3],VILLAGE_GATE=[50,83.1],VILLAGE_HALL=[50.0,51.1];
// The «Ферма» gate: the arch (posts, beam, chains, lantern) is painted into village.svg and the board is this button, both by
// scripts/art/village (gate.js, farm sign style: FarmScene.signBoard in the arch plane, recorded as SVG). Generated markup, do not
// edit by hand: rebuild with build_village.py and copy out/gate_board.svg and manifest.gate_board.board_box. Day and night boards
// (CSS shows one); only the board's own shape (.vg-hit, 4 units of margin) takes taps. Box: centre x, y, width, height in % of the world.
const VILLAGE_GATE_BOARD=[50.021,80.167,3.625,4.333];
const VILLAGE_GATE_SIGN='<svg class="vg-sign" viewBox="1157 1404 87 78" aria-hidden="true" focusable="false"><g class="vg-day"><defs><linearGradient id="vgd0" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="26"><stop offset="0" stop-color="#f1dfb2"/><stop offset="1" stop-color="#dcc08c"/></linearGradient></defs><path d="M3 3L75 3L78 7L78 25L75 29L3 29L0 25L0 7Z" fill="#a58559" transform="matrix(1 -0.5 0 1 1161.15 1449.32)"/><path d="M3 0L75 0L78 4L78 22L75 26L3 26L0 22L0 4Z" fill="url(#vgd0)" transform="matrix(1 -0.5 0 1 1161.15 1449.32)"/><path d="M3 0L75 0L78 4L78 22L75 26L3 26L0 22L0 4Z" fill="none" stroke="#8d6c45" stroke-width="1.5" transform="matrix(1 -0.5 0 1 1161.15 1449.32)"/><path d="M5 3.5L73 3.5" fill="none" stroke="#fff3cf" stroke-width="1" stroke-linecap="round" transform="matrix(1 -0.5 0 1 1161.15 1449.32)"/><path d="M5 22.5L73 22.5" fill="none" stroke="#bd9a64" stroke-width="1" stroke-linecap="round" transform="matrix(1 -0.5 0 1 1161.15 1449.32)"/><path d="M3.4 5A1.1 1.1 0 1 0 5.6 5A1.1 1.1 0 1 0 3.4 5Z" fill="#7a6240" transform="matrix(1 -0.5 0 1 1161.15 1449.32)"/><path d="M72.4 5A1.1 1.1 0 1 0 74.6 5A1.1 1.1 0 1 0 72.4 5Z" fill="#7a6240" transform="matrix(1 -0.5 0 1 1161.15 1449.32)"/><path d="M3.4 21A1.1 1.1 0 1 0 5.6 21A1.1 1.1 0 1 0 3.4 21Z" fill="#7a6240" transform="matrix(1 -0.5 0 1 1161.15 1449.32)"/><path d="M72.4 21A1.1 1.1 0 1 0 74.6 21A1.1 1.1 0 1 0 72.4 21Z" fill="#7a6240" transform="matrix(1 -0.5 0 1 1161.15 1449.32)"/><text x="33.6" y="19.56" font-weight="700" font-size="16" font-family="system-ui,-apple-system,&quot;Segoe UI&quot;,Roboto,sans-serif" text-anchor="middle" textLength="54" lengthAdjust="spacingAndGlyphs" fill="#fff0c6" transform="matrix(1 -0.5 0 1 1161.15 1449.32)">Ферма</text><text x="33" y="18.76" font-weight="700" font-size="16" font-family="system-ui,-apple-system,&quot;Segoe UI&quot;,Roboto,sans-serif" text-anchor="middle" textLength="54" lengthAdjust="spacingAndGlyphs" fill="#4d3c27" transform="matrix(1 -0.5 0 1 1161.15 1449.32)">Ферма</text><path d="M64 9L72 17" fill="none" stroke="#4d3c27" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" transform="matrix(1 -0.5 0 1 1161.15 1449.32)"/><path d="M66.8 17L72 17L72 11.8" fill="none" stroke="#4d3c27" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" transform="matrix(1 -0.5 0 1 1161.15 1449.32)"/></g><g class="vg-night"><defs><linearGradient id="vgn0" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="26"><stop offset="0" stop-color="#dcc48f"/><stop offset="1" stop-color="#c3a676"/></linearGradient></defs><path d="M3 3L75 3L78 7L78 25L75 29L3 29L0 25L0 7Z" fill="#7d6240" transform="matrix(1 -0.5 0 1 1161.15 1449.32)"/><path d="M3 0L75 0L78 4L78 22L75 26L3 26L0 22L0 4Z" fill="url(#vgn0)" transform="matrix(1 -0.5 0 1 1161.15 1449.32)"/><path d="M3 0L75 0L78 4L78 22L75 26L3 26L0 22L0 4Z" fill="none" stroke="#8d6c45" stroke-width="1.5" transform="matrix(1 -0.5 0 1 1161.15 1449.32)"/><path d="M5 3.5L73 3.5" fill="none" stroke="#fff3cf" stroke-width="1" stroke-linecap="round" transform="matrix(1 -0.5 0 1 1161.15 1449.32)"/><path d="M5 22.5L73 22.5" fill="none" stroke="#bd9a64" stroke-width="1" stroke-linecap="round" transform="matrix(1 -0.5 0 1 1161.15 1449.32)"/><path d="M3.4 5A1.1 1.1 0 1 0 5.6 5A1.1 1.1 0 1 0 3.4 5Z" fill="#7a6240" transform="matrix(1 -0.5 0 1 1161.15 1449.32)"/><path d="M72.4 5A1.1 1.1 0 1 0 74.6 5A1.1 1.1 0 1 0 72.4 5Z" fill="#7a6240" transform="matrix(1 -0.5 0 1 1161.15 1449.32)"/><path d="M3.4 21A1.1 1.1 0 1 0 5.6 21A1.1 1.1 0 1 0 3.4 21Z" fill="#7a6240" transform="matrix(1 -0.5 0 1 1161.15 1449.32)"/><path d="M72.4 21A1.1 1.1 0 1 0 74.6 21A1.1 1.1 0 1 0 72.4 21Z" fill="#7a6240" transform="matrix(1 -0.5 0 1 1161.15 1449.32)"/><text x="33.6" y="19.56" font-weight="700" font-size="16" font-family="system-ui,-apple-system,&quot;Segoe UI&quot;,Roboto,sans-serif" text-anchor="middle" textLength="54" lengthAdjust="spacingAndGlyphs" fill="#fff0c6" transform="matrix(1 -0.5 0 1 1161.15 1449.32)">Ферма</text><text x="33" y="18.76" font-weight="700" font-size="16" font-family="system-ui,-apple-system,&quot;Segoe UI&quot;,Roboto,sans-serif" text-anchor="middle" textLength="54" lengthAdjust="spacingAndGlyphs" fill="#2f2617" transform="matrix(1 -0.5 0 1 1161.15 1449.32)">Ферма</text><path d="M64 9L72 17" fill="none" stroke="#2f2617" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" transform="matrix(1 -0.5 0 1 1161.15 1449.32)"/><path d="M66.8 17L72 17L72 11.8" fill="none" stroke="#2f2617" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" transform="matrix(1 -0.5 0 1 1161.15 1449.32)"/></g><path class="vg-hit" d="M1157.15 1447.32L1243.15 1404.32L1243.15 1438.32L1157.15 1481.32Z" fill="transparent"/></svg>';
// The whole gate arch once more as the village's own layer (gate.js archSvg, build_village.py --sync-app): stacked at the
// arch plane's depth among the figures, so whoever walks out through the gate passes behind the beam on the village side
// and in front of it past the gate. The painted arch under it is the same drawing.
const VILLAGE_GATE_ARCH={"svg":"<svg class=\"vga-art\" viewBox=\"1147 1388 117 131\" aria-hidden=\"true\" focusable=\"false\"><defs><filter id=\"vga-night\" color-interpolation-filters=\"sRGB\"><feColorMatrix type=\"matrix\" values=\"0.292 0 0 0 0.083 0 0.292 0 0 0.144 0 0 0.292 0 0.274 0 0 0 1 0\"/></filter></defs><g class=\"vga-paint\"><path d=\"M1150.6 1514.6A7 2.6 0 1 0 1164.6 1514.6A7 2.6 0 1 0 1150.6 1514.6Z\" fill=\"#86a96a\"/><path d=\"M1154.6 1514.6L1153.6 1509.6\" fill=\"none\" stroke=\"#6f9a5c\" stroke-width=\"1.2\" stroke-linecap=\"round\"/><path d=\"M1157.6 1514.6L1157.6 1507.6\" fill=\"none\" stroke=\"#6f9a5c\" stroke-width=\"1.2\" stroke-linecap=\"round\"/><path d=\"M1160.6 1514.6L1161.6 1509.6\" fill=\"none\" stroke=\"#6f9a5c\" stroke-width=\"1.2\" stroke-linecap=\"round\"/><path d=\"M1241.7 1469.05A7 2.6 0 1 0 1255.7 1469.05A7 2.6 0 1 0 1241.7 1469.05Z\" fill=\"#86a96a\"/><path d=\"M1245.7 1469.05L1244.7 1464.05\" fill=\"none\" stroke=\"#6f9a5c\" stroke-width=\"1.2\" stroke-linecap=\"round\"/><path d=\"M1248.7 1469.05L1248.7 1462.05\" fill=\"none\" stroke=\"#6f9a5c\" stroke-width=\"1.2\" stroke-linecap=\"round\"/><path d=\"M1251.7 1469.05L1252.7 1464.05\" fill=\"none\" stroke=\"#6f9a5c\" stroke-width=\"1.2\" stroke-linecap=\"round\"/><path d=\"M1253.7 1469.05L1253.7 1463.05\" fill=\"none\" stroke=\"#7ea468\" stroke-width=\"1\" stroke-linecap=\"round\"/><path d=\"M1251.7 1462.05A2 1.7 0 1 0 1255.7 1462.05A2 1.7 0 1 0 1251.7 1462.05Z\" fill=\"#e7a8b5\"/><path d=\"M1154.6 1514.6L1154.6 1442.6\" fill=\"none\" stroke=\"#5f4630\" stroke-width=\"5.4\" stroke-linecap=\"round\"/><path d=\"M1153.6 1513.6L1153.6 1442.6\" fill=\"none\" stroke=\"#8c6c4a\" stroke-width=\"2.6\" stroke-linecap=\"round\"/><path d=\"M1150 1514.6A4.6 2 0 1 0 1159.2 1514.6A4.6 2 0 1 0 1150 1514.6Z\" fill=\"#7a6246\"/><path d=\"M1149.6 1442.6L1154.6 1436.1L1159.6 1442.6Z\" fill=\"#6b5036\"/><path d=\"M1149.6 1442.6L1154.6 1436.1L1159.6 1442.6Z\" fill=\"none\" stroke=\"#4e3a27\" stroke-width=\"0.8\" stroke-linecap=\"round\"/><path d=\"M1245.7 1469.05L1245.7 1397.05\" fill=\"none\" stroke=\"#5f4630\" stroke-width=\"5.4\" stroke-linecap=\"round\"/><path d=\"M1244.7 1468.05L1244.7 1397.05\" fill=\"none\" stroke=\"#8c6c4a\" stroke-width=\"2.6\" stroke-linecap=\"round\"/><path d=\"M1241.1 1469.05A4.6 2 0 1 0 1250.3 1469.05A4.6 2 0 1 0 1241.1 1469.05Z\" fill=\"#7a6246\"/><path d=\"M1240.7 1397.05L1245.7 1390.55L1250.7 1397.05Z\" fill=\"#6b5036\"/><path d=\"M1240.7 1397.05L1245.7 1390.55L1250.7 1397.05Z\" fill=\"none\" stroke=\"#4e3a27\" stroke-width=\"0.8\" stroke-linecap=\"round\"/><path d=\"M1151.6 1446.46L1153.6 1444.54L1155.6 1442.67L1157.6 1440.83L1159.6 1439.03L1161.6 1437.26L1163.6 1435.54L1165.6 1433.85L1167.6 1432.21L1169.6 1430.6L1171.6 1429.03L1173.6 1427.5L1175.6 1426L1177.6 1424.55L1179.6 1423.14L1181.6 1421.76L1183.6 1420.42L1185.6 1419.12L1187.6 1417.86L1189.6 1416.64L1191.6 1415.45L1193.6 1414.31L1195.6 1413.2L1197.6 1412.13L1199.6 1411.1L1201.6 1410.11L1203.6 1409.16L1205.6 1408.24L1207.6 1407.37L1209.6 1406.53L1211.6 1405.73L1213.6 1404.97L1215.6 1404.25L1217.6 1403.57L1219.6 1402.92L1221.6 1402.32L1223.6 1401.75L1225.6 1401.22L1227.6 1400.73L1229.6 1400.28L1231.6 1399.87L1233.6 1399.49L1235.6 1399.16L1237.6 1398.86L1239.6 1398.6L1241.6 1398.38L1243.6 1398.2L1245.6 1398.06L1247.6 1397.95\" fill=\"none\" stroke=\"#5f4630\" stroke-width=\"4.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M1151.6 1445.16L1153.6 1443.24L1155.6 1441.37L1157.6 1439.53L1159.6 1437.73L1161.6 1435.96L1163.6 1434.24L1165.6 1432.55L1167.6 1430.91L1169.6 1429.3L1171.6 1427.73L1173.6 1426.2L1175.6 1424.7L1177.6 1423.25L1179.6 1421.84L1181.6 1420.46L1183.6 1419.12L1185.6 1417.82L1187.6 1416.56L1189.6 1415.34L1191.6 1414.15L1193.6 1413.01L1195.6 1411.9L1197.6 1410.83L1199.6 1409.8L1201.6 1408.81L1203.6 1407.86L1205.6 1406.94L1207.6 1406.07L1209.6 1405.23L1211.6 1404.43L1213.6 1403.67L1215.6 1402.95L1217.6 1402.27L1219.6 1401.62L1221.6 1401.02L1223.6 1400.45L1225.6 1399.92L1227.6 1399.43L1229.6 1398.98L1231.6 1398.57L1233.6 1398.19L1235.6 1397.86L1237.6 1397.56L1239.6 1397.3L1241.6 1397.08L1243.6 1396.9L1245.6 1396.76L1247.6 1396.65\" fill=\"none\" stroke=\"#8c6c4a\" stroke-width=\"1.3\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M1245.7 1399.05L1257.7 1393.05\" fill=\"none\" stroke=\"#5f4630\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M1168.15 1433.26L1168.15 1445.82\" fill=\"none\" stroke=\"#4e3a27\" stroke-width=\"1.1\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M1166.85 1434.26A1.3 1.3 0 1 0 1169.45 1434.26A1.3 1.3 0 1 0 1166.85 1434.26Z\" fill=\"#4e3a27\"/><path d=\"M1232.15 1401.26L1232.15 1413.82\" fill=\"none\" stroke=\"#4e3a27\" stroke-width=\"1.1\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M1230.85 1402.26A1.3 1.3 0 1 0 1233.45 1402.26A1.3 1.3 0 1 0 1230.85 1402.26Z\" fill=\"#4e3a27\"/><g class=\"vga-lantern\"><path d=\"M1255.7 1394.05L1255.7 1400.05\" fill=\"none\" stroke=\"#4e3a27\" stroke-width=\"1\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M1251.7 1400.05L1259.7 1400.05L1259.2 1410.05L1252.2 1410.05Z\" fill=\"#d9c58c\"/><path d=\"M1251.7 1400.05L1259.7 1400.05L1259.2 1410.05L1252.2 1410.05Z\" fill=\"none\" stroke=\"#4e3a27\" stroke-width=\"1\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M1250.2 1400.05L1255.7 1396.05L1261.2 1400.05Z\" fill=\"#4e3a27\"/></g></g></svg>","box":[47.792,77.111,4.875,7.278],"depth":82.822};
// The player's figure in two looks (scripts/art/village/player.js + player_looks.js, generated: copy player-m.svg / player-f.svg): frames
// vp-stand / vp-stepA / vp-stepB facing right; style.css shows one and mirrors it for data-face=left.
const VILLAGE_PLAYER_SVG='<svg class="vp-art" viewBox="-17 -48 34 52" aria-hidden="true" focusable="false"><g class="vp-stand"><path d="M-8 0.6A9.5 3 0 1 0 11 0.6A9.5 3 0 1 0 -8 0.6Z" fill="#41623530"/><path d="M-1.8 -12L-2.8 -1.6" fill="none" stroke="#7fa3c4" stroke-width="4" stroke-linecap="round"/><path d="M-5.4 -1.1A3.1 1.7 0 1 0 0.8 -1.1A3.1 1.7 0 1 0 -5.4 -1.1Z" fill="#6f5a46"/><path d="M-4.4 -23.4L-6.27 -14.4" fill="none" stroke="#efdcb4" stroke-width="3.1" stroke-linecap="round"/><path d="M-8.07 -13.9A1.8 1.8 0 1 0 -4.47 -13.9A1.8 1.8 0 1 0 -8.07 -13.9Z" fill="#f3d3b0"/><path d="M-6.2 -21.6A6.2 4.4 0 1 0 6.2 -21.6A6.2 4.4 0 1 0 -6.2 -21.6Z" fill="#efdcb4"/><path d="M-5.4 -21L5.4 -21L5.8 -12.6L3.8 -10.4L-3.8 -10.4L-5.8 -12.6Z" fill="#7fa3c4"/><path d="M-4 -24L4 -24L4.4 -16L-4.4 -16Z" fill="#8fb2cf"/><path d="M-3.2 -23.8L-4.4 -26.2" fill="none" stroke="#6d90b0" stroke-width="1.3" stroke-linecap="round"/><path d="M3.2 -23.8L4.4 -26.2" fill="none" stroke="#6d90b0" stroke-width="1.3" stroke-linecap="round"/><path d="M-3.25 -22.8A0.75 0.75 0 1 0 -1.75 -22.8A0.75 0.75 0 1 0 -3.25 -22.8Z" fill="#e8d9a8"/><path d="M1.75 -22.8A0.75 0.75 0 1 0 3.25 -22.8A0.75 0.75 0 1 0 1.75 -22.8Z" fill="#e8d9a8"/><path d="M-3.6 -19.6L3.6 -19.6" fill="none" stroke="#6d90b0" stroke-width="0.6" stroke-linecap="round"/><path d="M-5.6 -15.6L5.6 -15.6" fill="none" stroke="#6d90b0" stroke-width="0.9" stroke-linecap="round"/><path d="M1.8 -12L2.8 -1.6" fill="none" stroke="#7fa3c4" stroke-width="4" stroke-linecap="round"/><path d="M0.4 -1.1A3.1 1.7 0 1 0 6.6 -1.1A3.1 1.7 0 1 0 0.4 -1.1Z" fill="#6f5a46"/><path d="M4.4 -23.4L6.27 -14.4" fill="none" stroke="#efdcb4" stroke-width="3.1" stroke-linecap="round"/><path d="M4.47 -13.9A1.8 1.8 0 1 0 8.07 -13.9A1.8 1.8 0 1 0 4.47 -13.9Z" fill="#f3d3b0"/><path d="M-1.6 -25.6A2 1.8 0 1 0 2.4 -25.6A2 1.8 0 1 0 -1.6 -25.6Z" fill="#e6c29e"/><path d="M-4.6 -31.2A5.2 5.6 0 1 0 5.8 -31.2A5.2 5.6 0 1 0 -4.6 -31.2Z" fill="#f3d3b0"/><path d="M-5.6 -32.2A2.6 3.4 0 1 0 -0.4 -32.2A2.6 3.4 0 1 0 -5.6 -32.2Z" fill="#8a5a3a"/><path d="M-2.8 -29A1.2 1.8 0 1 0 -0.4 -29A1.2 1.8 0 1 0 -2.8 -29Z" fill="#8a5a3a"/><path d="M-1.5 -30.8A1.1 1.5 0 1 0 0.7 -30.8A1.1 1.5 0 1 0 -1.5 -30.8Z" fill="#e6b896"/><path d="M5.2 -32.6L7.4 -29.8L5.6 -29.2Z" fill="#ecb48f"/><path d="M2.6 -32.4A0.8 1.05 0 1 0 4.2 -32.4A0.8 1.05 0 1 0 2.6 -32.4Z" fill="#3d4a3f"/><path d="M3.35 -32.7A0.25 0.25 0 1 0 3.85 -32.7A0.25 0.25 0 1 0 3.35 -32.7Z" fill="#fff"/><path d="M2.2 -34.4L4.6 -34.5" fill="none" stroke="#8a5a3a" stroke-width="0.9" stroke-linecap="round"/><path d="M1.3 -30A1.1 0.7 0 1 0 3.5 -30A1.1 0.7 0 1 0 1.3 -30Z" fill="#efb4a0"/><path d="M2.9 -28.6A2.3 1.05 0 1 0 7.5 -28.6A2.3 1.05 0 1 0 2.9 -28.6Z" fill="#6b3f26"/><path d="M1.3 -28.4A1.9 1 0 1 0 5.1 -28.4A1.9 1 0 1 0 1.3 -28.4Z" fill="#6b3f26"/><path d="M6 -28A0.9 0.8 0 1 0 7.8 -28A0.9 0.8 0 1 0 6 -28Z" fill="#6b3f26"/><path d="M0.7 -27.9A0.9 0.75 0 1 0 2.5 -27.9A0.9 0.75 0 1 0 0.7 -27.9Z" fill="#6b3f26"/><path d="M-9.2 -35.2A9.8 2.5 0 1 0 10.4 -35.2A9.8 2.5 0 1 0 -9.2 -35.2Z" fill="#cfae58"/><path d="M-9.2 -35.8A9.8 2.9 0 1 0 10.4 -35.8A9.8 2.9 0 1 0 -9.2 -35.8Z" fill="#e3c56f"/><path d="M-4.4 -36.6A5 1.4 0 1 0 5.6 -36.6A5 1.4 0 1 0 -4.4 -36.6Z" fill="#c98a5a"/><path d="M-4.6 -39A5.2 3.8 0 1 0 5.8 -39A5.2 3.8 0 1 0 -4.6 -39Z" fill="#ecd283"/><path d="M-3.2 -39.8A2 1.1 0 1 0 0.8 -39.8A2 1.1 0 1 0 -3.2 -39.8Z" fill="#f4e2a4"/></g><g class="vp-stepA"><path d="M-8 0.6A9.5 3 0 1 0 11 0.6A9.5 3 0 1 0 -8 0.6Z" fill="#41623530"/><path d="M-1.8 -12.8L-5.2 -3.2" fill="none" stroke="#7fa3c4" stroke-width="4" stroke-linecap="round"/><path d="M-7.8 -2.7A3.1 1.7 0 1 0 -1.6 -2.7A3.1 1.7 0 1 0 -7.8 -2.7Z" fill="#6f5a46"/><path d="M-4.4 -24.2L-3.23 -15.2" fill="none" stroke="#efdcb4" stroke-width="3.1" stroke-linecap="round"/><path d="M-5.03 -14.7A1.8 1.8 0 1 0 -1.43 -14.7A1.8 1.8 0 1 0 -5.03 -14.7Z" fill="#f3d3b0"/><path d="M-6.2 -22.4A6.2 4.4 0 1 0 6.2 -22.4A6.2 4.4 0 1 0 -6.2 -22.4Z" fill="#efdcb4"/><path d="M-5.4 -21.8L5.4 -21.8L5.8 -13.4L3.8 -11.2L-3.8 -11.2L-5.8 -13.4Z" fill="#7fa3c4"/><path d="M-4 -24.8L4 -24.8L4.4 -16.8L-4.4 -16.8Z" fill="#8fb2cf"/><path d="M-3.2 -24.6L-4.4 -27" fill="none" stroke="#6d90b0" stroke-width="1.3" stroke-linecap="round"/><path d="M3.2 -24.6L4.4 -27" fill="none" stroke="#6d90b0" stroke-width="1.3" stroke-linecap="round"/><path d="M-3.25 -23.6A0.75 0.75 0 1 0 -1.75 -23.6A0.75 0.75 0 1 0 -3.25 -23.6Z" fill="#e8d9a8"/><path d="M1.75 -23.6A0.75 0.75 0 1 0 3.25 -23.6A0.75 0.75 0 1 0 1.75 -23.6Z" fill="#e8d9a8"/><path d="M-3.6 -20.4L3.6 -20.4" fill="none" stroke="#6d90b0" stroke-width="0.6" stroke-linecap="round"/><path d="M-5.6 -16.4L5.6 -16.4" fill="none" stroke="#6d90b0" stroke-width="0.9" stroke-linecap="round"/><path d="M1.8 -12.8L5.6 -1.6" fill="none" stroke="#7fa3c4" stroke-width="4" stroke-linecap="round"/><path d="M3.2 -1.1A3.1 1.7 0 1 0 9.4 -1.1A3.1 1.7 0 1 0 3.2 -1.1Z" fill="#6f5a46"/><path d="M4.4 -24.2L7.98 -15.2" fill="none" stroke="#efdcb4" stroke-width="3.1" stroke-linecap="round"/><path d="M6.18 -14.7A1.8 1.8 0 1 0 9.78 -14.7A1.8 1.8 0 1 0 6.18 -14.7Z" fill="#f3d3b0"/><path d="M-1.6 -26.4A2 1.8 0 1 0 2.4 -26.4A2 1.8 0 1 0 -1.6 -26.4Z" fill="#e6c29e"/><path d="M-4.6 -32A5.2 5.6 0 1 0 5.8 -32A5.2 5.6 0 1 0 -4.6 -32Z" fill="#f3d3b0"/><path d="M-5.6 -33A2.6 3.4 0 1 0 -0.4 -33A2.6 3.4 0 1 0 -5.6 -33Z" fill="#8a5a3a"/><path d="M-2.8 -29.8A1.2 1.8 0 1 0 -0.4 -29.8A1.2 1.8 0 1 0 -2.8 -29.8Z" fill="#8a5a3a"/><path d="M-1.5 -31.6A1.1 1.5 0 1 0 0.7 -31.6A1.1 1.5 0 1 0 -1.5 -31.6Z" fill="#e6b896"/><path d="M5.2 -33.4L7.4 -30.6L5.6 -30Z" fill="#ecb48f"/><path d="M2.6 -33.2A0.8 1.05 0 1 0 4.2 -33.2A0.8 1.05 0 1 0 2.6 -33.2Z" fill="#3d4a3f"/><path d="M3.35 -33.5A0.25 0.25 0 1 0 3.85 -33.5A0.25 0.25 0 1 0 3.35 -33.5Z" fill="#fff"/><path d="M2.2 -35.2L4.6 -35.3" fill="none" stroke="#8a5a3a" stroke-width="0.9" stroke-linecap="round"/><path d="M1.3 -30.8A1.1 0.7 0 1 0 3.5 -30.8A1.1 0.7 0 1 0 1.3 -30.8Z" fill="#efb4a0"/><path d="M2.9 -29.4A2.3 1.05 0 1 0 7.5 -29.4A2.3 1.05 0 1 0 2.9 -29.4Z" fill="#6b3f26"/><path d="M1.3 -29.2A1.9 1 0 1 0 5.1 -29.2A1.9 1 0 1 0 1.3 -29.2Z" fill="#6b3f26"/><path d="M6 -28.8A0.9 0.8 0 1 0 7.8 -28.8A0.9 0.8 0 1 0 6 -28.8Z" fill="#6b3f26"/><path d="M0.7 -28.7A0.9 0.75 0 1 0 2.5 -28.7A0.9 0.75 0 1 0 0.7 -28.7Z" fill="#6b3f26"/><path d="M-9.2 -36A9.8 2.5 0 1 0 10.4 -36A9.8 2.5 0 1 0 -9.2 -36Z" fill="#cfae58"/><path d="M-9.2 -36.6A9.8 2.9 0 1 0 10.4 -36.6A9.8 2.9 0 1 0 -9.2 -36.6Z" fill="#e3c56f"/><path d="M-4.4 -37.4A5 1.4 0 1 0 5.6 -37.4A5 1.4 0 1 0 -4.4 -37.4Z" fill="#c98a5a"/><path d="M-4.6 -39.8A5.2 3.8 0 1 0 5.8 -39.8A5.2 3.8 0 1 0 -4.6 -39.8Z" fill="#ecd283"/><path d="M-3.2 -40.6A2 1.1 0 1 0 0.8 -40.6A2 1.1 0 1 0 -3.2 -40.6Z" fill="#f4e2a4"/></g><g class="vp-stepB"><path d="M-8 0.6A9.5 3 0 1 0 11 0.6A9.5 3 0 1 0 -8 0.6Z" fill="#41623530"/><path d="M-1.8 -12L-1.2 -1.6" fill="none" stroke="#7fa3c4" stroke-width="4" stroke-linecap="round"/><path d="M-3.8 -1.1A3.1 1.7 0 1 0 2.4 -1.1A3.1 1.7 0 1 0 -3.8 -1.1Z" fill="#6f5a46"/><path d="M-4.4 -23.4L-7.79 -14.4" fill="none" stroke="#efdcb4" stroke-width="3.1" stroke-linecap="round"/><path d="M-9.59 -13.9A1.8 1.8 0 1 0 -5.99 -13.9A1.8 1.8 0 1 0 -9.59 -13.9Z" fill="#f3d3b0"/><path d="M-6.2 -21.6A6.2 4.4 0 1 0 6.2 -21.6A6.2 4.4 0 1 0 -6.2 -21.6Z" fill="#efdcb4"/><path d="M-5.4 -21L5.4 -21L5.8 -12.6L3.8 -10.4L-3.8 -10.4L-5.8 -12.6Z" fill="#7fa3c4"/><path d="M-4 -24L4 -24L4.4 -16L-4.4 -16Z" fill="#8fb2cf"/><path d="M-3.2 -23.8L-4.4 -26.2" fill="none" stroke="#6d90b0" stroke-width="1.3" stroke-linecap="round"/><path d="M3.2 -23.8L4.4 -26.2" fill="none" stroke="#6d90b0" stroke-width="1.3" stroke-linecap="round"/><path d="M-3.25 -22.8A0.75 0.75 0 1 0 -1.75 -22.8A0.75 0.75 0 1 0 -3.25 -22.8Z" fill="#e8d9a8"/><path d="M1.75 -22.8A0.75 0.75 0 1 0 3.25 -22.8A0.75 0.75 0 1 0 1.75 -22.8Z" fill="#e8d9a8"/><path d="M-3.6 -19.6L3.6 -19.6" fill="none" stroke="#6d90b0" stroke-width="0.6" stroke-linecap="round"/><path d="M-5.6 -15.6L5.6 -15.6" fill="none" stroke="#6d90b0" stroke-width="0.9" stroke-linecap="round"/><path d="M1.8 -12L1.6 -2.8" fill="none" stroke="#7fa3c4" stroke-width="4" stroke-linecap="round"/><path d="M-0.8 -2.3A3.1 1.7 0 1 0 5.4 -2.3A3.1 1.7 0 1 0 -0.8 -2.3Z" fill="#6f5a46"/><path d="M4.4 -23.4L3.99 -14.4" fill="none" stroke="#efdcb4" stroke-width="3.1" stroke-linecap="round"/><path d="M2.19 -13.9A1.8 1.8 0 1 0 5.79 -13.9A1.8 1.8 0 1 0 2.19 -13.9Z" fill="#f3d3b0"/><path d="M-1.6 -25.6A2 1.8 0 1 0 2.4 -25.6A2 1.8 0 1 0 -1.6 -25.6Z" fill="#e6c29e"/><path d="M-4.6 -31.2A5.2 5.6 0 1 0 5.8 -31.2A5.2 5.6 0 1 0 -4.6 -31.2Z" fill="#f3d3b0"/><path d="M-5.6 -32.2A2.6 3.4 0 1 0 -0.4 -32.2A2.6 3.4 0 1 0 -5.6 -32.2Z" fill="#8a5a3a"/><path d="M-2.8 -29A1.2 1.8 0 1 0 -0.4 -29A1.2 1.8 0 1 0 -2.8 -29Z" fill="#8a5a3a"/><path d="M-1.5 -30.8A1.1 1.5 0 1 0 0.7 -30.8A1.1 1.5 0 1 0 -1.5 -30.8Z" fill="#e6b896"/><path d="M5.2 -32.6L7.4 -29.8L5.6 -29.2Z" fill="#ecb48f"/><path d="M2.6 -32.4A0.8 1.05 0 1 0 4.2 -32.4A0.8 1.05 0 1 0 2.6 -32.4Z" fill="#3d4a3f"/><path d="M3.35 -32.7A0.25 0.25 0 1 0 3.85 -32.7A0.25 0.25 0 1 0 3.35 -32.7Z" fill="#fff"/><path d="M2.2 -34.4L4.6 -34.5" fill="none" stroke="#8a5a3a" stroke-width="0.9" stroke-linecap="round"/><path d="M1.3 -30A1.1 0.7 0 1 0 3.5 -30A1.1 0.7 0 1 0 1.3 -30Z" fill="#efb4a0"/><path d="M2.9 -28.6A2.3 1.05 0 1 0 7.5 -28.6A2.3 1.05 0 1 0 2.9 -28.6Z" fill="#6b3f26"/><path d="M1.3 -28.4A1.9 1 0 1 0 5.1 -28.4A1.9 1 0 1 0 1.3 -28.4Z" fill="#6b3f26"/><path d="M6 -28A0.9 0.8 0 1 0 7.8 -28A0.9 0.8 0 1 0 6 -28Z" fill="#6b3f26"/><path d="M0.7 -27.9A0.9 0.75 0 1 0 2.5 -27.9A0.9 0.75 0 1 0 0.7 -27.9Z" fill="#6b3f26"/><path d="M-9.2 -35.2A9.8 2.5 0 1 0 10.4 -35.2A9.8 2.5 0 1 0 -9.2 -35.2Z" fill="#cfae58"/><path d="M-9.2 -35.8A9.8 2.9 0 1 0 10.4 -35.8A9.8 2.9 0 1 0 -9.2 -35.8Z" fill="#e3c56f"/><path d="M-4.4 -36.6A5 1.4 0 1 0 5.6 -36.6A5 1.4 0 1 0 -4.4 -36.6Z" fill="#c98a5a"/><path d="M-4.6 -39A5.2 3.8 0 1 0 5.8 -39A5.2 3.8 0 1 0 -4.6 -39Z" fill="#ecd283"/><path d="M-3.2 -39.8A2 1.1 0 1 0 0.8 -39.8A2 1.1 0 1 0 -3.2 -39.8Z" fill="#f4e2a4"/></g></svg>';
const VILLAGE_PLAYER_SVG_F='<svg class="vp-art" viewBox="-17 -48 34 52" aria-hidden="true" focusable="false"><g class="vp-stand"><path d="M-7 0.6A8.2 2.7 0 1 0 9.4 0.6A8.2 2.7 0 1 0 -7 0.6Z" fill="#41623530"/><path d="M-5.4 -28.8A1.4 1.25 0 1 0 -2.6 -28.8A1.4 1.25 0 1 0 -5.4 -28.8Z" fill="#9a5a36"/><path d="M-5.7 -26.7A1.4 1.25 0 1 0 -2.9 -26.7A1.4 1.25 0 1 0 -5.7 -26.7Z" fill="#7e4529"/><path d="M-6 -24.6A1.4 1.25 0 1 0 -3.2 -24.6A1.4 1.25 0 1 0 -6 -24.6Z" fill="#9a5a36"/><path d="M-6.3 -22.5A1.4 1.25 0 1 0 -3.5 -22.5A1.4 1.25 0 1 0 -6.3 -22.5Z" fill="#7e4529"/><path d="M-6.6 -20.4A1.4 1.25 0 1 0 -3.8 -20.4A1.4 1.25 0 1 0 -6.6 -20.4Z" fill="#9a5a36"/><path d="M-6.9 -18.3A1.4 1.25 0 1 0 -4.1 -18.3A1.4 1.25 0 1 0 -6.9 -18.3Z" fill="#7e4529"/><path d="M-7.2 -16.2A1.4 1.25 0 1 0 -4.4 -16.2A1.4 1.25 0 1 0 -7.2 -16.2Z" fill="#9a5a36"/><path d="M-7.6 -14A1.5 0.9 0 1 0 -4.6 -14A1.5 0.9 0 1 0 -7.6 -14Z" fill="#cf6f6a"/><path d="M-1.1 -9L-2.38 -1.4" fill="none" stroke="#5e6f86" stroke-width="2.6" stroke-linecap="round"/><path d="M-4.38 -1A2.5 1.4 0 1 0 0.62 -1A2.5 1.4 0 1 0 -4.38 -1Z" fill="#7a5a44"/><path d="M-3.6 -22.4L-5.94 -14.8" fill="none" stroke="#f6ead0" stroke-width="2.4" stroke-linecap="round"/><path d="M-7.44 -14.4A1.5 1.5 0 1 0 -4.44 -14.4A1.5 1.5 0 1 0 -7.44 -14.4Z" fill="#f5d6b6"/><path d="M-4.2 -21.4A4.2 3.4 0 1 0 4.2 -21.4A4.2 3.4 0 1 0 -4.2 -21.4Z" fill="#f6ead0"/><path d="M-3 -23.4L3.2 -23.4L3.4 -16.6L-3.2 -16.6Z" fill="#cf6f6a"/><path d="M-3.4 -16.8L3.5 -16.8L6.8 -7.6L-6.6 -7.6Z" fill="#cf6f6a"/><path d="M-6.1 -9.6L6.3 -9.6L6.8 -7.6L-6.6 -7.6Z" fill="#f2c3a4"/><path d="M-2 -16.2L-3 -10.4" fill="none" stroke="#b85b57" stroke-width="0.7" stroke-linecap="round"/><path d="M2 -16.2L3 -10.4" fill="none" stroke="#b85b57" stroke-width="0.7" stroke-linecap="round"/><path d="M-3.3 -16.7L3.4 -16.7" fill="none" stroke="#b85b57" stroke-width="1.2" stroke-linecap="round"/><path d="M-2.3 -23.2L-2.6 -25.2" fill="none" stroke="#cf6f6a" stroke-width="1" stroke-linecap="round"/><path d="M2.5 -23.2L2.8 -25.2" fill="none" stroke="#cf6f6a" stroke-width="1" stroke-linecap="round"/><path d="M1.1 -9L2.38 -1.4" fill="none" stroke="#5e6f86" stroke-width="2.6" stroke-linecap="round"/><path d="M0.48 -1A2.5 1.4 0 1 0 5.48 -1A2.5 1.4 0 1 0 0.48 -1Z" fill="#7a5a44"/><path d="M1.6 -22.8A1.8 1.6 0 1 0 5.2 -22.8A1.8 1.6 0 1 0 1.6 -22.8Z" fill="#f6ead0"/><path d="M3.8 -22.4L5.94 -14.8" fill="none" stroke="#f6ead0" stroke-width="2.4" stroke-linecap="round"/><path d="M4.44 -14.4A1.5 1.5 0 1 0 7.44 -14.4A1.5 1.5 0 1 0 4.44 -14.4Z" fill="#f5d6b6"/><path d="M-1 -25.8A1.4 1.6 0 1 0 1.8 -25.8A1.4 1.6 0 1 0 -1 -25.8Z" fill="#f5d6b6"/><path d="M-4.1 -31.4A4.9 5.3 0 1 0 5.7 -31.4A4.9 5.3 0 1 0 -4.1 -31.4Z" fill="#f5d6b6"/><path d="M-6 -32A3.4 4.1 0 1 0 0.8 -32A3.4 4.1 0 1 0 -6 -32Z" fill="#9a5a36"/><path d="M-1.2 -36.5L4.2 -36.3L5.4 -34.4L2.6 -35L0.6 -34.2Z" fill="#9a5a36"/><path d="M5.4 -31.8L6.5 -30.1L5.4 -29.8Z" fill="#efc09e"/><path d="M1.6 -29.8A1.2 0.75 0 1 0 4 -29.8A1.2 0.75 0 1 0 1.6 -29.8Z" fill="#f0a99a"/><path d="M2.72 -32.2A0.78 1.02 0 1 0 4.28 -32.2A0.78 1.02 0 1 0 2.72 -32.2Z" fill="#3d4a3f"/><path d="M3.46 -32.5A0.24 0.24 0 1 0 3.94 -32.5A0.24 0.24 0 1 0 3.46 -32.5Z" fill="#fff"/><path d="M4 -33.1L5 -33.8" fill="none" stroke="#3d4a3f" stroke-width="0.5" stroke-linecap="round"/><path d="M3.4 -33.3L3.9 -34.2" fill="none" stroke="#3d4a3f" stroke-width="0.5" stroke-linecap="round"/><path d="M3.75 -28.4A0.85 0.48 0 1 0 5.45 -28.4A0.85 0.48 0 1 0 3.75 -28.4Z" fill="#c0605a"/><path d="M-8.4 -35.8A9.2 2.3 0 1 0 10 -35.8A9.2 2.3 0 1 0 -8.4 -35.8Z" fill="#cfae58"/><path d="M-8.4 -36.4A9.2 2.7 0 1 0 10 -36.4A9.2 2.7 0 1 0 -8.4 -36.4Z" fill="#e3c56f"/><path d="M-4 -37.2A4.8 1.3 0 1 0 5.6 -37.2A4.8 1.3 0 1 0 -4 -37.2Z" fill="#cf6f6a"/><path d="M-4.2 -39.5A5 3.6 0 1 0 5.8 -39.5A5 3.6 0 1 0 -4.2 -39.5Z" fill="#ecd283"/><path d="M-2.9 -40.3A1.9 1.05 0 1 0 0.9 -40.3A1.9 1.05 0 1 0 -2.9 -40.3Z" fill="#f4e2a4"/><path d="M-3.8 -36.8L-6.4 -33.8" fill="none" stroke="#cf6f6a" stroke-width="1" stroke-linecap="round"/><path d="M-3.4 -36.8L-5.2 -33" fill="none" stroke="#cf6f6a" stroke-width="1" stroke-linecap="round"/><path d="M4.47 -37.8A0.78 0.78 0 1 0 6.03 -37.8A0.78 0.78 0 1 0 4.47 -37.8Z" fill="#ffffff"/><path d="M3.89 -36.8A0.78 0.78 0 1 0 5.46 -36.8A0.78 0.78 0 1 0 3.89 -36.8Z" fill="#ffffff"/><path d="M2.75 -36.8A0.78 0.78 0 1 0 4.3 -36.8A0.78 0.78 0 1 0 2.75 -36.8Z" fill="#ffffff"/><path d="M2.17 -37.8A0.78 0.78 0 1 0 3.73 -37.8A0.78 0.78 0 1 0 2.17 -37.8Z" fill="#ffffff"/><path d="M2.74 -38.8A0.78 0.78 0 1 0 4.3 -38.8A0.78 0.78 0 1 0 2.74 -38.8Z" fill="#ffffff"/><path d="M3.89 -38.8A0.78 0.78 0 1 0 5.46 -38.8A0.78 0.78 0 1 0 3.89 -38.8Z" fill="#ffffff"/><path d="M3.38 -37.8A0.72 0.72 0 1 0 4.82 -37.8A0.72 0.72 0 1 0 3.38 -37.8Z" fill="#f2c94c"/></g><g class="vp-stepA"><path d="M-7 0.6A8.2 2.7 0 1 0 9.4 0.6A8.2 2.7 0 1 0 -7 0.6Z" fill="#41623530"/><path d="M-5.4 -29.6A1.4 1.25 0 1 0 -2.6 -29.6A1.4 1.25 0 1 0 -5.4 -29.6Z" fill="#9a5a36"/><path d="M-5.81 -27.5A1.4 1.25 0 1 0 -3.01 -27.5A1.4 1.25 0 1 0 -5.81 -27.5Z" fill="#7e4529"/><path d="M-6.22 -25.4A1.4 1.25 0 1 0 -3.42 -25.4A1.4 1.25 0 1 0 -6.22 -25.4Z" fill="#9a5a36"/><path d="M-6.62 -23.3A1.4 1.25 0 1 0 -3.82 -23.3A1.4 1.25 0 1 0 -6.62 -23.3Z" fill="#7e4529"/><path d="M-7.03 -21.2A1.4 1.25 0 1 0 -4.23 -21.2A1.4 1.25 0 1 0 -7.03 -21.2Z" fill="#9a5a36"/><path d="M-7.44 -19.1A1.4 1.25 0 1 0 -4.64 -19.1A1.4 1.25 0 1 0 -7.44 -19.1Z" fill="#7e4529"/><path d="M-7.85 -17A1.4 1.25 0 1 0 -5.05 -17A1.4 1.25 0 1 0 -7.85 -17Z" fill="#9a5a36"/><path d="M-8.32 -14.8A1.5 0.9 0 1 0 -5.32 -14.8A1.5 0.9 0 1 0 -8.32 -14.8Z" fill="#cf6f6a"/><path d="M-1.1 -9.8L-4.42 -3" fill="none" stroke="#5e6f86" stroke-width="2.6" stroke-linecap="round"/><path d="M-6.42 -2.6A2.5 1.4 0 1 0 -1.42 -2.6A2.5 1.4 0 1 0 -6.42 -2.6Z" fill="#7a5a44"/><path d="M-3.6 -23.2L-3.06 -15.6" fill="none" stroke="#f6ead0" stroke-width="2.4" stroke-linecap="round"/><path d="M-4.56 -15.2A1.5 1.5 0 1 0 -1.56 -15.2A1.5 1.5 0 1 0 -4.56 -15.2Z" fill="#f5d6b6"/><path d="M-4.2 -22.2A4.2 3.4 0 1 0 4.2 -22.2A4.2 3.4 0 1 0 -4.2 -22.2Z" fill="#f6ead0"/><path d="M-3 -24.2L3.2 -24.2L3.4 -17.4L-3.2 -17.4Z" fill="#cf6f6a"/><path d="M-3.4 -17.6L3.5 -17.6L7.7 -8.4L-5.7 -8.4Z" fill="#cf6f6a"/><path d="M-5.2 -10.4L7.2 -10.4L7.7 -8.4L-5.7 -8.4Z" fill="#f2c3a4"/><path d="M-2 -17L-2.46 -11.2" fill="none" stroke="#b85b57" stroke-width="0.7" stroke-linecap="round"/><path d="M2 -17L3.54 -11.2" fill="none" stroke="#b85b57" stroke-width="0.7" stroke-linecap="round"/><path d="M-3.3 -17.5L3.4 -17.5" fill="none" stroke="#b85b57" stroke-width="1.2" stroke-linecap="round"/><path d="M-2.3 -24L-2.6 -26" fill="none" stroke="#cf6f6a" stroke-width="1" stroke-linecap="round"/><path d="M2.5 -24L2.8 -26" fill="none" stroke="#cf6f6a" stroke-width="1" stroke-linecap="round"/><path d="M1.1 -9.8L4.76 -1.4" fill="none" stroke="#5e6f86" stroke-width="2.6" stroke-linecap="round"/><path d="M2.86 -1A2.5 1.4 0 1 0 7.86 -1A2.5 1.4 0 1 0 2.86 -1Z" fill="#7a5a44"/><path d="M1.6 -23.6A1.8 1.6 0 1 0 5.2 -23.6A1.8 1.6 0 1 0 1.6 -23.6Z" fill="#f6ead0"/><path d="M3.8 -23.2L7.56 -15.6" fill="none" stroke="#f6ead0" stroke-width="2.4" stroke-linecap="round"/><path d="M6.06 -15.2A1.5 1.5 0 1 0 9.06 -15.2A1.5 1.5 0 1 0 6.06 -15.2Z" fill="#f5d6b6"/><path d="M-1 -26.6A1.4 1.6 0 1 0 1.8 -26.6A1.4 1.6 0 1 0 -1 -26.6Z" fill="#f5d6b6"/><path d="M-4.1 -32.2A4.9 5.3 0 1 0 5.7 -32.2A4.9 5.3 0 1 0 -4.1 -32.2Z" fill="#f5d6b6"/><path d="M-6 -32.8A3.4 4.1 0 1 0 0.8 -32.8A3.4 4.1 0 1 0 -6 -32.8Z" fill="#9a5a36"/><path d="M-1.2 -37.3L4.2 -37.1L5.4 -35.2L2.6 -35.8L0.6 -35Z" fill="#9a5a36"/><path d="M5.4 -32.6L6.5 -30.9L5.4 -30.6Z" fill="#efc09e"/><path d="M1.6 -30.6A1.2 0.75 0 1 0 4 -30.6A1.2 0.75 0 1 0 1.6 -30.6Z" fill="#f0a99a"/><path d="M2.72 -33A0.78 1.02 0 1 0 4.28 -33A0.78 1.02 0 1 0 2.72 -33Z" fill="#3d4a3f"/><path d="M3.46 -33.3A0.24 0.24 0 1 0 3.94 -33.3A0.24 0.24 0 1 0 3.46 -33.3Z" fill="#fff"/><path d="M4 -33.9L5 -34.6" fill="none" stroke="#3d4a3f" stroke-width="0.5" stroke-linecap="round"/><path d="M3.4 -34.1L3.9 -35" fill="none" stroke="#3d4a3f" stroke-width="0.5" stroke-linecap="round"/><path d="M3.75 -29.2A0.85 0.48 0 1 0 5.45 -29.2A0.85 0.48 0 1 0 3.75 -29.2Z" fill="#c0605a"/><path d="M-8.4 -36.6A9.2 2.3 0 1 0 10 -36.6A9.2 2.3 0 1 0 -8.4 -36.6Z" fill="#cfae58"/><path d="M-8.4 -37.2A9.2 2.7 0 1 0 10 -37.2A9.2 2.7 0 1 0 -8.4 -37.2Z" fill="#e3c56f"/><path d="M-4 -38A4.8 1.3 0 1 0 5.6 -38A4.8 1.3 0 1 0 -4 -38Z" fill="#cf6f6a"/><path d="M-4.2 -40.3A5 3.6 0 1 0 5.8 -40.3A5 3.6 0 1 0 -4.2 -40.3Z" fill="#ecd283"/><path d="M-2.9 -41.1A1.9 1.05 0 1 0 0.9 -41.1A1.9 1.05 0 1 0 -2.9 -41.1Z" fill="#f4e2a4"/><path d="M-3.8 -37.6L-6.94 -34.6" fill="none" stroke="#cf6f6a" stroke-width="1" stroke-linecap="round"/><path d="M-3.4 -37.6L-5.74 -33.8" fill="none" stroke="#cf6f6a" stroke-width="1" stroke-linecap="round"/><path d="M4.47 -38.6A0.78 0.78 0 1 0 6.03 -38.6A0.78 0.78 0 1 0 4.47 -38.6Z" fill="#ffffff"/><path d="M3.89 -37.6A0.78 0.78 0 1 0 5.46 -37.6A0.78 0.78 0 1 0 3.89 -37.6Z" fill="#ffffff"/><path d="M2.75 -37.6A0.78 0.78 0 1 0 4.3 -37.6A0.78 0.78 0 1 0 2.75 -37.6Z" fill="#ffffff"/><path d="M2.17 -38.6A0.78 0.78 0 1 0 3.73 -38.6A0.78 0.78 0 1 0 2.17 -38.6Z" fill="#ffffff"/><path d="M2.74 -39.6A0.78 0.78 0 1 0 4.3 -39.6A0.78 0.78 0 1 0 2.74 -39.6Z" fill="#ffffff"/><path d="M3.89 -39.6A0.78 0.78 0 1 0 5.46 -39.6A0.78 0.78 0 1 0 3.89 -39.6Z" fill="#ffffff"/><path d="M3.38 -38.6A0.72 0.72 0 1 0 4.82 -38.6A0.72 0.72 0 1 0 3.38 -38.6Z" fill="#f2c94c"/></g><g class="vp-stepB"><path d="M-7 0.6A8.2 2.7 0 1 0 9.4 0.6A8.2 2.7 0 1 0 -7 0.6Z" fill="#41623530"/><path d="M-5.4 -28.8A1.4 1.25 0 1 0 -2.6 -28.8A1.4 1.25 0 1 0 -5.4 -28.8Z" fill="#9a5a36"/><path d="M-5.62 -26.7A1.4 1.25 0 1 0 -2.82 -26.7A1.4 1.25 0 1 0 -5.62 -26.7Z" fill="#7e4529"/><path d="M-5.83 -24.6A1.4 1.25 0 1 0 -3.03 -24.6A1.4 1.25 0 1 0 -5.83 -24.6Z" fill="#9a5a36"/><path d="M-6.05 -22.5A1.4 1.25 0 1 0 -3.25 -22.5A1.4 1.25 0 1 0 -6.05 -22.5Z" fill="#7e4529"/><path d="M-6.26 -20.4A1.4 1.25 0 1 0 -3.46 -20.4A1.4 1.25 0 1 0 -6.26 -20.4Z" fill="#9a5a36"/><path d="M-6.48 -18.3A1.4 1.25 0 1 0 -3.68 -18.3A1.4 1.25 0 1 0 -6.48 -18.3Z" fill="#7e4529"/><path d="M-6.7 -16.2A1.4 1.25 0 1 0 -3.9 -16.2A1.4 1.25 0 1 0 -6.7 -16.2Z" fill="#9a5a36"/><path d="M-7.04 -14A1.5 0.9 0 1 0 -4.04 -14A1.5 0.9 0 1 0 -7.04 -14Z" fill="#cf6f6a"/><path d="M-1.1 -9L-1.02 -1.4" fill="none" stroke="#5e6f86" stroke-width="2.6" stroke-linecap="round"/><path d="M-3.02 -1A2.5 1.4 0 1 0 1.98 -1A2.5 1.4 0 1 0 -3.02 -1Z" fill="#7a5a44"/><path d="M-3.6 -22.4L-7.38 -14.8" fill="none" stroke="#f6ead0" stroke-width="2.4" stroke-linecap="round"/><path d="M-8.88 -14.4A1.5 1.5 0 1 0 -5.88 -14.4A1.5 1.5 0 1 0 -8.88 -14.4Z" fill="#f5d6b6"/><path d="M-4.2 -21.4A4.2 3.4 0 1 0 4.2 -21.4A4.2 3.4 0 1 0 -4.2 -21.4Z" fill="#f6ead0"/><path d="M-3 -23.4L3.2 -23.4L3.4 -16.6L-3.2 -16.6Z" fill="#cf6f6a"/><path d="M-3.4 -16.8L3.5 -16.8L6.1 -7.6L-7.3 -7.6Z" fill="#cf6f6a"/><path d="M-6.8 -9.6L5.6 -9.6L6.1 -7.6L-7.3 -7.6Z" fill="#f2c3a4"/><path d="M-2 -16.2L-3.42 -10.4" fill="none" stroke="#b85b57" stroke-width="0.7" stroke-linecap="round"/><path d="M2 -16.2L2.58 -10.4" fill="none" stroke="#b85b57" stroke-width="0.7" stroke-linecap="round"/><path d="M-3.3 -16.7L3.4 -16.7" fill="none" stroke="#b85b57" stroke-width="1.2" stroke-linecap="round"/><path d="M-2.3 -23.2L-2.6 -25.2" fill="none" stroke="#cf6f6a" stroke-width="1" stroke-linecap="round"/><path d="M2.5 -23.2L2.8 -25.2" fill="none" stroke="#cf6f6a" stroke-width="1" stroke-linecap="round"/><path d="M1.1 -9L1.36 -2.6" fill="none" stroke="#5e6f86" stroke-width="2.6" stroke-linecap="round"/><path d="M-0.54 -2.2A2.5 1.4 0 1 0 4.46 -2.2A2.5 1.4 0 1 0 -0.54 -2.2Z" fill="#7a5a44"/><path d="M1.6 -22.8A1.8 1.6 0 1 0 5.2 -22.8A1.8 1.6 0 1 0 1.6 -22.8Z" fill="#f6ead0"/><path d="M3.8 -22.4L3.78 -14.8" fill="none" stroke="#f6ead0" stroke-width="2.4" stroke-linecap="round"/><path d="M2.28 -14.4A1.5 1.5 0 1 0 5.28 -14.4A1.5 1.5 0 1 0 2.28 -14.4Z" fill="#f5d6b6"/><path d="M-1 -25.8A1.4 1.6 0 1 0 1.8 -25.8A1.4 1.6 0 1 0 -1 -25.8Z" fill="#f5d6b6"/><path d="M-4.1 -31.4A4.9 5.3 0 1 0 5.7 -31.4A4.9 5.3 0 1 0 -4.1 -31.4Z" fill="#f5d6b6"/><path d="M-6 -32A3.4 4.1 0 1 0 0.8 -32A3.4 4.1 0 1 0 -6 -32Z" fill="#9a5a36"/><path d="M-1.2 -36.5L4.2 -36.3L5.4 -34.4L2.6 -35L0.6 -34.2Z" fill="#9a5a36"/><path d="M5.4 -31.8L6.5 -30.1L5.4 -29.8Z" fill="#efc09e"/><path d="M1.6 -29.8A1.2 0.75 0 1 0 4 -29.8A1.2 0.75 0 1 0 1.6 -29.8Z" fill="#f0a99a"/><path d="M2.72 -32.2A0.78 1.02 0 1 0 4.28 -32.2A0.78 1.02 0 1 0 2.72 -32.2Z" fill="#3d4a3f"/><path d="M3.46 -32.5A0.24 0.24 0 1 0 3.94 -32.5A0.24 0.24 0 1 0 3.46 -32.5Z" fill="#fff"/><path d="M4 -33.1L5 -33.8" fill="none" stroke="#3d4a3f" stroke-width="0.5" stroke-linecap="round"/><path d="M3.4 -33.3L3.9 -34.2" fill="none" stroke="#3d4a3f" stroke-width="0.5" stroke-linecap="round"/><path d="M3.75 -28.4A0.85 0.48 0 1 0 5.45 -28.4A0.85 0.48 0 1 0 3.75 -28.4Z" fill="#c0605a"/><path d="M-8.4 -35.8A9.2 2.3 0 1 0 10 -35.8A9.2 2.3 0 1 0 -8.4 -35.8Z" fill="#cfae58"/><path d="M-8.4 -36.4A9.2 2.7 0 1 0 10 -36.4A9.2 2.7 0 1 0 -8.4 -36.4Z" fill="#e3c56f"/><path d="M-4 -37.2A4.8 1.3 0 1 0 5.6 -37.2A4.8 1.3 0 1 0 -4 -37.2Z" fill="#cf6f6a"/><path d="M-4.2 -39.5A5 3.6 0 1 0 5.8 -39.5A5 3.6 0 1 0 -4.2 -39.5Z" fill="#ecd283"/><path d="M-2.9 -40.3A1.9 1.05 0 1 0 0.9 -40.3A1.9 1.05 0 1 0 -2.9 -40.3Z" fill="#f4e2a4"/><path d="M-3.8 -36.8L-5.98 -33.8" fill="none" stroke="#cf6f6a" stroke-width="1" stroke-linecap="round"/><path d="M-3.4 -36.8L-4.78 -33" fill="none" stroke="#cf6f6a" stroke-width="1" stroke-linecap="round"/><path d="M4.47 -37.8A0.78 0.78 0 1 0 6.03 -37.8A0.78 0.78 0 1 0 4.47 -37.8Z" fill="#ffffff"/><path d="M3.89 -36.8A0.78 0.78 0 1 0 5.46 -36.8A0.78 0.78 0 1 0 3.89 -36.8Z" fill="#ffffff"/><path d="M2.75 -36.8A0.78 0.78 0 1 0 4.3 -36.8A0.78 0.78 0 1 0 2.75 -36.8Z" fill="#ffffff"/><path d="M2.17 -37.8A0.78 0.78 0 1 0 3.73 -37.8A0.78 0.78 0 1 0 2.17 -37.8Z" fill="#ffffff"/><path d="M2.74 -38.8A0.78 0.78 0 1 0 4.3 -38.8A0.78 0.78 0 1 0 2.74 -38.8Z" fill="#ffffff"/><path d="M3.89 -38.8A0.78 0.78 0 1 0 5.46 -38.8A0.78 0.78 0 1 0 3.89 -38.8Z" fill="#ffffff"/><path d="M3.38 -37.8A0.72 0.72 0 1 0 4.82 -37.8A0.72 0.72 0 1 0 3.38 -37.8Z" fill="#f2c94c"/></g></svg>';
// The look follows the account's address form (S.form): «она» → the farmer woman, «он» and neutral → the farmer.
const villagePlayerSvg=()=>S.form==='f'?VILLAGE_PLAYER_SVG_F:VILLAGE_PLAYER_SVG;
// Walk graph of the village (generated: manifest.walk of scripts/art/village/build_village.py, format in its README):
// n = node x,y pairs and z = walkable quads in world units (2400x1800), e = node index pairs, a = approach node per target.
const VILLAGE_WALK={n:[779,190,919,190,989,190,1130,190,1481,190,1551,190,1762,190,1972,190,2042,190,1498,199,1533,199,1542,212,1560,212,1507,221,498,225,779,225,849,225,919,225,989,225,1060,225,1130,225,1481,225,1621,225,1691,225,1762,225,1832,225,1902,225,1972,225,1990,225,2025,225,2042,225,1612,229,1753,229,1805,229,1893,229,1911,229,1928,229,1612,238,1744,243,1832,243,1683,247,1630,256,1665,256,428,260,638,260,779,260,849,260,989,260,1481,260,1621,260,1691,260,1832,260,1972,260,2042,260,2060,260,2113,260,2069,264,2078,269,2095,269,1700,282,2042,286,2086,291,2121,291,428,295,498,295,568,295,638,295,849,295,919,295,989,295,1060,295,1621,295,1691,295,2042,295,2183,295,2069,300,2042,313,2042,322,77,330,147,330,217,330,287,330,428,330,498,330,568,330,638,330,849,330,919,330,989,330,1060,330,1481,330,1551,330,1621,330,1691,330,1762,330,2042,330,2253,330,2323,330,1700,343,2227,343,2244,343,1621,348,2060,348,2069,352,1700,361,2086,361,77,365,147,365,217,365,287,365,358,365,428,365,498,365,568,365,638,365,849,365,919,365,989,365,1060,365,1130,365,1481,365,1551,365,1621,365,1691,365,2095,365,2113,365,2183,365,2253,365,2323,365,2086,370,2192,370,2095,374,2192,387,2279,387,2297,387,2314,387,2113,392,147,401,217,401,287,401,358,401,428,401,498,401,568,401,638,401,849,401,919,401,989,401,1060,401,1130,401,1200,401,1551,401,1621,401,1691,401,1832,401,1972,401,2113,401,2183,401,2253,401,2323,401,171,405,2139,405,2174,405,2192,405,1691,409,1700,414,208,422,226,422,1709,427,1920,427,1718,431,1735,431,1753,431,2086,431,2192,431,2244,431,147,436,287,436,358,436,428,436,498,436,568,436,919,436,1130,436,1200,436,1551,436,1621,436,1691,436,1727,436,1744,436,1762,436,1832,436,1884,436,1902,436,1972,436,2025,436,2042,436,2113,436,2183,436,2253,436,2323,436,2034,440,2051,440,2069,440,1744,444,1779,444,1788,449,2034,449,1872,451,1874,452,278,459,1727,462,1990,462,1805,466,1981,466,287,471,358,471,428,471,498,471,1130,471,1200,471,1270,471,1481,471,1551,471,1621,471,1691,471,1832,471,1902,471,1972,471,2042,471,2113,471,1709,479,1604,488,1709,488,2025,488,1595,493,1612,493,1577,501,1630,501,1805,501,287,506,358,506,428,506,498,506,919,506,1130,506,1200,506,1481,506,1551,506,1639,506,1691,506,1727,506,1832,506,1902,506,1972,506,2007,506,314,510,366,510,1805,510,296,519,1788,519,1744,523,1779,523,1928,528,472,537,1928,537,287,541,428,541,480,541,498,541,989,541,1130,541,1200,541,1481,541,1551,541,1691,541,1762,541,1832,541,1849,541,1902,541,1920,541,1972,541,1006,549,1007,549,480,550,1902,550,1876,554,1893,554,1007,558,217,576,287,576,428,576,480,576,498,576,568,576,989,576,1060,576,1130,576,1200,576,1481,576,1551,576,1691,576,1762,576,1832,576,1902,576,1972,576,1182,585,1200,585,1586,594,1621,594,1176,605,287,611,428,611,498,611,568,611,638,611,989,611,1060,611,1130,611,1176,611,1200,611,1270,611,1411,611,1481,611,1551,611,1621,611,1691,611,1762,611,1832,611,1902,611,1972,611,2007,611,305,620,1253,620,314,624,305,629,314,633,323,637,375,637,331,642,366,642,542,642,559,642,1911,642,1946,642,1963,642,358,646,428,646,498,646,568,646,638,646,709,646,779,646,1060,646,1130,646,1200,646,1270,646,1340,646,1411,646,1481,646,1551,646,1621,646,1691,646,1762,646,1832,646,1902,646,1972,646,2042,646,1323,655,1902,655,1981,659,1347,660,709,664,1235,664,1323,664,1358,664,1393,664,463,673,480,673,358,681,428,681,638,681,709,681,1130,681,1200,681,1270,681,1411,681,1481,681,1551,681,1621,681,1691,681,1762,681,1832,681,1902,681,2042,681,1412,682,647,686,1121,686,1191,686,1400,688,1182,690,1533,690,1551,690,1981,694,1130,699,1709,699,1744,699,1577,703,1700,703,1762,708,1577,712,1981,712,1453,713,358,716,428,716,638,716,709,716,779,716,849,716,1130,716,1481,716,1498,716,1551,716,1569,716,1621,716,1762,716,1972,716,2042,716,2113,716,1472,721,1112,725,1463,725,1481,725,1551,725,1525,730,1542,730,849,734,358,743,1621,743,287,752,358,752,779,752,849,752,1481,752,1551,752,1621,752,1972,752,2042,752,2113,752,1051,756,1042,760,1533,760,831,769,1052,771,287,787,358,787,849,787,919,787,989,787,1411,787,1481,787,963,791,981,791,989,795,893,800,1007,804,1016,809,586,813,287,822,358,822,568,822,709,822,919,822,989,822,506,831,595,832,592,833,963,835,1016,835,527,842,656,848,989,848,893,852,910,852,928,852,498,857,568,857,638,857,919,857,989,857,1481,857,1332,861,1490,861,954,866,946,870,1463,874,858,879,981,879,480,883,1114,884,858,888,1121,888,1279,888,1542,888,1502,891,638,892,849,892,989,892,1007,892,1270,892,1481,892,1499,892,1502,892,1551,892,993,894,856,896,987,896,884,901,1305,901,1516,901,1077,902,489,905,875,905,1297,905,1525,905,833,907,849,907,1063,909,893,914,932,914,1174,914,1226,914,1507,914,1525,914,1060,918,1182,918,921,919,1044,919,928,923,1191,923,1209,923,1349,923,1472,923,1308,925,287,927,498,927,638,927,849,927,919,927,937,927,1060,927,1130,927,1147,927,1200,927,1235,927,1253,927,1270,927,1308,927,1340,927,1358,927,1411,927,1463,927,1481,927,1551,927,928,931,1349,931,1472,931,849,936,1095,936,1218,936,1235,936,1253,936,1174,940,954,945,1200,945,1305,945,1446,945,875,949,963,949,1103,949,1279,949,1297,949,849,953,972,953,989,953,1305,953,1411,953,981,958,998,958,1297,958,1402,958,1419,958,428,962,498,962,849,962,919,962,989,962,1130,962,1305,962,1323,962,1340,962,1411,962,1481,962,1551,962,1621,962,1297,966,1332,966,1595,966,849,971,1007,971,1165,971,1340,971,1156,975,1349,975,1367,975,1402,975,884,980,1042,980,1358,980,1376,980,1411,980,1516,980,893,984,1016,984,1033,984,1297,984,1367,984,1200,985,1260,985,1446,988,1187,991,1068,993,1332,993,1454,993,779,997,849,997,919,997,989,997,1060,997,1200,997,1270,997,1340,997,1481,997,1551,997,763,1001,454,1002,910,1002,1209,1002,1595,1002,767,1003,1095,1006,1305,1006,802,1009,1086,1010,1297,1010,1314,1010,1595,1010,797,1012,814,1015,1481,1015,1498,1015,1586,1015,1297,1019,1288,1024,1121,1028,1139,1028,1261,1028,1279,1028,1297,1028,1648,1028,428,1032,709,1032,779,1032,849,1032,1130,1032,1147,1032,1270,1032,1481,1032,1551,1032,1621,1032,1691,1032,788,1037,1121,1037,1139,1037,1261,1037,1279,1037,1560,1037,1577,1037,1270,1041,1516,1041,752,1045,1261,1045,744,1050,1165,1050,1253,1050,1270,1050,1516,1050,1604,1050,1656,1050,1875,1051,419,1054,1244,1054,1745,1055,1741,1057,1200,1059,1235,1059,1253,1059,1270,1059,1516,1059,419,1063,1191,1063,1209,1063,1226,1063,358,1067,428,1067,638,1067,709,1067,1060,1067,1130,1067,1200,1067,1218,1067,1235,1067,1270,1067,1481,1067,1498,1067,1621,1067,1691,1067,1762,1067,1182,1076,1481,1076,1797,1076,1814,1076,682,1081,1472,1081,1805,1081,674,1085,1042,1085,1095,1085,1165,1085,1463,1085,1727,1085,1779,1085,1797,1085,1801,1087,612,1089,1165,1094,1334,1094,1446,1094,1139,1098,1437,1098,1770,1098,358,1103,428,1103,498,1103,568,1103,638,1103,989,1103,1007,1103,1060,1103,1130,1103,1164,1103,1182,1103,1200,1103,1411,1103,1428,1103,1691,1103,1762,1103,1832,1103,630,1107,1010,1109,1006,1111,1112,1111,1411,1111,1428,1111,638,1114,674,1114,524,1116,542,1116,1367,1116,1384,1116,1402,1116,1381,1118,603,1120,1025,1120,1428,1120,1797,1120,1367,1124,1428,1129,287,1138,358,1138,428,1138,498,1138,568,1138,638,1138,919,1138,989,1138,1060,1138,1130,1138,1200,1138,1270,1138,1340,1138,1411,1138,1691,1138,1744,1138,1762,1138,1832,1138,1902,1138,1182,1146,1323,1146,1340,1146,1393,1146,1411,1146,1779,1146,1297,1151,1314,1151,1332,1151,1700,1151,915,1152,533,1155,954,1155,1446,1155,1867,1155,630,1160,1437,1160,884,1164,919,1164,1025,1164,1200,1164,1253,1164,1305,1164,1446,1164,630,1168,875,1168,287,1173,358,1173,428,1173,498,1173,568,1173,638,1173,849,1173,989,1173,1060,1173,1130,1173,1200,1173,1270,1173,1305,1173,1446,1173,1481,1173,1691,1173,1744,1173,1762,1173,1797,1173,1832,1173,1902,1173,1972,1173,849,1181,1253,1181,1305,1181,1709,1181,1814,1181,489,1186,507,1186,542,1186,463,1190,1498,1190,1937,1190,823,1195,1446,1199,577,1203,808,1206,217,1208,287,1208,358,1208,428,1208,638,1208,709,1208,779,1208,849,1208,1130,1208,1200,1208,1218,1208,1270,1208,1340,1208,1481,1208,1621,1208,1902,1208,1972,1208,2042,1208,2113,1208,2183,1208,2253,1208,428,1217,603,1217,709,1217,779,1217,1218,1217,1305,1217,1323,1217,1446,1217,1639,1217,1893,1221,393,1225,814,1225,1446,1225,2007,1225,735,1230,752,1230,1393,1234,1428,1234,1481,1234,147,1243,217,1243,287,1243,358,1243,428,1243,638,1243,656,1243,709,1243,761,1243,779,1243,849,1243,902,1243,919,1243,1130,1243,1411,1243,1446,1243,1481,1243,1498,1243,1902,1243,1972,1243,2042,1243,2113,1243,2183,1243,2253,1243,1893,1247,902,1252,788,1256,323,1260,744,1260,2078,1260,682,1265,2156,1265,656,1269,1411,1269,2156,1274,147,1278,217,1278,287,1278,358,1278,638,1278,709,1278,779,1278,849,1278,919,1278,1060,1278,1077,1278,1095,1278,1130,1278,1411,1278,1481,1278,1533,1278,1551,1278,1569,1278,1621,1278,1832,1278,2042,1278,2113,1278,2148,1278,2165,1278,2183,1278,2235,1278,2253,1278,682,1282,1577,1282,919,1287,937,1287,1060,1287,2183,1287,2192,1291,2209,1291,252,1296,1797,1296,2148,1296,2163,1296,893,1300,1007,1304,1025,1304,1411,1304,2183,1304,893,1309,1770,1309,77,1313,147,1313,217,1313,287,1313,568,1313,638,1313,709,1313,779,1313,849,1313,902,1313,919,1313,989,1313,1411,1313,1691,1313,1797,1313,2113,1313,2148,1313,2183,1313,2200,1313,2253,1313,2306,1313,2323,1313,788,1317,805,1317,823,1317,910,1317,1402,1317,1007,1322,1218,1322,1393,1322,1797,1322,2216,1323,1656,1325,1691,1325,296,1326,314,1326,928,1326,963,1326,1226,1326,182,1331,2218,1331,153,1333,296,1335,349,1335,1261,1335,1297,1335,1314,1335,1349,1335,1367,1335,1419,1335,1665,1335,129,1339,358,1339,1270,1339,1428,1339,121,1344,156,1344,998,1344,1665,1344,1770,1344,77,1348,217,1348,287,1348,358,1348,498,1348,568,1348,638,1348,709,1348,919,1348,989,1348,1270,1348,1305,1348,1340,1348,1411,1348,1428,1348,1691,1348,1762,1348,1832,1348,2042,1348,2113,1348,2323,1348,261,1353,1226,1353,1718,1353,1753,1353,902,1357,937,1357,1419,1361,1437,1361,1665,1361,1700,1361,1718,1361,287,1366,919,1366,1305,1366,419,1370,682,1370,428,1375,445,1375,77,1383,428,1383,498,1383,568,1383,638,1383,919,1383,989,1383,1060,1383,1200,1383,1270,1383,1340,1383,1762,1383,1832,1383,1920,1383,1937,1383,1972,1383,2042,1383,2323,1383,46,1386,1008,1391,919,1392,1007,1392,472,1396,682,1396,42,1401,919,1401,1533,1401,1551,1401,1060,1404,1063,1404,489,1405,682,1405,937,1410,954,1410,77,1418,287,1418,428,1418,498,1418,568,1418,638,1418,709,1418,919,1418,989,1418,1060,1418,1130,1418,1270,1418,1305,1418,1832,1418,1972,1418,2042,1418,1305,1427,445,1436,480,1436,568,1436,674,1436,691,1436,1025,1436,437,1440,489,1440,865,1444,428,1445,866,1445,1042,1445,428,1454,498,1454,568,1454,638,1454,709,1454,779,1454,849,1454,1060,1454,1130,1454,1270,1454,1340,1454,2042,1454,2113,1454,788,1458,805,1458,744,1462,1060,1462,498,1471,752,1473,750,1474,1218,1478,1060,1480,1199,1488,428,1489,498,1489,779,1489,849,1489,1060,1489,1130,1489,1200,1489,1270,1489,1340,1489,1411,1489,798,1505,498,1524,919,1524,989,1524,1060,1524,1130,1524,1200,1524,1270,1524,1286,1524,1340,1524,1411,1524,1481,1524,1691,1524,1147,1532,1165,1532,1288,1541,1323,1541,1270,1550,1340,1550,1339,1551,1130,1559,1200,1559,1270,1559,1340,1559,1411,1559,1481,1559,1621,1559,1621,1573,1654,1573,1411,1594,1481,1594,1551,1594,1621,1594,1481,1629,1551,1629,1621,1629,1582,1657,1481,1664,1551,1664,1621,1664,1636,1684,1621,1699,1691,1699,1691,1720,1621,1734,1674,1734,1691,1734,1762,1734,1832,1734,1621,1769,1691,1769,1762,1769,1902,1769],e:[0,15,1,17,2,17,2,18,3,19,3,20,4,9,4,21,5,10,5,22,5,41,6,24,6,33,7,8,7,27,7,29,7,30,7,36,8,30,9,10,9,13,10,12,10,21,10,31,10,41,11,12,12,31,12,41,13,48,14,43,15,16,15,45,15,46,16,17,16,46,17,18,18,19,18,47,19,47,21,48,22,31,23,24,23,40,23,50,24,25,24,32,24,38,24,59,25,26,25,33,25,39,26,27,26,34,26,35,27,28,27,35,27,36,27,52,28,36,28,39,29,53,29,56,29,60,29,73,29,103,30,53,30,54,31,37,31,168,32,33,32,38,32,42,32,50,32,72,32,98,33,34,33,39,34,35,34,51,35,36,35,52,36,39,37,41,38,40,38,59,38,104,39,51,40,42,40,59,41,42,41,50,41,72,42,59,43,63,44,66,45,46,46,67,47,68,47,69,47,70,48,90,49,50,49,71,50,71,50,72,50,104,53,54,53,56,53,60,53,103,54,55,54,56,55,58,55,74,56,57,56,75,57,58,57,60,57,62,58,61,58,73,59,72,59,98,60,73,60,75,61,62,61,75,61,77,63,64,63,82,64,82,64,83,65,66,65,84,66,84,66,85,67,68,67,86,68,69,68,86,68,87,68,88,69,70,69,88,70,88,70,89,71,72,71,92,71,93,72,93,72,98,72,104,73,76,74,126,75,103,76,77,76,129,77,95,78,79,78,106,79,80,79,106,79,107,79,108,80,81,80,108,81,108,81,109,82,83,82,110,82,111,82,112,83,84,83,112,84,85,84,112,84,113,84,114,85,114,86,87,86,115,86,116,87,88,87,116,88,89,88,116,88,117,88,118,89,118,90,91,90,120,91,120,91,121,92,93,92,101,93,94,93,122,93,123,95,102,95,129,96,97,96,99,96,127,96,128,97,100,97,128,98,104,99,100,99,126,99,157,100,130,100,134,100,162,101,104,101,122,101,164,101,247,102,103,102,131,103,105,103,129,103,136,104,165,105,124,105,129,105,131,106,107,106,137,107,108,107,137,108,109,108,137,108,138,108,139,109,139,110,111,110,139,110,140,110,141,111,112,111,141,112,113,112,141,112,142,112,143,113,114,113,143,114,143,114,144,115,116,115,145,116,117,116,145,116,146,116,147,117,118,117,147,118,119,118,147,118,148,118,149,119,149,120,121,120,151,121,122,121,151,122,123,122,151,122,152,122,153,122,185,123,153,124,125,124,131,125,136,126,127,126,130,127,128,127,158,128,133,128,159,128,376,129,161,129,173,130,132,130,158,131,136,131,161,132,162,132,163,133,158,133,234,135,159,136,156,136,161,136,173,137,138,137,160,137,176,138,139,138,167,139,140,139,177,139,178,140,141,140,178,141,142,141,178,141,179,141,180,142,143,142,180,142,264,143,144,143,180,143,181,145,146,145,182,146,147,146,182,147,148,147,182,148,149,149,150,149,183,149,184,150,184,151,152,151,185,151,186,151,247,152,153,152,185,152,186,153,164,153,186,154,190,154,191,154,193,155,169,155,194,155,196,156,157,156,197,156,198,157,158,157,162,157,198,158,161,158,163,158,174,158,199,159,200,160,166,161,162,161,173,161,174,162,163,162,203,163,175,164,170,164,187,164,188,165,168,165,170,166,167,167,177,168,170,168,189,168,231,168,232,168,301,169,193,169,202,169,212,170,171,170,188,170,189,170,190,170,232,171,172,171,191,171,192,171,206,172,188,172,189,172,190,172,192,172,193,172,208,173,197,173,203,173,207,173,229,173,277,174,175,174,197,174,198,174,234,175,199,177,178,177,215,178,179,178,215,178,216,178,217,179,180,179,217,180,181,180,217,180,218,182,244,183,184,183,219,184,219,184,220,184,221,185,186,185,222,185,223,185,247,186,187,186,223,186,224,186,225,187,188,187,225,188,189,188,204,189,190,189,205,189,211,189,238,190,191,190,201,190,204,190,205,190,208,191,192,191,226,192,193,192,209,192,213,193,194,193,201,193,208,193,227,193,228,194,195,194,214,194,228,195,196,195,201,196,197,196,201,196,202,196,229,197,198,197,230,198,230,201,202,201,207,201,212,202,203,202,230,204,205,204,211,204,225,205,206,206,213,206,226,207,209,207,212,207,228,208,209,208,226,210,215,211,231,211,251,212,214,213,214,213,226,213,239,214,227,214,228,214,234,214,254,215,216,215,240,215,241,215,292,216,217,216,241,216,257,217,218,217,241,217,242,217,243,218,243,218,264,219,220,219,245,219,246,220,221,220,246,220,398,221,246,222,223,222,247,223,224,223,247,223,248,224,225,225,250,226,227,226,252,226,253,227,228,227,253,228,229,228,253,228,254,229,230,229,234,231,233,232,233,232,235,232,236,233,236,233,251,234,255,235,236,235,237,235,238,235,249,235,299,235,322,236,238,237,238,237,248,238,249,238,276,238,286,239,252,239,258,239,260,240,241,240,256,240,266,241,242,241,256,241,257,241,264,242,243,242,257,242,264,242,267,243,267,244,270,245,246,246,271,246,272,247,248,247,273,247,274,248,274,249,261,249,301,250,261,250,275,251,261,252,253,252,258,252,262,252,277,252,278,253,254,253,263,253,277,253,281,254,255,254,281,255,281,255,330,255,331,256,257,256,259,257,264,257,267,258,260,258,276,258,286,259,266,259,290,260,262,261,262,261,276,263,265,264,268,264,284,264,292,264,338,264,378,265,280,266,289,266,290,266,332,267,268,267,291,267,293,268,269,269,284,269,293,270,282,270,295,271,272,271,296,271,297,271,298,272,298,272,306,273,274,273,299,274,299,274,300,275,276,275,301,275,302,276,277,276,302,277,286,277,302,277,303,277,304,278,286,278,303,279,280,279,285,280,281,281,304,281,305,282,283,282,296,283,288,284,292,284,293,285,287,285,304,286,287,286,303,287,331,288,404,289,290,289,311,290,311,291,292,291,312,291,340,291,378,292,293,292,342,292,378,293,294,293,312,293,313,293,314,293,341,294,314,295,296,295,316,296,297,296,316,296,317,296,318,297,298,297,318,298,306,298,307,298,321,299,300,299,322,299,323,299,324,300,308,300,324,301,302,301,309,301,326,302,303,302,326,302,327,302,328,303,304,303,328,304,305,304,328,304,329,304,330,305,330,305,331,306,318,306,333,306,400,306,419,307,320,307,356,307,375,307,419,308,309,308,401,309,325,309,408,310,319,310,320,311,332,312,313,312,338,312,347,312,348,313,314,313,348,314,315,314,348,314,349,314,350,315,350,316,317,316,353,317,318,317,353,318,319,318,353,318,354,318,355,319,320,319,398,320,321,320,355,320,376,321,333,321,356,321,357,322,323,322,357,322,358,322,359,323,324,323,359,324,325,324,359,324,360,324,361,325,326,325,361,326,327,326,361,326,362,327,328,327,363,328,329,328,363,328,364,328,365,329,330,329,365,330,331,330,343,330,366,330,367,331,367,332,334,332,335,332,337,333,355,333,368,333,430,334,336,334,346,335,336,336,337,337,339,337,346,338,339,338,340,339,340,339,437,340,341,340,346,341,342,341,378,341,437,342,349,343,344,343,365,343,369,343,387,343,390,343,401,343,408,343,423,344,345,344,364,345,366,345,370,345,448,346,347,346,377,346,379,346,380,347,348,347,380,348,380,349,350,349,381,349,452,350,351,350,381,350,382,351,372,352,382,353,354,353,383,353,397,354,355,354,383,355,356,355,373,355,383,355,384,356,357,356,373,356,374,356,385,357,358,357,368,357,386,358,359,358,375,358,376,358,386,358,398,359,360,359,386,359,387,359,388,360,361,360,388,360,401,361,362,361,388,361,389,361,390,362,363,362,390,363,364,363,390,363,391,363,392,364,365,364,392,365,369,365,392,366,367,366,394,367,394,368,371,368,385,369,393,370,403,371,374,371,376,371,412,372,382,372,436,373,374,373,384,373,385,374,375,374,398,375,376,375,387,375,399,375,429,376,386,376,421,377,378,378,437,378,468,379,380,379,413,380,413,380,414,381,382,381,396,382,415,382,416,382,417,383,384,383,404,384,385,384,398,386,395,387,388,387,395,387,401,387,420,387,421,388,389,388,401,388,424,389,390,389,401,389,407,389,424,390,391,390,408,390,424,391,392,391,405,391,406,391,409,392,393,392,425,394,403,394,427,395,399,395,420,396,415,396,464,397,398,397,419,398,400,398,404,399,412,400,419,401,402,401,420,402,407,403,411,403,446,404,419,405,406,405,408,406,409,407,410,408,438,409,425,410,423,411,426,412,429,412,431,413,414,413,437,413,439,415,416,416,417,417,418,417,441,417,442,417,461,418,436,419,430,420,429,420,432,420,444,421,429,421,434,422,423,422,433,423,424,423,438,424,438,424,444,426,427,426,446,427,428,427,446,427,447,427,448,428,448,429,431,429,432,429,435,430,449,431,451,432,435,432,443,433,435,433,444,434,435,436,442,436,452,436,461,437,440,438,445,439,440,439,454,439,455,440,455,441,442,442,456,442,457,442,461,443,444,443,460,444,445,444,451,446,447,447,448,449,450,449,453,450,453,450,458,451,460,452,456,452,464,453,458,454,455,454,468,455,468,455,469,456,457,457,458,457,472,457,473,458,462,458,463,458,493,459,460,459,490,461,462,461,464,461,482,462,463,462,472,462,497,463,465,463,473,463,497,464,482,465,466,465,484,466,473,467,470,467,480,468,469,468,544,470,476,470,479,470,486,471,480,472,473,472,488,473,477,473,478,473,481,474,479,474,498,475,476,476,487,477,481,477,484,478,481,478,499,479,485,480,487,481,489,481,493,482,483,482,496,482,506,483,484,483,496,484,488,484,493,485,486,485,498,486,487,487,505,488,489,488,494,488,500,489,507,490,492,490,510,491,502,492,495,492,503,493,494,493,497,494,507,495,511,496,500,496,515,496,547,497,508,498,709,499,501,499,520,500,506,500,517,500,578,501,530,502,509,502,518,503,513,503,519,504,511,504,512,505,546,505,645,506,515,506,526,507,514,508,514,508,534,509,523,509,531,509,556,510,511,510,562,511,512,511,519,512,513,512,533,513,524,513,563,514,516,514,537,515,522,515,525,515,567,517,522,517,536,518,523,518,541,519,524,519,542,519,607,521,545,522,528,523,555,523,558,524,532,525,526,526,528,526,547,527,534,527,537,528,548,529,536,530,535,530,552,531,540,531,555,532,533,532,562,532,614,533,563,534,537,534,568,535,539,535,581,536,538,537,550,538,548,538,549,539,540,539,553,540,553,540,580,541,558,541,559,542,561,542,562,543,557,545,546,545,592,545,593,547,567,548,564,548,577,548,595,548,646,549,564,549,584,550,551,550,579,551,552,551,597,552,553,552,572,552,579,553,554,553,568,553,572,554,555,554,568,554,571,555,556,555,581,556,557,557,558,557,575,558,565,558,575,559,565,559,586,560,561,560,586,561,562,561,566,561,586,562,566,562,602,562,603,563,603,564,573,565,585,566,576,567,577,567,582,567,622,568,569,569,570,569,574,570,571,570,572,571,580,571,585,572,597,573,578,573,595,574,610,575,581,575,589,575,599,575,605,576,591,576,602,576,629,576,642,577,578,577,594,577,624,578,583,579,597,580,589,580,605,580,611,581,585,582,583,582,594,582,690,583,587,584,587,584,588,585,599,586,590,586,591,586,601,587,596,588,596,588,617,589,598,589,605,589,613,590,601,590,614,590,701,591,601,592,593,592,670,594,595,594,608,594,616,594,634,595,596,595,616,595,636,596,609,596,636,596,637,596,704,597,612,598,613,598,651,599,600,599,606,600,606,600,611,601,602,601,615,601,619,601,620,601,642,602,603,602,621,602,629,602,633,602,642,602,708,603,604,603,621,603,643,604,607,604,689,605,606,605,611,605,618,605,625,605,632,606,611,606,625,607,648,608,609,608,622,608,624,608,635,608,732,608,744,609,622,609,623,609,624,609,704,610,612,611,613,611,614,611,619,611,641,612,630,613,614,613,618,613,619,613,625,613,632,614,615,614,618,614,620,614,621,615,633,615,686,616,622,616,635,617,624,617,631,618,619,618,626,618,632,618,655,619,620,619,626,620,621,620,629,620,633,621,629,621,642,621,643,622,623,622,636,622,646,622,732,623,624,623,646,624,638,625,640,625,651,625,654,626,641,626,651,626,668,626,691,627,630,628,640,629,633,629,642,629,661,629,702,630,639,631,638,631,650,632,641,632,651,632,655,633,642,633,659,633,660,633,696,634,635,634,649,634,652,634,672,635,636,635,658,635,673,636,637,636,646,636,690,637,638,638,653,638,704,639,640,639,647,640,641,640,654,641,655,642,643,642,659,642,660,642,678,642,696,643,648,643,660,643,661,643,678,643,686,643,708,644,649,645,700,646,673,646,681,646,690,648,656,648,661,648,741,649,671,650,653,650,665,651,654,651,655,651,663,651,695,652,657,652,658,653,664,654,662,654,666,655,662,655,668,655,691,655,695,656,660,656,661,656,679,656,689,658,672,658,673,659,677,659,689,660,677,660,708,661,669,661,678,661,679,661,687,661,724,661,739,662,663,662,668,662,688,662,691,662,695,663,667,664,674,664,682,664,760,665,674,665,675,666,676,667,676,667,685,668,685,669,679,669,680,670,709,670,713,670,714,671,672,671,692,671,715,671,716,672,673,672,690,673,681,674,682,674,683,674,704,674,718,675,683,675,704,676,684,676,688,677,678,677,696,678,679,678,686,678,687,678,696,679,680,679,686,679,687,679,697,679,698,679,725,680,687,680,698,680,703,680,726,680,741,681,690,682,717,682,817,682,824,682,825,682,826,682,840,683,693,683,748,684,691,684,711,685,688,686,687,686,696,686,702,686,708,686,725,687,689,687,697,687,698,687,726,687,734,687,740,687,742,687,766,687,785,687,803,687,851,688,691,688,695,688,706,688,721,689,696,690,692,690,744,691,694,691,738,691,748,692,716,693,704,693,710,693,718,693,738,694,701,694,707,694,721,695,706,695,707,695,712,696,708,696,723,697,725,698,725,698,726,698,730,699,731,699,734,699,742,699,743,700,709,701,705,701,706,701,707,701,728,701,738,702,703,702,730,702,742,702,750,703,727,704,710,704,711,704,721,705,706,705,712,705,783,706,721,706,722,707,720,707,722,707,746,707,778,707,779,708,724,709,714,709,788,710,719,710,728,711,712,711,719,711,720,712,720,712,738,713,714,713,751,713,752,714,752,714,753,715,716,715,735,715,754,715,755,716,732,717,718,717,737,717,756,717,758,718,719,718,737,718,759,719,720,719,728,720,721,720,728,720,757,721,722,722,746,722,778,722,864,723,724,723,729,723,763,724,729,725,726,725,765,725,802,725,816,726,727,726,740,726,750,726,765,727,740,727,742,727,766,728,738,728,819,729,733,730,731,732,735,732,775,732,822,733,739,734,742,734,859,735,755,735,775,736,737,736,757,737,748,737,758,737,759,738,745,738,748,738,827,738,843,739,747,739,800,739,808,740,750,740,765,740,766,741,742,742,743,742,750,742,785,743,767,743,900,744,768,744,777,745,748,745,761,745,799,746,778,746,779,746,781,746,830,747,749,747,773,748,759,749,764,749,784,749,787,749,800,750,803,751,752,751,789,752,753,752,789,752,790,752,791,753,776,753,791,754,755,754,777,754,782,754,792,754,838,755,768,755,774,755,822,756,757,756,770,756,794,756,795,757,758,757,824,757,826,758,759,758,783,758,796,759,760,759,771,759,797,759,798,759,813,759,826,760,761,761,762,762,798,762,799,763,764,763,772,763,773,763,779,764,772,764,773,765,766,765,802,765,804,766,767,766,785,766,804,767,785,767,805,767,806,768,774,768,776,768,782,768,793,768,822,768,868,769,770,770,783,771,796,771,807,771,813,771,832,772,780,772,801,772,810,772,814,773,781,773,784,774,775,774,793,775,822,776,777,776,793,777,791,777,818,777,972,778,779,778,786,778,801,779,780,779,781,779,810,780,809,781,784,781,786,781,820,782,792,782,793,782,831,783,795,783,796,784,786,784,787,784,801,784,814,784,830,785,804,785,805,785,851,786,800,786,809,786,829,787,801,787,809,787,811,787,820,787,823,787,846,787,847,787,864,787,927,788,789,788,833,789,790,789,833,789,834,789,835,790,791,790,835,791,792,791,818,791,835,791,836,792,793,792,818,792,822,792,837,793,837,793,838,794,795,794,819,794,839,795,796,795,819,795,840,796,797,796,840,796,841,796,842,797,798,797,824,797,827,797,842,798,799,798,807,798,813,798,814,798,827,798,828,799,813,799,844,800,801,800,808,800,815,801,810,801,811,801,820,801,864,802,803,802,848,802,859,803,804,803,849,804,805,804,812,804,848,804,850,805,806,805,821,805,852,806,821,806,853,806,854,807,842,807,856,808,809,808,814,808,828,808,845,809,810,809,813,809,814,809,815,810,811,810,823,811,823,812,852,812,858,812,900,813,814,813,827,813,844,814,815,814,844,815,829,816,848,817,819,817,869,818,836,818,837,819,824,819,840,820,830,820,847,820,883,821,852,821,853,822,831,822,862,822,942,823,830,824,825,824,832,824,972,825,826,825,840,826,827,826,878,827,828,827,843,827,895,828,829,828,844,829,845,829,880,830,846,830,864,831,837,831,838,831,868,832,839,832,855,833,834,833,870,833,871,833,872,834,835,834,872,835,836,835,863,835,872,835,873,836,837,836,861,836,863,837,838,837,862,837,868,837,874,838,874,838,905,838,918,838,936,838,942,838,1015,839,855,839,876,840,841,841,842,842,843,842,878,842,879,843,844,843,879,843,895,844,856,844,857,844,881,844,882,844,895,844,896,845,857,846,867,847,883,848,849,848,858,848,884,849,850,849,858,850,851,851,852,851,859,852,853,852,885,853,854,853,865,853,885,854,865,854,886,854,887,855,866,855,869,855,877,856,879,856,897,857,882,857,895,857,896,857,943,858,899,859,900,860,861,860,863,860,891,860,901,860,913,860,937,861,862,861,868,861,905,861,918,862,868,863,873,864,927,865,885,865,886,866,869,866,894,866,936,866,1015,867,898,867,961,868,874,868,892,868,905,868,940,868,1015,869,902,869,906,870,871,870,910,870,911,870,912,871,872,871,912,872,873,872,901,872,912,872,913,873,891,873,901,874,875,874,915,874,917,874,942,874,1013,875,893,876,877,876,894,876,902,876,905,877,920,877,921,877,989,878,879,878,923,879,880,879,895,879,923,880,881,880,895,880,955,881,882,882,897,882,907,883,903,883,909,884,899,885,886,885,928,885,929,886,887,886,904,886,929,887,888,887,904,887,930,887,931,888,889,888,931,889,890,889,931,889,932,889,933,890,933,891,901,891,912,891,914,891,994,892,915,892,916,892,998,893,905,893,916,893,917,894,906,894,919,895,896,895,955,895,986,896,907,898,903,898,909,898,1045,900,929,900,934,901,913,901,914,902,905,902,919,902,920,902,1120,903,908,903,909,903,927,903,943,903,1017,903,1065,904,928,904,929,904,930,905,906,905,917,905,918,905,1015,906,919,906,936,907,908,907,924,907,925,907,943,908,909,908,924,909,926,909,927,909,1045,910,911,910,945,910,946,911,912,911,946,912,913,912,937,912,946,912,947,913,914,913,937,913,948,914,948,915,916,915,940,915,949,916,917,916,942,917,918,917,938,917,940,917,942,917,950,918,919,918,936,918,942,918,950,918,1013,919,920,919,936,919,938,919,951,920,921,920,951,920,952,920,953,921,922,921,935,922,953,923,954,923,957,924,925,924,943,924,959,925,926,925,1017,926,927,926,959,927,960,927,961,927,962,927,1136,928,929,928,934,929,930,929,965,929,988,930,931,930,939,930,965,931,932,931,939,931,941,931,966,932,933,932,941,932,967,933,970,933,971,934,964,935,952,935,985,935,1013,936,938,936,952,936,953,936,1089,937,947,937,948,938,951,939,944,939,965,939,966,940,949,940,950,940,972,941,944,941,967,941,969,942,949,942,972,942,1048,942,1087,942,1120,942,1143,943,958,944,968,945,946,945,992,946,947,946,980,946,992,946,993,947,948,947,980,947,994,948,994,949,950,949,995,949,996,949,997,950,951,950,997,951,952,951,975,951,997,951,998,951,999,952,953,952,984,952,999,952,1013,953,975,953,985,953,999,954,955,954,976,954,985,955,956,955,976,956,957,956,976,956,986,956,1018,956,1059,957,1019,957,1035,957,1062,958,959,958,987,959,960,959,1003,960,961,960,1017,960,1040,960,1135,961,962,962,963,962,973,963,973,963,1004,963,1074,964,981,964,1005,965,966,966,967,966,982,966,1006,967,968,967,983,968,969,969,977,969,979,969,982,970,979,970,1010,970,1011,971,979,971,1010,972,1014,972,1087,972,1089,973,1023,973,1074,974,975,974,984,975,985,975,1002,976,986,977,978,977,988,978,979,979,988,979,1009,979,1010,980,993,980,994,981,990,981,1005,981,1050,982,983,982,1006,983,988,983,1008,983,1022,984,989,984,1015,985,986,985,1002,985,1018,985,1060,986,1028,987,1003,987,1017,987,1020,988,1007,988,1008,988,1031,989,1000,989,1122,990,1005,990,1021,990,1050,991,992,991,1042,991,1051,992,993,992,1030,992,1051,993,994,993,1030,993,1052,994,1026,994,1052,994,1053,995,996,995,1055,995,1056,995,1057,996,997,996,1057,997,998,997,1013,997,1057,997,1058,997,1087,998,999,998,1013,998,1014,998,1015,999,1000,999,1013,999,1015,999,1059,1000,1001,1001,1016,1001,1059,1002,1018,1002,1028,1002,1060,1003,1017,1003,1064,1003,1100,1004,1024,1005,1021,1006,1007,1006,1069,1006,1070,1007,1008,1007,1070,1008,1009,1009,1010,1009,1022,1010,1011,1010,1031,1010,1071,1011,1012,1012,1071,1013,1014,1013,1058,1013,1087,1013,1089,1013,1120,1013,1150,1014,1015,1014,1027,1015,1016,1015,1059,1015,1076,1016,1027,1017,1020,1017,1038,1017,1045,1018,1027,1018,1048,1018,1077,1019,1029,1019,1035,1019,1036,1019,1073,1020,1039,1021,1068,1021,1075,1021,1102,1021,1103,1022,1031,1023,1024,1023,1041,1024,1066,1024,1074,1025,1053,1027,1028,1027,1115,1028,1059,1028,1077,1028,1169,1029,1035,1029,1037,1029,1061,1029,1073,1030,1032,1030,1047,1030,1052,1032,1042,1032,1108,1033,1053,1033,1083,1034,1054,1035,1036,1035,1044,1036,1037,1036,1044,1037,1038,1037,1062,1038,1039,1039,1063,1039,1078,1039,1116,1040,1065,1040,1078,1041,1049,1042,1046,1042,1047,1042,1051,1043,1054,1043,1086,1044,1045,1044,1062,1044,1073,1044,1085,1045,1079,1046,1047,1046,1051,1046,1090,1046,1114,1047,1072,1048,1059,1048,1077,1048,1132,1048,1146,1049,1066,1049,1081,1049,1117,1050,1067,1050,1082,1051,1090,1052,1053,1053,1072,1053,1083,1054,1088,1054,1091,1055,1056,1055,1089,1055,1092,1055,1093,1055,1120,1056,1057,1056,1093,1057,1058,1057,1088,1057,1093,1057,1094,1058,1113,1059,1060,1059,1077,1059,1084,1060,1084,1060,1096,1061,1062,1061,1085,1061,1099,1062,1063,1062,1073,1062,1085,1063,1064,1063,1085,1063,1100,1065,1079,1066,1067,1066,1074,1066,1117,1067,1068,1067,1075,1067,1101,1067,1102,1068,1080,1068,1102,1069,1070,1069,1104,1069,1105,1069,1106,1071,1107,1072,1083,1073,1098,1073,1136,1074,1075,1074,1080,1074,1081,1076,1084,1076,1095,1076,1110,1077,1084,1077,1096,1077,1122,1078,1079,1078,1099,1078,1100,1078,1135,1078,1136,1079,1116,1080,1081,1080,1117,1081,1082,1081,1101,1081,1137,1083,1125,1084,1095,1085,1099,1085,1100,1085,1136,1086,1088,1087,1113,1087,1120,1088,1089,1088,1112,1089,1091,1089,1120,1090,1108,1090,1124,1091,1092,1091,1112,1091,1126,1091,1127,1092,1093,1092,1112,1092,1127,1093,1094,1093,1127,1093,1128,1093,1129,1094,1129,1095,1096,1095,1110,1095,1122,1096,1097,1096,1111,1096,1122,1096,1132,1097,1118,1098,1099,1099,1100,1099,1135,1100,1136,1101,1102,1102,1103,1102,1137,1103,1104,1104,1105,1105,1106,1105,1138,1105,1139,1106,1139,1108,1114,1109,1111,1110,1115,1111,1123,1111,1133,1112,1120,1112,1142,1113,1121,1113,1145,1114,1124,1115,1122,1115,1131,1115,1146,1115,1149,1116,1117,1118,1119,1118,1133,1120,1141,1120,1147,1120,1148,1120,1170,1121,1130,1121,1145,1122,1123,1122,1131,1122,1167,1123,1132,1123,1152,1126,1127,1126,1150,1127,1128,1127,1154,1127,1155,1128,1129,1128,1143,1129,1130,1129,1144,1129,1155,1129,1156,1129,1166,1130,1157,1131,1132,1131,1151,1132,1133,1132,1169,1133,1134,1133,1160,1133,1161,1134,1161,1135,1162,1136,1140,1136,1184,1136,1193,1138,1139,1139,1164,1139,1165,1140,1163,1141,1142,1141,1153,1142,1143,1142,1154,1143,1144,1143,1154,1143,1155,1143,1156,1143,1170,1144,1145,1144,1156,1144,1157,1145,1166,1145,1168,1146,1152,1146,1169,1147,1148,1147,1150,1148,1154,1149,1151,1149,1167,1150,1153,1151,1159,1152,1169,1153,1176,1154,1155,1154,1170,1155,1156,1155,1177,1157,1158,1157,1172,1158,1159,1158,1178,1159,1178,1159,1179,1160,1161,1160,1169,1161,1175,1161,1180,1161,1181,1162,1163,1162,1183,1162,1184,1163,1184,1164,1165,1166,1167,1167,1168,1168,1171,1169,1174,1169,1191,1170,1177,1171,1172,1172,1178,1173,1175,1174,1180,1174,1199,1175,1182,1177,1187,1178,1179,1179,1186,1180,1181,1180,1189,1180,1190,1180,1191,1181,1191,1182,1192,1182,1193,1183,1184,1183,1193,1184,1185,1184,1193,1184,1195,1184,1196,1185,1196,1188,1189,1189,1190,1190,1191,1191,1192,1191,1199,1191,1206,1192,1193,1192,1200,1192,1207,1193,1194,1193,1203,1193,1207,1194,1195,1194,1201,1194,1205,1195,1196,1195,1202,1195,1204,1196,1197,1196,1210,1196,1211,1197,1211,1198,1212,1199,1200,1199,1207,1201,1202,1201,1203,1202,1204,1202,1205,1203,1208,1204,1205,1205,1209,1206,1207,1207,1208,1209,1210,1209,1215,1210,1211,1210,1215,1211,1215,1211,1216,1212,1213,1212,1217,1213,1214,1213,1218,1215,1216,1215,1219,1216,1217,1216,1219,1217,1218,1217,1219,1217,1220,1217,1221,1218,1221,1219,1220,1219,1223,1219,1224,1220,1221,1220,1224,1221,1224,1221,1225,1222,1224,1222,1226,1223,1224,1224,1225,1225,1227,1226,1227,1227,1228,1227,1230,1227,1232,1228,1229,1229,1231,1229,1232,1230,1235,1231,1236,1232,1233,1232,1236,1232,1237,1233,1237,1234,1238,1236,1237,1237,1238],a:{"gate":1173,"hall":628,"merchant":520,"place:board":543,"place:halt":1229,"place:library":399,"place:market":529,"place:pier":474,"place:post":644,"place:workshop":699,"site:fairground":1214,"site:greenhouse":283,"site:stalls":525,"site:tavern":1186,"start":1109,"visitor:0":1119,"visitor:1":760,"visitor:2":521,"visitor:3":775,"Агата":504,"Кошка Кая":475,"Кошка Соня":746,"Лиса Даша":1023,"Медведь Пух":1149,"Механик Крот":702,"Неведома Зверушка":209,"Петух Олег":310,"Почтальон Ёж":657,"Суслик Игорь":769,"Филиныч":453},z:[[33,308,1025,804,954,839,-37,343],[2367,308,2437,343,1446,839,1376,804],[919,927,989,962,33,1440,-37,1405],[1481,927,2437,1405,2367,1440,1411,962],[1130,1032,1200,1067,814,1260,744,1225],[393,1050,1858,1783,1788,1818,323,1085],[1235,594,1516,734,1481,752,1200,611],[1902,401,2042,471,2007,488,1867,418],[603,804,744,874,709,892,568,822],[1130,1103,1340,1208,1305,1225,1095,1120],[1411,1067,1446,1085,1270,1173,1235,1155],[1762,1138,1797,1155,1586,1260,1551,1243],[1200,716,1551,892,1200,1067,849,892],[600,592,754,669,684,704,530,627]],c:[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,64,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,64,64,64,0,0,0,0,0,0,0,64,0,0,0,0,0,64,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,512,64,0,64,0,0,64,64,0,0,0,0,0,0,0,0,64,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,64,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,4,0,512,0,256,512,0,0,64,0,0,64,64,0,0,0,0,0,0,0,0,0,0,64,64,0,0,64,64,0,64,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,4,0,0,0,0,0,0,0,0,64,64,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,256,0,0,256,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,256,0,0,0,256,256,256,0,0,0,0,64,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,256,0,256,256,0,0,0,0,0,64,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,64,0,64,64,64,64,0,64,64,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,64,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,64,0,0,0,0,64,64,64,64,64,64,64,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,512,0,0,0,0,0,0,0,0,0,0,0,0,0,0,64,0,64,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,512,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,512,0,512,0,0,512,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,32,0,0,33,0,0,0,0,65,0,0,33,0,32,33,65,0,33,32,0,0,0,0,0,0,0,0,32,97,32,32,32,0,0,0,0,32,33,32,32,0,0,32,33,1,1,65,1,1,33,1,0,0,0,0,33,1,1,33,0,0,0,0,0,1,1,1,0,0,320,320,1,0,0,0,0,0,0,0,0,0,0,0,0,16,0,0,0,320,1,1,1,0,16,16,16,0,16,16,16,272,512,1952,1,1,0,0,320,0,0,0,0,0,0,1456,0,0,0,0,0,320,320,320,1,1,0,0,0,0,16,0,256,0,0,1440,1,1,0,0,0,1,0,0,0,0,16,0,0,0,0,0,0,0,0,0,320,0,0,0,0,0,0,2049,1,2048,2049,0,0,1,0,2049,0,16,2049,0,16,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1440,0,0,0,320,320,320,2049,0,0,0,0,0,0,1,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,320,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,64,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,128,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,64,1,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,16,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,33,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,64,64,33,33,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,64,0,0,0,0,0,0,0,64,0,1,0,0,0,0,0,0,0,0,16,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1024,1024,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1024,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,16,16,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,16,16,0,0,0,0,0,1024,1024,1024,0,0,0,1024,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,512,0,0,0,0,1024,0,0,0,0,0,0,0,0,0,0,0,0,16,16,16,16,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1024,1024,1024,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,16,0,0,0,0,0,0,16,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,128,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,128,0,0,128,128,0,0,0,0,0,0,0,128,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,128,0,0,0,128,128,0,128,0,0,0,0,0,0,0,0,0,128,640,0,128,128,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,128,32,0,0,512,128,128,128,640,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,128,128,160,128,128,512,512,128,128,128,128,640,128,128,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,512,0,128,128,128,128,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,32,800,512,0,800,512,0,928,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,800,800,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,928,0,0,0,0,0,0,256,256,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,256,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,256,0,0,0,0,0,768,768,768,768,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,768,768,768,768,0,0,0,0,0,0,0,0,256,256,256,0,256,256,256,256,0,0,0,0,0,0,0,0,0,0,256,256,768,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,256,768,0,256,256,256,256,256,256,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,256,256,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,256,768,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,0,0,0,0,0,0,0,0,0,0,0,0,2,2,0,0,0,0,0,0,0,0,0,0,0,0,2,2,0,2,2,2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,0,0,2,0,2,2,2,2,2,0,0,0,0,0,0,0,0,0,0,0,0,0,2,0,2,2,0,2,2,0,0,0,0,0,0,0,0,0,0,0,0,2,2,0,0,0,2,2,0,0,0,0,0,2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,8,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],k:["site:stalls","site:tavern","site:greenhouse","site:fairground","fest:posidelki","fest:new_year","fest:maslenitsa","fest:spring_flowers","fest:pumpkin_night","fest:april_fools","fest:cosmonautics","fest:stages"]};
// Festival layers of the village (scripts/art/village/fest_<id>.js, vector): one file per festival, fetched only while
// html[data-festival=<id>][data-festival-decor=on]. style.css shows decor and day light under the night tint, the glow above it.
const VILLAGE_FEST={posidelki:'village-fest-posidelki.svg',new_year:'village-fest-new_year.svg',maslenitsa:'village-fest-maslenitsa.svg',spring_flowers:'village-fest-spring_flowers.svg',pumpkin_night:'village-fest-pumpkin_night.svg',april_fools:'village-fest-april_fools.svg',cosmonautics:'village-fest-cosmonautics.svg'},villageFestCache={};
// «Контрастный режим» (UI_RULES §16): dark path edges over the village art (scripts/art/village/contrast_paths.js), a vector layer
// fetched on the first visit with <html data-qw-contrast="1"> and shown by CSS only in that mode, day and night.
const VILLAGE_CONTRAST='village-contrast-paths.svg',villageContrastCache={svg:''};
try{globalThis.addEventListener?.('qw:contrast',()=>syncVillageContrast())}catch{}
// Сорока-коробейница (scripts/art/village/merchant.js, generated): the cart is a world-scale layer (asset), the magpie a fixed-size
// figure like the player's (frames vm-stand / vm-call). Both stay hidden unless html[data-merchant] is set; the merchant mechanic sets it
// and calls syncVillageMerchant(). cart = box of the cart, foot = where she stands (world units 2400x1800); the player's approach
// point is the walk graph anchor VILLAGE_WALK.a.merchant.
const VILLAGE_MERCHANT={asset:'village-merchant.svg',cart:[1010,794,81,103],foot:[1086,896],stand:877,figure:'<svg class="vm-figure-art" viewBox="-20 -50 40 54" aria-hidden="true" focusable="false"><g class="vm-stand"><path d="M-9 0.6A10 3 0 1 0 11 0.6A10 3 0 1 0 -9 0.6Z" fill="#41623530"/><path d="M-3.6 -16L-12.4 -9.4L-15.6 -7.6L-14.4 -5.6L-10.6 -6.6L-1.6 -10.6Z" fill="#4f6b78"/><path d="M-4.6 -14.4L-13.4 -8.4L-14.6 -7.2L-11 -7.8L-3.4 -12.2Z" fill="#6f8f9a"/><path d="M-1.6 -8L-2.2 -1.2" fill="none" stroke="#5a5148" stroke-width="1.6" stroke-linecap="round"/><path d="M2.2 -8L2.8 -1.2" fill="none" stroke="#5a5148" stroke-width="1.6" stroke-linecap="round"/><path d="M-3.8 -0.9A2.2 1 0 1 0 0.6 -0.9A2.2 1 0 1 0 -3.8 -0.9Z" fill="#5a5148"/><path d="M1.2 -0.9A2.2 1 0 1 0 5.6 -0.9A2.2 1 0 1 0 1.2 -0.9Z" fill="#5a5148"/><path d="M-8 -16A8 10 0 1 0 8 -16A8 10 0 1 0 -8 -16Z" fill="#454b57"/><path d="M-2.6 -14.5A5 7.4 0 1 0 7.4 -14.5A5 7.4 0 1 0 -2.6 -14.5Z" fill="#f1eee6"/><path d="M4.91 -21.4A0.9 0.9 0 1 0 6.71 -21.4A0.9 0.9 0 1 0 4.91 -21.4Z" fill="#e2b04a"/><path d="M3.41 -20.66A0.9 0.9 0 1 0 5.21 -20.66A0.9 0.9 0 1 0 3.41 -20.66Z" fill="#e2b04a"/><path d="M1.28 -20.25A0.9 0.9 0 1 0 3.08 -20.25A0.9 0.9 0 1 0 1.28 -20.25Z" fill="#e2b04a"/><path d="M-1.08 -20.25A0.9 0.9 0 1 0 0.72 -20.25A0.9 0.9 0 1 0 -1.08 -20.25Z" fill="#e2b04a"/><path d="M-3.21 -20.66A0.9 0.9 0 1 0 -1.41 -20.66A0.9 0.9 0 1 0 -3.21 -20.66Z" fill="#e2b04a"/><path d="M-4.71 -21.4A0.9 0.9 0 1 0 -2.91 -21.4A0.9 0.9 0 1 0 -4.71 -21.4Z" fill="#e2b04a"/><path d="M-8 -16.5A5 8.6 0 1 0 2 -16.5A5 8.6 0 1 0 -8 -16.5Z" fill="#5f7f9a"/><path d="M-6 -19A2.6 3.8 0 1 0 -0.8 -19A2.6 3.8 0 1 0 -6 -19Z" fill="#eef0ee"/><path d="M-7 -11A3 2.6 0 1 0 -1 -11A3 2.6 0 1 0 -7 -11Z" fill="#7e9db5"/><path d="M-5 -29A6.2 6 0 1 0 7.4 -29A6.2 6 0 1 0 -5 -29Z" fill="#454b57"/><path d="M-4.6 -31L-7.6 -23.4L-2.4 -25.4Z" fill="#c47565"/><path d="M-6.2 -31.8A6.8 4.4 0 1 0 7.4 -31.8A6.8 4.4 0 1 0 -6.2 -31.8Z" fill="#d98a7a"/><path d="M-3.75 -32.6A0.75 0.75 0 1 0 -2.25 -32.6A0.75 0.75 0 1 0 -3.75 -32.6Z" fill="#f6e7d8"/><path d="M-0.75 -34A0.75 0.75 0 1 0 0.75 -34A0.75 0.75 0 1 0 -0.75 -34Z" fill="#f6e7d8"/><path d="M2.45 -33A0.75 0.75 0 1 0 3.95 -33A0.75 0.75 0 1 0 2.45 -33Z" fill="#f6e7d8"/><path d="M-2.35 -30.2A0.75 0.75 0 1 0 -0.85 -30.2A0.75 0.75 0 1 0 -2.35 -30.2Z" fill="#f6e7d8"/><path d="M1.25 -30.6A0.75 0.75 0 1 0 2.75 -30.6A0.75 0.75 0 1 0 1.25 -30.6Z" fill="#f6e7d8"/><path d="M2.8 -24.8A1.8 1.4 0 1 0 6.4 -24.8A1.8 1.4 0 1 0 2.8 -24.8Z" fill="#c47565"/><path d="M4.8 -24A1.4 1.1 0 1 0 7.6 -24A1.4 1.1 0 1 0 4.8 -24Z" fill="#d98a7a"/><path d="M1.8 -28.6A1.8 1.8 0 1 0 5.4 -28.6A1.8 1.8 0 1 0 1.8 -28.6Z" fill="#f6f3ea"/><path d="M3.05 -28.6A0.95 1.05 0 1 0 4.95 -28.6A0.95 1.05 0 1 0 3.05 -28.6Z" fill="#1f2328"/><path d="M6.6 -29.2L10.6 -28L6.6 -26.8Z" fill="#5a5148"/></g><g class="vm-call"><path d="M-9 0.6A10 3 0 1 0 11 0.6A10 3 0 1 0 -9 0.6Z" fill="#41623530"/><path d="M-3.6 -16L-12.4 -9.4L-15.6 -7.6L-14.4 -5.6L-10.6 -6.6L-1.6 -10.6Z" fill="#4f6b78"/><path d="M-4.6 -14.4L-13.4 -8.4L-14.6 -7.2L-11 -7.8L-3.4 -12.2Z" fill="#6f8f9a"/><path d="M-1.6 -8L-2.2 -1.2" fill="none" stroke="#5a5148" stroke-width="1.6" stroke-linecap="round"/><path d="M2.2 -8L2.8 -1.2" fill="none" stroke="#5a5148" stroke-width="1.6" stroke-linecap="round"/><path d="M-3.8 -0.9A2.2 1 0 1 0 0.6 -0.9A2.2 1 0 1 0 -3.8 -0.9Z" fill="#5a5148"/><path d="M1.2 -0.9A2.2 1 0 1 0 5.6 -0.9A2.2 1 0 1 0 1.2 -0.9Z" fill="#5a5148"/><path d="M-8 -16A8 10 0 1 0 8 -16A8 10 0 1 0 -8 -16Z" fill="#454b57"/><path d="M-2.6 -14.5A5 7.4 0 1 0 7.4 -14.5A5 7.4 0 1 0 -2.6 -14.5Z" fill="#f1eee6"/><path d="M4.91 -21.4A0.9 0.9 0 1 0 6.71 -21.4A0.9 0.9 0 1 0 4.91 -21.4Z" fill="#e2b04a"/><path d="M3.41 -20.66A0.9 0.9 0 1 0 5.21 -20.66A0.9 0.9 0 1 0 3.41 -20.66Z" fill="#e2b04a"/><path d="M1.28 -20.25A0.9 0.9 0 1 0 3.08 -20.25A0.9 0.9 0 1 0 1.28 -20.25Z" fill="#e2b04a"/><path d="M-1.08 -20.25A0.9 0.9 0 1 0 0.72 -20.25A0.9 0.9 0 1 0 -1.08 -20.25Z" fill="#e2b04a"/><path d="M-3.21 -20.66A0.9 0.9 0 1 0 -1.41 -20.66A0.9 0.9 0 1 0 -3.21 -20.66Z" fill="#e2b04a"/><path d="M-4.71 -21.4A0.9 0.9 0 1 0 -2.91 -21.4A0.9 0.9 0 1 0 -4.71 -21.4Z" fill="#e2b04a"/><path d="M-1.6 -21L-5 -30L-8.4 -35L-10.6 -34.4L-12.6 -31.4L-12.8 -27.6L-11.2 -24.4L-7.6 -19.4Z" fill="#5f7f9a"/><path d="M-4.4 -24.4L-7.4 -31L-9.8 -29.6L-7.4 -23Z" fill="#eef0ee"/><path d="M-8.8 -32.8L-10.6 -34.4" fill="none" stroke="#7e9db5" stroke-width="1" stroke-linecap="round"/><path d="M-10.8 -29.8L-12.6 -31.4" fill="none" stroke="#7e9db5" stroke-width="1" stroke-linecap="round"/><path d="M-11 -26L-12.8 -27.6" fill="none" stroke="#7e9db5" stroke-width="1" stroke-linecap="round"/><path d="M-11.8 -35.5A2.3 2.3 0 1 0 -7.2 -35.5A2.3 2.3 0 1 0 -11.8 -35.5Z" fill="#e2b04a"/><path d="M-10.9 -36.2A0.8 0.8 0 1 0 -9.3 -36.2A0.8 0.8 0 1 0 -10.9 -36.2Z" fill="#fff3c9"/><path d="M-5 -29A6.2 6 0 1 0 7.4 -29A6.2 6 0 1 0 -5 -29Z" fill="#454b57"/><path d="M-4.6 -31L-7.6 -23.4L-2.4 -25.4Z" fill="#c47565"/><path d="M-6.2 -31.8A6.8 4.4 0 1 0 7.4 -31.8A6.8 4.4 0 1 0 -6.2 -31.8Z" fill="#d98a7a"/><path d="M-3.75 -32.6A0.75 0.75 0 1 0 -2.25 -32.6A0.75 0.75 0 1 0 -3.75 -32.6Z" fill="#f6e7d8"/><path d="M-0.75 -34A0.75 0.75 0 1 0 0.75 -34A0.75 0.75 0 1 0 -0.75 -34Z" fill="#f6e7d8"/><path d="M2.45 -33A0.75 0.75 0 1 0 3.95 -33A0.75 0.75 0 1 0 2.45 -33Z" fill="#f6e7d8"/><path d="M-2.35 -30.2A0.75 0.75 0 1 0 -0.85 -30.2A0.75 0.75 0 1 0 -2.35 -30.2Z" fill="#f6e7d8"/><path d="M1.25 -30.6A0.75 0.75 0 1 0 2.75 -30.6A0.75 0.75 0 1 0 1.25 -30.6Z" fill="#f6e7d8"/><path d="M2.8 -24.8A1.8 1.4 0 1 0 6.4 -24.8A1.8 1.4 0 1 0 2.8 -24.8Z" fill="#c47565"/><path d="M4.8 -24A1.4 1.1 0 1 0 7.6 -24A1.4 1.1 0 1 0 4.8 -24Z" fill="#d98a7a"/><path d="M1.8 -28.6A1.8 1.8 0 1 0 5.4 -28.6A1.8 1.8 0 1 0 1.8 -28.6Z" fill="#f6f3ea"/><path d="M3.05 -28.6A0.95 1.05 0 1 0 4.95 -28.6A0.95 1.05 0 1 0 3.05 -28.6Z" fill="#1f2328"/><path d="M6.6 -29.4L11 -29.6L6.8 -27.8Z" fill="#5a5148"/><path d="M6.6 -27.2L10 -25.6L6.4 -26.2Z" fill="#5a5148"/><path d="M12.6 -31L15.6 -29.95" fill="none" stroke="#c9b48e" stroke-width="1" stroke-linecap="round"/><path d="M13.4 -28L16.8 -28" fill="none" stroke="#c9b48e" stroke-width="1" stroke-linecap="round"/><path d="M12.6 -25L15.6 -26.05" fill="none" stroke="#c9b48e" stroke-width="1" stroke-linecap="round"/></g></svg>'};let villageMerchantSvg='';
// «Полустанок «Деревня»» (FARM_KOMBINAT.md «Железная дорога через всю игру»): the train is a live layer over the painted line
// (village.js meta.rail, village-rail.svg: vr-train under vr-front, the platform and the lamp in front of the line). Boxes in world
// units, generated (build_village.py --sync-app): clip = where it runs, cut at the world's edge; away = how far it goes to be out
// of the world. One timetable for everyone (VILLAGE_TRAIN, seconds of a cycle by the clock, style.css @keyframes vr-run): it
// comes from the city, stands at the platform from `arrive` to `leave` and is gone from `gone` to the cycle's end.
const VILLAGE_RAIL={"asset":"village-rail.svg","clip":[1672,1567,728,233],"train":[1672,1567,236,179],"front":[1645,1598,185,151],"away":[491.4,245.7],"light":[1885.9,1681],"fade":112.5,"order":{"train":[1672,1567,292,207],"light":[1942,1709.1]}};
const VILLAGE_TRAIN={cycle:480,arrive:30,leave:270,gone:300};
// Construction art (scripts/art/village build.js / crew.js, FARM_VILLAGE_CONSTRUCTION.md §6): the pieces of village-build.svg by id
// with their boxes (world units), the crew's foot points per site and the crew figures. Generated, do not edit by hand.
const VILLAGE_BUILD={"asset":"village-build.svg","sites":["stalls","tavern","greenhouse","fairground"],"stalls":["magpie","igor","sonya","agata","post","player"],"boxes":{"site-tavern-soon":[533,1366,309,207],"site-tavern-pit":[533,1372,309,201],"site-tavern-frame":[533,1347,309,226],"site-tavern-done":[582,1342,211,203],"site-greenhouse-soon":[891,394,302,204],"site-greenhouse-pit":[891,400,302,198],"site-greenhouse-frame":[891,386,302,212],"site-greenhouse-done":[940,411,204,158],"site-fairground-soon":[1572,1436,302,204],"site-fairground-pit":[1572,1442,302,198],"site-fairground-frame":[1572,1417,302,223],"site-fairground-done":[1621,1442,204,170],"site-stalls-soon":[820,787,475,290],"site-stalls-pit":[820,793,475,284],"site-stalls-frame":[820,783,475,294],"site-stalls-done":[820,777,475,300],"stall-magpie-open":[852,799,141,127],"stall-magpie-closed":[852,799,141,127],"stall-igor-open":[908,827,142,127],"stall-igor-closed":[908,827,142,127],"stall-sonya-open":[964,855,142,127],"stall-sonya-closed":[964,855,142,127],"stall-agata-open":[1021,883,141,127],"stall-agata-closed":[1021,883,141,127],"stall-post-open":[1077,911,141,127],"stall-post-closed":[1077,911,141,127],"stall-player-open":[1133,939,141,127],"stall-player-closed":[1133,939,141,127]},"crew":{"tavern":[[745,1532],[615,1506],[830,1504]],"greenhouse":[[1091,556],[961,530],[1181,500]],"fairground":[[1642,1676],[1642,1573],[1862,1600]],"stalls":[[895,1003],[1005,985],[1091,993]]},"feet":{"magpie":888,"igor":916,"sonya":945,"agata":973,"post":1001,"player":1029}};
const VILLAGE_CREW={krot:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-18 -50 36 54" class="bc-art" aria-hidden="true" focusable="false"><path d="M-7.5 0.6A9 2.8 0 1 0 10.5 0.6A9 2.8 0 1 0 -7.5 0.6Z" fill="#41623530"/><path d="M-6.2 -1.2A3.2 1.8 0 1 0 0.2 -1.2A3.2 1.8 0 1 0 -6.2 -1.2Z" fill="#4f4540"/><path d="M-0.2 -1.2A3.2 1.8 0 1 0 6.2 -1.2A3.2 1.8 0 1 0 -0.2 -1.2Z" fill="#4f4540"/><path d="M-7.6 -11A7.6 9.4 0 1 0 7.6 -11A7.6 9.4 0 1 0 -7.6 -11Z" fill="#6f6259"/><path d="M-5.6 -15L5.6 -15L6.4 -5L-6.4 -5Z" fill="#e8a83a"/><path d="M-5.6 -11L5.6 -11" fill="none" stroke="#f4ede0" stroke-width="1.4" stroke-linecap="round"/><path d="M-6.4 -24A6.4 6 0 1 0 6.4 -24A6.4 6 0 1 0 -6.4 -24Z" fill="#6f6259"/><path d="M1.8 -22.6A2.8 2 0 1 0 7.4 -22.6A2.8 2 0 1 0 1.8 -22.6Z" fill="#e7a8b5"/><path d="M5.7 -22.4A1.1 1 0 1 0 7.9 -22.4A1.1 1 0 1 0 5.7 -22.4Z" fill="#c97a8a"/><path d="M0.8 -25.2A0.8 0.7 0 1 0 2.4 -25.2A0.8 0.7 0 1 0 0.8 -25.2Z" fill="#2f3338"/><path d="M-6.6 -27L6.6 -27L5.4 -31.6L0 -33.4L-5.4 -31.6Z" fill="#f0c95a"/><path d="M-7.6 -27L7.8 -27" fill="none" stroke="#d9a650" stroke-width="1.6" stroke-linecap="round"/><path d="M-5.6 -16L-8.6 -9" fill="none" stroke="#6f6259" stroke-width="2.6" stroke-linecap="round"/><g class="bc-plan"><path d="M5.4 -16L9.6 -13.6" fill="none" stroke="#6f6259" stroke-width="2.6" stroke-linecap="round"/><path d="M7.4 -21L15.6 -18.6L14.8 -9.6L6.6 -12Z" fill="#9fc0d4"/><path d="M9.4 -13.6L9.4 -16.8L11.2 -18.6L13 -16L13 -12.8Z" fill="none" stroke="#f4f7f8" stroke-width="1" stroke-linecap="round"/><path d="M14 -14A1.2 4.6 0 1 0 16.4 -14A1.2 4.6 0 1 0 14 -14Z" fill="#b9d2e0"/></g></svg>',pooh:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-18 -50 36 54" class="bc-art" aria-hidden="true" focusable="false"><path d="M-8.5 0.6A10 3 0 1 0 11.5 0.6A10 3 0 1 0 -8.5 0.6Z" fill="#41623530"/><path d="M-7 -1.4A3.6 2.2 0 1 0 0.2 -1.4A3.6 2.2 0 1 0 -7 -1.4Z" fill="#8a5f3a"/><path d="M-0.2 -1.4A3.6 2.2 0 1 0 7 -1.4A3.6 2.2 0 1 0 -0.2 -1.4Z" fill="#8a5f3a"/><path d="M-9 -12A9 10.4 0 1 0 9 -12A9 10.4 0 1 0 -9 -12Z" fill="#b5814f"/><path d="M-5.6 -10A5.6 6.6 0 1 0 5.6 -10A5.6 6.6 0 1 0 -5.6 -10Z" fill="#e3c08a"/><path d="M-7.4 -9L7.4 -9L7.8 -6.6L-7.8 -6.6Z" fill="#7fa3c4"/><path d="M-4.4 -7.8A1.4 1.8 0 1 0 -1.6 -7.8A1.4 1.8 0 1 0 -4.4 -7.8Z" fill="#9c9e9a"/><path d="M-7 -31.4A2.6 2.6 0 1 0 -1.8 -31.4A2.6 2.6 0 1 0 -7 -31.4Z" fill="#b5814f"/><path d="M1.8 -31.4A2.6 2.6 0 1 0 7 -31.4A2.6 2.6 0 1 0 1.8 -31.4Z" fill="#b5814f"/><path d="M-7 -26A7 6.6 0 1 0 7 -26A7 6.6 0 1 0 -7 -26Z" fill="#b5814f"/><path d="M-1.6 -23.6A3.4 2.6 0 1 0 5.2 -23.6A3.4 2.6 0 1 0 -1.6 -23.6Z" fill="#e3c08a"/><path d="M1.2 -24.6A1.2 0.9 0 1 0 3.6 -24.6A1.2 0.9 0 1 0 1.2 -24.6Z" fill="#3d2f26"/><path d="M-2.4 -27.4A0.8 0.9 0 1 0 -0.8 -27.4A0.8 0.9 0 1 0 -2.4 -27.4Z" fill="#2f3338"/><path d="M2.8 -27.6A0.8 0.9 0 1 0 4.4 -27.6A0.8 0.9 0 1 0 2.8 -27.6Z" fill="#2f3338"/><path d="M-7 -17L-9.4 -10" fill="none" stroke="#b5814f" stroke-width="3.4" stroke-linecap="round"/><g class="bc-hammer"><path d="M6.6 -17L10.6 -22" fill="none" stroke="#b5814f" stroke-width="3.4" stroke-linecap="round"/><path d="M10.6 -22L12 -30" fill="none" stroke="#8a6c4c" stroke-width="1.6" stroke-linecap="round"/><path d="M9 -31.6L15.4 -29.4L15 -27L8.6 -29.2Z" fill="#7f8a86"/></g></svg>',kaya:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-18 -50 36 54" class="bc-art" aria-hidden="true" focusable="false"><path d="M-7.1 0.6A8.6 2.8 0 1 0 10.1 0.6A8.6 2.8 0 1 0 -7.1 0.6Z" fill="#41623530"/><path d="M-5.4 -1.2A2.8 1.8 0 1 0 0.2 -1.2A2.8 1.8 0 1 0 -5.4 -1.2Z" fill="#8d8a84"/><path d="M-0.2 -1.2A2.8 1.8 0 1 0 5.4 -1.2A2.8 1.8 0 1 0 -0.2 -1.2Z" fill="#8d8a84"/><path d="M-4.6 -6L-10.6 -14" fill="none" stroke="#a9a7a0" stroke-width="2.4" stroke-linecap="round"/><path d="M-10.6 -14L-9 -19" fill="none" stroke="#a9a7a0" stroke-width="2.4" stroke-linecap="round"/><path d="M-6.4 -11A6.4 8.6 0 1 0 6.4 -11A6.4 8.6 0 1 0 -6.4 -11Z" fill="#a9a7a0"/><path d="M-5 -16L5 -16L5.8 -4.6L-5.8 -4.6Z" fill="#8fae6f"/><path d="M-6 -23.4A6 5.6 0 1 0 6 -23.4A6 5.6 0 1 0 -6 -23.4Z" fill="#a9a7a0"/><path d="M-5.4 -26L-4.4 -32L-1.4 -27.6Z" fill="#a9a7a0"/><path d="M5.4 -26L4.4 -32L1.4 -27.6Z" fill="#a9a7a0"/><path d="M-4.6 -26.4L-4.2 -30.2L-2.4 -27.6Z" fill="#e7a8b5"/><path d="M-3 -27L-1.4 -25.6" fill="none" stroke="#7c7a74" stroke-width="1" stroke-linecap="round"/><path d="M0 -28L0 -26" fill="none" stroke="#7c7a74" stroke-width="1" stroke-linecap="round"/><path d="M-2.8 -23.6A0.8 1 0 1 0 -1.2 -23.6A0.8 1 0 1 0 -2.8 -23.6Z" fill="#3d4a3f"/><path d="M1.4 -23.6A0.8 1 0 1 0 3 -23.6A0.8 1 0 1 0 1.4 -23.6Z" fill="#3d4a3f"/><path d="M-0.7 -21.6A0.9 0.6 0 1 0 1.1 -21.6A0.9 0.6 0 1 0 -0.7 -21.6Z" fill="#e7a8b5"/><g class="bc-shovel"><path d="M-4.6 -16L3 -10" fill="none" stroke="#a9a7a0" stroke-width="2.4" stroke-linecap="round"/><path d="M4.6 -15L6 -10.6" fill="none" stroke="#a9a7a0" stroke-width="2.4" stroke-linecap="round"/><path d="M1 -20L9 -1" fill="none" stroke="#8a6c4c" stroke-width="1.8" stroke-linecap="round"/><path d="M6.6 -2.6L11.4 -4.4L12.4 1.4L8.6 2.6Z" fill="#8f949c"/></g></svg>'};
// River-mill water wheel (overshot): it stands in the plane of the mill's long wall (iso 1:-0.5, the axle painted in village.svg runs
// into that wall) with its hub on the axle end (731.7, 555) and its lower paddles in the race. The flume ends at the wheel's
// top on the tower side; its water arcs over the top and lands on the far paddles, so the top turns away from the flume
// (counter-clockwise in the wall plane). Flat shapes in the village palette; only the two paddle groups rotate (CSS, reduced-motion aware).
const VILLAGE_WHEEL_SVG=(()=>{
 // The wheel is 9 units wide along the axle: five synchronised layers (back rim, three paddle slices, front face) read as boards
 // spanning the width. Everything below the waterline (local y > 21) is clipped, so the race painted in village.svg shows through.
 const paddles=(fill,edge)=>Array.from({length:8},(_,i)=>`<rect x="-3" y="-30.5" width="6" height="9.5" rx="1" transform="rotate(${i*45})" fill="${fill}"${edge?` stroke="${edge}" stroke-width="1"`:''}/>`).join('');
 // Each layer is an HTML plane in the wall (style.css .vw-plane: the same matrix, clipped at the waterline) holding its paddles as
 // one small <svg>: turning that whole <svg> runs on the compositor. Rotating <g>s inside one SVG repainted the wheel on the main
 // thread every frame and kept the whole village (≈90 animations) on main-thread frames.
 const layer=(dx,body)=>`<span class="vw-plane vw-dx${-dx}"><span class="vw-race"><svg class="vw-rot" viewBox="-32 -32 64 64" aria-hidden="true" focusable="false"><g class="vw-body">${body}</g></svg></span></span>`;
 return '<span class="vfx-wheel-art">'
 +layer(-8,`${paddles('#6f4f32','#4f3722')}<circle r="24" fill="none" stroke="#5f432a" stroke-width="4"/>`)
 +layer(-6,paddles('#8a6340'))+layer(-4,paddles('#966b44'))+layer(-2,paddles('#a3764a'))
 +layer(0,`<circle r="22" fill="#6a4e34"/>${paddles('#c99c69','#6e4c30')}<circle r="24" fill="none" stroke="#a77a4c" stroke-width="4"/><circle r="24" fill="none" stroke="#6e4c30" stroke-width=".8"/>`
  +'<path d="M-20.5 0H20.5M0 -20.5V20.5M-14.5 -14.5L14.5 14.5M-14.5 14.5L14.5 -14.5" stroke="#8b6440" stroke-width="2.6" stroke-linecap="round"/>')
 // the still parts (hub, foam, flume water) over the planes; the night colour matrix lives here for all of them
 +'<svg class="vw-still" viewBox="-40 -50 80 95" preserveAspectRatio="none" aria-hidden="true" focusable="false">'
 +'<defs><filter id="vw-night" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values=".34 0 0 0 .075 0 .34 0 0 .122 0 0 .34 0 .259 0 0 0 1 0"/></filter></defs><g class="vw-all">'
 +'<g transform="matrix(.894,-.447,0,1,0,0)"><circle r="5" fill="#4f3824"/><circle cx="-1.2" cy="-1.3" r="1.8" fill="#7a5a3c"/>'
 // foam where the paddles enter the race
 +'<path d="M-19 21.2H-9M-4 21.2H6M11 21.2H18" stroke="#e4f2ef" stroke-width="1.5" stroke-linecap="round" opacity=".9"/>'
 // flume water: leaves the lip on the tower side, arcs over the top and falls on the far paddles
 +'<path d="M13.6 -28.2C9 -33.5 0 -34 -5.5 -28.5" fill="none" stroke="#bfe0de" stroke-width="3" stroke-linecap="round" opacity=".9"/><path d="M12 -29.6C8 -32.4 1 -32.8 -3.6 -29.8" fill="none" stroke="#f1f9f7" stroke-width=".9" stroke-linecap="round"/>'
 +'<circle cx="-8.4" cy="-24.6" r="1.1" fill="#d7eae6"/><circle cx="-6.6" cy="-21.4" r=".85" fill="#d7eae6"/></g></g></svg></span>';
})();
const VILLAGE_SPEED=260,VILLAGE_MAX_WALK=7;let villageWalkRaf=0,villageWalkPlayer=null;let villagePos=[...VILLAGE_START],villageWalkToken=0,villageDragged=false,villageMini=null;
// Living village: idle thought, stroll offset in px (x, y) per resident. Motion is pure CSS, no timers.
const VILLAGE_LIFE={'Филиныч':'📚','Агата':'🍞','Почтальон Ёж':'✉️','Механик Крот':'🔧','Кошка Кая':'🐟','Кошка Соня':'💤','Суслик Игорь':'🌰','Неведома Зверушка':'❓','Медведь Пух':'🥤','Лиса Даша':'🪙','Петух Олег':'🌾'};
// Chimney tops (smoke puffs) exported from the same render as village.svg.
const VILLAGE_SMOKE=[[649,454],[904,592],[1032,636],[1760,704],[723,757],[1582,751],[1400,862],[1732,851],[590,952],[1954,995],[1573,1051],[747,1106],[2072,1048],[434,1224],[1134,1274],[803,1328],[1881,281]];
// Night lights in village.svg coordinates (2400x1800): a/b = left/right wall windows, r = round window, c = clock, l = lamp head, p = lamp light pool.
const VILLAGE_LIGHTS=[[1256,1405,'l'],[763,1392,'r'],[1858,339,'r'],[1921,334,'r'],[617,562,'a'],[744,530,'b'],[1292,589,'a'],[837,648,'a'],[944,646,'b'],[950,712,'a'],[974,724,'a'],[1082,705,'b'],[1019,736,'b'],[1397,718,'b'],[1767,748,'b'],[1917,741,'b'],[1098,788,'a'],[1098,766,'a'],[1126,801,'a'],[1126,780,'a'],[1302,788,'b'],[1302,766,'b'],[1274,780,'b'],[781,827,'a'],[1525,842,'a'],[1558,858,'a'],[1664,834,'b'],[1168,848,'a'],[1232,848,'b'],[1168,829,'a'],[2028,863,'a'],[1739,903,'b'],[729,932,'a'],[780,939,'b'],[1862,1017,'b'],[514,1024,'a'],[538,1036,'a'],[636,1019,'b'],[1398,1031,'a'],[1436,1027,'b'],[984,1049,'b'],[1986,1060,'b'],[1497,1123,'a'],[1521,1135,'a'],[1619,1118,'b'],[1564,1145,'b'],[1060,1226,'b'],[583,1246,'b'],[474,1297,'b'],[2002,1310,'b'],[1959,1330,'b'],[1521,1343,'a'],[1592,1330,'b'],[1058,1346,'a'],[1177,1338,'b'],[1121,1366,'b'],[1168,805,'c'],[1232,805,'c'],[512,492,'l'],[1888,492,'l'],[1712,580,'l'],[789,631,'l'],[863,668,'l'],[1537,668,'l'],[800,734,'l'],[1024,748,'l'],[1376,748,'l'],[856,762,'l'],[1544,762,'l'],[884,889,'l'],[1516,889,'l'],[694,983,'l'],[1572,1015,'l'],[575,1043,'l'],[1200,1046,'l'],[1846,1054,'l'],[2021,1142,'l'],[1010,1142,'l'],[744,1169,'l'],[442,1208,'l'],[2197,1229,'l'],[933,1264,'l'],[1144,1370,'l'],[1390,1492,'l'],[1640,1610,'l'],[1467,1629,'l'],[1815,1697,'l'],[512,534,'p'],[1888,534,'p'],[1712,622,'p'],[789,673,'p'],[863,710,'p'],[1537,710,'p'],[800,776,'p'],[1024,790,'p'],[1376,790,'p'],[856,804,'p'],[884,931,'p'],[1516,931,'p'],[694,1025,'p'],[1572,1057,'p'],[575,1085,'p'],[1200,1088,'p'],[1846,1096,'p'],[2021,1184,'p'],[744,1211,'p'],[2197,1271,'p'],[933,1306,'p'],[1144,1412,'p'],[1390,1534,'p'],[1640,1652,'p'],[1467,1671,'p'],[1815,1739,'p']];
const VILLAGE_FLIES=[[1376,1232],[1179,1246],[442,829],[1053,594],[1741,1359],[905,1215]];
// Construction sites of future village buildings (art only, no game logic yet).
// Tap areas over the buildings (owner 2026-12-19: «по самим домикам кликать»): [generator id, what it opens, silhouette in world
// units] from scripts/art/village/village.js (manifest «houses»). A tap on a house does what its sign, resident or plaque does.
const VILLAGE_HOUSES=[['halt','place:halt',[[1650,1619],[1683,1603],[1826,1673],[1826,1717],[1792,1733],[1650,1662]]],['site:tavern','site:tavern',[[596,1454],[688,1402],[778,1460],[778,1496],[694,1538],[596,1489]]],['site:greenhouse','site:greenhouse',[[954,493],[1039,451],[1130,496],[1130,520],[1046,562],[954,516]]],['site:fairground','site:fairground',[[1635,1524],[1720,1481],[1810,1527],[1810,1562],[1726,1604],[1635,1558]]],['site:stalls','site:stalls',[[884,842],[920,824],[1250,989],[1250,1032],[1214,1050],[884,885]]],['hall','hall',[[1070,747],[1200,682],[1330,747],[1330,790],[1263,871],[1200,902],[1137,871],[1070,790]]],['home:Ёж','place:post',[[670,895],[710,875],[800,921],[800,952],[761,971],[670,926]]],['smokehouse@33.4,12.6','place:workshop',[[1898,1024],[1940,1001],[1954,994],[1967,1001],[2009,1041],[2009,1072],[1971,1091],[1898,1054]]],['loom@15,11.2','place:library',[[1262,694],[1334,658],[1438,710],[1438,737],[1365,773],[1262,722]]],['pier','place:pier',[[406,767],[435,754],[533,802],[533,818],[505,832],[406,783]]],['home:Филиныч','npc:Филиныч',[[905,679],[1000,632],[1104,683],[1104,715],[1009,762],[905,710]]],['home:Агата','npc:Агата',[[1486,806],[1582,758],[1685,808],[1685,844],[1588,893],[1486,842]]],['home:Крот','npc:Механик Крот',[[1702,955],[1808,902],[1912,955],[1912,1013],[1808,1066],[1702,1013]]],['home:Кая','npc:Кошка Кая',[[614,728],[652,710],[735,751],[735,780],[698,800],[614,758]]],['home:Соня','npc:Кошка Соня',[[1348,997],[1396,973],[1460,1005],[1460,1036],[1412,1060],[1348,1028]]],['home:Игорь','npc:Суслик Игорь',[[896,1016],[934,995],[952,1002],[1008,1032],[1008,1055],[968,1075],[896,1039]]],['den','npc:Медведь Пух',[[719,1355],[806,1312],[884,1352],[884,1387],[798,1430],[719,1390]]]];
const VILLAGE_SITES=[['stalls','Торговые ряды',34.7,47.2],['tavern','Трактир',28.7,80.4],['greenhouse','Оранжерея',43.4,26.3],['fairground','Ярмарка',71.8,84.2]];
// Village places: signs on buildings that lead to the existing farm sections (no new game rules).
const VILLAGE_PLACES=[['board','Доска заказов','orders',54.5,49,'orders'],['post','Почта: Деревенский вестник','friends',29.5,50,'neighbors'],['market','Рынок: склад и продажа','shop',40.3,47.4,'inventory'],['workshop','Мастерская: производство','workshop',80.4,56.6,'production'],['library','Библиотека: журнал фермы','journal',56,37.4,'journal'],['pier','Причал: озеро и рыбалка','lake',19.6,42.8,'lake'],['halt','Полустанок «Деревня»','train',72.7,90.1,'kombinat',[70.5,95.6]]];
// Visiting guests: picked by the Moscow date, so everyone sees the same guests on the same day. They only point to existing sections.
const VILLAGE_VISITORS=[['trader','Странствующий торговец','🧳','Заглянул по пути на ярмарку. Покажешь, что лежит на складе? Может, сторгуемся.','Открыть склад','inventory'],['fisher','Рыбак Сом','🎣','На озере у фермы сегодня клюёт! Возьми удочку, пока рыба играет.','К озеру','lake'],['forester','Лесник Бор','🌲','В лесу поспели ягоды и грибы. Соберёшь — пригодятся в пирогах.','В лес','forest'],['teller','Сказитель','📜','Хочешь, расскажу, что было на этой ферме? Всё записано в журнале.','Открыть журнал','journal'],['crafter','Плотник Тёс','🔨','Руки чешутся что-нибудь построить. Посмотрим, что можно поставить на ферме?','К постройкам','catalog'],['traveler','Путница Веся','🎒','Иду от соседей — машут тебе и ждут в гости.','К соседям','neighbors'],['bogatyr','Богатырь','🛡️','У озера на распутье лежит камень. Кто надпись прочтёт, тот путь свой найдёт…','К находкам','secrets']];
// Easter-egg guests: extra pool, never replaces the daily guests. Names nod to the owner's other projects; the figures are local critters.
const VILLAGE_EGGS=[['egg_dymok','Ёж Дымок','🦔','Весь в саже: трубы чистил. Если на ферме чем-то пахнет — загляни в журнал, там всё записано.','Открыть журнал','journal'],['egg_shustrik','Мышь Шустрик','🐭','Таскаю посылки по узким лазам, где никто не ходит. Пройдись по соседям — там тебя ждут.','К соседям','neighbors'],['egg_pushok','Барсук Пушок','🦡','Сторожу чужие амбары, а свой не успеваю. Глянь, что у тебя на складе.','Открыть склад','inventory'],['egg_boryan','Лис Борян','🦊','Из сараев и канав знаю, где что плохо лежит. Давай поищем находки вместе?','К находкам','secrets'],['egg_belyana','Сова Беляна','🦉','Люблю, когда всё лежит ровно. Давай посмотрим на заказы — разложим по порядку.','К заказам','orders'],['egg_kroshka','Божья коровка Крошка','🐞','Я маленькая, зато в лесу знаю каждую тропинку. Пойдём за ягодами?','В лес','forest'],['egg_sharik','Лягух Шарик','🐸','Квакаю на весь пруд — не вытерпел! Рыба сегодня резвая, беги к озеру.','К озеру','lake'],['egg_filya','Паучок Филя','🕷️','Тяну нити на любые катушки. Загляни в мастерские — там тоже что-то мотается.','К мастерским','production'],['egg_makro','Бобёр Макро','🦫','Всё строю по чертежу и по ГОСТу, зубами не разгрызть. Посмотрим, что можно возвести?','К постройкам','catalog']];
// The guests' figures (scripts/art/village/guests.js, build_village.py → out/guest-figures.json), by guest id; the emoji stays
// in VILLAGE_VISITORS / VILLAGE_EGGS as a fallback for a guest without a figure.
const VILLAGE_VISITOR_FIGURES={"bogatyr":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-18 -50 36 54\" class=\"bc-art\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M-8.5 0.6A9.5 2.8 0 1 0 10.5 0.6A9.5 2.8 0 1 0 -8.5 0.6Z\" fill=\"#41623530\"/><path d=\"M-6.2 -27L6.4 -27L8.6 -9L7.6 -5.6L6.2 -7.4L4.6 -4.4L2.6 -6.6L0.4 -3.8L-1.6 -6.2L-3.6 -4L-5.4 -6.8L-7.4 -4.6L-8.6 -9Z\" fill=\"#5a1f1c\"/><path d=\"M-6.2 -27L-2.4 -27L-4.4 -8L-5.4 -6.8L-7.4 -4.6L-8.6 -9Z\" fill=\"#7c2b27\"/><path d=\"M-2.6 -9L-2.6 -1.5\" fill=\"none\" stroke=\"#2f3236\" stroke-width=\"2.8\" stroke-linecap=\"round\"/><path d=\"M2.7 -9L2.7 -1.5\" fill=\"none\" stroke=\"#2f3236\" stroke-width=\"2.8\" stroke-linecap=\"round\"/><path d=\"M-5.1 -1A2.7 1.2 0 1 0 0.3 -1A2.7 1.2 0 1 0 -5.1 -1Z\" fill=\"#24272a\"/><path d=\"M0.3 -1A2.7 1.2 0 1 0 5.7 -1A2.7 1.2 0 1 0 0.3 -1Z\" fill=\"#24272a\"/><path d=\"M-5.6 -25L5.6 -25L7 -8.4L-7 -8.4Z\" fill=\"#4c535b\"/><path d=\"M-6.4 -15.4L6.4 -15.4L6.6 -13.2L-6.6 -13.2Z\" fill=\"#4a3627\"/><path d=\"M-0.5 -14.3A1.1 0.9 0 1 0 1.7 -14.3A1.1 0.9 0 1 0 -0.5 -14.3Z\" fill=\"#b09a6a\"/><path d=\"M5 -23.6L7.4 -15.4\" fill=\"none\" stroke=\"#4c535b\" stroke-width=\"3.2\" stroke-linecap=\"round\"/><path d=\"M5.9 -14.6A1.6 1.7 0 1 0 9.1 -14.6A1.6 1.7 0 1 0 5.9 -14.6Z\" fill=\"#3a2d22\"/><path d=\"M5.6 -14.6L9.4 -14.6\" fill=\"none\" stroke=\"#6a5a44\" stroke-width=\"1.2\" stroke-linecap=\"round\"/><path d=\"M6.9 -13.8L8.1 -13.8L8.3 -2.6L7.5 -0.8L6.7 -2.6Z\" fill=\"#c3cad0\"/><path d=\"M7.5 -13.6L7.5 -2.4\" fill=\"none\" stroke=\"#8e979f\" stroke-width=\"0.5\" stroke-linecap=\"round\"/><path d=\"M6.7 -16.2A0.8 0.8 0 1 0 8.3 -16.2A0.8 0.8 0 1 0 6.7 -16.2Z\" fill=\"#8a7650\"/><path d=\"M-5.6 -29.6Q-6.4 -22.6 -1.6 -22.2L2.6 -22.2Q7.2 -22.6 6.2 -29.6Z\" fill=\"#363b41\"/><path d=\"M-4 -28.4A4.4 3.6 0 1 0 4.8 -28.4A4.4 3.6 0 1 0 -4 -28.4Z\" fill=\"#1f2226\"/><path d=\"M-1.9 -28.8A0.7 0.45 0 1 0 -0.5 -28.8A0.7 0.45 0 1 0 -1.9 -28.8Z\" fill=\"#e3c98a\"/><path d=\"M1.5 -28.8A0.7 0.45 0 1 0 2.9 -28.8A0.7 0.45 0 1 0 1.5 -28.8Z\" fill=\"#e3c98a\"/><path d=\"M-5.4 -30.2Q-5.4 -37.8 0.4 -41.6Q6.2 -37.8 6.2 -30.2Z\" fill=\"#8e979f\"/><path d=\"M-5.4 -30.2Q-5.4 -37.8 0.4 -41.6Q-1.6 -36.6 -2.2 -30.2Z\" fill=\"#c3cad0\"/><path d=\"M0.4 -41.4L0.4 -44.4\" fill=\"none\" stroke=\"#8e979f\" stroke-width=\"1\" stroke-linecap=\"round\"/><path d=\"M-5.8 -31.2L6.6 -31.2L6.4 -29.6L-5.6 -29.6Z\" fill=\"#6f777e\"/><path d=\"M0.6 -30.4L0.6 -26.4\" fill=\"none\" stroke=\"#8e979f\" stroke-width=\"1.1\" stroke-linecap=\"round\"/><path d=\"M-13.8 -15.4A7.6 8.2 0 1 0 1.4 -15.4A7.6 8.2 0 1 0 -13.8 -15.4Z\" fill=\"#55606a\"/><path d=\"M-13 -15.4A6.8 7.4 0 1 0 0.6 -15.4A6.8 7.4 0 1 0 -13 -15.4Z\" fill=\"#4a3a2c\"/><path d=\"M-6.2 -15.4L-6.2 -22.6Q-1.4 -21.2 -0.4 -15.4Z\" fill=\"#7c2b27\"/><path d=\"M-6.2 -15.4L-6.2 -8.2Q-11 -9.6 -12 -15.4Z\" fill=\"#7c2b27\"/><path d=\"M-12.6 -15.4L0.2 -15.4\" fill=\"none\" stroke=\"#3a2e24\" stroke-width=\"0.5\" stroke-linecap=\"round\"/><path d=\"M-6.2 -22.6L-6.2 -8.2\" fill=\"none\" stroke=\"#3a2e24\" stroke-width=\"0.5\" stroke-linecap=\"round\"/><path d=\"M-8.1 -15.4A1.9 2 0 1 0 -4.3 -15.4A1.9 2 0 1 0 -8.1 -15.4Z\" fill=\"#8e979f\"/><path d=\"M-7.4 -16A0.7 0.7 0 1 0 -6 -16A0.7 0.7 0 1 0 -7.4 -16Z\" fill=\"#c3cad0\"/></svg>","trader":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-18 -50 36 54\" class=\"bc-art\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M-8 0.6A9 2.6 0 1 0 10 0.6A9 2.6 0 1 0 -8 0.6Z\" fill=\"#41623530\"/><path d=\"M-8.6 -33L3.4 -33L3.4 -12L-8.6 -12Z\" fill=\"#b48f66\"/><path d=\"M-8.6 -33L3.4 -33L3.4 -30.6L-8.6 -30.6Z\" fill=\"#9c7a54\"/><path d=\"M-8.6 -22L3.4 -22\" fill=\"none\" stroke=\"#8a6c4c\" stroke-width=\"0.8\" stroke-linecap=\"round\"/><path d=\"M-8 -35A5.4 2.6 0 1 0 2.8 -35A5.4 2.6 0 1 0 -8 -35Z\" fill=\"#8fae86\"/><path d=\"M-6 -35.6A1.4 1.4 0 1 0 -3.2 -35.6A1.4 1.4 0 1 0 -6 -35.6Z\" fill=\"#c9747c\"/><path d=\"M-2.6 -7L-2.6 -1.5\" fill=\"none\" stroke=\"#5a4a3c\" stroke-width=\"2.4\" stroke-linecap=\"round\"/><path d=\"M2.7 -7L2.7 -1.5\" fill=\"none\" stroke=\"#5a4a3c\" stroke-width=\"2.4\" stroke-linecap=\"round\"/><path d=\"M-5.1 -1A2.7 1.2 0 1 0 0.3 -1A2.7 1.2 0 1 0 -5.1 -1Z\" fill=\"#3f3328\"/><path d=\"M0.3 -1A2.7 1.2 0 1 0 5.7 -1A2.7 1.2 0 1 0 0.3 -1Z\" fill=\"#3f3328\"/><path d=\"M-4.8 -19.4L5 -19.4L6.6 -5.4L-6.4 -5.4Z\" fill=\"#7d5a3c\"/><path d=\"M-0.2 -19L0.4 -5.6\" fill=\"none\" stroke=\"#6a4a30\" stroke-width=\"0.7\" stroke-linecap=\"round\"/><path d=\"M-5.2 -12.6L5.8 -12.6L6 -11L-5.4 -11Z\" fill=\"#c9a85a\"/><path d=\"M-4 -18.6L-4.6 -12.4\" fill=\"none\" stroke=\"#6f5640\" stroke-width=\"1.2\" stroke-linecap=\"round\"/><path d=\"M8.4 -21L8.6 -0.6\" fill=\"none\" stroke=\"#8a6c4c\" stroke-width=\"1.2\" stroke-linecap=\"round\"/><path d=\"M4.6 -18.4L8 -13.6\" fill=\"none\" stroke=\"#7d5a3c\" stroke-width=\"3\" stroke-linecap=\"round\"/><path d=\"M6.6 -13A1.6 1.7 0 1 0 9.8 -13A1.6 1.7 0 1 0 6.6 -13Z\" fill=\"#f1cfae\"/><path d=\"M-5.2 -25.6A6 6.4 0 1 0 6.8 -25.6A6 6.4 0 1 0 -5.2 -25.6Z\" fill=\"#f1cfae\"/><path d=\"M-4.6 -24.6Q-4 -18.4 0.8 -18.6Q5.8 -18.4 6.2 -24.6Q0.8 -22.6 -4.6 -24.6Z\" fill=\"#9b7a55\"/><path d=\"M-2.35 -26.6A0.75 0.85 0 1 0 -0.85 -26.6A0.75 0.85 0 1 0 -2.35 -26.6Z\" fill=\"#3b3a36\"/><path d=\"M2.45 -26.6A0.75 0.85 0 1 0 3.95 -26.6A0.75 0.85 0 1 0 2.45 -26.6Z\" fill=\"#3b3a36\"/><path d=\"M-0.3 -24.6A1.1 0.8 0 1 0 1.9 -24.6A1.1 0.8 0 1 0 -0.3 -24.6Z\" fill=\"#e8b496\"/><path d=\"M-5.4 -29Q-5 -34.6 1 -34.4Q6.8 -34.2 6.4 -29Z\" fill=\"#3f4a5a\"/><path d=\"M1.6 -29.6L9.4 -28.8L8.6 -27.8L1.4 -28.4Z\" fill=\"#2f3846\"/></svg>","fisher":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-18 -50 36 54\" class=\"bc-art\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M-8 0.6A9 2.6 0 1 0 10 0.6A9 2.6 0 1 0 -8 0.6Z\" fill=\"#41623530\"/><path d=\"M-3 -15L13.6 -44\" fill=\"none\" stroke=\"#8a6c4c\" stroke-width=\"1\" stroke-linecap=\"round\"/><path d=\"M13.6 -44L14.4 -33\" fill=\"none\" stroke=\"#9aa3a8\" stroke-width=\"0.4\" stroke-linecap=\"round\"/><path d=\"M14.4 -33Q16 -31 14.6 -27.4Q13.2 -31 14.4 -33Z\" fill=\"#7fa6c9\"/><path d=\"M14.6 -27.6L13.4 -25.6L15.8 -25.6Z\" fill=\"#6f93b4\"/><path d=\"M-2.6 -9L-2.6 -1.5\" fill=\"none\" stroke=\"#55705a\" stroke-width=\"3\" stroke-linecap=\"round\"/><path d=\"M2.7 -9L2.7 -1.5\" fill=\"none\" stroke=\"#55705a\" stroke-width=\"3\" stroke-linecap=\"round\"/><path d=\"M-5.2 -1A2.8 1.2 0 1 0 0.4 -1A2.8 1.2 0 1 0 -5.2 -1Z\" fill=\"#44594a\"/><path d=\"M0.2 -1A2.8 1.2 0 1 0 5.8 -1A2.8 1.2 0 1 0 0.2 -1Z\" fill=\"#44594a\"/><path d=\"M-5 -19.6L5.2 -19.6L6.6 -6.4L-6.4 -6.4Z\" fill=\"#d4b257\"/><path d=\"M0.2 -19.2L0.4 -6.6\" fill=\"none\" stroke=\"#b8973f\" stroke-width=\"0.7\" stroke-linecap=\"round\"/><path d=\"M0.75 -16A0.45 0.45 0 1 0 1.65 -16A0.45 0.45 0 1 0 0.75 -16Z\" fill=\"#8a6c4c\"/><path d=\"M0.75 -12.4A0.45 0.45 0 1 0 1.65 -12.4A0.45 0.45 0 1 0 0.75 -12.4Z\" fill=\"#8a6c4c\"/><path d=\"M0.75 -8.8A0.45 0.45 0 1 0 1.65 -8.8A0.45 0.45 0 1 0 0.75 -8.8Z\" fill=\"#8a6c4c\"/><path d=\"M-4.6 -18.6L-2.6 -14.6\" fill=\"none\" stroke=\"#d4b257\" stroke-width=\"3\" stroke-linecap=\"round\"/><path d=\"M-4 -14A1.6 1.7 0 1 0 -0.8 -14A1.6 1.7 0 1 0 -4 -14Z\" fill=\"#f1cfae\"/><path d=\"M4.8 -18.4L6.6 -12.6\" fill=\"none\" stroke=\"#d4b257\" stroke-width=\"3\" stroke-linecap=\"round\"/><path d=\"M5 -12A1.6 1.7 0 1 0 8.2 -12A1.6 1.7 0 1 0 5 -12Z\" fill=\"#f1cfae\"/><path d=\"M-5.2 -25.6A6 6.4 0 1 0 6.8 -25.6A6 6.4 0 1 0 -5.2 -25.6Z\" fill=\"#f1cfae\"/><path d=\"M-2.35 -26.8A0.75 0.85 0 1 0 -0.85 -26.8A0.75 0.85 0 1 0 -2.35 -26.8Z\" fill=\"#3b3a36\"/><path d=\"M2.45 -26.8A0.75 0.85 0 1 0 3.95 -26.8A0.75 0.85 0 1 0 2.45 -26.8Z\" fill=\"#3b3a36\"/><path d=\"M-0.3 -24.8A1.1 0.8 0 1 0 1.9 -24.8A1.1 0.8 0 1 0 -0.3 -24.8Z\" fill=\"#e8b496\"/><path d=\"M0.8 -23.6Q-3.6 -24.2 -5.6 -19.2Q-2.6 -22.4 0.8 -22.6Q4.2 -22.4 7.2 -19.2Q5.2 -24.2 0.8 -23.6Z\" fill=\"#8a7a66\"/><path d=\"M-6.8 -28.2Q-6.4 -35.6 0.8 -35.4Q8 -35.6 8.4 -28.2Z\" fill=\"#c29b3d\"/><path d=\"M-8 -28.6L9.6 -28.6L8 -26.8L-6.4 -26.8Z\" fill=\"#b18c33\"/></svg>","forester":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-18 -50 36 54\" class=\"bc-art\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M-8 0.6A9 2.6 0 1 0 10 0.6A9 2.6 0 1 0 -8 0.6Z\" fill=\"#41623530\"/><path d=\"M-2.6 -7L-2.6 -1.5\" fill=\"none\" stroke=\"#4b5a3e\" stroke-width=\"2.4\" stroke-linecap=\"round\"/><path d=\"M2.7 -7L2.7 -1.5\" fill=\"none\" stroke=\"#4b5a3e\" stroke-width=\"2.4\" stroke-linecap=\"round\"/><path d=\"M-5.1 -1A2.7 1.2 0 1 0 0.3 -1A2.7 1.2 0 1 0 -5.1 -1Z\" fill=\"#3a3228\"/><path d=\"M0.3 -1A2.7 1.2 0 1 0 5.7 -1A2.7 1.2 0 1 0 0.3 -1Z\" fill=\"#3a3228\"/><path d=\"M-5 -19.6L5.2 -19.6L6.4 -6L-6.2 -6Z\" fill=\"#5f7d55\"/><path d=\"M-5.4 -12.4L5.8 -12.4L6 -10.8L-5.6 -10.8Z\" fill=\"#6f5640\"/><path d=\"M-5 -17.4L-1.8 -17.4L-1.8 -14.8L-5 -14.8Z\" fill=\"#55704b\"/><path d=\"M1.6 -17.4L4.8 -17.4L4.8 -14.8L1.6 -14.8Z\" fill=\"#55704b\"/><path d=\"M-4.8 -18.6L-6.6 -12.4\" fill=\"none\" stroke=\"#5f7d55\" stroke-width=\"3\" stroke-linecap=\"round\"/><path d=\"M-12 -12.6Q-8.4 -18.6 -4.6 -12.6Z\" fill=\"#8a6c4c\"/><path d=\"M-12.4 -12.6L-4.2 -12.6L-5.2 -7.4L-11.4 -7.4Z\" fill=\"#b48f66\"/><path d=\"M-12 -10.4L-4.6 -10.4\" fill=\"none\" stroke=\"#9c7a54\" stroke-width=\"0.6\" stroke-linecap=\"round\"/><path d=\"M-12.2 -13.4A1.8 1.2 0 1 0 -8.6 -13.4A1.8 1.2 0 1 0 -12.2 -13.4Z\" fill=\"#c9553f\"/><path d=\"M-11.2 -13.7A0.4 0.3 0 1 0 -10.4 -13.7A0.4 0.3 0 1 0 -11.2 -13.7Z\" fill=\"#fff\"/><path d=\"M-10.25 -13.2A0.35 0.3 0 1 0 -9.55 -13.2A0.35 0.3 0 1 0 -10.25 -13.2Z\" fill=\"#fff\"/><path d=\"M-8.5 -13.4A0.9 0.9 0 1 0 -6.7 -13.4A0.9 0.9 0 1 0 -8.5 -13.4Z\" fill=\"#6a4f86\"/><path d=\"M-7.3 -13.8A0.9 0.9 0 1 0 -5.5 -13.8A0.9 0.9 0 1 0 -7.3 -13.8Z\" fill=\"#6a4f86\"/><path d=\"M-7.9 -14.4A0.9 0.9 0 1 0 -6.1 -14.4A0.9 0.9 0 1 0 -7.9 -14.4Z\" fill=\"#6a4f86\"/><path d=\"M-8.2 -12.2A1.6 1.7 0 1 0 -5 -12.2A1.6 1.7 0 1 0 -8.2 -12.2Z\" fill=\"#e8c4a2\"/><path d=\"M4.8 -18.4L6.8 -12.4\" fill=\"none\" stroke=\"#5f7d55\" stroke-width=\"3\" stroke-linecap=\"round\"/><path d=\"M5.2 -11.8A1.6 1.7 0 1 0 8.4 -11.8A1.6 1.7 0 1 0 5.2 -11.8Z\" fill=\"#e8c4a2\"/><path d=\"M-5.2 -25.6A6 6.4 0 1 0 6.8 -25.6A6 6.4 0 1 0 -5.2 -25.6Z\" fill=\"#e8c4a2\"/><path d=\"M-4.8 -24.4Q-3.6 -19.4 0.8 -19.6Q5.2 -19.4 6.4 -24.4Q0.8 -22.4 -4.8 -24.4Z\" fill=\"#7a5a3e\"/><path d=\"M-2.35 -26.6A0.75 0.85 0 1 0 -0.85 -26.6A0.75 0.85 0 1 0 -2.35 -26.6Z\" fill=\"#3b3a36\"/><path d=\"M2.45 -26.6A0.75 0.85 0 1 0 3.95 -26.6A0.75 0.85 0 1 0 2.45 -26.6Z\" fill=\"#3b3a36\"/><path d=\"M-0.3 -24.6A1.1 0.8 0 1 0 1.9 -24.6A1.1 0.8 0 1 0 -0.3 -24.6Z\" fill=\"#d99e7e\"/><path d=\"M-8 -28.6L9.6 -28.6L8.4 -27.2L-6.8 -27.2Z\" fill=\"#4b5e3e\"/><path d=\"M-5 -28.6Q-4.6 -35.4 1 -35Q6.6 -35.4 6.8 -28.6Z\" fill=\"#55704b\"/><path d=\"M-5 -30.4L6.8 -30.4L6.8 -28.8L-5 -28.8Z\" fill=\"#6f5640\"/><path d=\"M5.6 -30.6L10.4 -37.4L7 -30.2Z\" fill=\"#5f7fa6\"/><path d=\"M6.2 -30.6L9.6 -36.2\" fill=\"none\" stroke=\"#2f3846\" stroke-width=\"0.4\" stroke-linecap=\"round\"/></svg>","teller":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-18 -50 36 54\" class=\"bc-art\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M-8 0.6A9 2.6 0 1 0 10 0.6A9 2.6 0 1 0 -8 0.6Z\" fill=\"#41623530\"/><path d=\"M-5.1 -1A2.7 1.2 0 1 0 0.3 -1A2.7 1.2 0 1 0 -5.1 -1Z\" fill=\"#7a3f34\"/><path d=\"M0.3 -1A2.7 1.2 0 1 0 5.7 -1A2.7 1.2 0 1 0 0.3 -1Z\" fill=\"#7a3f34\"/><path d=\"M-5.2 -20L5.4 -20L7.4 -1.8L-7.2 -1.8Z\" fill=\"#5f7fa6\"/><path d=\"M0.4 -19.6L0.8 -2.2\" fill=\"none\" stroke=\"#e0c070\" stroke-width=\"0.9\" stroke-linecap=\"round\"/><path d=\"M-7.1 -2.4L7.3 -2.4\" fill=\"none\" stroke=\"#e0c070\" stroke-width=\"0.9\" stroke-linecap=\"round\"/><path d=\"M-5.8 -12.4L6 -12.4L6.2 -10.6L-6 -10.6Z\" fill=\"#c0504a\"/><path d=\"M4.6 -11L6 -11L6.8 -6.6L5.4 -6.8Z\" fill=\"#c0504a\"/><path d=\"M-4.8 -18.6L-3.6 -13.8\" fill=\"none\" stroke=\"#5f7fa6\" stroke-width=\"3\" stroke-linecap=\"round\"/><path d=\"M5 -18.6L4.4 -13.8\" fill=\"none\" stroke=\"#5f7fa6\" stroke-width=\"3\" stroke-linecap=\"round\"/><path d=\"M-4.4 -16.4L5.4 -16.4L5.4 -12.6L-4.4 -12.6Z\" fill=\"#efe3c4\"/><path d=\"M-5.5 -14.5A0.9 2.2 0 1 0 -3.7 -14.5A0.9 2.2 0 1 0 -5.5 -14.5Z\" fill=\"#d9c69a\"/><path d=\"M4.7 -14.5A0.9 2.2 0 1 0 6.5 -14.5A0.9 2.2 0 1 0 4.7 -14.5Z\" fill=\"#d9c69a\"/><path d=\"M-3 -15.4L4 -15.4\" fill=\"none\" stroke=\"#b8a27a\" stroke-width=\"0.35\" stroke-linecap=\"round\"/><path d=\"M-3 -14.4L4 -14.4\" fill=\"none\" stroke=\"#b8a27a\" stroke-width=\"0.35\" stroke-linecap=\"round\"/><path d=\"M-3 -13.4L4 -13.4\" fill=\"none\" stroke=\"#b8a27a\" stroke-width=\"0.35\" stroke-linecap=\"round\"/><path d=\"M-5.1 -13.2A1.5 1.6 0 1 0 -2.1 -13.2A1.5 1.6 0 1 0 -5.1 -13.2Z\" fill=\"#f1cfae\"/><path d=\"M2.9 -13.2A1.5 1.6 0 1 0 5.9 -13.2A1.5 1.6 0 1 0 2.9 -13.2Z\" fill=\"#f1cfae\"/><path d=\"M-5.2 -25.6A6 6.4 0 1 0 6.8 -25.6A6 6.4 0 1 0 -5.2 -25.6Z\" fill=\"#f1cfae\"/><path d=\"M-5.2 -25.4Q-5 -16.6 0.8 -15.4Q6.6 -16.6 6.8 -25.4Q0.8 -22.2 -5.2 -25.4Z\" fill=\"#eee8dc\"/><path d=\"M-2.8 -28.2L-0.4 -28\" fill=\"none\" stroke=\"#eee8dc\" stroke-width=\"1.1\" stroke-linecap=\"round\"/><path d=\"M2 -28L4.4 -28.2\" fill=\"none\" stroke=\"#eee8dc\" stroke-width=\"1.1\" stroke-linecap=\"round\"/><path d=\"M-2.35 -26.8A0.75 0.85 0 1 0 -0.85 -26.8A0.75 0.85 0 1 0 -2.35 -26.8Z\" fill=\"#3b3a36\"/><path d=\"M2.45 -26.8A0.75 0.85 0 1 0 3.95 -26.8A0.75 0.85 0 1 0 2.45 -26.8Z\" fill=\"#3b3a36\"/><path d=\"M-0.3 -24.6A1.1 0.8 0 1 0 1.9 -24.6A1.1 0.8 0 1 0 -0.3 -24.6Z\" fill=\"#e8b496\"/><path d=\"M-4.6 -30Q-4.4 -38.6 1 -38.4Q6.4 -38.6 6.4 -30Z\" fill=\"#7a3f34\"/><path d=\"M-5.8 -29.8A6.6 2 0 1 0 7.4 -29.8A6.6 2 0 1 0 -5.8 -29.8Z\" fill=\"#d9c8a8\"/></svg>","crafter":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-18 -50 36 54\" class=\"bc-art\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M-8 0.6A9 2.6 0 1 0 10 0.6A9 2.6 0 1 0 -8 0.6Z\" fill=\"#41623530\"/><path d=\"M-9 -27.4L14.6 -22L14.2 -20.2L-9.4 -25.6Z\" fill=\"#d9b98a\"/><path d=\"M-9.2 -26.4L14.4 -21\" fill=\"none\" stroke=\"#c4a070\" stroke-width=\"0.4\" stroke-linecap=\"round\"/><path d=\"M-2.6 -7L-2.6 -1.5\" fill=\"none\" stroke=\"#5a6a7a\" stroke-width=\"2.4\" stroke-linecap=\"round\"/><path d=\"M2.7 -7L2.7 -1.5\" fill=\"none\" stroke=\"#5a6a7a\" stroke-width=\"2.4\" stroke-linecap=\"round\"/><path d=\"M-5.1 -1A2.7 1.2 0 1 0 0.3 -1A2.7 1.2 0 1 0 -5.1 -1Z\" fill=\"#4a3a2c\"/><path d=\"M0.3 -1A2.7 1.2 0 1 0 5.7 -1A2.7 1.2 0 1 0 0.3 -1Z\" fill=\"#4a3a2c\"/><path d=\"M-5 -19.6L5.2 -19.6L6 -7.4L-5.8 -7.4Z\" fill=\"#ece2c8\"/><path d=\"M-5.8 -7.8L6 -7.8\" fill=\"none\" stroke=\"#c0504a\" stroke-width=\"0.9\" stroke-linecap=\"round\"/><path d=\"M-3.6 -17L4 -17L4.8 -5.2L-4.4 -5.2Z\" fill=\"#9d7753\"/><path d=\"M-3.6 -17L-4.6 -19.4\" fill=\"none\" stroke=\"#7a5a3e\" stroke-width=\"0.7\" stroke-linecap=\"round\"/><path d=\"M4 -17L4.8 -19.4\" fill=\"none\" stroke=\"#7a5a3e\" stroke-width=\"0.7\" stroke-linecap=\"round\"/><path d=\"M-1.2 -12.8L2 -12.8L2 -10.6L-1.2 -10.6Z\" fill=\"#7a5a3e\"/><path d=\"M-5.6 -12.6L-8.4 -4.6\" fill=\"none\" stroke=\"#8a6c4c\" stroke-width=\"1.1\" stroke-linecap=\"round\"/><path d=\"M-9.8 -6.4L-7.2 -5.2L-7.6 -3.2L-10.4 -4Z\" fill=\"#9aa3ab\"/><path d=\"M-4.6 -18.6L-6 -12.6\" fill=\"none\" stroke=\"#ece2c8\" stroke-width=\"3\" stroke-linecap=\"round\"/><path d=\"M-7.6 -12A1.6 1.7 0 1 0 -4.4 -12A1.6 1.7 0 1 0 -7.6 -12Z\" fill=\"#f1cfae\"/><path d=\"M4.8 -18.8L6.6 -23\" fill=\"none\" stroke=\"#ece2c8\" stroke-width=\"3\" stroke-linecap=\"round\"/><path d=\"M5.2 -23.6A1.6 1.7 0 1 0 8.4 -23.6A1.6 1.7 0 1 0 5.2 -23.6Z\" fill=\"#f1cfae\"/><path d=\"M-5.2 -25.6A6 6.4 0 1 0 6.8 -25.6A6 6.4 0 1 0 -5.2 -25.6Z\" fill=\"#f1cfae\"/><path d=\"M-5 -30Q-4.6 -34.6 1 -34.2Q6.6 -34.6 6.8 -30Q1 -31.6 -5 -30Z\" fill=\"#b7834e\"/><path d=\"M-5.6 -30.6L7.2 -30.6L7.2 -29L-5.6 -29Z\" fill=\"#c9747c\"/><path d=\"M-4.6 -24.2Q-3.4 -20.4 0.8 -20.6Q5 -20.4 6.2 -24.2Q0.8 -22.6 -4.6 -24.2Z\" fill=\"#b7834e\"/><path d=\"M-2.35 -26.8A0.75 0.85 0 1 0 -0.85 -26.8A0.75 0.85 0 1 0 -2.35 -26.8Z\" fill=\"#3b3a36\"/><path d=\"M2.45 -26.8A0.75 0.85 0 1 0 3.95 -26.8A0.75 0.85 0 1 0 2.45 -26.8Z\" fill=\"#3b3a36\"/><path d=\"M-4.3 -24.8A1.3 0.8 0 1 0 -1.7 -24.8A1.3 0.8 0 1 0 -4.3 -24.8Z\" fill=\"#f0a9a0\"/><path d=\"M3.3 -24.8A1.3 0.8 0 1 0 5.9 -24.8A1.3 0.8 0 1 0 3.3 -24.8Z\" fill=\"#f0a9a0\"/></svg>","traveler":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-18 -50 36 54\" class=\"bc-art\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M-8 0.6A9 2.6 0 1 0 10 0.6A9 2.6 0 1 0 -8 0.6Z\" fill=\"#41623530\"/><path d=\"M-8.8 -22.4L-1.6 -22.4L-1.6 -11L-8.8 -11Z\" fill=\"#a7814f\"/><path d=\"M-9.6 -23.4A4.4 1.9 0 1 0 -0.8 -23.4A4.4 1.9 0 1 0 -9.6 -23.4Z\" fill=\"#c9747c\"/><path d=\"M-5.2 -25.2L-5.2 -21.6\" fill=\"none\" stroke=\"#a5605a\" stroke-width=\"0.5\" stroke-linecap=\"round\"/><path d=\"M-2.6 -6L-2.6 -1.5\" fill=\"none\" stroke=\"#f1cfae\" stroke-width=\"2.2\" stroke-linecap=\"round\"/><path d=\"M2.7 -6L2.7 -1.5\" fill=\"none\" stroke=\"#f1cfae\" stroke-width=\"2.2\" stroke-linecap=\"round\"/><path d=\"M-5 -1A2.6 1.1 0 1 0 0.2 -1A2.6 1.1 0 1 0 -5 -1Z\" fill=\"#876750\"/><path d=\"M0.4 -1A2.6 1.1 0 1 0 5.6 -1A2.6 1.1 0 1 0 0.4 -1Z\" fill=\"#876750\"/><path d=\"M-4.8 -18.6A5 3.6 0 1 0 5.2 -18.6A5 3.6 0 1 0 -4.8 -18.6Z\" fill=\"#f3ece0\"/><path d=\"M-4 -18.6L4.4 -18.6L7.2 -4.2L-6.8 -4.2Z\" fill=\"#6f9e8e\"/><path d=\"M-6.6 -5L7 -5\" fill=\"none\" stroke=\"#e0c070\" stroke-width=\"0.8\" stroke-linecap=\"round\"/><path d=\"M-3.6 -18.4L-1.6 -12\" fill=\"none\" stroke=\"#6f9e8e\" stroke-width=\"1\" stroke-linecap=\"round\"/><path d=\"M4 -18.4L2 -12\" fill=\"none\" stroke=\"#6f9e8e\" stroke-width=\"1\" stroke-linecap=\"round\"/><path d=\"M-4.4 -18.2L-3.2 -13.6\" fill=\"none\" stroke=\"#f3ece0\" stroke-width=\"2.6\" stroke-linecap=\"round\"/><path d=\"M-4.5 -13A1.5 1.6 0 1 0 -1.5 -13A1.5 1.6 0 1 0 -4.5 -13Z\" fill=\"#f1cfae\"/><path d=\"M8.6 -27L8 -0.6\" fill=\"none\" stroke=\"#8a6c4c\" stroke-width=\"1.2\" stroke-linecap=\"round\"/><path d=\"M4.6 -18.2L7.8 -15\" fill=\"none\" stroke=\"#f3ece0\" stroke-width=\"2.6\" stroke-linecap=\"round\"/><path d=\"M6.7 -14.6A1.5 1.6 0 1 0 9.7 -14.6A1.5 1.6 0 1 0 6.7 -14.6Z\" fill=\"#f1cfae\"/><path d=\"M-4.6 -24L-6.8 -12.6\" fill=\"none\" stroke=\"#9b6a3c\" stroke-width=\"2.2\" stroke-linecap=\"round\"/><path d=\"M-8 -11.8A1.1 1.4 0 1 0 -5.8 -11.8A1.1 1.4 0 1 0 -8 -11.8Z\" fill=\"#c9747c\"/><path d=\"M-5.3 -26A6 6.6 0 1 0 6.7 -26A6 6.6 0 1 0 -5.3 -26Z\" fill=\"#f1cfae\"/><path d=\"M-5.6 -26.4Q-6 -35.6 0.8 -35.6Q7.6 -35.6 7 -26.4Q4 -31.6 0.8 -31.4Q-2.6 -31.6 -5.6 -26.4Z\" fill=\"#d58f5a\"/><path d=\"M5.6 -27.6L9 -23.4L6 -24.2Z\" fill=\"#d58f5a\"/><path d=\"M-2 -32.4A0.8 0.8 0 1 0 -0.4 -32.4A0.8 0.8 0 1 0 -2 -32.4Z\" fill=\"#f3d9a6\"/><path d=\"M1.6 -33A0.8 0.8 0 1 0 3.2 -33A0.8 0.8 0 1 0 1.6 -33Z\" fill=\"#f3d9a6\"/><path d=\"M-2.35 -26.2A0.75 0.85 0 1 0 -0.85 -26.2A0.75 0.85 0 1 0 -2.35 -26.2Z\" fill=\"#3b3a36\"/><path d=\"M2.45 -26.2A0.75 0.85 0 1 0 3.95 -26.2A0.75 0.85 0 1 0 2.45 -26.2Z\" fill=\"#3b3a36\"/><path d=\"M-4.3 -24A1.3 0.8 0 1 0 -1.7 -24A1.3 0.8 0 1 0 -4.3 -24Z\" fill=\"#f0a9a0\"/><path d=\"M3.3 -24A1.3 0.8 0 1 0 5.9 -24A1.3 0.8 0 1 0 3.3 -24Z\" fill=\"#f0a9a0\"/><path d=\"M-0.5 -22.8Q1 -21.4 2.5 -22.8\" fill=\"none\" stroke=\"#a5605a\" stroke-width=\"0.7\" stroke-linecap=\"round\"/></svg>","egg_dymok":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-18 -50 36 54\" class=\"bc-art\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M-7.5 0.6A8.5 2.6 0 1 0 9.5 0.6A8.5 2.6 0 1 0 -7.5 0.6Z\" fill=\"#41623530\"/><path d=\"M-6 -6L9.6 -36\" fill=\"none\" stroke=\"#6f5640\" stroke-width=\"1.1\" stroke-linecap=\"round\"/><path d=\"M9.8 -37L14 -37\" fill=\"none\" stroke=\"#2f2c2a\" stroke-width=\"0.9\" stroke-linecap=\"round\"/><path d=\"M9.8 -37L13.44 -34.9\" fill=\"none\" stroke=\"#2f2c2a\" stroke-width=\"0.9\" stroke-linecap=\"round\"/><path d=\"M9.8 -37L11.9 -33.36\" fill=\"none\" stroke=\"#2f2c2a\" stroke-width=\"0.9\" stroke-linecap=\"round\"/><path d=\"M9.8 -37L9.8 -32.8\" fill=\"none\" stroke=\"#2f2c2a\" stroke-width=\"0.9\" stroke-linecap=\"round\"/><path d=\"M9.8 -37L7.7 -33.36\" fill=\"none\" stroke=\"#2f2c2a\" stroke-width=\"0.9\" stroke-linecap=\"round\"/><path d=\"M9.8 -37L6.16 -34.9\" fill=\"none\" stroke=\"#2f2c2a\" stroke-width=\"0.9\" stroke-linecap=\"round\"/><path d=\"M9.8 -37L5.6 -37\" fill=\"none\" stroke=\"#2f2c2a\" stroke-width=\"0.9\" stroke-linecap=\"round\"/><path d=\"M9.8 -37L6.16 -39.1\" fill=\"none\" stroke=\"#2f2c2a\" stroke-width=\"0.9\" stroke-linecap=\"round\"/><path d=\"M9.8 -37L7.7 -40.64\" fill=\"none\" stroke=\"#2f2c2a\" stroke-width=\"0.9\" stroke-linecap=\"round\"/><path d=\"M9.8 -37L9.8 -41.2\" fill=\"none\" stroke=\"#2f2c2a\" stroke-width=\"0.9\" stroke-linecap=\"round\"/><path d=\"M9.8 -37L11.9 -40.64\" fill=\"none\" stroke=\"#2f2c2a\" stroke-width=\"0.9\" stroke-linecap=\"round\"/><path d=\"M9.8 -37L13.44 -39.1\" fill=\"none\" stroke=\"#2f2c2a\" stroke-width=\"0.9\" stroke-linecap=\"round\"/><path d=\"M8.2 -37A1.6 1.6 0 1 0 11.4 -37A1.6 1.6 0 1 0 8.2 -37Z\" fill=\"#3a3632\"/><path d=\"M-6.1 -1.3A2.7 1.3 0 1 0 -0.7 -1.3A2.7 1.3 0 1 0 -6.1 -1.3Z\" fill=\"#4a433c\"/><path d=\"M0.7 -1.3A2.7 1.3 0 1 0 6.1 -1.3A2.7 1.3 0 1 0 0.7 -1.3Z\" fill=\"#4a433c\"/><path d=\"M-7 -5L-10 -9L-8.5 -12L-11 -17L-8.7 -18L-10 -23L-6.5 -22L-7 -28L-3.6 -25L-2 -31L2 -26L5.7 -29L6.2 -22L8 -19L6 -7Z\" fill=\"#57504a\"/><path d=\"M-6.6 -12A6.6 8.2 0 1 0 6.6 -12A6.6 8.2 0 1 0 -6.6 -12Z\" fill=\"#3f3b38\"/><path d=\"M-2.5 -14A0.5 0.5 0 1 0 -1.5 -14A0.5 0.5 0 1 0 -2.5 -14Z\" fill=\"#c9b07a\"/><path d=\"M1.5 -10A0.5 0.5 0 1 0 2.5 -10A0.5 0.5 0 1 0 1.5 -10Z\" fill=\"#c9b07a\"/><path d=\"M-1.5 -7A0.5 0.5 0 1 0 -0.5 -7A0.5 0.5 0 1 0 -1.5 -7Z\" fill=\"#c9b07a\"/><path d=\"M-5.2 -24A6.3 6.5 0 1 0 7.4 -24A6.3 6.5 0 1 0 -5.2 -24Z\" fill=\"#d2bea0\"/><path d=\"M-3.8 -21.8A2.4 1.6 0 1 0 1 -21.8A2.4 1.6 0 1 0 -3.8 -21.8Z\" fill=\"#8f8476\"/><path d=\"M2.4 -26.4A1.8 1.2 0 1 0 6 -26.4A1.8 1.2 0 1 0 2.4 -26.4Z\" fill=\"#9d9284\"/><path d=\"M1.4 -22.8A4.3 2.7 0 1 0 10 -22.8A4.3 2.7 0 1 0 1.4 -22.8Z\" fill=\"#ddc9ab\"/><path d=\"M8.15 -23.1A1.25 1.25 0 1 0 10.65 -23.1A1.25 1.25 0 1 0 8.15 -23.1Z\" fill=\"#3b3a36\"/><path d=\"M2.3 -25.7A0.9 1.05 0 1 0 4.1 -25.7A0.9 1.05 0 1 0 2.3 -25.7Z\" fill=\"#3b3a36\"/><path d=\"M4.8 -18.6L6.8 -13.4\" fill=\"none\" stroke=\"#3f3b38\" stroke-width=\"2.8\" stroke-linecap=\"round\"/><path d=\"M5.4 -12.8A1.5 1.7 0 1 0 8.4 -12.8A1.5 1.7 0 1 0 5.4 -12.8Z\" fill=\"#d2bea0\"/><path d=\"M-5.6 -29.6A6.2 1.6 0 1 0 6.8 -29.6A6.2 1.6 0 1 0 -5.6 -29.6Z\" fill=\"#2a2725\"/><path d=\"M-3 -29.6L4.4 -29.6L4 -36.4L-2.6 -36.4Z\" fill=\"#2f2c2a\"/><path d=\"M-3 -31.2L4.3 -31.2L4.2 -30.2L-3 -30.2Z\" fill=\"#8f3f3a\"/></svg>","egg_shustrik":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-18 -50 36 54\" class=\"bc-art\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M-7 0.6A8 2.4 0 1 0 9 0.6A8 2.4 0 1 0 -7 0.6Z\" fill=\"#41623530\"/><path d=\"M5 -4C11 -2 13 -9 10 -12C8 -14 9.4 -17 11.6 -16.4\" fill=\"none\" stroke=\"#d89a9a\" stroke-width=\"1\" stroke-linecap=\"round\"/><path d=\"M-5 -1.1A2.4 1.1 0 1 0 -0.2 -1.1A2.4 1.1 0 1 0 -5 -1.1Z\" fill=\"#d89a9a\"/><path d=\"M0.4 -1.1A2.4 1.1 0 1 0 5.2 -1.1A2.4 1.1 0 1 0 0.4 -1.1Z\" fill=\"#d89a9a\"/><path d=\"M-5.6 -9.6A5.6 7.4 0 1 0 5.6 -9.6A5.6 7.4 0 1 0 -5.6 -9.6Z\" fill=\"#a9a3a1\"/><path d=\"M-3 -8.6A3.6 5 0 1 0 4.2 -8.6A3.6 5 0 1 0 -3 -8.6Z\" fill=\"#d8d2cc\"/><path d=\"M-9.4 -19L-2.4 -19L-2.4 -9.4L-9.4 -9.4Z\" fill=\"#c4a070\"/><path d=\"M-5.9 -19L-5.9 -9.4\" fill=\"none\" stroke=\"#8a6c4c\" stroke-width=\"0.6\" stroke-linecap=\"round\"/><path d=\"M-9.4 -14.2L-2.4 -14.2\" fill=\"none\" stroke=\"#8a6c4c\" stroke-width=\"0.6\" stroke-linecap=\"round\"/><path d=\"M4 -14L6.4 -9.6\" fill=\"none\" stroke=\"#a9a3a1\" stroke-width=\"2.4\" stroke-linecap=\"round\"/><path d=\"M5.4 -9.2A1.2 1.2 0 1 0 7.8 -9.2A1.2 1.2 0 1 0 5.4 -9.2Z\" fill=\"#e2b4b0\"/><path d=\"M-8.4 -27.4A4 4 0 1 0 -0.4 -27.4A4 4 0 1 0 -8.4 -27.4Z\" fill=\"#a9a3a1\"/><path d=\"M-7 -27.4A2.6 2.6 0 1 0 -1.8 -27.4A2.6 2.6 0 1 0 -7 -27.4Z\" fill=\"#e2b4b0\"/><path d=\"M2 -27.4A4 4 0 1 0 10 -27.4A4 4 0 1 0 2 -27.4Z\" fill=\"#a9a3a1\"/><path d=\"M3.4 -27.4A2.6 2.6 0 1 0 8.6 -27.4A2.6 2.6 0 1 0 3.4 -27.4Z\" fill=\"#e2b4b0\"/><path d=\"M-5.2 -21.6A6 5.6 0 1 0 6.8 -21.6A6 5.6 0 1 0 -5.2 -21.6Z\" fill=\"#a9a3a1\"/><path d=\"M3 -22.6Q8 -21.8 9.4 -19.6Q6 -18 2 -19.4Z\" fill=\"#b8b2ae\"/><path d=\"M8.4 -19.8A1 0.9 0 1 0 10.4 -19.8A1 0.9 0 1 0 8.4 -19.8Z\" fill=\"#d36f7a\"/><path d=\"M-1.95 -22.8A0.75 0.85 0 1 0 -0.45 -22.8A0.75 0.85 0 1 0 -1.95 -22.8Z\" fill=\"#3b3a36\"/><path d=\"M2.45 -22.8A0.75 0.85 0 1 0 3.95 -22.8A0.75 0.85 0 1 0 2.45 -22.8Z\" fill=\"#3b3a36\"/><path d=\"M7.8 -20.6L11.4 -21.2\" fill=\"none\" stroke=\"#6f6a66\" stroke-width=\"0.3\" stroke-linecap=\"round\"/><path d=\"M7.8 -19.6L11.4 -20.2\" fill=\"none\" stroke=\"#6f6a66\" stroke-width=\"0.3\" stroke-linecap=\"round\"/><path d=\"M-4.6 -17.4L6 -17.4L5.4 -15.4L-4 -15.4Z\" fill=\"#c0504a\"/><path d=\"M3.4 -16L5.4 -16L6.4 -12L4.8 -12.2Z\" fill=\"#c0504a\"/></svg>","egg_pushok":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-18 -50 36 54\" class=\"bc-art\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M-8 0.6A9 2.7 0 1 0 10 0.6A9 2.7 0 1 0 -8 0.6Z\" fill=\"#41623530\"/><path d=\"M-6 -1.2A2.8 1.3 0 1 0 -0.4 -1.2A2.8 1.3 0 1 0 -6 -1.2Z\" fill=\"#3f3d3b\"/><path d=\"M0.6 -1.2A2.8 1.3 0 1 0 6.2 -1.2A2.8 1.3 0 1 0 0.6 -1.2Z\" fill=\"#3f3d3b\"/><path d=\"M-7.6 -11A7.6 9.4 0 1 0 7.6 -11A7.6 9.4 0 1 0 -7.6 -11Z\" fill=\"#8d8a86\"/><path d=\"M-3.8 -10A4.6 6.6 0 1 0 5.4 -10A4.6 6.6 0 1 0 -3.8 -10Z\" fill=\"#c9c4bc\"/><path d=\"M-6.4 -17.6L-1.6 -17.6L-2.4 -3.4L-7 -4.6Z\" fill=\"#3f5372\"/><path d=\"M3.2 -17.6L7 -17.6L7.4 -4.6L3.8 -3.4Z\" fill=\"#3f5372\"/><path d=\"M4.3 -14.6A0.9 0.9 0 1 0 6.1 -14.6A0.9 0.9 0 1 0 4.3 -14.6Z\" fill=\"#d8b45c\"/><path d=\"M5.6 -16.6L9.2 -10.6\" fill=\"none\" stroke=\"#8d8a86\" stroke-width=\"2.8\" stroke-linecap=\"round\"/><path d=\"M9.6 -10.2L9.6 -8.4\" fill=\"none\" stroke=\"#3a3632\" stroke-width=\"0.6\" stroke-linecap=\"round\"/><path d=\"M8 -8.4L11.2 -8.4L11.6 -2.6L7.6 -2.6Z\" fill=\"#3a3632\"/><path d=\"M8.6 -7.6L10.6 -7.6L10.8 -3.4L8.4 -3.4Z\" fill=\"#f3d27a\"/><path d=\"M7.2 -1.6A2.4 0.7 0 1 0 12 -1.6A2.4 0.7 0 1 0 7.2 -1.6Z\" fill=\"#f3d27a55\"/><path d=\"M-6.8 -24A7.4 6.6 0 1 0 8 -24A7.4 6.6 0 1 0 -6.8 -24Z\" fill=\"#f1ede6\"/><path d=\"M-5.4 -27.6Q-4.4 -31.4 -2.2 -30.4Q-0.6 -25 -1.2 -20.8Q-4 -22.4 -5.4 -27.6Z\" fill=\"#2f2d2c\"/><path d=\"M6.6 -27.6Q5.6 -31.4 3.4 -30.4Q1.8 -25 2.4 -20.8Q5.2 -22.4 6.6 -27.6Z\" fill=\"#2f2d2c\"/><path d=\"M-3.2 -25.6A0.8 0.8 0 1 0 -1.6 -25.6A0.8 0.8 0 1 0 -3.2 -25.6Z\" fill=\"#f1ede6\"/><path d=\"M2.8 -25.6A0.8 0.8 0 1 0 4.4 -25.6A0.8 0.8 0 1 0 2.8 -25.6Z\" fill=\"#f1ede6\"/><path d=\"M-0.8 -20.4A1.4 1 0 1 0 2 -20.4A1.4 1 0 1 0 -0.8 -20.4Z\" fill=\"#2f2d2c\"/><path d=\"M-6.4 -30.2A1.6 1.4 0 1 0 -3.2 -30.2A1.6 1.4 0 1 0 -6.4 -30.2Z\" fill=\"#8d8a86\"/><path d=\"M4.4 -30.2A1.6 1.4 0 1 0 7.6 -30.2A1.6 1.4 0 1 0 4.4 -30.2Z\" fill=\"#8d8a86\"/></svg>","egg_boryan":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-18 -50 36 54\" class=\"bc-art\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M-8 0.6A9 2.6 0 1 0 10 0.6A9 2.6 0 1 0 -8 0.6Z\" fill=\"#41623530\"/><path d=\"M-3 -6C-12 -6 -14 -16 -10.6 -20C-9 -14 -6 -10 -2 -10Z\" fill=\"#d9773a\"/><path d=\"M-10.6 -20Q-13.4 -17.6 -12.8 -14.8Q-10.6 -16 -10.6 -20Z\" fill=\"#f4ede0\"/><path d=\"M-5 -1.1A2.4 1.2 0 1 0 -0.2 -1.1A2.4 1.2 0 1 0 -5 -1.1Z\" fill=\"#3a2e26\"/><path d=\"M0.6 -1.1A2.4 1.2 0 1 0 5.4 -1.1A2.4 1.2 0 1 0 0.6 -1.1Z\" fill=\"#3a2e26\"/><path d=\"M-2.4 -6L-2.4 -1.6\" fill=\"none\" stroke=\"#c4652e\" stroke-width=\"2.2\" stroke-linecap=\"round\"/><path d=\"M2.8 -6L2.8 -1.6\" fill=\"none\" stroke=\"#c4652e\" stroke-width=\"2.2\" stroke-linecap=\"round\"/><path d=\"M-5.4 -12A5.6 7.6 0 1 0 5.8 -12A5.6 7.6 0 1 0 -5.4 -12Z\" fill=\"#d9773a\"/><path d=\"M-2.6 -11A3.4 5.6 0 1 0 4.2 -11A3.4 5.6 0 1 0 -2.6 -11Z\" fill=\"#f4ede0\"/><path d=\"M4.6 -16.6L6 -20.4\" fill=\"none\" stroke=\"#d9773a\" stroke-width=\"2.6\" stroke-linecap=\"round\"/><path d=\"M5 -22.4Q13.6 -24.6 12.6 -14.6Q9.6 -11.4 6.6 -14.6Q4 -18 5 -22.4Z\" fill=\"#b8a07a\"/><path d=\"M5.4 -21.2L7.4 -19\" fill=\"none\" stroke=\"#8a7656\" stroke-width=\"0.7\" stroke-linecap=\"round\"/><path d=\"M8.5 -18A0.9 0.6 0 1 0 10.3 -18A0.9 0.6 0 1 0 8.5 -18Z\" fill=\"#9b875f\"/><path d=\"M-4.6 -17.6L5.4 -17.6L3.6 -15.2L-3.2 -15.2Z\" fill=\"#3f4a5a\"/><path d=\"M-1 -15.6L1.6 -15.6L0.4 -12.8Z\" fill=\"#3f4a5a\"/><path d=\"M-5.6 -27.4L-5.4 -35L-1.6 -29.6Z\" fill=\"#d9773a\"/><path d=\"M-4.8 -28.4L-4.7 -33L-2.6 -29.6Z\" fill=\"#5a3a2a\"/><path d=\"M3.4 -29.6L7 -35L7.4 -27.4Z\" fill=\"#d9773a\"/><path d=\"M4.4 -29.6L6.6 -33L6.8 -28.4Z\" fill=\"#5a3a2a\"/><path d=\"M-5.6 -24.4A6.4 5.8 0 1 0 7.2 -24.4A6.4 5.8 0 1 0 -5.6 -24.4Z\" fill=\"#d9773a\"/><path d=\"M-3 -22.6Q0.8 -18.4 4.6 -22.6Q1 -20.6 -3 -22.6Z\" fill=\"#f4ede0\"/><path d=\"M2.6 -23.4Q8.4 -22.6 10.4 -20.8Q6.6 -19.2 2.6 -21Z\" fill=\"#e08a4e\"/><path d=\"M9.2 -21A1 0.9 0 1 0 11.2 -21A1 0.9 0 1 0 9.2 -21Z\" fill=\"#2f2a26\"/><path d=\"M-2.4 -25.4A0.8 0.9 0 1 0 -0.8 -25.4A0.8 0.9 0 1 0 -2.4 -25.4Z\" fill=\"#2f2a26\"/><path d=\"M2.6 -25.4L4.6 -25.6\" fill=\"none\" stroke=\"#2f2a26\" stroke-width=\"0.7\" stroke-linecap=\"round\"/></svg>","egg_belyana":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-18 -50 36 54\" class=\"bc-art\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M-7.6 0.6A8.6 2.6 0 1 0 9.6 0.6A8.6 2.6 0 1 0 -7.6 0.6Z\" fill=\"#41623530\"/><path d=\"M-3 -4L-3 -1.1\" fill=\"none\" stroke=\"#9a9a90\" stroke-width=\"1.9\" stroke-linecap=\"round\"/><path d=\"M3 -4L3 -1.1\" fill=\"none\" stroke=\"#9a9a90\" stroke-width=\"1.9\" stroke-linecap=\"round\"/><path d=\"M-5 -0.8L-1 -0.8\" fill=\"none\" stroke=\"#8a8a80\" stroke-width=\"1.3\" stroke-linecap=\"round\"/><path d=\"M1 -0.8L5 -0.8\" fill=\"none\" stroke=\"#8a8a80\" stroke-width=\"1.3\" stroke-linecap=\"round\"/><path d=\"M-8.4 -12A8.4 10.7 0 1 0 8.4 -12A8.4 10.7 0 1 0 -8.4 -12Z\" fill=\"#ecebe4\"/><path d=\"M-4.7 -11.4A5.7 8.5 0 1 0 6.7 -11.4A5.7 8.5 0 1 0 -4.7 -11.4Z\" fill=\"#f8f7f2\"/><path d=\"M-9.2 -13.7A2.7 7 0 1 0 -3.8 -13.7A2.7 7 0 1 0 -9.2 -13.7Z\" fill=\"#dcdbd2\"/><path d=\"M-3.7 -16A0.7 0.45 0 1 0 -2.3 -16A0.7 0.45 0 1 0 -3.7 -16Z\" fill=\"#a9aab0\"/><path d=\"M1.7 -14.6A0.7 0.45 0 1 0 3.1 -14.6A0.7 0.45 0 1 0 1.7 -14.6Z\" fill=\"#a9aab0\"/><path d=\"M-1.7 -9.6A0.7 0.45 0 1 0 -0.3 -9.6A0.7 0.45 0 1 0 -1.7 -9.6Z\" fill=\"#a9aab0\"/><path d=\"M2.3 -8A0.7 0.45 0 1 0 3.7 -8A0.7 0.45 0 1 0 2.3 -8Z\" fill=\"#a9aab0\"/><path d=\"M-4.7 -6A0.7 0.45 0 1 0 -3.3 -6A0.7 0.45 0 1 0 -4.7 -6Z\" fill=\"#a9aab0\"/><path d=\"M1.4 -18L8.8 -17L8 -6.4L0.6 -7.4Z\" fill=\"#b48f66\"/><path d=\"M2.4 -16.6L7.8 -15.8L7.2 -7.8L1.8 -8.6Z\" fill=\"#f8f2e0\"/><path d=\"M3 -14.6L6.8 -14\" fill=\"none\" stroke=\"#9fb3c6\" stroke-width=\"0.45\" stroke-linecap=\"round\"/><path d=\"M3 -12.8L6.8 -12.2\" fill=\"none\" stroke=\"#9fb3c6\" stroke-width=\"0.45\" stroke-linecap=\"round\"/><path d=\"M3 -11L6.8 -10.4\" fill=\"none\" stroke=\"#9fb3c6\" stroke-width=\"0.45\" stroke-linecap=\"round\"/><path d=\"M3 -9.2L6.8 -8.6\" fill=\"none\" stroke=\"#9fb3c6\" stroke-width=\"0.45\" stroke-linecap=\"round\"/><path d=\"M3.7 -17.4A1.4 0.7 0 1 0 6.5 -17.4A1.4 0.7 0 1 0 3.7 -17.4Z\" fill=\"#8a8a80\"/><path d=\"M5.6 -10A2 3.4 0 1 0 9.6 -10A2 3.4 0 1 0 5.6 -10Z\" fill=\"#dcdbd2\"/><path d=\"M-7.9 -24.9A8.2 7.4 0 1 0 8.5 -24.9A8.2 7.4 0 1 0 -7.9 -24.9Z\" fill=\"#ecebe4\"/><path d=\"M-5.2 -29.6A0.6 0.4 0 1 0 -4 -29.6A0.6 0.4 0 1 0 -5.2 -29.6Z\" fill=\"#a9aab0\"/><path d=\"M4.2 -30A0.6 0.4 0 1 0 5.4 -30A0.6 0.4 0 1 0 4.2 -30Z\" fill=\"#a9aab0\"/><path d=\"M-0.2 -31A0.6 0.4 0 1 0 1 -31A0.6 0.4 0 1 0 -0.2 -31Z\" fill=\"#a9aab0\"/><path d=\"M-7.3 -25.2A4.3 4.8 0 1 0 1.3 -25.2A4.3 4.8 0 1 0 -7.3 -25.2Z\" fill=\"#f8f7f2\"/><path d=\"M0.1 -25.2A4 4.6 0 1 0 8.1 -25.2A4 4.6 0 1 0 0.1 -25.2Z\" fill=\"#f8f7f2\"/><path d=\"M-4.1 -25.2A1.7 2.1 0 1 0 -0.7 -25.2A1.7 2.1 0 1 0 -4.1 -25.2Z\" fill=\"#c9a43a\"/><path d=\"M2.9 -25.2A1.6 2.1 0 1 0 6.1 -25.2A1.6 2.1 0 1 0 2.9 -25.2Z\" fill=\"#c9a43a\"/><path d=\"M-3.3 -25.2A0.9 1.2 0 1 0 -1.5 -25.2A0.9 1.2 0 1 0 -3.3 -25.2Z\" fill=\"#2f2d2c\"/><path d=\"M3.65 -25.2A0.85 1.2 0 1 0 5.35 -25.2A0.85 1.2 0 1 0 3.65 -25.2Z\" fill=\"#2f2d2c\"/><path d=\"M-5.6 -25.2A3 3 0 1 0 0.4 -25.2A3 3 0 1 0 -5.6 -25.2Z\" fill=\"none\" stroke=\"#6f5640\" stroke-width=\"0.6\" stroke-linecap=\"round\"/><path d=\"M1.5 -25.2A2.9 2.9 0 1 0 7.3 -25.2A2.9 2.9 0 1 0 1.5 -25.2Z\" fill=\"none\" stroke=\"#6f5640\" stroke-width=\"0.6\" stroke-linecap=\"round\"/><path d=\"M0.4 -25.4L1.5 -25.4\" fill=\"none\" stroke=\"#6f5640\" stroke-width=\"0.6\" stroke-linecap=\"round\"/><path d=\"M0.3 -22.2L3.1 -22.2L1.8 -19.4Z\" fill=\"#4a4a48\"/></svg>","egg_kroshka":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-18 -50 36 54\" class=\"bc-art\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M-6 0.6A7 2.2 0 1 0 8 0.6A7 2.2 0 1 0 -6 0.6Z\" fill=\"#41623530\"/><path d=\"M-3 -4L-4.6 -0.6\" fill=\"none\" stroke=\"#2f2d2c\" stroke-width=\"1\" stroke-linecap=\"round\"/><path d=\"M3 -4L4.6 -0.6\" fill=\"none\" stroke=\"#2f2d2c\" stroke-width=\"1\" stroke-linecap=\"round\"/><path d=\"M5.2 -10L7.6 -22\" fill=\"none\" stroke=\"#6f9a5f\" stroke-width=\"0.8\" stroke-linecap=\"round\"/><path d=\"M7.6 -22Q14.2 -24.4 13 -18.6Q9.6 -16.6 7.6 -22Z\" fill=\"#86b071\"/><path d=\"M7.8 -21.8L12.4 -19\" fill=\"none\" stroke=\"#6f9a5f\" stroke-width=\"0.4\" stroke-linecap=\"round\"/><path d=\"M-7.4 -10.6A7.4 7.6 0 1 0 7.4 -10.6A7.4 7.6 0 1 0 -7.4 -10.6Z\" fill=\"#2f2d2c\"/><path d=\"M-0.2 -18Q-8.4 -17.4 -7.4 -9Q-6 -3.4 -0.2 -3.4Z\" fill=\"#d0453a\"/><path d=\"M0.2 -18Q8.4 -17.4 7.4 -9Q6 -3.4 0.2 -3.4Z\" fill=\"#dd5446\"/><path d=\"M-5.2 -13.6A1.4 1.4 0 1 0 -2.4 -13.6A1.4 1.4 0 1 0 -5.2 -13.6Z\" fill=\"#2f2d2c\"/><path d=\"M-5.6 -8.2A1.2 1.2 0 1 0 -3.2 -8.2A1.2 1.2 0 1 0 -5.6 -8.2Z\" fill=\"#2f2d2c\"/><path d=\"M-2.7 -6A0.9 0.9 0 1 0 -0.9 -6A0.9 0.9 0 1 0 -2.7 -6Z\" fill=\"#2f2d2c\"/><path d=\"M2.3 -13A1.3 1.3 0 1 0 4.9 -13A1.3 1.3 0 1 0 2.3 -13Z\" fill=\"#2f2d2c\"/><path d=\"M3.4 -8A1.2 1.2 0 1 0 5.8 -8A1.2 1.2 0 1 0 3.4 -8Z\" fill=\"#2f2d2c\"/><path d=\"M0.9 -5.8A0.9 0.9 0 1 0 2.7 -5.8A0.9 0.9 0 1 0 0.9 -5.8Z\" fill=\"#2f2d2c\"/><path d=\"M-5.2 -15.4A1.6 0.9 0 1 0 -2 -15.4A1.6 0.9 0 1 0 -5.2 -15.4Z\" fill=\"#f08f80\"/><path d=\"M5.4 -12L7.4 -9.6\" fill=\"none\" stroke=\"#2f2d2c\" stroke-width=\"1\" stroke-linecap=\"round\"/><path d=\"M-4.4 -20.4A4.8 4.2 0 1 0 5.2 -20.4A4.8 4.2 0 1 0 -4.4 -20.4Z\" fill=\"#2f2d2c\"/><path d=\"M-2.7 -21A1.3 1.5 0 1 0 -0.1 -21A1.3 1.5 0 1 0 -2.7 -21Z\" fill=\"#fff\"/><path d=\"M1.1 -21A1.3 1.5 0 1 0 3.7 -21A1.3 1.5 0 1 0 1.1 -21Z\" fill=\"#fff\"/><path d=\"M-1.85 -20.8A0.65 0.8 0 1 0 -0.55 -20.8A0.65 0.8 0 1 0 -1.85 -20.8Z\" fill=\"#2f2d2c\"/><path d=\"M1.95 -20.8A0.65 0.8 0 1 0 3.25 -20.8A0.65 0.8 0 1 0 1.95 -20.8Z\" fill=\"#2f2d2c\"/><path d=\"M-0.6 -18.4Q0.5 -17 1.6 -18.4\" fill=\"none\" stroke=\"#f3ece0\" stroke-width=\"0.7\" stroke-linecap=\"round\"/><path d=\"M-1.4 -24L-3.6 -28.4\" fill=\"none\" stroke=\"#2f2d2c\" stroke-width=\"0.6\" stroke-linecap=\"round\"/><path d=\"M-4.5 -28.6A0.8 0.8 0 1 0 -2.9 -28.6A0.8 0.8 0 1 0 -4.5 -28.6Z\" fill=\"#2f2d2c\"/><path d=\"M2 -24L3.8 -28.6\" fill=\"none\" stroke=\"#2f2d2c\" stroke-width=\"0.6\" stroke-linecap=\"round\"/><path d=\"M3.1 -28.8A0.8 0.8 0 1 0 4.7 -28.8A0.8 0.8 0 1 0 3.1 -28.8Z\" fill=\"#2f2d2c\"/></svg>","egg_sharik":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-18 -50 36 54\" class=\"bc-art\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M-8.4 0.6A9.4 2.8 0 1 0 10.4 0.6A9.4 2.8 0 1 0 -8.4 0.6Z\" fill=\"#41623530\"/><path d=\"M-8 -0.9A3.4 1.3 0 1 0 -1.2 -0.9A3.4 1.3 0 1 0 -8 -0.9Z\" fill=\"#6f9a4e\"/><path d=\"M2 -0.9A3.4 1.3 0 1 0 8.8 -0.9A3.4 1.3 0 1 0 2 -0.9Z\" fill=\"#6f9a4e\"/><path d=\"M-8.6 -11.6A9 10.6 0 1 0 9.4 -11.6A9 10.6 0 1 0 -8.6 -11.6Z\" fill=\"#7fae5a\"/><path d=\"M-5.4 -9.6A6.2 7.2 0 1 0 7 -9.6A6.2 7.2 0 1 0 -5.4 -9.6Z\" fill=\"#d8e6a6\"/><path d=\"M-6.4 -12L-8.6 -6\" fill=\"none\" stroke=\"#7fae5a\" stroke-width=\"2.4\" stroke-linecap=\"round\"/><path d=\"M-10.4 -5.4A1.6 1.1 0 1 0 -7.2 -5.4A1.6 1.1 0 1 0 -10.4 -5.4Z\" fill=\"#6f9a4e\"/><path d=\"M7.2 -12L9.4 -6\" fill=\"none\" stroke=\"#7fae5a\" stroke-width=\"2.4\" stroke-linecap=\"round\"/><path d=\"M8 -5.4A1.6 1.1 0 1 0 11.2 -5.4A1.6 1.1 0 1 0 8 -5.4Z\" fill=\"#6f9a4e\"/><path d=\"M-5.9 -18A0.9 0.7 0 1 0 -4.1 -18A0.9 0.7 0 1 0 -5.9 -18Z\" fill=\"#6a9a48\"/><path d=\"M5.1 -17A0.9 0.7 0 1 0 6.9 -17A0.9 0.7 0 1 0 5.1 -17Z\" fill=\"#6a9a48\"/><path d=\"M-7.3 -12.4A0.9 0.7 0 1 0 -5.5 -12.4A0.9 0.7 0 1 0 -7.3 -12.4Z\" fill=\"#6a9a48\"/><path d=\"M-7.2 -21.4A3.6 3.6 0 1 0 0 -21.4A3.6 3.6 0 1 0 -7.2 -21.4Z\" fill=\"#7fae5a\"/><path d=\"M1.6 -21.4A3.6 3.6 0 1 0 8.8 -21.4A3.6 3.6 0 1 0 1.6 -21.4Z\" fill=\"#7fae5a\"/><path d=\"M-6.1 -21.8A2.5 2.6 0 1 0 -1.1 -21.8A2.5 2.6 0 1 0 -6.1 -21.8Z\" fill=\"#f8f5e8\"/><path d=\"M2.7 -21.8A2.5 2.6 0 1 0 7.7 -21.8A2.5 2.6 0 1 0 2.7 -21.8Z\" fill=\"#f8f5e8\"/><path d=\"M-4.4 -21.6A1.2 1.5 0 1 0 -2 -21.6A1.2 1.5 0 1 0 -4.4 -21.6Z\" fill=\"#2f2d2c\"/><path d=\"M4.4 -21.6A1.2 1.5 0 1 0 6.8 -21.6A1.2 1.5 0 1 0 4.4 -21.6Z\" fill=\"#2f2d2c\"/><path d=\"M-3.2 -22.2A0.4 0.4 0 1 0 -2.4 -22.2A0.4 0.4 0 1 0 -3.2 -22.2Z\" fill=\"#fff\"/><path d=\"M5.6 -22.2A0.4 0.4 0 1 0 6.4 -22.2A0.4 0.4 0 1 0 5.6 -22.2Z\" fill=\"#fff\"/><path d=\"M-4 -16.4Q0.8 -13 5.6 -16.4\" fill=\"none\" stroke=\"#4f7a3a\" stroke-width=\"0.8\" stroke-linecap=\"round\"/><path d=\"M-6.3 -16.6A1.3 0.8 0 1 0 -3.7 -16.6A1.3 0.8 0 1 0 -6.3 -16.6Z\" fill=\"#f0a9a0\"/><path d=\"M5.3 -16.6A1.3 0.8 0 1 0 7.9 -16.6A1.3 0.8 0 1 0 5.3 -16.6Z\" fill=\"#f0a9a0\"/></svg>","egg_filya":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-18 -50 36 54\" class=\"bc-art\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M-8.4 0.6A9.4 2.6 0 1 0 10.4 0.6A9.4 2.6 0 1 0 -8.4 0.6Z\" fill=\"#41623530\"/><path d=\"M-2 -9L-7.6 -13L-9.2 -0.6\" fill=\"none\" stroke=\"#3f3a4c\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/><path d=\"M2.4 -9L7.6 -13L9.2 -0.6\" fill=\"none\" stroke=\"#3f3a4c\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/><path d=\"M-2 -7.4L-8.2 -10.6L-9.4 -0.6\" fill=\"none\" stroke=\"#3f3a4c\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/><path d=\"M2.4 -7.4L8.2 -10.6L9.4 -0.6\" fill=\"none\" stroke=\"#3f3a4c\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/><path d=\"M-2 -5.8L-8.8 -8.2L-9.6 -0.6\" fill=\"none\" stroke=\"#3f3a4c\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/><path d=\"M2.4 -5.8L8.8 -8.2L9.6 -0.6\" fill=\"none\" stroke=\"#3f3a4c\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/><path d=\"M-2 -4.2L-9.4 -5.8L-9.8 -0.6\" fill=\"none\" stroke=\"#3f3a4c\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/><path d=\"M-6.2 -10.4A6.6 6.4 0 1 0 7 -10.4A6.6 6.4 0 1 0 -6.2 -10.4Z\" fill=\"#4a4458\"/><path d=\"M-3.6 -12.4A2 1.4 0 1 0 0.4 -12.4A2 1.4 0 1 0 -3.6 -12.4Z\" fill=\"#6a6280\"/><path d=\"M3 -12L8.6 -15.6\" fill=\"none\" stroke=\"#3f3a4c\" stroke-width=\"1.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M8 -19.2L12.6 -19.2L12.6 -18L8 -18Z\" fill=\"#b48f66\"/><path d=\"M8 -14L12.6 -14L12.6 -12.8L8 -12.8Z\" fill=\"#b48f66\"/><path d=\"M8.6 -18L12 -18L12 -14L8.6 -14Z\" fill=\"#e7a8b5\"/><path d=\"M12 -15Q15 -10 13.6 -2\" fill=\"none\" stroke=\"#e7a8b5\" stroke-width=\"0.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M-4.8 -20.6A5.6 5.2 0 1 0 6.4 -20.6A5.6 5.2 0 1 0 -4.8 -20.6Z\" fill=\"#4a4458\"/><path d=\"M-3 -21.2A1.8 2 0 1 0 0.6 -21.2A1.8 2 0 1 0 -3 -21.2Z\" fill=\"#f8f5e8\"/><path d=\"M1.2 -21.2A1.8 2 0 1 0 4.8 -21.2A1.8 2 0 1 0 1.2 -21.2Z\" fill=\"#f8f5e8\"/><path d=\"M-1.8 -21A0.9 1.1 0 1 0 0 -21A0.9 1.1 0 1 0 -1.8 -21Z\" fill=\"#2f2d2c\"/><path d=\"M2.4 -21A0.9 1.1 0 1 0 4.2 -21A0.9 1.1 0 1 0 2.4 -21Z\" fill=\"#2f2d2c\"/><path d=\"M-1.2 -24.4A0.6 0.6 0 1 0 0 -24.4A0.6 0.6 0 1 0 -1.2 -24.4Z\" fill=\"#f8f5e8\"/><path d=\"M1.8 -24.4A0.6 0.6 0 1 0 3 -24.4A0.6 0.6 0 1 0 1.8 -24.4Z\" fill=\"#f8f5e8\"/><path d=\"M-0.2 -18.2Q1 -16.8 2.2 -18.2\" fill=\"none\" stroke=\"#c9a6c8\" stroke-width=\"0.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M-0.2 -17L-0.6 -15.6\" fill=\"none\" stroke=\"#3f3a4c\" stroke-width=\"0.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M1.8 -17L2.2 -15.6\" fill=\"none\" stroke=\"#3f3a4c\" stroke-width=\"0.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg>","egg_makro":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-18 -50 36 54\" class=\"bc-art\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M-8.2 0.6A9.2 2.7 0 1 0 10.2 0.6A9.2 2.7 0 1 0 -8.2 0.6Z\" fill=\"#41623530\"/><path d=\"M-2 -4Q-12 -4.6 -12.6 -1.6Q-11.4 1.6 -4 -0.4Z\" fill=\"#5e4232\"/><path d=\"M-10 -3.6L-9.4 -0.2\" fill=\"none\" stroke=\"#4a3326\" stroke-width=\"0.4\" stroke-linecap=\"round\"/><path d=\"M-8 -3.6L-7.4 -0.2\" fill=\"none\" stroke=\"#4a3326\" stroke-width=\"0.4\" stroke-linecap=\"round\"/><path d=\"M-6 -3.6L-5.4 -0.2\" fill=\"none\" stroke=\"#4a3326\" stroke-width=\"0.4\" stroke-linecap=\"round\"/><path d=\"M-5.6 -1.1A2.6 1.2 0 1 0 -0.4 -1.1A2.6 1.2 0 1 0 -5.6 -1.1Z\" fill=\"#4a3326\"/><path d=\"M0.8 -1.1A2.6 1.2 0 1 0 6 -1.1A2.6 1.2 0 1 0 0.8 -1.1Z\" fill=\"#4a3326\"/><path d=\"M-7.2 -11.2A7.2 9.2 0 1 0 7.2 -11.2A7.2 9.2 0 1 0 -7.2 -11.2Z\" fill=\"#8a5e3c\"/><path d=\"M-3.6 -10.2A4.4 6.6 0 1 0 5.2 -10.2A4.4 6.6 0 1 0 -3.6 -10.2Z\" fill=\"#b9875a\"/><path d=\"M-6.6 -8.6L7 -8.6L7 -7L-6.6 -7Z\" fill=\"#6f5640\"/><path d=\"M5.4 -8L6.4 -4.6\" fill=\"none\" stroke=\"#9aa3ab\" stroke-width=\"0.9\" stroke-linecap=\"round\"/><path d=\"M-11.6 -16.6L-3.6 -13.4L-4.4 -11.6L-12.4 -14.8Z\" fill=\"#7fa6c9\"/><path d=\"M-12.9 -15.7A0.9 1.1 0 1 0 -11.1 -15.7A0.9 1.1 0 1 0 -12.9 -15.7Z\" fill=\"#5f86a8\"/><path d=\"M-5.6 -17.4L-6.4 -12\" fill=\"none\" stroke=\"#8a5e3c\" stroke-width=\"2.6\" stroke-linecap=\"round\"/><path d=\"M5.6 -17L7.2 -11.6\" fill=\"none\" stroke=\"#8a5e3c\" stroke-width=\"2.6\" stroke-linecap=\"round\"/><path d=\"M5.9 -11A1.4 1.4 0 1 0 8.7 -11A1.4 1.4 0 1 0 5.9 -11Z\" fill=\"#5e4232\"/><path d=\"M-5.8 -23.6A6.6 6.2 0 1 0 7.4 -23.6A6.6 6.2 0 1 0 -5.8 -23.6Z\" fill=\"#8a5e3c\"/><path d=\"M-6.4 -27.6A1.6 1.4 0 1 0 -3.2 -27.6A1.6 1.4 0 1 0 -6.4 -27.6Z\" fill=\"#6e4a30\"/><path d=\"M4.8 -27.6A1.6 1.4 0 1 0 8 -27.6A1.6 1.4 0 1 0 4.8 -27.6Z\" fill=\"#6e4a30\"/><path d=\"M-2.4 -21A3.8 2.8 0 1 0 5.2 -21A3.8 2.8 0 1 0 -2.4 -21Z\" fill=\"#c49a6c\"/><path d=\"M0.1 -22.6A1.3 0.9 0 1 0 2.7 -22.6A1.3 0.9 0 1 0 0.1 -22.6Z\" fill=\"#3a2a22\"/><path d=\"M0.4 -19.8L2.4 -19.8L2.4 -17.6L0.4 -17.6Z\" fill=\"#f8f5e8\"/><path d=\"M1.4 -19.8L1.4 -17.6\" fill=\"none\" stroke=\"#d8d2c4\" stroke-width=\"0.3\" stroke-linecap=\"round\"/><path d=\"M-2.15 -25A0.75 0.85 0 1 0 -0.65 -25A0.75 0.85 0 1 0 -2.15 -25Z\" fill=\"#3b3a36\"/><path d=\"M3.05 -25A0.75 0.85 0 1 0 4.55 -25A0.75 0.85 0 1 0 3.05 -25Z\" fill=\"#3b3a36\"/><path d=\"M-5.6 -27.4Q-5.4 -34.4 0.8 -34.4Q7 -34.4 7.2 -27.4Z\" fill=\"#e8c25a\"/><path d=\"M-7 -27.8L8.6 -27.8L8 -26.4L-6.4 -26.4Z\" fill=\"#d4ac44\"/><path d=\"M0.8 -34L0.8 -28\" fill=\"none\" stroke=\"#d4ac44\" stroke-width=\"0.9\" stroke-linecap=\"round\"/></svg>"};
const VILLAGE_VISITOR_SPOTS=[[44.3,76.4],[48.5,59.7],[20.2,48.4],[28.1,60.3]];
const VILLAGE_STAGES=['Подготовка','Флажки','Цветы','Праздник!'];
function villageVars(n,vars){for(const [k,v] of Object.entries(vars)){if(n.style.setProperty)n.style.setProperty(k,v);else n.style[k]=v;}return n;}
function farmAnimationsFallback(){
 let enabled=!(typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches);
 try{if(localStorage.getItem('qw-farm.reduced-motion')==='true')enabled=false;}catch{}
 return enabled;
}
function farmAnimationsEnabled(){
 const prefs=globalThis.QW?.prefs,fallback=farmAnimationsFallback(),game=prefs?.get?.().gamePreferences;
 if(typeof prefs?.animationsEnabled==='function')return prefs.animationsEnabled(fallback);
 if(prefs?.hasAccount?.()&&typeof game?.animations==='boolean')return game.animations;
 return fallback;
}
function syncFarmMotion(){
 const enabled=farmAnimationsEnabled();if(scene.motion===enabled)return;
 scene.motion=enabled;scene.dirty=true;scene.syncLoop?.();
}
const villageReduced=()=>!farmAnimationsEnabled();
const villageClamp=(v,a,b)=>Math.min(b,Math.max(a,v));
let villageIO=null,villageWorldEl=null,villageVisBound=false,villageTrainTimer=0;   // the timer: the next train's make-up (villageTrainSync)
let villageCullRaf=0,villageRoamDepthTimer=0;   // one compass-and-header pass per frame (villageFrameSoon); strollers' depth (villageRoamDepth)
// «Дальние земли» map (§4а.9): null = the map alone, 'list' = all lands as cards, a land id = that land's sheet.
let landsSheet=null,landsMap=null;
// The lands shown as maps of land_map.js (решение 9, UI_RULES §6.1), by their tab: the map's ids, how it is made and fed.
// sheet: the place whose sheet is open on the map (null: the map alone, 'list': all of it); map: the land's map once made.
const LAND_MAPS={
 cooperative:{scene:'coop-scene',hud:'coop-hud',cls:'coop-scene',center:()=>COOP_MAP_CENTER,sheet:null,map:null,
  label:'Карта кооператива. Прокручивай карту; нажми на элеватор, мукомольню, гараж или грузовик, чтобы открыть их дела.',
  create:onPlace=>createCoopMap({rules:S.me?.cooperative?.rules,icon,now,onPlace}),
  state:()=>({view:S.me.cooperative,level:S.me.level,inventory:S.me.inventory})},
 kombinat:{scene:'kombinat-scene',hud:'kombinat-hud',cls:'kb-scene',center:()=>KOMBINAT_MAP_CENTER,sheet:null,map:null,
  label:'Карта Заводской слободы. Прокручивай карту; нажми на здание, станцию или грузовик, чтобы открыть их дела.',
  create:onPlace=>createKombinatMap({rules:S.catalog.kombinat,icon,now,onPlace}),
  state:()=>({view:S.me.kombinat,rules:S.catalog.kombinat,level:S.me.level,inventory:S.me.inventory,duration:MERCH.duration})},
};
// strolls of the residents (villageRoam below) and the «Праздник» decor layer (syncVillageStage)
const VILLAGE_ROAM={speed:40,home:8,away:6,reach:[110,320],step:.36,lean:3.5};   // step: seconds per footfall; lean: degrees
const villageRoamState=new Map();let villageRoamEpoch=Date.now()/1000,villageRoamSheet=null;
const VILLAGE_STAGE='village-fest-stages.svg',villageStageCache={};

const fmt=n=>new Intl.NumberFormat('ru-RU').format(n);
const own=()=>S.farm?.is_owner;
const plantationLevel=()=>S.catalog?.plantations?.steps?.[1]?.level;
const now=()=>Date.now()/1000+(S.offset||0);
const el=(tag,txt,cls)=>{let n=document.createElement(tag);if(txt!==undefined&&txt!==null)n.textContent=txt;if(cls)n.className=cls;return n;};
const icon=id=>{const n=document.createElementNS('http://www.w3.org/2000/svg','svg'),u=document.createElementNS(n.namespaceURI,'use');n.setAttribute('viewBox','0 0 48 48');n.setAttribute('aria-hidden','true');u.setAttribute('href',`/app/farm/assets/icons.svg?v=20261219-kombinat#${FEST.iconId(id)}`);n.append(u);return n;};
const displayDate=(date,options)=>globalThis.QW?.prefs?.formatDate?.(date,'ru-RU',options)??date.toLocaleString('ru-RU',options);
function lakeDoorArt(){const n=document.createElementNS('http://www.w3.org/2000/svg','svg');n.setAttribute('class','lake-door-art');n.setAttribute('viewBox','0 0 160 68');n.setAttribute('preserveAspectRatio','xMidYMid slice');n.setAttribute('aria-hidden','true');n.setAttribute('focusable','false');n.innerHTML='<defs><clipPath id="lake-card-clip"><rect width="160" height="68" rx="13"/></clipPath><linearGradient id="lake-sky" x2="0" y2="1"><stop stop-color="#dcebd1"/><stop offset="1" stop-color="#f3eacb"/></linearGradient><linearGradient id="lake-water" x2="0" y2="1"><stop stop-color="#8ec7c1"/><stop offset="1" stop-color="#5d9d9c"/></linearGradient></defs><g clip-path="url(#lake-card-clip)"><rect width="160" height="68" fill="url(#lake-sky)"/><circle cx="125" cy="15" r="8" fill="#f6d47d" opacity=".82"/><path d="M0 34 24 16l25 19 28-22 34 24 23-15 26 17v29H0Z" fill="#9bb68b"/><path d="M0 43q25-11 48 0t47 0 65 0v34H0Z" fill="#6f966d"/><path d="M0 47q25-9 49 0t47 0 64 0v25H0Z" fill="url(#lake-water)"/><path d="M8 52q12-4 23 0t23 0m18 0q12-4 23 0t23 0m-73 9q11-3 22 0t22 0m36-7q10-3 20 0" fill="none" stroke="#d4ebe1" stroke-width="1.7" stroke-linecap="round" opacity=".85"/><path d="M8 45V29m0 11-5-7m5 4 5-7m-1 15V33m0 8 5-7m-5 4-4-6m135 12V28m0 13-5-7m5 4 5-7m-1 11V34m0 8 5-7m-5 4-4-6" fill="none" stroke="#547952" stroke-width="2" stroke-linecap="round"/><path d="M65 45q10-7 20 0-10 7-20 0Z" fill="#f0d39a" stroke="#7c795a" stroke-width="1.2"/><path d="m82 44 5-4v10l-5-4" fill="#e7c27a"/><circle cx="72" cy="45" r="1" fill="#365b4c"/><path d="M73 23q5-5 10 0m-7 5q4-4 8 0" fill="none" stroke="#fff8df" stroke-width="1.5" stroke-linecap="round" opacity=".9"/></g>';return n;}
// Филиныч dressed from «Лавка Филиныча» on the cards and in the hint bubble (filinychLooks: next to the village figures).
function npcIcon(name,fallback){const id=AVATARS[name]||fallback,n=icon(id),looks=id==='avatar_filinych'?filinychWorn():[];
 if(looks.length){n.setAttribute('viewBox','0 0 40 40');n.insertAdjacentHTML('beforeend',looks.map(l=>OUTFIT_AVATAR[l]||'').join(''));}return n;}
const button=(text,fn,cls='primary',disabled=false)=>{let b=el('button',text,cls);b.type='button';b.disabled=disabled;b.onclick=fn;return b;};
const itemName=id=>S.catalog?.items[id]?.name||id;
const objName=o=>o.type==='tree'?ORCH.treeName(S.catalog,o):o.type==='plot'?'Грядка':o.type==='house'?'Дом Филиныча':o.type==='barn'?'Склад':S.catalog.buildings[o.type]?.name||o.type;
const objIcon=o=>o.type==='tree'?(ORCH.species(S.catalog,o)?.fruit||'apple'):o.type==='plot'?(o.crop?.id||'wheat'):o.type==='house'?'home':o.type==='barn'?'shop':S.catalog.animals[o.animal]?.outputs?Object.keys(S.catalog.animals[o.animal].outputs)[0]:'workshop';
const stock=(id)=>S.me?.inventory[id]||0;
const enough=needs=>Object.entries(needs).every(([k,q])=>stock(k)>=q);
// Two days and longer read in days and hours: a winter-paused plantation waits about 90 days, not «2207 ч 59 мин».
// «Кофе в Обжарочной» (qw_farm/coffee.py): the cup working now, or null once its hour is over
const coffeeCup=()=>{const c=S.me?.coffee;return c&&c.until>now()?c:null;};
const timeText=seconds=>{seconds=Math.max(0,Math.ceil(seconds));if(seconds<60)return `${seconds} с`;const m=Math.ceil(seconds/60);if(m<60)return `${m} мин`;if(m<2880)return m%60?`${Math.floor(m/60)} ч ${m%60} мин`:`${m/60} ч`;const h=Math.ceil(m/60),d=Math.floor(h/24);return h%24?`${d} д ${h%24} ч`:`${d} д`;};
const seedTimeText=seconds=>timeText(seconds).replaceAll(' мин','м').replaceAll(' ч','ч').replaceAll(' с','с').replaceAll(' д','д');
const duration=n=>timeText(Math.max(1,Math.ceil(n/S.speed)));
function timer(t){let n=el('span');n.dataset.until=t;updateTime(n);return n;}
function updateTime(n){const text=Number(n.dataset.until)<=now()?(n.dataset.untilDone??'Готово'):(n.dataset.untilPrefix||'')+timeText(Number(n.dataset.until)-now());if(n.textContent!==text)n.textContent=text;}
function growthMeter(start,end){const bar=meter(now()-start,end-start);bar.dataset.progressStart=start;bar.dataset.progressUntil=end;return bar;}
function updateGrowthMeter(bar){const width=`${Math.max(0,Math.min(100,100*(now()-Number(bar.dataset.progressStart))/Math.max(1,Number(bar.dataset.progressUntil)-Number(bar.dataset.progressStart))))}%`;if(bar.firstElementChild.style.width!==width)bar.firstElementChild.style.width=width;}
// Quiet notices at the top, under the counters: short, translucent, never over the seed strip, and identical ones merge
// into one line with a counter. Errors stay longer and look stronger; only an error that carries a button takes clicks.
// Филиныч waits while a panel or the farm menu is open (owner 2026-12-13): on a phone the sheet or the menu covers the scene,
// on a PC the village's and the lands' sheet floats over the corner of the bubble. His advice comes back when it closes,
// with the time it had left (holdHints).
// While waiting a bubble is not shown and its time stands still: ``t.paused`` keeps what was left (a repeat of the same
// advice may only add to it). One bubble at a time: the newest is up, the earlier ones wait for it in the same way
// (two bubbles covered half of a narrow phone in the village). Returns the toasts to show now; call before expireToasts.
function holdHints(list,wait,at){
 const alive=list.filter(t=>t.hint&&(t.paused!=null||t.until>at)),up=wait?null:alive[alive.length-1];
 for(const t of alive){
  if(t!==up){t.paused=Math.max(t.paused??0,t.until-at);t.until=at+t.paused;}
  else if(t.paused!=null){t.until=at+t.paused;delete t.paused;}
 }
 return list.filter(t=>!t.hint||t===up);
}
let hintsWaiting=false;
const narrowScreen=matchMedia('(max-width:850px)');
function hintsWait(){const b=document.body.classList;return b.contains('farm-menu-open')||b.contains('catalog-open')||(b.contains('panel-open')&&(narrowScreen.matches||worldMapVisible()));}
const hintsResync=()=>{if(hintsWaiting!==hintsWait())renderToasts();};
new MutationObserver(hintsResync).observe(document.body,{attributes:true,attributeFilter:['class']});
narrowScreen.addEventListener?.('change',hintsResync);
const toastList=[];let toastTimer=0;
function toast(text,error=false,action=null,ms=0){const t=pushToast(toastList,text,error,Date.now());if(action)t.action=action;if(ms)t.until=Math.max(t.until,Date.now()+ms);renderToasts();return t;}
// Филиныч's advice (owner request 2026-12-11): a speech bubble with his face; ⚙ «Подсказки Филиныча» turns them off.
// Errors and results of actions stay plain toasts.
let owlHintsOn=(()=>{try{return localStorage.getItem('qw-farm.hints')!=='off';}catch{return true;}})();
function setOwlHints(on){owlHintsOn=on;try{localStorage.setItem('qw-farm.hints',on?'on':'off');}catch{}if(!on){for(let i=toastList.length-1;i>=0;i--)if(toastList[i].hint)toastList.splice(i,1);renderToasts();}}
function owlHint(text,action=null,ms=9000){if(!owlHintsOn)return false;const t=toast(text,false,action,ms);t.hint=true;renderToasts();return true;}
function renderToasts(){
 clearTimeout(toastTimer);const at=Date.now();hintsWaiting=hintsWait();const shown=holdHints(toastList,hintsWaiting,at);expireToasts(toastList,at);
 // Филиныч's advice sits in the scene's top-left corner with equal gaps (owner, 2026-12-12); the rest stays in the header.
 const nodes=shown.filter(t=>toastList.includes(t)).map(t=>{const n=el('div',null,`toast-item${t.error?' error':''}${t.hint?' owl-hint':''}`);let body=n;
  if(t.hint){const face=el('span',null,'owl-hint-face');face.append(npcIcon('Филиныч'));face.setAttribute('aria-hidden','true');body=el('div',null,'owl-hint-bubble');n.append(face,body);
   // a tap on the bubble closes it, so it never keeps a sign or a building hidden (owner, 2026-12-12)
   n.addEventListener('click',e=>{if(e.target.closest('.toast-action'))return;const i=toastList.indexOf(t);if(i>=0)toastList.splice(i,1);renderToasts();});}
  if(t.hint)body.append(el('span','Филиныч: ','sr-only'));body.append(el('span',toastText(t)));
  if(t.action){n.classList.add('has-action');body.append(button(t.action.label,()=>{toastList.splice(toastList.indexOf(t),1);renderToasts();t.action.fn();},'toast-action'));}return n;});
 const corner=$('owl-hints'),isHint=n=>corner&&n.classList.contains('owl-hint');
 // While a bubble is up, the other lines queue under it in the same corner: in the header they ran under the bubble (2026-12-12).
 const hints=nodes.filter(isHint),rest=nodes.filter(n=>!isHint(n));
 if(corner&&hints.length){$('toasts').replaceChildren();corner.replaceChildren(...hints,...rest);}
 else{$('toasts').replaceChildren(...rest);if(corner)corner.replaceChildren();}
 if(toastList.length)toastTimer=setTimeout(renderToasts,Math.max(60,Math.min(...toastList.map(t=>t.until))-Date.now()+30));
}
const rateUntil={read:0,write:0};
let connectionState={text:'',bad:false};
function rateSeconds(bucket){return Math.max(0,Math.ceil((rateUntil[bucket]-Date.now())/1000));}
function retryAfter(value){
 // Farm's contract is integer seconds, 1..60. Bound untrusted headers;
 // HTTP dates and malformed values use a short fallback.
 if(typeof value!=='string'||!/^\d{1,6}$/.test(value.trim()))return 5;
 return Math.min(60,Math.max(1,Number(value.trim())));
}
function rateError(bucket){return Object.assign(new Error(`Слишком много ${bucket==='write'?'действий':'запросов'}. Повтори через ${rateSeconds(bucket)} с.`),{status:429,code:'rate_limit',rateBucket:bucket});}
function updateRateFeedback(){
 const read=rateSeconds('read'),write=rateSeconds('write');
 const waiting=[write?`Действия доступны через ${write} с`:null,read?`Обновление доступно через ${read} с`:null].filter(Boolean);
 document.querySelector('.scene-status').classList.toggle('has-error',waiting.length>0||connectionState.bad);
 $('connection').textContent=waiting.length?waiting.join(' · '):connectionState.text;
 document.querySelector('.connection-dot').style.background=waiting.length||connectionState.bad?'#bc8357':'';
 $('retry').hidden=!waiting.length&&!connectionState.bad;
 $('retry').disabled=!S.me?!!(read||write):!!rateSeconds(S.pending?'write':'read');
 const loginStatus=$('login-rate'),loginRetry=$('login-retry');
 if(loginStatus)loginStatus.textContent=waiting.length?waiting.join(' · '):connectionState.text;
 if(loginRetry)loginRetry.disabled=!!(read||write);
}
function connection(text,bad=false){connectionState={text,bad};updateRateFeedback();}
function field(label,type='text',value=''){let wrap=el('label',label,'form-field'),input=el(type==='select'?'select':'input');if(type!=='select')input.type=type;input.setAttribute('aria-label',label);input.value=value;wrap.append(input);return [wrap,input];}
function checkbox(label,value){let wrap=el('label',null,'checkbox-field'),input=el('input');input.type='checkbox';input.checked=value;wrap.append(input,el('span',label));return [wrap,input];}
function heading(title,eyebrow='НЕБОЛЬШИЕ ДЕЛА, БОЛЬШОЙ УЮТ'){let h=el('div',null,'panel-title'),a=el('div');a.append(el('div',eyebrow,'eyebrow'),el('h2',title));h.append(a,button('×',closePanel,'panel-close'));$('panel-head').replaceChildren(h);}
function note(text,parent=$('panel-content')){parent.append(el('p',text,'note'));}
const AVATARS={'Лесоруб Степан':'avatar_lumberjack','Филиныч':'avatar_filinych','Агата':'avatar_agata','Почтальон Ёж':'avatar_hedgehog','Механик Крот':'avatar_mole','Кошка Кая':'avatar_kaya','Кошка Соня':'avatar_sonya','Суслик Игорь':'avatar_gopher','Неведома Зверушка':'avatar_mystery','Медведь Пух':'avatar_bear'};
// ico: an icon id of the sprite, or a ready element (a guest's portrait)
function card(title,subtitle,ico){let c=el('section',null,'card');if(title){let h=el('div',null,'card-header');h.append(ico&&typeof ico==='object'?ico:ico?icon(ico):AVATARS[title]?npcIcon(title):el('span',title[0],'avatar'));let t=el('div');t.append(el('strong',title));if(subtitle)t.append(el('small',subtitle));h.append(t);c.append(h);}return c;}
// A requirement chip is a button: it opens «где взять» with a way to the place (owner request 2026-12-11).
function goods(needs,showStock=true){let wrap=el('div',null,'goods');for(let [id,q]of Object.entries(needs)){const label=`${itemName(id)} ${showStock?`${stock(id)} / ${q}`:`×${q}`}`;let n=showStock?button(null,()=>sourceDialog(id,q),`good${stock(id)<q?' missing':''}`):el('span',null,'good');n.title=itemName(id);if(showStock)n.setAttribute('aria-label',`${label}. Где взять`);n.append(icon(id),el('span',label));wrap.append(n);}return wrap;}
function sourceDialog(id,need){
 const have=stock(id),w=el('div',null,'source-sheet'),lvl=S.me?.level||1,list=m=>Object.entries(m||{}).map(([k,q])=>`${itemName(k)} ×${q}`).join(', ');
 const go=fn=>()=>{$('dialog').close();fn();};
 w.append(el('p',need&&have<need?`На складе ${fmt(have)} из ${fmt(need)} — не хватает ${fmt(need-have)}.`:`На складе ${fmt(have)}.`,'note'));
 const row=(title,sub,action)=>{const r=el('div',null,'qw-action-row source-row'),t=el('div',null,'source-copy');t.append(el('strong',title));for(const line of [].concat(sub||[]))t.append(el('small',line));r.append(t);if(action)r.append(action);w.append(r);};
 const sources=NAV.itemSources(id,S.catalog,recipeHidden);
 for(const s of sources){
  if(s.kind==='building'){const b=S.catalog.buildings?.[s.building]||{},name=b.name||s.building,built=(S.me?.objects||[]).some(o=>o.type===s.building);
   const sub=s.recipes.map(r=>`«${r.name}»${Object.keys(r.inputs).length?` — ${list(r.inputs)}`:''}, ${MERCH.duration(r.seconds)}${r.level>lvl?`, с ${r.level} ур.`:''}`);
   row(name,built?sub:[...sub,(b.level||1)>lvl?`Постройка с ${b.level} ур.`:'Ещё не построено.'],built?button('Перейти',go(()=>projectPickBuilding(s.building)),'secondary small'):(b.level||1)<=lvl&&!b.reward&&!b.secret?button('Построить',go(()=>{openCatalog(NAV.sectionOf(s.building,S.catalog));catState.query=name;renderPanel();}),'secondary small'):null);}
  else if(s.kind==='seed'){const c=S.catalog.crops?.[s.crop]||{},open=(c.level||1)<=lvl;row('Грядки',`Семена «${itemName(s.crop)}» в ленте посадки${open?'':` · с ${c.level} ур.`}`,open?button('К семенам',go(()=>{closePanel();const was=S.seed;S.seed=s.crop;renderSeeds();const a=$('seed-track').querySelector('.seed.active');if(a){a.scrollIntoView({inline:'center',block:'nearest'});showSeedCard(2600);}else{S.seed=was;renderSeeds();toast('Этих семян сейчас нет в ленте посадки.',true);}}),'secondary small'):null);}
  else if(s.kind==='tab')row(s.label,s.places?.join(', ')||null,button('Перейти',go(()=>selectTab(s.tab)),'secondary small'));
  else row(s.text,null,null);
 }
 if(!sources.length)w.append(el('p','Этот товар не делают на ферме: его дают награды, праздники и находки.','note'));
 modal(itemName(id),w);
}
function meter(value,max){let b=el('div',null,'progress-bar'),i=el('i');i.style.width=`${Math.min(100,100*value/Math.max(1,max))}%`;b.append(i);return b;}
function modal(title,content,actions=[]){let d=$('dialog'),b=$('dialog-body');b.replaceChildren(el('h2',title));if(typeof content==='string')b.append(el('p',content));else b.append(content);let row=el('div',null,'card-footer');row.append(...actions,button('Закрыть',()=>d.close(),'secondary'));b.append(row);d.showModal();}
const FRIEND_REQUESTS=createFriendRequests({me:()=>S.me,catalog:()=>S.catalog,el,button:(label,fn,cls,disabled)=>button(label,safe(fn),cls,disabled),card,field,note,itemName,
 now,duration:MERCH.duration,command,modal,close:()=>$('dialog').close(),rerender:()=>renderPanel(),toast,
 isBound:id=>MERCH.isBound(S.catalog,id),fetchNeighbors:()=>request(API+'/neighbors'),
 badge:()=>syncMenuBadges(),
 sheet:()=>{const d=$('dialog');d.classList.add('friend-request-dialog');d.querySelector('.card-footer')?.classList.add('qw-btn-stack');d.addEventListener('close',()=>d.classList.remove('friend-request-dialog'),{once:true});}});
// Village construction and the market rows (FARM_VILLAGE_CONSTRUCTION.md): the panel logic lives in construction.js.
const CONSTR=createConstruction({me:()=>S.me,catalog:()=>S.catalog,el,button:(label,fn,cls,disabled)=>button(label,safe(fn),cls,disabled),card,note,heading,meter,itemName,fmt,now,timer,icon,goods,
 command,modal,close:()=>$('dialog').close(),toast,isBound:id=>MERCH.isBound(S.catalog,id),open:sheet=>openVillageConstruction(sheet),resident:npc=>chooseVillageResident(npc),
 merchant:()=>openVillageMerchant(),ballista:()=>openBallistaGame(),festival:()=>festivalTab()?selectTab('festival'):chooseVillageResident('Агата'),post:()=>FRIEND_REQUESTS.create(),bulletin:(source='rows')=>openVillageBulletin(source),warehouse:()=>selectTab('inventory')});
// Each farm owns a bounded server ledger. A local acknowledgement only controls presentation.
const neighborGiftSeen=new Map(),neighborGiftInbox=new Map();
function neighborGiftKey(id){return `qw-farm.neighbor-gifts.${id}`;}
function seenNeighborGifts(id){
 if(neighborGiftSeen.has(id))return neighborGiftSeen.get(id);
 let ids=[];try{ids=JSON.parse(localStorage.getItem(neighborGiftKey(id))||'[]');}catch{}
 const seen=new Set(Array.isArray(ids)?ids.filter(v=>typeof v==='string').slice(-40):[]);
 neighborGiftSeen.set(id,seen);return seen;
}
function queueNeighborGifts(farm){
 if(!farm?.id||farm.id!==S.me?.id)return;
 const seen=seenNeighborGifts(farm.id),inbox=neighborGiftInbox.get(farm.id)||new Map();
 for(const reward of farm.neighbor_bonus?.rewards||[]){
  if(typeof reward?.id!=='string'||typeof reward.partner_name!=='string'||!Number.isFinite(reward.amount)||reward.amount<=0||seen.has(reward.id))continue;
  inbox.set(reward.id,reward);
 }
 neighborGiftInbox.set(farm.id,inbox);showNeighborGifts();
}
function showNeighborGifts(){
 const id=S.me?.id,d=$('dialog'),inbox=neighborGiftInbox.get(id);
 if(!id||!inbox?.size||document.hidden||d.open)return false;
 const rewards=[...inbox.values()],amount=rewards.reduce((sum,r)=>sum+r.amount,0);
 const box=el('div',null,'neighbor-reward');
 const art=el('div',null,'neighbor-reward-art');art.append(icon('gift'),icon('coin'));
 const title=rewards.length===1?'Подарок от соседства':'Подарки от соседей';
 const names=rewards.map(r=>r.partner_name).join(', ');
 box.append(art,el('div','ДОБРО ПОЖАЛОВАТЬ В СОСЕДИ','neighbor-reward-eyebrow'),
            el('div',`+${fmt(amount)}`,'neighbor-reward-amount'),el('div','монет на твою ферму','neighbor-reward-unit'),
            el('p',rewards.length===1?`Вы с ${names} стали соседями. Подарок уже в твоей копилке.`:
               `Новые соседи: ${names}. Все подарки уже в твоей копилке.`,'neighbor-reward-copy'));
 const body=$('dialog-body');body.replaceChildren(box);
 const action=button('Здорово!',()=>d.close(),'primary wide');box.append(action);
 d.classList.add('neighbor-reward-dialog');d.setAttribute('aria-label',`${title}: +${amount} монет. ${names}`);
 try{d.showModal();}catch{d.classList.remove('neighbor-reward-dialog');d.removeAttribute('aria-label');return false;}
 // Acknowledge only once the modal is visible; a different account never consumes this inbox.
 const seen=seenNeighborGifts(id);for(const r of rewards){seen.add(r.id);inbox.delete(r.id);}
 try{localStorage.setItem(neighborGiftKey(id),JSON.stringify([...seen].slice(-40)));}catch{}
 action.focus();return true;
}
function closeNeighborGift(){
 const d=$('dialog');d.classList.remove('neighbor-reward-dialog');d.removeAttribute('aria-label');
 if(S.me)showNeighborGifts();
}
$('dialog').addEventListener('close',closeNeighborGift);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)showNeighborGifts();});

let farmRewardNotice='';
const confirmedFarmRewards=new Set();
const shownFarmRewards=new Set();
function farmRewards(){return (S.me?.farm_rewards||[]).filter(reward=>!confirmedFarmRewards.has(reward.id));}
function renderFarmRewards(list){
 const rewards=farmRewards(),signature=JSON.stringify(rewards);
 if(list.dataset.rewards===signature)return;
 list.dataset.rewards=signature;
 list.replaceChildren();
 for(const reward of rewards){
  const entry=card(reward.title,null,'gift');
  if(reward.message)note(reward.message,entry);
  if(reward.coins>0)entry.append(el('p',`+${fmt(reward.coins)} монет`,'reward'));
  if(Object.keys(reward.items).length)entry.append(goods(reward.items,false));
  if(reward.decor.length){
   note(reward.decor.map(id=>S.catalog.buildings[id]?.name||id).join(', '),entry);
   note('Подаренный декор ждёт в каталоге «Всё» → «Декор».',entry);
  }
  const claim=button('Забрать',safe(async()=>{
   if(!S.me||S.busy||S.pending)return;
   farmRewardNotice='';
   await command('claim_farm_reward',{reward:reward.id});
   syncFarmRewardsDialog();
  }),'primary wide');
  claim.dataset.farmRewardClaim='';
  claim.setAttribute('aria-label',`Забрать награду «${reward.title}»`);
  entry.append(claim);
  list.append(entry);
 }
}
function showFarmRewards(automatic=false){
 const rewards=farmRewards();
 if(!rewards.length||document.hidden||document.querySelector('dialog[open]')||
    farmMenuOpen||QW?.menu.isOpen()||QW?.report?.isOpen()||S.fieldGame||S.placing||
    dashaGameOpen||olegGameOpen||ballistaGameOpen||pieGameOpen||santaGameOpen||(automatic&&(S.busy||S.pending)))return false;
 const box=el('div'),list=el('div'),status=el('p',null,'note');
 box.dataset.farmRewards='';list.dataset.farmRewardList='';status.dataset.farmRewardStatus='';
 status.setAttribute('role','status');
 const retry=button('Повторить',safe(async()=>{
  if(S.busy||!S.pending||rateSeconds('write'))return;
  pendingRetryAttempt=0;
  await sendPending();
 }),'secondary');
 retry.dataset.farmRewardRetry='';
 farmRewardNotice='';
 renderFarmRewards(list);
 box.append(list,status,retry);
 renderFarmRewardStatus(box);
 modal('Награды фермы',box);
 for(const reward of rewards)shownFarmRewards.add(reward.id);
 return true;
}
function syncFarmRewardsDialog(){
 const box=$('dialog').open&&$('dialog-body').querySelector('[data-farm-rewards]');
 if(box){
  const rewards=farmRewards();
  if(rewards.length){
   renderFarmRewards(box.querySelector('[data-farm-reward-list]'));renderFarmRewardStatus(box);
   for(const reward of rewards)shownFarmRewards.add(reward.id);
  }
  else $('dialog').close();
 }else if(farmRewards().some(reward=>!shownFarmRewards.has(reward.id)))showFarmRewards(true);
}
function renderFarmRewardStatus(box){
 const status=box.querySelector('[data-farm-reward-status]'),retry=box.querySelector('[data-farm-reward-retry]');
 const wait=rateSeconds('write'),pending=!!S.pending;
 const message=S.busy?'Подтверждаем действие…':wait?`Можно повторить через ${wait} с.`:
  pending?'Не удалось подтвердить действие. Можно повторить запрос.':farmRewardNotice;
 if(status.textContent!==message)status.textContent=message;
 retry.hidden=!pending;retry.disabled=S.busy||wait>0;
 for(const claim of box.querySelectorAll('[data-farm-reward-claim]'))claim.disabled=S.busy||pending||wait>0;
}
function safe(fn){return async()=>{try{await fn();}catch(e){if(!e.sessionEnded)toast(e.message,true);}};}
function url(path){return path+(mode&&path.startsWith(API)?`${path.includes('?')?'&':'?'}identity=${encodeURIComponent(mode)}`:'');}
let authRecovery=null,lastSessionRenewal=0;
const SESSION_ENDED='Сессия завершена. Урожай, постройки и выполненная работа сохранены на сервере.';
// Renewal retains the existing account. A new Telegram login is attempted only for
// the explicitly selected Telegram identity, and the server validates initData.
async function recoverFarmSession(renewFailed=false){
 if(authRecovery)return authRecovery;
 const identity=S.me?.id,selectedMode=mode,viewEpoch=farmViewEpoch;
 authRecovery=(async()=>{
  if(!['telegram','guest'].includes(selectedMode))return false;
  try{
   if(renewFailed)throw Object.assign(new Error(),{status:401});
   await requestRaw(selectedMode==='telegram'?'/api/mini/session/renew':'/api/guest/resume',{method:'POST'});
  }catch(e){
   if(e.status!==401||selectedMode!=='telegram')return false;
   // The shell loads the pinned SDK asynchronously and only for Telegram launches (UI_RULES §7); wait for it here.
   // QW.tg is set only when Telegram passed signed launch data (restored from sessionStorage after in-tab navigation).
   await QW?.telegramReady;
   const initData=QW?.tg?.initData;
   // Old launch data cannot authorize a new session. Do not repeatedly submit it.
   const authDate=Number(new URLSearchParams(initData||'').get('auth_date'));
   const age=Date.now()/1000-authDate;
   if(!initData||!authDate||age>300||age< -30)return false;
   try{await requestRaw('/api/mini/session',{method:'POST',data:{init_data:initData}});}catch{return false;}
  }
  if(mode!==selectedMode||(identity?S.me?.id!==identity:viewEpoch!==farmViewEpoch))return false;
  if(identity){
   let me;try{me=await requestRaw(API+'/me');}catch{return false;}
   // Never replay an old account's receipt with another account's session.
   if(me.farm.id!==identity||S.me?.id!==identity)return false;
  }
  lastSessionRenewal=Date.now();return true;
 })();
 try{return await authRecovery;}finally{authRecovery=null;}
}
async function request(path,options={}){
 const identity=S.me?.id;
 try{return await requestRaw(path,options);}catch(e){
  if(e.status!==401||!path.startsWith(API+'/'))throw e;
  if(identity&&S.me?.id!==identity){e.sessionEnded=true;throw e;}
  if(await recoverFarmSession()){
   try{return await requestRaw(path,options);}catch(retryError){if(retryError.status!==401)throw retryError;e=retryError;}
  }
  if(!identity||S.me?.id===identity)showLogin(SESSION_ENDED);
  e.sessionEnded=true;throw e;
 }
}
async function requestRaw(path,{method='GET',data}={}){
 const farmRequest=path.startsWith(API+'/'),bucket=['GET','HEAD'].includes(method.toUpperCase())?'read':'write';
 if(farmRequest&&rateSeconds(bucket)){updateRateFeedback();throw rateError(bucket);}
 const ctrl=new AbortController(),t=setTimeout(()=>ctrl.abort(),12000);
 try{let r=await fetch(url(path),{method,credentials:'same-origin',headers:{'X-QW-Farm':'1',...(path.startsWith('/api/mini/')?{'X-Mini-CSRF':'1'}:path.startsWith('/api/guest/')?{'X-Guest-CSRF':'1'}:path.startsWith('/api/account/')?{'X-Guest-CSRF':'1','X-Mini-CSRF':'1'}:{}),...(data!==undefined?{'Content-Type':'application/json'}:{})},body:data===undefined?undefined:JSON.stringify(data),signal:ctrl.signal});
  // Handle 429 before JSON: a proxy rejection must also retain the receipt.
  if(r.status===429&&farmRequest){
   // Only a real rate limit (no body at all, or code rate_limit/busy) opens the waiting window. Any other 429 (for example
   // daily_limit: «на сегодня хватит») is an ordinary answer of the game and must never block the commands that follow.
   let body=null;try{body=await r.json();}catch{}
   if(body&&body.code&&!['rate_limit','busy'].includes(body.code))throw Object.assign(new Error(body.message||'Действие не удалось.'),{status:429,code:body.code});
   rateUntil[bucket]=Math.max(rateUntil[bucket],Date.now()+retryAfter(r.headers?.get('Retry-After'))*1000);connection('Можно повторить запрос',true);throw rateError(bucket);}
  let value;try{value=await r.json();}catch{throw Object.assign(new Error('Сервер вернул непонятный ответ.'),{unknown:true});}if(!r.ok)throw Object.assign(new Error(value.message||value.detail||'Действие не удалось.'),{status:r.status,code:value.code,unknown:r.status>=500});return value;
 }catch(e){if(e.name==='AbortError'||e instanceof TypeError)throw Object.assign(new Error('Связь прервалась. Действие можно безопасно повторить.'),{unknown:true});throw e;}finally{clearTimeout(t);}
}
function pendingKey(id=S.pending?.actor||S.me?.id){return `qw-farm.pending.${id||''}`;}
function savePending(id){try{if(S.pending)sessionStorage.setItem(pendingKey(id),JSON.stringify(S.pending));else sessionStorage.removeItem(pendingKey(id));}catch{}}
let farmViewEpoch=0,refreshEpoch=0;
// server_time is a clock sample, not a state change. Keep all other fields,
// including permissions and server-computed rewards, in the comparison.
function farmSnapshot(farm){if(!farm)return null;const {server_time,...state}=farm;return state;}
function sceneSnapshot(){return JSON.stringify(farmSnapshot(S.farm));}
function hudSnapshot(){return JSON.stringify([S.me?.coins,S.me?.level,S.me?.xp,S.me?.xp_bonus,S.me?.coffee,S.me?.coffee?Math.max(0,Math.ceil((S.me.coffee.until-now())/60)):0,S.me?.economy_status?.debt,S.farm?.id,S.farm?.name,S.farm?.level,S.farm?.is_owner]);}
function seedsSnapshot(){return JSON.stringify([S.farm?.is_owner,S.me?.level,S.speed,!!S.me?.fert_beds,S.me?fertStock():0,hasHeap(),S.me?.farm_reward_decor]);}
function upkeepCatalogSnapshot(catalog){const e=catalog?.economy;if(!e)return null;return JSON.stringify([e.upkeep_revision??0,e.upkeep_level,e.land_rate_pct,e.plot_upkeep,e.building_rate_pct,e.field_per_hectare??e.field_upkeep,e.tree_rate_per_extra_tree]);}
// A deadline can change the visible action without changing a revision. Timers
// update in place; only deadline transitions need to rebuild their buttons.
function readySnapshot(){
 const t=now(),due=at=>typeof at==='number'&&at<=t;
 return JSON.stringify([
  (S.farm?.objects||[]).map(o=>[(o.jobs||[]).map(j=>[due(j.starts_at),due(j.ready_at)]),due(o.animal_job?.ready_at),due(o.crop?.ready_at),due(o.fruit?.ready_at)]),
  (S.me?.trips||[]).map(trip=>[due(trip.ready_at),due(trip.started_at+(S.catalog?.undo?.window||60))]),
  (S.me?.fields||[]).map(f=>[due(f.crop?.ready_at),due(f.run?.done_at),due(f.run?.expires_at),(()=>{const c=REFUND.cancelSowing(S.catalog,f,t);return c?c.kind:null;})()]),
  (S.me?.plantations||[]).map(h=>[due(h.ready_at),due(h.run?.expires_at)]),
  due(S.me?.economy_status?.feast_until),
  S.tab==='village'?Math.max(0,Math.ceil(((S.me?.economy_status?.season_ends_at||t)-t)/86400)):null,
  due(S.me?.market?.caravan_next_at),due(S.me?.swans?.next_at),
  due(S.me?.horseman?.next_change_at),
  Object.values(S.me?.minigames||{}).map(game=>[due(game.available_at),game.active?due(game.active.expires_at):false]),
  Math.floor((t+10800)/86400)
 ]);
}
let panelRenderSignature='';
function panelSnapshot(){return JSON.stringify([farmSnapshot(S.me),farmSnapshot(S.farm),S.village,S.speed,S.tab,S.selected,S.seed,readySnapshot(),globalThis.QW?.prefs?.resolvedTimezone?.()]);}
async function refresh({render=true}={}){
 const viewEpoch=farmViewEpoch,requestEpoch=++refreshEpoch,identity=S.me?.id,id=S.farm?.id;
 const current=()=>viewEpoch===farmViewEpoch&&requestEpoch===refreshEpoch&&S.me?.id===identity&&S.farm?.id===id;
 let me;try{me=await request(API+'/me');}catch(e){if(!current())return false;throw e;}if(!current())return false;
 if(me.farm.id!==identity){showLogin('Сессия сменилась. Открой ферму заново.');return false;}
 let farm=me.farm,catalog=me.catalog,lostAccess=false;
 if(id&&id!==identity){try{const viewed=await request(API+'/farms/'+id);farm=viewed.farm;if(viewed.catalog)catalog=viewed.catalog;}catch(e){if(!current())return false;if([403,404].includes(e.status))lostAccess=true;else throw e;}}
 if(!current())return false;
 const beforeScene=sceneSnapshot(),beforeHUD=hudSnapshot(),beforeSeeds=seedsSnapshot(),prevLevel=S.me?.level??null;
 const plantationsChanged=!!catalog&&JSON.stringify(catalog.plantations)!==JSON.stringify(S.catalog?.plantations);
 const cellarRecipeChanged=!!catalog&&Boolean(catalog.recipes?.cellar_chest_reserve)!==Boolean(S.catalog?.recipes?.cellar_chest_reserve);
 const catalogChanged=!!catalog&&(cellarRecipeChanged||plantationsChanged||upkeepCatalogSnapshot(catalog)!==upkeepCatalogSnapshot(S.catalog));
 if(catalogChanged)S.catalog=catalog;
 S.form=me.address_form||'n';try{globalThis.QW?.prefs?.applyAccount?.(me);}catch{}S.me=me.farm;S.village=me.village||null;S.speed=me.speed;S.offset=S.me.server_time-Date.now()/1000;S.farm=lostAccess?S.me:farm;syncFarmMotion();dashaGame?.render();olegGame?.render();ballistaGame?.render();pieGame?.render();santaGame?.render();
 queueNeighborGifts(S.me);FRIEND_REQUESTS.notify();syncMenuBadges();orchardNotices(prevLevel);
 if(lostAccess){farmViewEpoch++;S.tab='neighbors';toast(gf('Хозяин закрыл доступ. Ты вернулся на свою ферму.','Хозяин закрыл доступ. Ты вернулась на свою ферму.','Доступ закрыт владельцем. Открыта твоя ферма.'));}
 if(S.layout&&S.farm===S.me)syncLayout();
 else if(beforeScene!==sceneSnapshot()||catalogChanged)scene.set(S.farm,S.catalog);
 else scene.serverOffset=S.farm.server_time-Date.now()/1000;
 if(beforeHUD!==hudSnapshot()||plantationsChanged)updateHUD();
 if(beforeSeeds!==seedsSnapshot()||catalogChanged)renderSeeds();
 updateReady();
 if((render||lostAccess||catalogChanged)&&!S.placing)renderPanel();
 connection(S.pending?'Есть неподтверждённое действие':'Сохранено в QuizzyWizzy',!!S.pending);
 return true;
}
async function command(kind,data={},target=null){
 if(S.busy||!S.me)return false;
 if(rateSeconds('write')){updateRateFeedback();toast(rateError('write').message,true);return false;}
 if(S.pending){toast('Подтверждаем прошлое действие — секунду.',false);sendPending().catch(()=>{});return false;}
 S.pending={command_id:crypto.randomUUID(),kind,data,target:target||S.me.id,actor:S.me.id};savePending();return sendPending();
}
// An unconfirmed command is retried automatically with the same command_id (the server is idempotent),
// so a lost response never leaves the player blocked behind a tiny retry button.
let pendingRetryTimer=null,pendingRetryAttempt=0;
function schedulePendingRetry(e){
 clearTimeout(pendingRetryTimer);
 const delays=[2,5,10,20,30],wait=delays[Math.min(pendingRetryAttempt,delays.length-1)];
 pendingRetryAttempt++;
 if(pendingRetryAttempt>delays.length+3){toast('Не удаётся подтвердить действие. Проверь интернет и нажми «Повторить».',true,{label:'Повторить',fn:()=>{pendingRetryAttempt=0;sendPending().catch(()=>{});}});return;}
 connection(`Связь прервалась — повторим через ${wait} с`,true);
 pendingRetryTimer=setTimeout(()=>{sendPending().then(ok=>{if(ok)pendingRetryAttempt=0;}).catch(()=>{});},wait*1000);
}
async function sendPending(){
 if(!S.me||!S.pending||S.pending.actor!==S.me.id||S.busy)return false;clearTimeout(pendingRetryTimer);pendingRetryTimer=null;S.busy=true;connection('Сохраняем действие…');document.body.classList.add('is-saving');
 let payload=S.pending,rejectedWagerRoundId=null,bulkView=S.me;
 const rewardClaim=payload.kind==='claim_farm_reward';
 try{
  if(rewardClaim)syncFarmRewardsDialog();
  const r=await request(API+'/commands',{method:'POST',data:payload});
  rememberMachineCommand(payload);S.pending=null;savePending(payload.actor);rateRecoveryAttempt=0;
  if(!S.me)return true;
  if(rewardClaim&&S.me.id===payload.actor){
   farmRewardNotice=r.notice||'Награда получена.';
   confirmedFarmRewards.add(payload.data.reward);syncMenuBadges();
  }
  if(!r.neighbor_reward_paid)toast(localizeWagerNotice(r.notice,gf));
  await refresh({render:false}).catch(e=>{if(e.sessionEnded)return;connection('Сохранено; обновление экрана ожидает сети',true);if(e.rateBucket)scheduleRateRecovery();});
  if(['repeat_once','fill_queues'].includes(payload.kind)&&S.me?.id===payload.actor&&S.me===bulkView)S.bulkAwaitingRefresh={actor:payload.actor,view:bulkView};
  return true;
 }catch(e){
  if(e.sessionEnded)return false;
  if(!e.unknown&&!e.rateBucket){
   S.pending=null;savePending(payload.actor);
   if(payload.kind==='wager_choose')rejectedWagerRoundId=payload.data.round_id;
   if(rewardClaim&&S.me?.id===payload.actor)farmRewardNotice=e.message;
  }
  connection(S.pending?'Нужно подтвердить результат':'Действие не выполнено',true);
  if(e.rateBucket){if(S.pending)scheduleRateRecovery();}
  else if(S.pending)schedulePendingRetry(e);
  else toast(payload.kind==='field_cancel'?REFUND.cancelErrorText(e):e.code==='stale_visit'?MERCH.STALE_TEXT:e.message,true);
  if(!S.pending)await refresh({render:false}).catch(()=>{});
  return false;
 }
 finally{S.busy=false;document.body.classList.remove('is-saving');if(rewardClaim)syncFarmRewardsDialog();updateRepeat();dashaGame?.render();olegGame?.render();ballistaGame?.render();pieGame?.render();santaGame?.render();if(rejectedWagerRoundId)dashaGame?.choiceRejected(rejectedWagerRoundId);if(S.me&&!S.pending&&!S.placing)renderPanel();}
}
// After a real 429 the game recovers by itself: wait out Retry-After, then replay the unconfirmed command with the SAME id
// (the server is idempotent) or just refresh the screen. No reload is needed.
let rateRecoveryTimer=null,rateRecoveryAttempt=0;
function scheduleRateRecovery(){
 if(rateRecoveryTimer||!S.me)return;
 if(++rateRecoveryAttempt>8){rateRecoveryAttempt=0;toast('Сервер просит подождать. Нажми «Повторить» чуть позже.',true);return;}
 const wait=Math.max(1,rateSeconds('write'),rateSeconds('read'));
 rateRecoveryTimer=setTimeout(async()=>{
  rateRecoveryTimer=null;if(!S.me)return;
  try{if(S.pending){if(await sendPending())rateRecoveryAttempt=0;}else if(await refresh())rateRecoveryAttempt=0;}
  catch(e){if(e.rateBucket)scheduleRateRecovery();}
 },wait*1000+250);
}
async function enter(){
 const epoch=++farmViewEpoch;
 try{let data=await request(API+'/start',{method:'POST',...(S.invite?{data:{invite:S.invite}}:{})});if(epoch!==farmViewEpoch)return;if(['guest','telegram'].includes(data.identity))mode=data.identity;try{globalThis.QW?.configure?.({identity:mode});}catch{}requestRaw('/api/account/game-opened?identity='+mode,{method:'POST',data:{game:'farm'}}).catch(()=>{});S.form=data.address_form||'n';try{globalThis.QW?.prefs?.applyAccount?.(data);}catch{}S.me=S.farm=data.farm;syncFarmMotion();S.lastRun=loadLastRun(S.me.id);S.catalog=data.catalog;S.village=data.village||null;S.speed=data.speed;S.offset=S.me.server_time-Date.now()/1000;resetVillageView();
  shownFarmRewards.clear();confirmedFarmRewards.clear();
  // A direct invite URL may bypass the main-app launcher. Once this session
  // has entered Farm, returning to /app must not launch the same invite again.
  if(S.invite)try{sessionStorage.setItem('qw-farm.launch-consumed',S.invite);}catch{}
  try{S.pending=JSON.parse(sessionStorage.getItem(pendingKey(S.me.id))||'null');if(S.pending&&S.pending.actor!==S.me.id)S.pending=null;}catch{S.pending=null;}
 document.body.classList.remove('farm-login');$('game').hidden=false;$('login').hidden=true;if(S.invite&&S.invite!==S.me.id){S.tab='neighbors';showPanel();}renderRail();updateHUD();scene.set(S.farm,S.catalog);scene.resize();scene.fit();renderSeeds();renderPanel();updateReady();connection('Сохранено в QuizzyWizzy',!!S.pending);queueNeighborGifts(S.me);FRIEND_REQUESTS.notify();orchardNotices();if(S.pending)setTimeout(()=>sendPending().catch(()=>{}),300);
  // The hub's «Настройки внутри игр» opens the farm at its own settings.
  if(location.hash==='#settings'){try{history.replaceState(history.state,'',location.pathname+location.search);}catch{}if(!S.invite)selectTab('settings');}
  renewPlatformSession().catch(()=>{});
 }catch(e){if(epoch!==farmViewEpoch)return;if(e.status===401)showLogin(SESSION_ENDED);else if(e.status===403)showLogin(e.message);else showLogin(e.message,e);}
}
// failure: the farm did not open for a reason other than the sign-in (a server or data error, no connection).
// Then the screen says so once, offers «Повторить» and a report, and keeps the account (owner, 2026-12-12).
function showLogin(message='',failure=null){
 if(!failure)try{globalThis.QW?.prefs?.clearAccount?.();}catch{}
 shownFarmRewards.clear();confirmedFarmRewards.clear();
 closeFarmMenu();const lakeDoor=$('lake-door');if(lakeDoor)lakeDoor.hidden=true;
 // Keep an unknown command's receipt under its original actor for the next login.
 if(S.pending)savePending();
 clearTimeout(pendingRetryTimer);pendingRetryTimer=null;pendingRetryAttempt=0;
 clearTimeout(rateRecoveryTimer);rateRecoveryTimer=null;rateRecoveryAttempt=0;
 if(dashaGameOpen)closeDashaGame();if(olegGameOpen)closeOlegGame();if(ballistaGameOpen)closeBallistaGame();if(pieGameOpen)closePieGame();if(santaGameOpen)closeSantaGame();farmViewEpoch++;S.me=S.farm=null;S.lastRun=null;S.pending=null;S.selected=null;resetVillageView();
 S.fieldGame?.close();cancelPlacement();if($('dialog').open)$('dialog').close();closePanel();
 toastList.length=0;renderToasts();connection(failure?'Ферма не открылась':message||'Войди через QuizzyWizzy',true);
 document.body.classList.add('farm-login');$('game').hidden=true;$('login').hidden=false;const parent=$('login');parent.replaceChildren();let c=el('div',null,'login-card'),img=el('img',null,'login-hero');img.src='/app/farm-card-v2.webp';img.alt='Филиныч с урожаем на своей ферме';c.append(img);
 const ended=message===SESSION_ENDED||message==='Сессия сменилась. Открой ферму заново.';
 if(failure){
  const offline=!!failure.unknown&&!failure.status,busy=!!(rateSeconds('read')||rateSeconds('write'));
  c.append(el('div','QUIZZYWIZZY · ПРОГРЕСС СОХРАНЁН','eyebrow'),el('h1','Ферма не открылась'));
  note(busy?'Сервер просит немного подождать. Урожай и постройки сохранены.':offline?'Нет связи с сервером. Проверь интернет и нажми «Повторить».':'Ошибка на нашей стороне, вход тут ни при чём. Урожай и постройки сохранены. Нажми «Повторить»; если не поможет — сообщи о проблеме.',c);
  if(!busy&&!offline&&message)c.append(el('p',`Ответ сервера: ${message}`,'note login-error-detail'));
  // a rate limit keeps the countdown: updateRateFeedback fills #login-rate and holds #login-retry until the wait is over
  if(busy){const status=el('p',null,'note');status.id='login-rate';status.setAttribute('role','status');c.append(status);}
  const actions=el('div',null,'qw-btn-stack'),retry=button('Повторить',safe(retryConnection),'primary wide');retry.id='login-retry';actions.append(retry);
  if(!busy&&!offline&&globalThis.QW?.report?.open)actions.append(button('Сообщить о проблеме',()=>QW.report.open(),'secondary wide'));
  c.append(actions);parent.append(c);$('hud').replaceChildren(el('small','Урожай никуда не спешит'));updateRateFeedback();return;
 }
 if(ended){c.append(el('div','QUIZZYWIZZY · ПРОГРЕСС СОХРАНЁН','eyebrow'),el('h1','Вернуться на ферму'));note('Войди в QuizzyWizzy и снова открой ферму. Урожай, постройки и выполненная работа сохранены.',c);const link=quizzyLoginLink();link.classList.add('login-return-link');link.setAttribute('aria-label','Войти через QuizzyWizzy и вернуться на ферму');c.append(link);
 }else{c.append(el('div','QUIZZYWIZZY · СВОЁ МЕСТО ПОД СОЛНЦЕМ','eyebrow'),el('h1','Весёлый фермер'));note('Сажай, строй, пеки хлеб. Навещай соседей и не доверяй слишком серьёзным гусям.',c);if(message)note(message,c);c.append(quizzyLoginLink());}
 note(mode==='telegram'?'В Telegram закрой игру и открой её заново: так Telegram передаст свежие данные входа. Или перейди на главную QuizzyWizzy и войди в свой аккаунт.':'Войди в свой аккаунт на главной QuizzyWizzy и снова открой ферму.',c);
 if(rateSeconds('read')||rateSeconds('write')){let status=el('p',null,'note');status.id='login-rate';status.setAttribute('role','status');let retry=button('Повторить',safe(retryConnection),'secondary wide');retry.id='login-retry';c.append(status,retry);}
 parent.append(c);$('hud').replaceChildren(el('small','Урожай никуда не спешит'));updateRateFeedback();
}
function updateHUD(){
 if(!S.me)return;document.body.classList.toggle('farm-visit',!own());const lakeDoor=$('lake-door');if(lakeDoor)lakeDoor.hidden=false;const villageCardDoor=$('village-card-door');if(villageCardDoor)villageCardDoor.hidden=false;$('find-button').hidden=!own();let coins=el('div',null,'hud-token');coins.append(icon('coin'),el('span',fmt(S.me.coins)));let xp=el('div',null,'hud-token');xp.append(icon('star'));let x=el('div');x.append(el('span',`${S.me.level} ур.`));let next=S.catalog.levels[S.me.level],start=S.catalog.levels[S.me.level-1],b=el('div',null,'level-progress'),i=el('i');i.style.width=`${next?100*(S.me.xp-start)/(next-start):100}%`;b.append(i);x.append(b);let bn=S.me.xp_bonus,tip=[],cup=coffeeCup();if(cup)tip.push([`Кофе ${timeText(cup.until-now())}`,`${itemName(cup.item)}: ${cup.text} ещё ${timeText(cup.until-now())}`]);if(bn&&bn.dew_left>0)tip.push(['Роса',`Утренняя роса: ещё ${fmt(bn.dew_left)} опыта сегодня идёт с двойной наградой`]);if(bn&&bn.pool>0)tip.push(['Бодрость',`Бодрость: ещё ${fmt(bn.pool)} опыта вернётся двойной наградой`]);if(tip.length){let t=el('small',null,'hud-bonus');tip.forEach((q,n)=>t.append(el('span',n?` · ${q[0]}`:q[0])));t.title=tip.map(q=>q[1]).join('. ');t.setAttribute('aria-label',t.title);x.append(t);}xp.append(x);xp.title=`${S.me.xp} опыта${next?`, до следующего уровня ${next-S.me.xp}`:', максимальный уровень'}`;$('hud').replaceChildren(...[coins,xp,eco()?.debt>0?hudDebt():null].filter(Boolean));
 const stage=[[2,'Огород'],[5,'Участок'],[8,'Хозяйство'],[12,'Ферма'],[17,'Большая ферма'],[29,'Усадьба']].find(([max])=>S.farm.level<=max)?.[1]||'Усадьба';
 const ownerName=S.farm.name.replace(/^Ферма\s+/i,'').trim(),displayName=`${stage} ${ownerName||S.farm.name}`;
 $('farm-name').textContent=displayName;
 const callingLine=$('farm-calling');if(callingLine){callingLine.hidden=!S.farm.calling_title;callingLine.textContent=S.farm.calling_title||'';}
 const plantationsDoor=$('plantations-door'),plantationsLevel=plantationLevel();
 plantationsDoor.hidden=!plantationsLevel||S.me.level<plantationsLevel;
 plantationsDoor.setAttribute('aria-label',own()?'Плантации':'Плантации · Вернуться к своим плантациям');
 coopDoorArt();
 $('farm-caption').textContent=own()?'СВОЁ МЕСТО ПОД СОЛНЦЕМ':'ХОРОШИЕ СОСЕДИ · ХОРОШИЙ ДЕНЬ';$('farm-subtitle').textContent=own()?'Растёт, пока ты занимаешься своими делами.':'В гостях: можно помочь, а хозяйничать будет владелец.';const fieldsDoor=$('fields-door'),fieldsLevel=S.catalog.fields?.min_level;fieldsDoor.hidden=!S.catalog.fields;fieldsDoor.setAttribute('aria-label',[own()?'Поля':'Поля · Вернуться к своим полям',fieldsLevel&&S.me.level<fieldsLevel?`Откроется на ${fieldsLevel} уровне`:''].filter(Boolean).join(' · '));$('object-list-button').textContent='Список объектов';
}
// Farm menu (E8, UI_RULES §6.1): one list of five sections, the only way to every place of the farm. On a PC it is the
// permanent left column (#rail); on a phone the same list is a bottom sheet behind «Меню» next to «Собрать урожай».
const phoneLayout=()=>matchMedia('(max-width:850px)').matches;
let farmMenuOpen=false,menuSignature='';
// Facts for status lines and counters: only what S.me already says, nothing guessed.
function navFacts(){
 if(!S.me||!S.catalog)return {};
 const t=now(),me=S.me,objs=me.objects||[],work=objs.filter(o=>['workshops','animals'].includes(categoryOf(o,S.catalog)));
 const states=work.map(o=>[o,readyInfo(o,t,S.catalog).state]),ready=states.filter(([,st])=>st==='ready').map(([o])=>o),busy=states.filter(([,st])=>st==='busy').length;
 const step=S.catalog.land?.steps?.find(x=>x.size===me.size+2),trips=me.trips||[],tripsOf=kind=>trips.filter(x=>tripCategory(x)===kind);
 const goods=Object.values(me.inventory||{}).reduce((n,q)=>n+(q>0?q:0),0),fieldsLevel=S.catalog.fields?.min_level,plantationsLevel=plantationLevel();
 const cf=coopFacts(me.cooperative,me.level,t);   // «Кооператив»: its menu line, badge and lock (coop_view.js)
 const kf=kombinatFacts(me.kombinat,S.catalog.kombinat,me.level,t,me.inventory);   // «Заводская слобода» (kombinat_view.js)
 return {coopStatus:cf.status,coopBadge:cf.badge,coopLocked:cf.locked,kombinatStatus:kf.status,kombinatLocked:kf.locked,orders:(me.orders||[]).length,ordersReady:(me.orders||[]).filter(o=>enough(o.needs)).length,goods,
  size:me.size,canExpand:!!step&&me.level>=step.level&&me.coins>=step.cost,
  workshopsReady:ready.length,readyWorkshop:ready[0]?objName(ready[0]):'',workshopsBusy:busy,
  saplings:ORCH.pendingCount(ORCH.view(me),me,S.catalog),trees:objs.filter(o=>o.type==='tree').length,
  forestBusy:tripsOf('forest').length,forestReady:tripsOf('forest').some(x=>x.ready_at<=t),lakeBusy:tripsOf('fishing').length,lakeReady:tripsOf('fishing').some(x=>x.ready_at<=t),
  fieldsLocked:fieldsLevel&&me.level<fieldsLevel?fieldsLevel:0,
  plantations:!!plantationsLevel,plantationsLocked:plantationsLevel&&me.level<plantationsLevel?plantationsLevel:0,
  plantationHectares:me.plantations?.length||0,tavern:me.village_build?.tavern?'Игривая кобыла':'',
  requests:FRIEND_REQUESTS.count(),festival:festivalTab()?festivalStatus(festivalView()):'',farmRewards:farmRewards().length,
  secretsFound:(me.secrets||[]).length,secretsTotal:Object.keys(S.catalog.secrets||{}).length,
  dyeworks:!!me.dyeworks,dyeLearned:me.dyeworks?dyeRecipes().length:0,
  calling:!!me.callings?.open,callingTitle:me.callings?.title||'',callingWait:callingWaits(me.callings),
  expeditionsBusy:tripsOf('expedition').length+tripsOf('land').length,expeditionsReady:[...tripsOf('expedition'),...tripsOf('land')].some(x=>x.ready_at<=t),
  expeditionsLocked:me.level<expeditionLevel()?expeditionLevel():0,caravanInvite:me.expeditions?.caravan?.role==='guest'?1:0,packTurn:me.trips.filter(x=>packMyTurn(x,t)).length};
}
const FOREST_CARD_ART='<circle cx="126" cy="14" r="9" fill="#f7d579" opacity=".8"/><path d="M0 42 30 17l30 28 32-32 41 38 27-19v36H0Z" fill="#94b58b"/><path d="m0 53 34-23 34 28 34-30 58 36v18H0Z" fill="#668e67"/><path d="M77 68c-3-13 8-16 6-25-1-5-8-9-5-16 8 5 13 10 13 17 0 8-8 11-5 24Z" fill="#e6d4a0"/><path d="M77 68c-2-10 7-13 8-18 2 5-3 9-2 18" fill="#f6e7bd"/><g fill="#456d54"><path d="m18 54 13-32 13 32Zm9 8 13-34 14 34Zm78-14 14-34 14 34Zm-8 10 12-30 13 30Zm43 1 10-25 11 25Z"/></g><g fill="#7f9e69"><circle cx="11" cy="57" r="9"/><circle cx="152" cy="49" r="11"/><circle cx="61" cy="47" r="8"/></g><g fill="#f5d889"><circle cx="56" cy="60" r="1.7"/><circle cx="66" cy="55" r="1.4"/><circle cx="20" cy="64" r="1.5"/></g>';
// «Экспедиции»: vector from scripts/art/village/expedition_card.js (build_expedition_card.py prints it with the review).
const EXPEDITION_CARD_ART='<defs><linearGradient id="expedition0" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="40"><stop offset="0" stop-color="#d6e4da"/><stop offset="0.6" stop-color="#f1e2bd"/><stop offset="1" stop-color="#f6d9a8"/></linearGradient></defs><path d="M0 0L160 0L160 68L0 68Z" fill="url(#expedition0)"/><path d="M106 27A15 15 0 1 0 136 27A15 15 0 1 0 106 27Z" fill="#fae9b8"/><path d="M111 27A10 10 0 1 0 131 27A10 10 0 1 0 111 27Z" fill="#f7d579"/><path d="M78 34L96 20L106 26L116 18L131 29L142 22L160 31L160 40L78 40Z" fill="#b9c5bb"/><path d="M96 36L108 28L118 33L128 27L140 34L160 30L160 42L96 42Z" fill="#a6b8a8"/><path d="M0 35Q30 31 62 35Q96 39 128 36Q150 34 160 35L160 68L0 68Z" fill="#c9cf98"/><path d="M6 40Q24 20 46 39Z" fill="#a8b884"/><path d="M14 40Q26 28 34 33Q40 36 46 40Z" fill="#b5c38f"/><path d="M23.5 25A1.5 1.6 0 1 0 26.5 25A1.5 1.6 0 1 0 23.5 25Z" fill="#8d8678"/><path d="M23.4 26.4L26.6 26.4L27.2 31L22.8 31Z" fill="#8d8678"/><path d="M56 36L56 31" fill="none" stroke="#7e6a52" stroke-width="1" stroke-linecap="round"/><path d="M52 29.5A4 3 0 1 0 60 29.5A4 3 0 1 0 52 29.5Z" fill="#8fa476"/><path d="M74 39.4Q112 33.4 160 38.4L160 40Q112 35 70 41Z" fill="#a9c387"/><path d="M70 41Q112 35 160 40L160 42.1Q112 37.1 66 43.1Z" fill="#dcc463"/><path d="M75.25 41.84A0.75 0.5 0 1 0 76.75 41.84A0.75 0.5 0 1 0 75.25 41.84Z" fill="#c9ae4c"/><path d="M85.25 41.49A0.75 0.5 0 1 0 86.75 41.49A0.75 0.5 0 1 0 85.25 41.49Z" fill="#c9ae4c"/><path d="M95.25 41.14A0.75 0.5 0 1 0 96.75 41.14A0.75 0.5 0 1 0 95.25 41.14Z" fill="#c9ae4c"/><path d="M105.25 40.79A0.75 0.5 0 1 0 106.75 40.79A0.75 0.5 0 1 0 105.25 40.79Z" fill="#c9ae4c"/><path d="M115.25 40.44A0.75 0.5 0 1 0 116.75 40.44A0.75 0.5 0 1 0 115.25 40.44Z" fill="#c9ae4c"/><path d="M125.25 40.09A0.75 0.5 0 1 0 126.75 40.09A0.75 0.5 0 1 0 125.25 40.09Z" fill="#c9ae4c"/><path d="M135.25 39.74A0.75 0.5 0 1 0 136.75 39.74A0.75 0.5 0 1 0 135.25 39.74Z" fill="#c9ae4c"/><path d="M145.25 39.39A0.75 0.5 0 1 0 146.75 39.39A0.75 0.5 0 1 0 145.25 39.39Z" fill="#c9ae4c"/><path d="M155.25 39.04A0.75 0.5 0 1 0 156.75 39.04A0.75 0.5 0 1 0 155.25 39.04Z" fill="#c9ae4c"/><path d="M66 43.1Q112 37.1 160 42.1L160 44.7Q112 39.7 62 45.7Z" fill="#a9c387"/><path d="M71.1 44.19A0.9 0.6 0 1 0 72.9 44.19A0.9 0.6 0 1 0 71.1 44.19Z" fill="#93ad73"/><path d="M81.1 43.84A0.9 0.6 0 1 0 82.9 43.84A0.9 0.6 0 1 0 81.1 43.84Z" fill="#93ad73"/><path d="M91.1 43.49A0.9 0.6 0 1 0 92.9 43.49A0.9 0.6 0 1 0 91.1 43.49Z" fill="#93ad73"/><path d="M101.1 43.14A0.9 0.6 0 1 0 102.9 43.14A0.9 0.6 0 1 0 101.1 43.14Z" fill="#93ad73"/><path d="M111.1 42.79A0.9 0.6 0 1 0 112.9 42.79A0.9 0.6 0 1 0 111.1 42.79Z" fill="#93ad73"/><path d="M121.1 42.44A0.9 0.6 0 1 0 122.9 42.44A0.9 0.6 0 1 0 121.1 42.44Z" fill="#93ad73"/><path d="M131.1 42.09A0.9 0.6 0 1 0 132.9 42.09A0.9 0.6 0 1 0 131.1 42.09Z" fill="#93ad73"/><path d="M141.1 41.74A0.9 0.6 0 1 0 142.9 41.74A0.9 0.6 0 1 0 141.1 41.74Z" fill="#93ad73"/><path d="M151.1 41.39A0.9 0.6 0 1 0 152.9 41.39A0.9 0.6 0 1 0 151.1 41.39Z" fill="#93ad73"/><path d="M62 45.7Q112 39.7 160 44.7L160 47.8Q112 42.8 58 48.8Z" fill="#c98a74"/><path d="M66.95 47.04A1.05 0.7 0 1 0 69.05 47.04A1.05 0.7 0 1 0 66.95 47.04Z" fill="#b37462"/><path d="M76.95 46.69A1.05 0.7 0 1 0 79.05 46.69A1.05 0.7 0 1 0 76.95 46.69Z" fill="#b37462"/><path d="M86.95 46.34A1.05 0.7 0 1 0 89.05 46.34A1.05 0.7 0 1 0 86.95 46.34Z" fill="#b37462"/><path d="M96.95 45.99A1.05 0.7 0 1 0 99.05 45.99A1.05 0.7 0 1 0 96.95 45.99Z" fill="#b37462"/><path d="M106.95 45.64A1.05 0.7 0 1 0 109.05 45.64A1.05 0.7 0 1 0 106.95 45.64Z" fill="#b37462"/><path d="M116.95 45.29A1.05 0.7 0 1 0 119.05 45.29A1.05 0.7 0 1 0 116.95 45.29Z" fill="#b37462"/><path d="M126.95 44.94A1.05 0.7 0 1 0 129.05 44.94A1.05 0.7 0 1 0 126.95 44.94Z" fill="#b37462"/><path d="M136.95 44.59A1.05 0.7 0 1 0 139.05 44.59A1.05 0.7 0 1 0 136.95 44.59Z" fill="#b37462"/><path d="M146.95 44.24A1.05 0.7 0 1 0 149.05 44.24A1.05 0.7 0 1 0 146.95 44.24Z" fill="#b37462"/><path d="M58 48.8Q112 42.8 160 47.8L160 51.4Q112 46.4 54 52.4Z" fill="#b3a3c6"/><path d="M62.8 50.39A1.2 0.8 0 1 0 65.2 50.39A1.2 0.8 0 1 0 62.8 50.39Z" fill="#9d8db3"/><path d="M72.8 50.04A1.2 0.8 0 1 0 75.2 50.04A1.2 0.8 0 1 0 72.8 50.04Z" fill="#9d8db3"/><path d="M82.8 49.69A1.2 0.8 0 1 0 85.2 49.69A1.2 0.8 0 1 0 82.8 49.69Z" fill="#9d8db3"/><path d="M92.8 49.34A1.2 0.8 0 1 0 95.2 49.34A1.2 0.8 0 1 0 92.8 49.34Z" fill="#9d8db3"/><path d="M102.8 48.99A1.2 0.8 0 1 0 105.2 48.99A1.2 0.8 0 1 0 102.8 48.99Z" fill="#9d8db3"/><path d="M112.8 48.64A1.2 0.8 0 1 0 115.2 48.64A1.2 0.8 0 1 0 112.8 48.64Z" fill="#9d8db3"/><path d="M122.8 48.29A1.2 0.8 0 1 0 125.2 48.29A1.2 0.8 0 1 0 122.8 48.29Z" fill="#9d8db3"/><path d="M132.8 47.94A1.2 0.8 0 1 0 135.2 47.94A1.2 0.8 0 1 0 132.8 47.94Z" fill="#9d8db3"/><path d="M142.8 47.59A1.2 0.8 0 1 0 145.2 47.59A1.2 0.8 0 1 0 142.8 47.59Z" fill="#9d8db3"/><path d="M54 52.4Q112 46.4 160 51.4L160 55.5Q112 50.5 50 56.5Z" fill="#dcc463"/><path d="M58.65 54.24A1.35 0.9 0 1 0 61.35 54.24A1.35 0.9 0 1 0 58.65 54.24Z" fill="#c9ae4c"/><path d="M68.65 53.89A1.35 0.9 0 1 0 71.35 53.89A1.35 0.9 0 1 0 68.65 53.89Z" fill="#c9ae4c"/><path d="M78.65 53.54A1.35 0.9 0 1 0 81.35 53.54A1.35 0.9 0 1 0 78.65 53.54Z" fill="#c9ae4c"/><path d="M88.65 53.19A1.35 0.9 0 1 0 91.35 53.19A1.35 0.9 0 1 0 88.65 53.19Z" fill="#c9ae4c"/><path d="M98.65 52.84A1.35 0.9 0 1 0 101.35 52.84A1.35 0.9 0 1 0 98.65 52.84Z" fill="#c9ae4c"/><path d="M108.65 52.49A1.35 0.9 0 1 0 111.35 52.49A1.35 0.9 0 1 0 108.65 52.49Z" fill="#c9ae4c"/><path d="M118.65 52.14A1.35 0.9 0 1 0 121.35 52.14A1.35 0.9 0 1 0 118.65 52.14Z" fill="#c9ae4c"/><path d="M128.65 51.79A1.35 0.9 0 1 0 131.35 51.79A1.35 0.9 0 1 0 128.65 51.79Z" fill="#c9ae4c"/><path d="M138.65 51.44A1.35 0.9 0 1 0 141.35 51.44A1.35 0.9 0 1 0 138.65 51.44Z" fill="#c9ae4c"/><path d="M0 50Q40 44 80 50Q120 58 160 54L160 68L0 68Z" fill="#ddcd93"/><path d="M44 68Q56 56 84 50Q110 43 128 38L131 37.5Q112 45 90 52Q70 59 64 68Z" fill="#efe3bd"/><path d="M52 68Q62 58 86 51Q110 44 129 38" fill="none" stroke="#d8c992" stroke-width="0.6" stroke-linecap="round"/><path d="M-4 -2Q-4 -7.5 0 -7.5Q4 -7.5 4 -2Z" fill="#e9dfc4" transform="matrix(0.55 0 0 0.55 119.5 41.4)"/><path d="M-4.4 -2.4L4.4 -2.4L4 -0.8L-4 -0.8Z" fill="#8a6a45" transform="matrix(0.55 0 0 0.55 119.5 41.4)"/><path d="M-3.8 0A1.4 1.4 0 1 0 -1 0A1.4 1.4 0 1 0 -3.8 0Z" fill="#57695b" transform="matrix(0.55 0 0 0.55 119.5 41.4)"/><path d="M1 0A1.4 1.4 0 1 0 3.8 0A1.4 1.4 0 1 0 1 0Z" fill="#57695b" transform="matrix(0.55 0 0 0.55 119.5 41.4)"/><path d="M4.4 -2.6A2.6 2 0 1 0 9.6 -2.6A2.6 2 0 1 0 4.4 -2.6Z" fill="#72624f" transform="matrix(0.55 0 0 0.55 119.5 41.4)"/><path d="M4 -1.6L5.4 -2.2" fill="none" stroke="#8a6a45" stroke-width="0.8" stroke-linecap="round" transform="matrix(0.55 0 0 0.55 119.5 41.4)"/><path d="M-4 -2Q-4 -7.5 0 -7.5Q4 -7.5 4 -2Z" fill="#e9dfc4" transform="matrix(0.48 0 0 0.48 124.4 39.8)"/><path d="M-4.4 -2.4L4.4 -2.4L4 -0.8L-4 -0.8Z" fill="#8a6a45" transform="matrix(0.48 0 0 0.48 124.4 39.8)"/><path d="M-3.8 0A1.4 1.4 0 1 0 -1 0A1.4 1.4 0 1 0 -3.8 0Z" fill="#57695b" transform="matrix(0.48 0 0 0.48 124.4 39.8)"/><path d="M1 0A1.4 1.4 0 1 0 3.8 0A1.4 1.4 0 1 0 1 0Z" fill="#57695b" transform="matrix(0.48 0 0 0.48 124.4 39.8)"/><path d="M4.4 -2.6A2.6 2 0 1 0 9.6 -2.6A2.6 2 0 1 0 4.4 -2.6Z" fill="#72624f" transform="matrix(0.48 0 0 0.48 124.4 39.8)"/><path d="M4 -1.6L5.4 -2.2" fill="none" stroke="#8a6a45" stroke-width="0.8" stroke-linecap="round" transform="matrix(0.48 0 0 0.48 124.4 39.8)"/><path d="M-4 -2Q-4 -7.5 0 -7.5Q4 -7.5 4 -2Z" fill="#e9dfc4" transform="matrix(0.42 0 0 0.42 128.6 38.5)"/><path d="M-4.4 -2.4L4.4 -2.4L4 -0.8L-4 -0.8Z" fill="#8a6a45" transform="matrix(0.42 0 0 0.42 128.6 38.5)"/><path d="M-3.8 0A1.4 1.4 0 1 0 -1 0A1.4 1.4 0 1 0 -3.8 0Z" fill="#57695b" transform="matrix(0.42 0 0 0.42 128.6 38.5)"/><path d="M1 0A1.4 1.4 0 1 0 3.8 0A1.4 1.4 0 1 0 1 0Z" fill="#57695b" transform="matrix(0.42 0 0 0.42 128.6 38.5)"/><path d="M4.4 -2.6A2.6 2 0 1 0 9.6 -2.6A2.6 2 0 1 0 4.4 -2.6Z" fill="#72624f" transform="matrix(0.42 0 0 0.42 128.6 38.5)"/><path d="M4 -1.6L5.4 -2.2" fill="none" stroke="#8a6a45" stroke-width="0.8" stroke-linecap="round" transform="matrix(0.42 0 0 0.42 128.6 38.5)"/><path d="M30 61L30 48" fill="none" stroke="#8a6a45" stroke-width="1.4" stroke-linecap="round"/><path d="M30 49L38 49L40.5 50.8L38 52.6L30 52.6Z" fill="#d8b886"/><path d="M31.6 50.8L37.6 50.8" fill="none" stroke="#a88a5c" stroke-width="0.7" stroke-linecap="round"/><path d="M-24 0A26 3.5 0 1 0 28 0A26 3.5 0 1 0 -24 0Z" fill="#41623517" transform="matrix(1 0 0 1 64 59)"/><path d="M-14 -9L10 -9L9 -3L-13 -3Z" fill="#a47544" transform="matrix(1 0 0 1 64 59)"/><path d="M-13 -6L9 -6" fill="none" stroke="#8a6a45" stroke-width="1" stroke-linecap="round" transform="matrix(1 0 0 1 64 59)"/><path d="M-14 -9Q-14 -26 -2 -26Q10 -26 10 -9Z" fill="#f1e6c9" transform="matrix(1 0 0 1 64 59)"/><path d="M-12.6 -9Q-12.6 -21.5 -10.1 -23.6Q-7.6 -21.5 -7.6 -9Z" fill="#5f6c94" transform="matrix(1 0 0 1 64 59)"/><path d="M-4.6 -9Q-4.6 -21.5 -2.1 -23.6Q0.4 -21.5 0.4 -9Z" fill="#b8574c" transform="matrix(1 0 0 1 64 59)"/><path d="M3.4 -9Q3.4 -21.5 6 -23.6Q8.6 -21.5 8.6 -9Z" fill="#e2b04a" transform="matrix(1 0 0 1 64 59)"/><path d="M-18.9 -11A2.4 2.1 0 1 0 -14.1 -11A2.4 2.1 0 1 0 -18.9 -11Z" fill="#e6dcc0" transform="matrix(1 0 0 1 64 59)"/><path d="M-21 -8.4A2.4 2.1 0 1 0 -16.2 -8.4A2.4 2.1 0 1 0 -21 -8.4Z" fill="#5f6c94" transform="matrix(1 0 0 1 64 59)"/><path d="M-17.8 -7.4A2.4 2.1 0 1 0 -13 -7.4A2.4 2.1 0 1 0 -17.8 -7.4Z" fill="#b8574c" transform="matrix(1 0 0 1 64 59)"/><path d="M-13.4 -2A4.4 4.4 0 1 0 -4.6 -2A4.4 4.4 0 1 0 -13.4 -2Z" fill="#57695b" transform="matrix(1 0 0 1 64 59)"/><path d="M-11 -2A2 2 0 1 0 -7 -2A2 2 0 1 0 -11 -2Z" fill="#d6d1ab" transform="matrix(1 0 0 1 64 59)"/><path d="M-11.2 -2L-6.8 -2" fill="none" stroke="#91a082" stroke-width="1" stroke-linecap="round" transform="matrix(1 0 0 1 64 59)"/><path d="M0.6 -2A4.4 4.4 0 1 0 9.4 -2A4.4 4.4 0 1 0 0.6 -2Z" fill="#57695b" transform="matrix(1 0 0 1 64 59)"/><path d="M3 -2A2 2 0 1 0 7 -2A2 2 0 1 0 3 -2Z" fill="#d6d1ab" transform="matrix(1 0 0 1 64 59)"/><path d="M2.8 -2L7.2 -2" fill="none" stroke="#91a082" stroke-width="1" stroke-linecap="round" transform="matrix(1 0 0 1 64 59)"/><path d="M9 -6L15 -7" fill="none" stroke="#8a6a45" stroke-width="1.4" stroke-linecap="round" transform="matrix(1 0 0 1 64 59)"/><path d="M-16 4A22 7 0 1 0 28 4A22 7 0 1 0 -16 4Z" fill="#41623517" transform="matrix(0.36 0 0 0.36 85 57.8)"/><path d="M-13 -5L-13 5" fill="none" stroke="#675846" stroke-width="4" stroke-linecap="round" transform="matrix(0.36 0 0 0.36 85 57.8)"/><path d="M-7 -5L-7 5" fill="none" stroke="#675846" stroke-width="4" stroke-linecap="round" transform="matrix(0.36 0 0 0.36 85 57.8)"/><path d="M7 -5L7 5" fill="none" stroke="#675846" stroke-width="4" stroke-linecap="round" transform="matrix(0.36 0 0 0.36 85 57.8)"/><path d="M13 -5L13 5" fill="none" stroke="#675846" stroke-width="4" stroke-linecap="round" transform="matrix(0.36 0 0 0.36 85 57.8)"/><path d="M-25 -13A23 14 0 1 0 21 -13A23 14 0 1 0 -25 -13Z" fill="#8e7962" transform="matrix(0.36 0 0 0.36 85 57.8)"/><path d="M-23 -9A3 11 0 1 0 -17 -9A3 11 0 1 0 -23 -9Z" fill="#9b856c" transform="matrix(0.36 0 0 0.36 85 57.8)"/><path d="M-18 -9A3 11 0 1 0 -12 -9A3 11 0 1 0 -18 -9Z" fill="#9b856c" transform="matrix(0.36 0 0 0.36 85 57.8)"/><path d="M-13 -9A3 11 0 1 0 -7 -9A3 11 0 1 0 -13 -9Z" fill="#9b856c" transform="matrix(0.36 0 0 0.36 85 57.8)"/><path d="M-8 -9A3 11 0 1 0 -2 -9A3 11 0 1 0 -8 -9Z" fill="#9b856c" transform="matrix(0.36 0 0 0.36 85 57.8)"/><path d="M-3 -9A3 11 0 1 0 3 -9A3 11 0 1 0 -3 -9Z" fill="#9b856c" transform="matrix(0.36 0 0 0.36 85 57.8)"/><path d="M2 -9A3 11 0 1 0 8 -9A3 11 0 1 0 2 -9Z" fill="#9b856c" transform="matrix(0.36 0 0 0.36 85 57.8)"/><path d="M7 -9A3 11 0 1 0 13 -9A3 11 0 1 0 7 -9Z" fill="#9b856c" transform="matrix(0.36 0 0 0.36 85 57.8)"/><path d="M12 -9A3 11 0 1 0 18 -9A3 11 0 1 0 12 -9Z" fill="#9b856c" transform="matrix(0.36 0 0 0.36 85 57.8)"/><path d="M10 -13A9 10 0 1 0 28 -13A9 10 0 1 0 10 -13Z" fill="#72624f" transform="matrix(0.36 0 0 0.36 85 57.8)"/><path d="M17 -9A6 4 0 1 0 29 -9A6 4 0 1 0 17 -9Z" fill="#b6a28a" transform="matrix(0.36 0 0 0.36 85 57.8)"/><path d="M11 -21L6 -25" fill="none" stroke="#e0d3b6" stroke-width="2.5" stroke-linecap="round" transform="matrix(0.36 0 0 0.36 85 57.8)"/><path d="M6 -25L7 -30" fill="none" stroke="#e0d3b6" stroke-width="2" stroke-linecap="round" transform="matrix(0.36 0 0 0.36 85 57.8)"/><path d="M23 -21L28 -25" fill="none" stroke="#e0d3b6" stroke-width="2.5" stroke-linecap="round" transform="matrix(0.36 0 0 0.36 85 57.8)"/><path d="M28 -25L27 -30" fill="none" stroke="#e0d3b6" stroke-width="2" stroke-linecap="round" transform="matrix(0.36 0 0 0.36 85 57.8)"/><path d="M21 -16A1 1 0 1 0 23 -16A1 1 0 1 0 21 -16Z" fill="#353e32" transform="matrix(0.36 0 0 0.36 85 57.8)"/><path d="M6.4 68Q3.3 60.8 0.2 56" fill="none" stroke="#f4f1e1" stroke-width="0.7" stroke-linecap="round"/><path d="M7.2 68Q4.9 60.8 2.6 56" fill="none" stroke="#f4f1e1" stroke-width="0.7" stroke-linecap="round"/><path d="M8 68Q6.5 60.8 5 56" fill="none" stroke="#f4f1e1" stroke-width="0.7" stroke-linecap="round"/><path d="M8.8 68Q8.1 60.8 7.4 56" fill="none" stroke="#f4f1e1" stroke-width="0.7" stroke-linecap="round"/><path d="M9.6 68Q9.7 60.8 9.8 56" fill="none" stroke="#f4f1e1" stroke-width="0.7" stroke-linecap="round"/><path d="M14.4 68Q13.8 62.6 13.2 59" fill="none" stroke="#f4f1e1" stroke-width="0.7" stroke-linecap="round"/><path d="M15.2 68Q15.4 62.6 15.6 59" fill="none" stroke="#f4f1e1" stroke-width="0.7" stroke-linecap="round"/><path d="M16 68Q17 62.6 18 59" fill="none" stroke="#f4f1e1" stroke-width="0.7" stroke-linecap="round"/><path d="M16.8 68Q18.6 62.6 20.4 59" fill="none" stroke="#f4f1e1" stroke-width="0.7" stroke-linecap="round"/><path d="M17.6 68Q20.2 62.6 22.8 59" fill="none" stroke="#f4f1e1" stroke-width="0.7" stroke-linecap="round"/><path d="M144.4 68Q144.3 60.2 144.2 55" fill="none" stroke="#f4f1e1" stroke-width="0.7" stroke-linecap="round"/><path d="M145.2 68Q145.9 60.2 146.6 55" fill="none" stroke="#f4f1e1" stroke-width="0.7" stroke-linecap="round"/><path d="M146 68Q147.5 60.2 149 55" fill="none" stroke="#f4f1e1" stroke-width="0.7" stroke-linecap="round"/><path d="M146.8 68Q149.1 60.2 151.4 55" fill="none" stroke="#f4f1e1" stroke-width="0.7" stroke-linecap="round"/><path d="M147.6 68Q150.7 60.2 153.8 55" fill="none" stroke="#f4f1e1" stroke-width="0.7" stroke-linecap="round"/><path d="M152.4 68Q149.8 62 147.2 58" fill="none" stroke="#f4f1e1" stroke-width="0.7" stroke-linecap="round"/><path d="M153.2 68Q151.4 62 149.6 58" fill="none" stroke="#f4f1e1" stroke-width="0.7" stroke-linecap="round"/><path d="M154 68Q153 62 152 58" fill="none" stroke="#f4f1e1" stroke-width="0.7" stroke-linecap="round"/><path d="M154.8 68Q154.6 62 154.4 58" fill="none" stroke="#f4f1e1" stroke-width="0.7" stroke-linecap="round"/><path d="M155.6 68Q156.2 62 156.8 58" fill="none" stroke="#f4f1e1" stroke-width="0.7" stroke-linecap="round"/><path d="M98.4 68Q97.8 63.2 97.2 60" fill="none" stroke="#f4f1e1" stroke-width="0.7" stroke-linecap="round"/><path d="M99.2 68Q99.4 63.2 99.6 60" fill="none" stroke="#f4f1e1" stroke-width="0.7" stroke-linecap="round"/><path d="M100 68Q101 63.2 102 60" fill="none" stroke="#f4f1e1" stroke-width="0.7" stroke-linecap="round"/><path d="M100.8 68Q102.6 63.2 104.4 60" fill="none" stroke="#f4f1e1" stroke-width="0.7" stroke-linecap="round"/><path d="M101.6 68Q104.2 63.2 106.8 60" fill="none" stroke="#f4f1e1" stroke-width="0.7" stroke-linecap="round"/><path d="M24 68L24 61" fill="none" stroke="#6f8fa3" stroke-width="1.2" stroke-linecap="round"/><path d="M21.2 60A1.2 1.2 0 1 0 23.6 60A1.2 1.2 0 1 0 21.2 60Z" fill="#e8c64a"/><path d="M22.8 58.6A1.2 1.2 0 1 0 25.2 58.6A1.2 1.2 0 1 0 22.8 58.6Z" fill="#e8c64a"/><path d="M24.4 60A1.2 1.2 0 1 0 26.8 60A1.2 1.2 0 1 0 24.4 60Z" fill="#e8c64a"/><path d="M28 67L28 60" fill="none" stroke="#6f8fa3" stroke-width="1.2" stroke-linecap="round"/><path d="M25.2 59A1.2 1.2 0 1 0 27.6 59A1.2 1.2 0 1 0 25.2 59Z" fill="#e8c64a"/><path d="M26.8 57.6A1.2 1.2 0 1 0 29.2 57.6A1.2 1.2 0 1 0 26.8 57.6Z" fill="#e8c64a"/><path d="M28.4 59A1.2 1.2 0 1 0 30.8 59A1.2 1.2 0 1 0 28.4 59Z" fill="#e8c64a"/><path d="M136 68L136 60" fill="none" stroke="#7f9a6a" stroke-width="1" stroke-linecap="round"/><path d="M133.8 65L138.2 64" fill="none" stroke="#8fae6f" stroke-width="1" stroke-linecap="round"/><path d="M133.8 62L138.2 61" fill="none" stroke="#8fae6f" stroke-width="1" stroke-linecap="round"/><path d="M136.5 59.4A0.9 0.9 0 1 0 138.3 59.4A0.9 0.9 0 1 0 136.5 59.4Z" fill="#b8574c"/><path d="M133.9 60.6A0.9 0.9 0 1 0 135.7 60.6A0.9 0.9 0 1 0 133.9 60.6Z" fill="#b8574c"/><path d="M140 67L140 59" fill="none" stroke="#7f9a6a" stroke-width="1" stroke-linecap="round"/><path d="M137.8 64L142.2 63" fill="none" stroke="#8fae6f" stroke-width="1" stroke-linecap="round"/><path d="M137.8 61L142.2 60" fill="none" stroke="#8fae6f" stroke-width="1" stroke-linecap="round"/><path d="M140.5 58.4A0.9 0.9 0 1 0 142.3 58.4A0.9 0.9 0 1 0 140.5 58.4Z" fill="#b8574c"/><path d="M137.9 59.6A0.9 0.9 0 1 0 139.7 59.6A0.9 0.9 0 1 0 137.9 59.6Z" fill="#b8574c"/>';
// E17: owner-approved vector from scripts/art/village/fields_card.js (scene_expansion.vehicle).
const FIELDS_CARD_ART="<path d=\"M0 0L160 0L160 68L0 68Z\" fill=\"#dce8c9\"/><path d=\"M124 13A8 8 0 1 0 140 13A8 8 0 1 0 124 13Z\" fill=\"#f7d579\"/><path d=\"M0 32L35 27L85 26L125 29L160 26L160 68L0 68Z\" fill=\"#a9c597\"/><path d=\"M34 32L52 31L30 68L-8 68Z\" fill=\"#dcbf6c\"/><path d=\"M43 34L11 66\" fill=\"none\" stroke=\"#c4a14f\" stroke-width=\"1\" stroke-linecap=\"round\"/><path d=\"M52 32L72 31L67 68L30 68Z\" fill=\"#9fbf6e\"/><path d=\"M62 34L48.5 66\" fill=\"none\" stroke=\"#86a95e\" stroke-width=\"1\" stroke-linecap=\"round\"/><path d=\"M72 32L92 31L104 68L67 68Z\" fill=\"#e3c873\"/><path d=\"M82 34L85.5 66\" fill=\"none\" stroke=\"#c4a14f\" stroke-width=\"1\" stroke-linecap=\"round\"/><path d=\"M92 32L113 31L140 68L104 68Z\" fill=\"#a8c475\"/><path d=\"M102.5 34L122 66\" fill=\"none\" stroke=\"#86a95e\" stroke-width=\"1\" stroke-linecap=\"round\"/><path d=\"M113 32L136 31L171 68L140 68Z\" fill=\"#dcbf6c\"/><path d=\"M124.5 34L155.5 66\" fill=\"none\" stroke=\"#c4a14f\" stroke-width=\"1\" stroke-linecap=\"round\"/><path d=\"M0 36L160 34\" fill=\"none\" stroke=\"#9e8a60\" stroke-width=\"1.4\" stroke-linecap=\"round\"/><path d=\"M14 32L14 39\" fill=\"none\" stroke=\"#a89063\" stroke-width=\"1.8\" stroke-linecap=\"round\"/><path d=\"M44 32L44 39\" fill=\"none\" stroke=\"#a89063\" stroke-width=\"1.8\" stroke-linecap=\"round\"/><path d=\"M74 32L74 39\" fill=\"none\" stroke=\"#a89063\" stroke-width=\"1.8\" stroke-linecap=\"round\"/><path d=\"M134 32L134 39\" fill=\"none\" stroke=\"#a89063\" stroke-width=\"1.8\" stroke-linecap=\"round\"/><path d=\"M151 32L151 39\" fill=\"none\" stroke=\"#a89063\" stroke-width=\"1.8\" stroke-linecap=\"round\"/><path d=\"M-22 3A28 9 0 1 0 34 3A28 9 0 1 0 -22 3Z\" fill=\"#41623517\" transform=\"matrix(0.59 0 0 0.59 105 55)\"/><path d=\"M-18 -22L12 -22Q17 -22 17 -17L17 -7Q17 -2 12 -2L-18 -2Q-23 -2 -23 -7L-23 -17Q-23 -22 -18 -22Z\" fill=\"#86a97c\" transform=\"matrix(0.59 0 0 0.59 105 55)\"/><path d=\"M-16 -43L-1 -43Q3 -43 3 -39L3 -23Q3 -19 -1 -19L-16 -19Q-20 -19 -20 -23L-20 -39Q-20 -43 -16 -43Z\" fill=\"#e0dfbd\" transform=\"matrix(0.59 0 0 0.59 105 55)\"/><path d=\"M-14 -40L-2 -40Q0 -40 0 -38L0 -25Q0 -23 -2 -23L-14 -23Q-16 -23 -16 -25L-16 -38Q-16 -40 -14 -40Z\" fill=\"#8db5b1\" transform=\"matrix(0.59 0 0 0.59 105 55)\"/><path d=\"M-22 -45L5 -45Q7 -45 7 -43L7 -42Q7 -40 5 -40L-22 -40Q-24 -40 -24 -42L-24 -43Q-24 -45 -22 -45Z\" fill=\"#61886a\" transform=\"matrix(0.59 0 0 0.59 105 55)\"/><path d=\"M7 -28L21 -28Q24 -28 24 -25L24 -18Q24 -15 21 -15L7 -15Q4 -15 4 -18L4 -25Q4 -28 7 -28Z\" fill=\"#aec29b\" transform=\"matrix(0.59 0 0 0.59 105 55)\"/><path d=\"M15 -29L15 -40\" fill=\"none\" stroke=\"#818775\" stroke-width=\"3\" stroke-linecap=\"round\" transform=\"matrix(0.59 0 0 0.59 105 55)\"/><path d=\"M14 -43L18 -43Q19 -43 19 -42L19 -40Q19 -39 18 -39L14 -39Q13 -39 13 -40L13 -42Q13 -43 14 -43Z\" fill=\"#6e7767\" transform=\"matrix(0.59 0 0 0.59 105 55)\"/><path d=\"M-25 -1A12 12 0 1 0 -1 -1A12 12 0 1 0 -25 -1Z\" fill=\"#57695b\" transform=\"matrix(0.59 0 0 0.59 105 55)\"/><path d=\"M-18.76 -1A5.76 5.76 0 1 0 -7.24 -1A5.76 5.76 0 1 0 -18.76 -1Z\" fill=\"#d6d1ab\" transform=\"matrix(0.59 0 0 0.59 105 55)\"/><path d=\"M-19 -1L-7 -1\" fill=\"none\" stroke=\"#91a082\" stroke-width=\"2\" stroke-linecap=\"round\" transform=\"matrix(0.59 0 0 0.59 105 55)\"/><path d=\"M12 -1A8 8 0 1 0 28 -1A8 8 0 1 0 12 -1Z\" fill=\"#57695b\" transform=\"matrix(0.59 0 0 0.59 105 55)\"/><path d=\"M16.16 -1A3.84 3.84 0 1 0 23.84 -1A3.84 3.84 0 1 0 16.16 -1Z\" fill=\"#d6d1ab\" transform=\"matrix(0.59 0 0 0.59 105 55)\"/><path d=\"M16 -1L24 -1\" fill=\"none\" stroke=\"#91a082\" stroke-width=\"2\" stroke-linecap=\"round\" transform=\"matrix(0.59 0 0 0.59 105 55)\"/>";
// «Праздник» line from the server view: the fair, the preparation, the next one, or the collection of past fairs.
function festivalStatus(v){const cur=v?.current,up=v?.upcoming;return cur?(cur.phase==='fair'?`${cur.name} · ярмарка`:`${cur.name} · подготовка`):up?.soon?`скоро: ${up.name}`:'прошлые ярмарки';}
function menuArt(id){
 if(id==='lake')return lakeDoorArt();
 if(id==='expeditions')return headerCardArt('menu-expeditions',EXPEDITION_CARD_ART);
 if(id==='plantations')return plantationArt('plantation-card','0 0 160 68','forest-door-art');
 if(id==='cooperative')return headerCardArt('menu-cooperative',COOP_CARD_ART);
 if(id==='kombinat')return headerCardArt('menu-kombinat',KOMBINAT_CARD_ART);
 return headerCardArt('menu-'+id,id==='forest'?FOREST_CARD_ART:FIELDS_CARD_ART);
}
function renderRail(){
 const rail=$('rail');if(!rail)return;
 const f=navFacts(),sections=NAV.menuSections(f),focused=rail.contains(document.activeElement)?document.activeElement.dataset.tab:null,scroll=rail.querySelector('.farm-menu-list')?.scrollTop||0;
 const head=el('div',null,'farm-menu-head');head.append(el('h2','Меню фермы'));
 const close=button(null,closeFarmMenu,'farm-menu-close');close.setAttribute('aria-label','Закрыть меню');close.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18"/></svg>';head.append(close);
 const list=el('div',null,'farm-menu-list'),away=!own();
 // At a neighbour's: every place of the menu is the player's own, so it says so instead of silently taking them home.
 let visitNote=null;
 if(away){   // the visit's own actions (help, pranks, gifts, shop) stay one tap away on a phone too
  visitNote=el('div',null,'farm-menu-visit');
  visitNote.append(button(`У соседа: ${S.farm?.name||'ферма'}`,()=>{closeFarmMenu();S.tab='neighbors';renderPanel();showPanel();},'primary wide'),el('p','Остальные пункты меню — твоей фермы: выбор вернёт тебя домой.'));
 }
 for(const s of sections){
  const sec=el('section',null,`farm-menu-section${s.art?' is-art':''}`),grid=el('div',null,'farm-menu-items');if(!s.art)grid.dataset.qwGroup='list';sec.dataset.section=s.id;sec.setAttribute('aria-label',s.title);
  if(s.art)grid.dataset.count=String(s.items.length);
  for(const it of s.items){
   const b=button(null,safe(()=>openMenuTab(it.id)),s.art?'farm-menu-item farm-menu-art':'farm-menu-item');b.dataset.tab=it.id;b.dataset.qwCrumb='menu-'+it.id;
   const active=it.id===S.tab;if(active)b.setAttribute('aria-current','page');b.classList.toggle('active',active);
   const copy=el('span',null,'farm-menu-copy');copy.append(el('strong',it.label));if(it.status)copy.append(el('small',it.status));
   if(s.art)b.append(menuArt(it.id),copy);else b.append(icon(it.icon),copy);
   if(it.badge){const n=el('b',it.badge>9?'9+':String(it.badge),'tab-badge');n.setAttribute('aria-hidden','true');b.append(n);}
   b.setAttribute('aria-label',[it.label,it.status,away?'вернёт на твою ферму':''].filter(Boolean).join(' · '));
   grid.append(b);
  }
  sec.append(el('h3',s.title,'farm-menu-title'),grid);list.append(sec);
 }
 list.append(el('p','Посадить и построить — в ленте внизу экрана. Настройки — ⚙.','farm-menu-foot'));
 rail.replaceChildren(...[head,visitNote,list].filter(Boolean));list.scrollTop=scroll;
 if(focused)rail.querySelector(`[data-tab="${focused}"]`)?.focus({preventScroll:true});
 menuSignature=menuSig(sections);syncMenuButton(f);syncNav();
}
function menuSig(sections){return JSON.stringify([sections,own()]);}
// Counters follow every refresh and poll, not only a tab change: the menu is redrawn only when a line, a counter or home/away changed.
function syncMenuBadges(){if(!S.me||!S.catalog)return;const f=navFacts();if(menuSig(NAV.menuSections(f))!==menuSignature)renderRail();else syncMenuButton(f);}
function syncMenuButton(f=navFacts()){
 const b=$('farm-menu-button');if(!b)return;const n=NAV.menuTotal(f);let badge=b.querySelector('.tab-badge');
 if(!n)badge?.remove();else{if(!badge){badge=el('b',null,'tab-badge');badge.setAttribute('aria-hidden','true');b.append(badge);}badge.textContent=n>9?'9+':String(n);}
 b.setAttribute('aria-label',n?`Меню фермы · ждут дела: ${n}`:'Меню фермы');b.setAttribute('aria-expanded',String(farmMenuOpen));
}
function openFarmMenu(){if(!S.me)return;cancelPlacement();closeCatalogIfOpen();farmMenuOpen=true;renderRail();document.body.classList.add('farm-menu-open');syncMenuButton();requestAnimationFrame(()=>$('rail').querySelector('.farm-menu-item')?.focus({preventScroll:true}));}
// Closing the sheet (✕, scrim, a chosen place) gives the focus back to «Меню», where it came from.
function closeFarmMenu(){if(!farmMenuOpen)return;const inside=$('rail')?.contains(document.activeElement);farmMenuOpen=false;document.body.classList.remove('farm-menu-open');syncMenuButton();if(inside)$('farm-menu-button')?.focus({preventScroll:true});}
// While the sheet is open, Tab and Shift+Tab stay inside it (same pattern as the shell sheets in qw-shell.js).
function trapFarmMenu(ev){
 if(!farmMenuOpen||ev.key!=='Tab')return;const rail=$('rail');
 const items=[...rail.querySelectorAll('button:not(:disabled)')].filter(n=>n.offsetParent!==null);if(!items.length)return;
 const first=items[0],last=items[items.length-1];
 if(!rail.contains(document.activeElement)){ev.preventDefault();first.focus();}
 else if(ev.shiftKey&&document.activeElement===first){ev.preventDefault();last.focus();}
 else if(!ev.shiftKey&&document.activeElement===last){ev.preventDefault();first.focus();}
}
async function openMenuTab(id){
 const wasOpen=farmMenuOpen;closeFarmMenu();if(!S.me)return;if(!own())await backHome();
 if(id==='farm-rewards'){showFarmRewards();return;}
 if(id==='tavern'){openVillageTavern();return;}
 selectTab(id);
 if(wasOpen)$('farm-menu-button')?.focus({preventScroll:true});
}
function selectTab(id){if(dashaGameOpen)closeDashaGame();if(olegGameOpen)closeOlegGame();if(ballistaGameOpen)closeBallistaGame();if(pieGameOpen)closePieGame();if(santaGameOpen)closeSantaGame();const wasVillage=S.tab==='village';farmViewEpoch++;if(id==='village'&&S.me&&S.farm?.id!==S.me.id){S.farm=S.me;scene.set(S.me,S.catalog);updateHUD();renderSeeds();}S.tab=id;S.selected=null;scene.selected=null;if(id!=='village'){villageResident=null;villageSheet=null;if(wasVillage&&typeof villagePresenceStop==='function')villagePresenceStop();}if(id==='village'){villageResident=null;villageSheet=null;document.body.classList.remove('panel-open');document.body.classList.add('panel-collapsed');if(!wasVillage&&typeof villagePresenceStart==='function')villagePresenceStart();}else if(id==='expeditions'&&S.me&&own()){landsSheet=null;document.body.classList.remove('panel-open');document.body.classList.add('panel-collapsed');}else if(LAND_MAPS[id]&&S.me&&own()){LAND_MAPS[id].sheet=null;document.body.classList.remove('panel-open');document.body.classList.add('panel-collapsed');}else showPanel();renderRail();renderPanel();}
function exitVillage(){villageSheet=null;selectTab('orders');closePanel();}
function returnToFarm(){if(villageVisible())exitVillage();else if(landsVisible())exitLands();else if(landMapVisible())exitLandMap();else backHome();}
function resetVillageView(){if(typeof villagePresenceStop==='function')villagePresenceStop();villageResident=null;villageSheet=null;villageSceneSignature='';villagePos=[...VILLAGE_START];villageWalkStop();syncVillageScene();villageCenter(villagePos,false);if(S.tab==='village'&&typeof villagePresenceStart==='function')villagePresenceStart();}
function openVillageTownHall(section=null){if(!villageVisible())selectTab('village');villageResident=null;villageSheet='townhall';showPanel();renderPanel();const title=$('panel-head').querySelector('h2');if(title){title.tabIndex=-1;title.focus({preventScroll:true});}if(section){const details=[...$('panel-content').querySelectorAll('.village-services')].find(n=>n.dataset.villageService===section);if(details){details.open=true;details.scrollIntoView({block:'nearest'});}}}
// «Трактир» from the menu or the strip: into the village, the hero at the tavern's door, its sheet open.
function openVillageTavern(){if(!own())return;if(!villageVisible())selectTab('village');const s=VILLAGE_SITES.find(r=>r[0]==='tavern');villageWalk([s[2],s[3]+3.2],()=>openVillageConstruction('site:tavern'),true,'site:tavern');}
function syncScenePause(){scene.setPaused(!!S.fieldGame||worldMapVisible());}
function villageVisible(){return !!S.me&&S.tab==='village';}
function landsVisible(){return !!S.me&&own()&&S.tab==='expeditions';}
function landMapTab(){return S.me&&own()&&LAND_MAPS[S.tab]?S.tab:null;}   // «Кооператив» or «Заводская слобода» on its map
function landMapVisible(){return !!landMapTab();}
// a land shown as its own map (the village, the far lands, the cooperative, the factory land): the farm's canvas sleeps under it
function worldMapVisible(){return villageVisible()||landsVisible()||landMapVisible();}
let seedCardVisible=false,seedCardTimer=0;
function showSeedCard(ms=0){seedCardVisible=true;clearTimeout(seedCardTimer);updateSeedCard();if(ms)seedCardTimer=setTimeout(hideSeedCard,ms);}
function hideSeedCard(){clearTimeout(seedCardTimer);seedCardVisible=false;$('seedcard').hidden=true;}
// [лента][Всё]: the seeds scroll in #seed-track; «Всё» is the bar's own last block, so it never covers the last seeds.
function renderSeeds(){const bar=$('seedbar'),parent=$('seed-track'),scroll=parent.scrollLeft;parent.replaceChildren();bar.querySelector('#catalog-button')?.remove();bar.querySelector('#fert-toggle')?.remove();bar.hidden=!own();$('quick-stack').hidden=!own();$('harvest-all').hidden=!own();$('harvest-status').hidden=!own();updateSeedCard();updateRepeat();if(!own())return;
 for(let c of sortSeeds(bedCrops(),S.me.level,expeditionsDone())){let lock=cropLock(c,S.me.level,expeditionsDone()),locked=!!lock,st=seedStats(c,S.catalog.items[c.id].price,S.speed,S.catalog.crop_classes),b=button(null,()=>{S.seed=c.id;renderSeeds();showSeedCard(2600);document.body.classList.remove('panel-open');},`seed ${S.seed===c.id?'active':''} cls-${st.cls}`,locked);b.addEventListener('pointerenter',()=>{if(c.id===S.seed)showSeedCard(2600);});b.addEventListener('pointerleave',()=>{if(c.id===S.seed)hideSeedCard();});b.addEventListener('focus',()=>{if(c.id===S.seed)showSeedCard(2600);});b.addEventListener('blur',()=>{if(c.id===S.seed)hideSeedCard();});const details=el('small',null,'seed-details');if(locked)details.append(el('span',lock.short));else details.append(el('span',c.seed?`семян ${fmt(stock(c.seed))}`:`${fmt(c.cost)} мон.`),el('span',seedTimeText(st.seconds)));b.append(icon(c.id),el('span',c.name),details);b.dataset.class=st.cls;b.setAttribute('aria-label',locked?`${c.name}: ${lock.long}`:seedLine(c,st));bindInfoPress(b,()=>({kind:'crop',id:c.id,name:c.name,level:c.level,locked,lock:locked?lock.short:''}));parent.append(b);}
 for(const k of MERCH.seedPacks(S.catalog,stock,S.me.level)){const b=button(null,()=>{S.seed=k.id;renderSeeds();document.body.classList.remove('panel-open');},`seed ${S.seed===k.id?'active':''} cls-pack`);b.dataset.seedPack=k.id;const d=el('small',null,'seed-details');d.append(el('span','из пакета'),el('span',`осталось ${k.left}`));b.append(icon(k.id),el('span',k.name),d);b.setAttribute('aria-label',`${k.name}: посадить из пакета, осталось ${k.left}`);parent.append(b);}
 // «Недавнее»: the last placed buildings, trees, decor and roads, one tap back to placement (E1 variant B).
 const recent=recentEntries();
 if(recent.length){parent.append(el('i',null,'seed-divider'));for(const e of recent){const b=button(null,()=>placeEntry(e),'seed seed-recent',entryDisabled(e));b.dataset.entry=e.key;b.dataset.qwCrumb='seed-recent';const d=el('small',null,'seed-details');d.append(el('span',e.locked?e.lock:e.giftQty?(e.spec?.tapestry?'со склада':'Подарок'):e.kind==='tree'&&!NAV.bestOption(e.row)?.price?'саженец':`${fmt(e.kind==='tree'?NAV.bestOption(e.row)?.price??e.cost:e.cost)} мон.`));b.append(entryPicture(e,'seed-thumb',72,54),el('span',e.name),d);b.setAttribute('aria-label',`Недавнее: ${e.name}, ${entryLine(e)}`);bindInfoPress(b,()=>e);parent.append(b);}}
 // «Всё»: pinned at the right edge of the strip (sticky), opens the catalogue of everything that goes on the map.
 const all=button(null,()=>openCatalog(),'seed seed-all');all.id='catalog-button';all.dataset.qwCrumb='seed-all';all.setAttribute('aria-label','Всё: каталог грядок, деревьев, построек и декора');
 all.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/></svg>';all.append(el('span','Всё'));bar.append(all);
 // «Подкормка»: the bed switch is the strip's own first block, [Подкормка][лента][Всё] (FARM_FERTILIZERS §7).
 if(fertShown())bar.insertBefore(fertBedsButton(),parent);
 parent.scrollLeft=scroll;}
function seedLine(c,st){return `${c.name} — семена ${fmt(c.cost)} мон.${c.seed?` и одно из экспедиции, на складе ${fmt(stock(c.seed))}`:''}, ${st.label}, ${timeText(st.seconds)}, урожай ×${c.yield_qty}, ≈${fmt(st.perHour)} мон./ч, ≈${fmt(st.xpPerHour)} опыта/ч`+(st.cls==='long'?`. ${LONG_HINT}.`:'');}
// The card of the chosen seed: class, time, income and XP per hour, and a hint for long crops.
function updateSeedCard(){const box=$('seedcard'),c=S.catalog?.crops[S.seed];if(!own()||!c||c.exotic||cropLock(c,S.me.level,expeditionsDone())){box.hidden=true;return;}
 const st=seedStats(c,S.catalog.items[c.id].price,S.speed,S.catalog.crop_classes),sig=[c.id,st.seconds,S.me.level,c.seed?stock(c.seed):''].join();if(box.dataset.sig===sig){box.hidden=!seedCardVisible;return;}box.dataset.sig=sig;box.hidden=!seedCardVisible;box.dataset.class=st.cls;
 const head=el('div',null,'seedcard-head');head.append(el('b',c.name),el('span',st.label,'seedcard-class'),el('span',timeText(st.seconds)));
 box.replaceChildren(head,el('div',`урожай ×${c.yield_qty} · ≈${fmt(st.perHour)} мон./ч · ≈${fmt(st.xpPerHour)} опыта/ч`,'seedcard-line'));
 if(c.seed){const r=MERCH.bedSeedRoute(S.catalog,c.seed);box.append(el('div',`Каждая посадка — ${fmt(c.cost)} мон. и одно семя. Семян: ${fmt(stock(c.seed))}. Их приносит экспедиция${r?` «${r}»`:''}.`,'seedcard-hint'));}
 if(st.cls==='long')box.append(el('div',LONG_HINT,'seedcard-hint'));}
// «Repeat the run»: the last machine (tractor / combine) with its crop and replanting. The server checks every plot again.
function updateRepeat(){const b=$('repeat-run');if(!b)return;if(!own()||!S.me||!S.catalog){b.hidden=true;return;}
 const p=planRepeat(S.lastRun,S.seed,S.me,S.catalog,now());b.hidden=!p.ok;if(!p.ok)return;const sig=[p.ok,p.label,p.why,p.cost].join('|');b.disabled=!p.ok||S.busy||!!rateSeconds('write');b.classList.toggle('is-off',!p.ok);
 if(b.dataset.sig!==sig){b.dataset.sig=sig;b.replaceChildren(el('span','Повторить рейс'),el('small',p.ok?p.label:p.why));b.title=p.ok?`${p.label}. Семена: ${fmt(p.cost)} мон.`:p.why;b.setAttribute('aria-label',p.ok?`Повторить рейс: ${p.label}`:`Повторить рейс недоступен: ${p.why}`);}}
async function runPlan(plan){if(!plan.ok){toast(plan.why,true);return false;}
 const ok=await command('machine_run',{machine:plan.machine,crop:plan.crop,plots:plan.plots,replant:plan.replant});
 return ok;}
function tapMachine(id){const plan=planTap(id,S.lastRun,S.me,S.catalog,now());
 if(plan){runPlan(plan);return;}
 const spec=S.catalog.equipment[id],box=el('div');
 if(id==='tractor'){const [w,sel]=field('Культура для трактора','select');
  for(const crop of sortSeeds(bedCrops(),S.me.level,expeditionsDone()).filter(c=>!cropLock(c,S.me.level,expeditionsDone()))){const st=seedStats(crop,S.catalog.items[crop.id].price,S.speed,S.catalog.crop_classes),o=el('option',`${crop.name} · ${st.label} · ${timeText(st.seconds)} · ${crop.cost} мон.`);o.value=crop.id;sel.append(o);}
  sel.value=[...sel.options].some(o=>o.value===S.seed)?S.seed:sel.options[0]?.value;box.append(w,el('p','Засеет свободные грядки (до 24 за рейс). В следующий раз машина по нажатию повторит этот рейс сама.','note'));
  modal(spec.name,box,[button('Засеять',safe(async()=>{const plan=planMachine({machine:id,crop:sel.value,replant:false},S.me,S.catalog,now());if(!plan.ok){toast(plan.why,true);return;}$('dialog').close();await runPlan(plan);}),'primary')]);return;}
 const [w,replant]=checkbox('Сразу пересеять те же культуры',true);box.append(w,el('p','Уберёт готовые зерновые (до 24 грядок за рейс). В следующий раз машина по нажатию повторит этот рейс сама.','note'));
 modal(spec.name,box,[button('Отправить комбайн',safe(async()=>{const plan=planMachine({machine:id,crop:'',replant:replant.checked},S.me,S.catalog,now());if(!plan.ok){toast(plan.why,true);return;}$('dialog').close();await runPlan(plan);}),'primary')]);}
let readiness='';
function updateReady(){
 updateRateFeedback();if(!S.farm)return;updateRepeat();
 const stamp=readySnapshot();
 if(stamp!==readiness){
  readiness=stamp;
  if(['fields','plantations'].includes(S.tab)&&own()&&!S.fieldGame)poll();
  if(['object','forest','lake','team','objects','production','village'].includes(S.tab)&&!['INPUT','SELECT','TEXTAREA'].includes(document.activeElement?.tagName)&&!S.busy&&!S.placing&&!$('dialog').open)renderPanel();
 }
 const t=now(),objects=S.farm.objects||[];
 const ready=objects.filter(o=>(o.crop&&o.crop.ready_at<=t)||ORCH.ripe(o,t)).length;
 const next=objects.reduce((soon,o)=>{
  const at=o.crop?.ready_at??o.fruit?.ready_at;
  return Number.isFinite(at)&&at>t?Math.min(soon,at):soon;
 },Infinity);
 const harvest=$('harvest-all'),status=$('harvest-status'),copy=$('harvest-status-copy');
 harvest.hidden=!own()||ready===0;
 harvest.disabled=!!ready&&(S.busy||!!rateSeconds('write')||!!S.pending);
 const action=ready?`Собрать урожай · ${ready}`:'Собрать урожай';
 const label=harvest.querySelector('span');
 if(label.textContent!==action){label.textContent=action;harvest.setAttribute('aria-label',action);}
 let message='';
 if(ready){
  const remaining=rateSeconds('write');
  message=S.busy?'Сохраняется другое действие':S.pending?'Подтверждается прошлое действие':remaining?`Сбор можно начать через ${timeText(remaining)}`:'';
 }else if(Number.isFinite(next))message=`Урожай поспеет через ${timeText(next-t)}`;
 status.hidden=!own()||!message;
 if(copy.textContent!==message)copy.textContent=message;
 document.querySelectorAll('[data-until]').forEach(updateTime);document.querySelectorAll('[data-progress-until]').forEach(updateGrowthMeter);updateWineAgingDeadline();syncFarmRewardsDialog();
}
function clickObject(o,cell){hideStoneSpeech();
 if(S.layout){layoutTap(o,cell);return;}
 if(S.placing){
  const p=S.placing;if(p.committing)return;
  // a tap off the land's edge picks nothing: the server would refuse the place anyway
  if(cell&&(cell.x<0||cell.y<0||cell.x>=S.me.size||cell.y>=S.me.size)){toast('Это место за краем участка.');return;}
  const sameCell=!!cell&&!!p.cell&&cell.x===p.cell.x&&cell.y===p.cell.y;
  p.cell=cell;scene.placement.cell=cell;scene.hover=cell;renderPlacement();
  if(sameCell)safe(()=>commitPlacement(p))();
  return;
 }
 if(!o)return;
 if(o.type==='meadow'){
  if(!own())return;
  const patch=S.farm.meadow_view?.patches?.find(p=>p.cell===o.cell);
  if(!patch||!patch.stage||S.farm.meadow_view.season==='winter'){toast('Ещё растёт');return;}
  command('mow',{cell:o.cell}).then(ok=>{if(ok){const [x,y]=o.cell.split(',').map(Number);scene.burst({x,y},'#8dbb70');}});return;
 }
 if(o.type==='lake'){selectTab('lake');return;}
 if(o.type==='arbor'){selectTab('arbor');return;}
 if(o.type==='stone'){showStoneSpeech();return;}
 if(o.type==='find'){if(own())command('forage',{spot:o.spot}).then(ok=>{if(ok)scene.burst(o,'#e8c25a');});return;}
 if(o.type==='machine'){if(own())tapMachine(o.machine);return;}
 if(o.type==='tree'&&own()&&ORCH.ripe(o,now())){command('harvest',{object:o.id,revision:o.revision}).then(ok=>{if(ok)scene.burst(o);});return;}
 if(o.type==='plot'&&own()){
  if(o.crop&&o.crop.ready_at<=now()){command('harvest',{object:o.id,revision:o.revision}).then(ok=>{if(ok)scene.burst(o);});return;}
  if(!o.crop){const r=MERCH.plantRequest(o,S.seed,S.catalog,stock);if(r.error){toast(r.error,true);S.seed='wheat';renderSeeds();return;}const viewEpoch=farmViewEpoch,accountId=S.me?.id,farmId=S.farm?.id;command(...r.command).then(ok=>{if(ok&&viewEpoch===farmViewEpoch&&accountId===S.me?.id&&farmId===S.farm?.id&&own()){S.selected=o.id;scene.focus(o);if(S.tab==='object')renderPanel();}});return;}
 }
 farmViewEpoch++;S.selected=o.id;S.tab='object';scene.focus(o);showPanel();renderRail();renderPanel();
}
function renderPanel(){
 syncVillageScene();syncLandsScene();syncLandMaps();if(typeof syncFestivalWorld==='function')syncFestivalWorld();if(typeof syncCallingHint==='function')syncCallingHint();if(typeof syncPrankHint==='function')syncPrankHint();if(!S.me)return;let p=$('panel-content');const villageFocus=S.tab==='village'?document.activeElement?.dataset?.villageFocus:null;const villageServices=S.tab==='village'?[...p.querySelectorAll('.village-services[open]')].map(n=>n.dataset.villageService):[];const villagePanelKey=S.tab==='village'?JSON.stringify([villageSheet,villageResident]):null;const oldScroll=S.lastRenderedTab===S.tab&&(S.tab!=='village'||S.lastRenderedVillageSheet===villagePanelKey)?p.scrollTop:0;S.lastRenderedTab=S.tab;S.lastRenderedVillageSheet=villagePanelKey;p.replaceChildren();
 if(!own()&&S.tab!=='object'&&S.tab!=='neighbors'){renderVisit(p);panelRenderSignature=panelSnapshot();return;}
 scene.zones=null;scene.areaPreview=null;scene.dirty=true;
 if(S.tab==='lake')renderLake(p);else if(S.tab==='arbor')renderArbor(p);else if(S.tab==='plantations')renderPlantations(p);else{const fn={orders:renderOrders,inventory:renderInventory,land:renderLand,catalog:renderCatalog,production:renderProduction,neighbors:renderNeighbors,journal:renderJournal,settings:renderSettings,object:renderObject,objects:renderObjects,team:renderTeam,forest:renderForest,expeditions:typeof renderExpeditions==='function'?renderExpeditions:undefined,secrets:renderSecrets,village:renderVillage,fields:renderFields,cooperative:q=>renderCooperative(q,landMapUI('cooperative')),kombinat:q=>renderKombinat(q,landMapUI('kombinat')),orchard:typeof renderOrchard==='function'?renderOrchard:undefined,dyeworks:typeof renderDyeworks==='function'?renderDyeworks:undefined,calling:typeof renderCalling==='function'?renderCalling:undefined,festival:typeof renderFestivalTab==='function'?renderFestivalTab:undefined}[S.tab]||renderOrders;fn(p);}if(S.tab==='orders'&&typeof festivalBanner==='function')festivalBanner(p);for(const n of p.querySelectorAll('.village-services'))n.open=villageServices.includes(n.dataset.villageService);document.body.classList.toggle('catalog-open',S.tab==='catalog');p.scrollTop=oldScroll;if(villageFocus){const target=[...p.querySelectorAll('[data-village-focus]')].find(n=>n.dataset.villageFocus===villageFocus)||p.querySelector('[data-village-focus=resident]');target?.focus({preventScroll:true});}panelRenderSignature=panelSnapshot();
}
/* ---- building upgrades 1 -> 3: all numbers come from the server catalog (S.catalog.upgrades) ---- */
const UP=()=>S.catalog.upgrades;
const lvlOf=o=>Math.max(1,Math.min(UP().max,Number.isInteger(o.level)?o.level:1));
const slotsOf=o=>Math.min(6,2+(Number.isInteger(o.level)&&o.level>=1?o.level:1));
const speedOf=o=>UP().recipe_speed[lvlOf(o)];
const fixedTime=t=>Object.values(S.catalog.recipes||{}).some(r=>r.building===t&&r.no_level_speedup);
const scaleQ=(m,k)=>Object.fromEntries(Object.entries(m).map(([id,q])=>[id,q*k]));
function batchOf(a,o){const c=UP().animal[lvlOf(o)];return{inputs:scaleQ(a.inputs,c.mult),outputs:scaleQ(a.outputs,c.mult),seconds:a.seconds*c.time}}
function levelEffect(kind,lv,type){const u=UP();
 if(kind==='workshop')return fixedTime(type)?`очередь ${Math.min(6,2+lv)} мест`:`очередь ${Math.min(6,2+lv)} мест, рецепты быстрее на ${Math.round((1-u.recipe_speed[lv])*100)}%`;
 if(kind==='animals'){const c=u.animal[lv];return `вместимость ×${c.mult} (корма и продукции), цикл ×${c.time}`}
 return `продажа на складе дороже на ${u.barn_bonus[lv]}%`}
function upgradeCard(o,p){if(!own())return;const u=UP(),kind=u?.kinds?.[o.type];
 // Older catalogs mark the compost heap as having no upgrades.
 if(!kind){if(kind===null&&lvlOf(o)>1){const keep=card(`Уровень ${lvlOf(o)} из ${u.max}`,'Прежнее улучшение сохранено','workshop');keep.append(el('p','Дальше эту постройку не улучшить: срок партии у неё не меняется.','note'));p.append(keep);}return;}
 const lv=lvlOf(o),compost=kind==='compost',max=compost?2:u.max;
 const to=lv+1,cost=u.costs?.[o.type]?.[to];
 if(compost&&lv<max&&!cost)return;
 const c=compost?card(NAV.COMPOST_UPGRADE_NAME,NAV.COMPOST_UPGRADE_EFFECT,'workshop')
  :card(`Уровень ${lv} из ${max}`,levelEffect(kind,lv,o.type),'workshop');
 if(lv>=max){note(compost?'Улучшение действует.':'Максимальный уровень достигнут.',c);p.append(c);return;}
 if(!cost)return;
 c.append(el('p',compost?`${cost.coins} монет и материалы`:`Улучшить до ур. ${to} — ${cost.coins} монет и материалы: ${levelEffect(kind,to,o.type)}.`,'note'),goods(cost.items));
 if(S.me.level<cost.level)note(`Откроется на ${cost.level} уровне фермы.`,c);
 c.append(button(`Улучшить · ${cost.coins} мон.`,()=>command('upgrade',{object:o.id,revision:o.revision}),'light wide',S.me.coins<cost.coins||S.me.level<cost.level||!enough(cost.items)));p.append(c);}
const barnBonus=()=>Math.max(0,...S.me.objects.filter(o=>o.type==='barn').map(o=>UP().barn_bonus[lvlOf(o)]));
const homeProjects=()=>S.catalog?.home_projects||{};
const projectState=()=>S.farm?.home_projects||(own()?S.me?.home_projects:null)||{active:null,entries:{}};
const projectEntry=id=>projectState().entries?.[id]||{stage:0,revision:0,reserved:{}};
const projectFinished=entry=>entry.finished===true||entry.completed===true||entry.stage>=2;
const projectStage=(id,entry=projectEntry(id))=>homeProjects()[id]?.stages?.[entry.stage]||null;
function projectMissing(project,entry){
 if(entry.needs)return entry.needs;
 // projects.validate keeps legacy_needs only while goods are reserved for the stage; mirror that rule
 if(entry.legacy_needs&&Object.keys(entry.reserved||{}).length)return entry.legacy_needs;
 return projectStage(project,entry)?.needs||{};
}
function projectHasAll(project,entry){const rows=Object.entries(projectMissing(project,entry));return rows.length>0&&rows.every(([id,q])=>(Number(entry.reserved?.[id])||0)>=q);}
// Project materials read as a picture and «3 из 10» (players, 2026-12-11): what is put aside out of what the stage needs.
// A chip opens «где взять» like any other needed good.
function projectNeedChips(project,entry){const wrap=el('div',null,'goods project-needs');for(const [item,qty]of Object.entries(projectMissing(project,entry))){const held=Math.min(qty,Number(entry.reserved?.[item])||0),label=`${itemName(item)} ${held} из ${qty}`,b=button(null,()=>sourceDialog(item,qty-held),`good${held<qty?' missing':''}`);b.title=itemName(item);b.setAttribute('aria-label',`${label}. Где взять`);b.append(icon(item),el('span',label));wrap.append(b);}return wrap;}
function projectPickBuilding(type){const building=(S.me?.objects||[]).find(o=>o.type===type);if(!building){selectTab('inventory');return;}farmViewEpoch++;S.selected=building.id;S.tab='object';scene.focus(building,true,sheetInset());showPanel();renderRail();renderPanel();}
const minigameShelves={grain:'Зерновая полка',vegetable:'Овощная полка',berry:'Ягодная полка'};
function renderMinigameResult(game,result,parent){
 if(!result)return;
 const box=el('div',null,`minigame-result ${result.correct?'is-correct':'is-missed'}`);
 const reward=Number(result.reward)||0;
 const rewardKind=result.reward_kind||(game==='house'?'coins':'feed');
 const bonusFeed=rewardKind==='coins'&&Number(result.bonus_feed)>0?Number(result.bonus_feed):0;
 const rewardText=rewardKind==='feed'?`${reward} корма`:bonusFeed?`${reward} монет и ${bonusFeed} корм`:`${reward} монет`;
 box.append(el('strong',result.correct?`Верно! +${rewardText}`:'Ответ сохранён, но приз не получен.'),el('small',`Последняя игра · ${displayDate(new Date(result.answered_at*1000),{dateStyle:'short',timeStyle:'short'})}`));
 parent.append(box);
}
function renderMinigame(game,parent){
 if(!own())return;
 const state=S.me?.minigames?.[game];if(!state)return;
 const active=state.active,house=game==='house',title=house?'Вопрос Филиныча':'Шесть мешков';
 const reward=active?.reward||state.next_reward,kind=reward?.kind||(house?'coins':'feed'),amount=reward?.amount??(house?10:1);
 const bonusFeed=kind==='coins'&&Number(reward?.bonus_feed)>0?Number(reward.bonus_feed):0;
 const payout=kind==='feed'?`${amount} корма`:bonusFeed?`${amount} монет и ${bonusFeed} корм`:`${amount} монет`;
 const box=card(title,house?`Проверь смекалку · +${payout}`:`Разбери доставку для Филиныча · +${payout}`,'home');
 box.classList.add('minigame-card',`minigame-${game}`);
 const budget=cashBonusText(state.bonus_budget,fmt);if(budget)note(budget,box);
 box.append(el('p',house?'Выбери правильный ответ. Филиныч вручит приз.':kind==='feed'?'Подбери каждому мешку подходящую полку. За помощь Филиныч даст корм.':'Подбери каждому мешку подходящую полку. Это доставка для Филиныча; за помощь он заплатит монетами'+(bonusFeed?' и даст корм.':'.'),'minigame-intro'));
 if(active){
  const clock=el('div',null,'minigame-clock');clock.append(el('span','На задание осталось'),timer(active.expires_at));box.append(clock);
  if(Number(state.available_at)>now()){const cooldown=el('p',null,'minigame-cooldown');cooldown.append(el('span','Повторно можно будет через '),timer(state.available_at));box.append(cooldown);}
  if(house){
   box.append(el('h3',active.question,'minigame-question'));
   const choices=el('div',null,'minigame-choices');choices.setAttribute('role','group');choices.setAttribute('aria-label','Варианты ответа');
   for(const option of active.options||[]){const choice=button(option,()=>command('minigame_answer',{game,attempt_id:active.attempt_id,answer:option}),'secondary minigame-choice',active.expires_at<=now()||S.busy);choices.append(choice);}
   box.append(choices);
  }else{
   const assignments={},rows=el('div',null,'minigame-sacks'),count=el('span','0 из 6 мешков','minigame-assignment-count');
   for(const sack of active.sacks||[]){
    const row=el('label',null,'minigame-sack-row'),name=el('span',sack.label,'minigame-sack-name'),select=el('select');
    select.setAttribute('aria-label',`${sack.label}: выбери полку`);
    const placeholder=el('option','Выбери полку');placeholder.value='';select.append(placeholder);
    for(const shelf of active.shelves||[]){const option=el('option',minigameShelves[shelf]||shelf);option.value=shelf;select.append(option);}
    select.addEventListener('change',()=>{if(select.value)assignments[sack.id]=select.value;else delete assignments[sack.id];count.textContent=`${Object.keys(assignments).length} из ${(active.sacks||[]).length} мешков`;submit.disabled=Object.keys(assignments).length!==(active.sacks||[]).length||active.expires_at<=now()||S.busy;});
    row.append(name,select);rows.append(row);
   }
   const submit=button('Сдать раскладку',()=>command('minigame_answer',{game,attempt_id:active.attempt_id,answer:{...assignments}}),'primary wide',true);
   box.append(rows,count,submit);
  }
 }else if(Number(state.available_at)>now()){
  const line=el('p',null,'minigame-cooldown');line.append(el('span','Следующая игра через '),timer(state.available_at));box.append(line);
 }else{
  box.append(button('Начать игру',()=>command('minigame_start',{game}),'primary wide',S.busy||!!S.pending));
 }
 renderMinigameResult(game,state.last_result,box);
 parent.append(box);
}
function projectStageSummary(project,entry=projectEntry(project),showProgress=true){
 const def=homeProjects()[project],finished=projectFinished(entry),stage=projectStage(project,entry),box=el('div',null,'project-stage-copy');
 if(finished){box.append(el('strong','Проект завершён','project-stage-name'),el('small',`Завершён проект «${def?.name||project}».`,'project-stage-note'));return box;}
 if(!stage){box.append(el('strong',`Этап ${entry.stage+1}`,'project-stage-name'),el('small',def?.description||'Описание этапа пока не задано.','project-stage-note'));return box;}
 box.append(el('strong',`Этап ${entry.stage+1} · ${stage.name||'Работа продолжается'}`,'project-stage-name'));
 const description=stage.description||def?.description;if(description)box.append(el('small',description,'project-stage-note'));
 if(entry.legacy_needs)box.append(el('small','Ранее отложенные материалы сохранены по прежней смете. Если вернуть их на склад, этап перейдёт на новую смету.','project-stage-note'));
 if(showProgress&&Object.keys(projectMissing(project,entry)).length)box.append(projectNeedChips(project,entry));
 return box;
}
function renderProjectHouse(p){
 const definitions=Object.values(homeProjects());
 note(own()?'Материалы для проектов отправляются мастерам. Каждый завершённый этап заметно меняет ферму. Отложи нужное на складе, затем заверши этап здесь.':'Здесь видны открытые проекты хозяина. Завершённые этапы меняют облик фермы.',p);
 if(!definitions.length){note('Новые проекты скоро появятся. Пока Филиныч присматривает за домом.',p);return;}
 const state=projectState(),active=state.active,grid=el('div',null,'home-projects');
 for(const def of definitions.slice(0,3)){
  const entry=projectEntry(def.id),finished=projectFinished(entry),isActive=active===def.id,c=card(def.name,finished?'Завершённый проект':isActive?'Выбранный проект':`Проект дома · уровень ${def.level||1}`,'home');
  c.classList.add('home-project-card');if(finished)c.classList.add('is-finished');if(isActive)c.classList.add('is-active');c.append(projectStageSummary(def.id,entry,own()));
  if(!own()){if(isActive)note('Сейчас строится на этой ферме.',c);}
  else if(!finished){const actions=el('div',null,'project-actions');
   if(!isActive){const locked=S.me.level<(def.level||1);actions.append(button(locked?`Откроется на ${def.level} уровне`:'Выбрать',()=>command('project_select',{project:def.id}),'secondary small',locked));}
   else if(projectHasAll(def.id,entry))actions.append(button('Завершить этап',()=>command('project_deliver',{project:def.id,stage:entry.stage,revision:entry.revision}),'primary small'));
   else actions.append(button('Открыть склад материалов',()=>projectPickBuilding('barn'),'light small'));
   c.append(actions);
  }
  grid.append(c);
 }
 p.append(grid);if(own())p.append(button('К складу проектов',()=>projectPickBuilding('barn'),'text-button project-house-link'));
}
function renderProjectInventoryShelf(p){
 if(!own())return;const state=projectState(),id=state.active,def=homeProjects()[id],shelf=el('section',null,'project-inventory-shelf');shelf.append(el('h3','Проекты дома','subheading'));
 if(!def){note('Собери нужные материалы для строительства дома. Выбери проект в панели дома.',shelf);shelf.append(button('Открыть дом',()=>projectPickBuilding('house'),'secondary small'));p.append(shelf);return;}
 const entry=projectEntry(id);shelf.append(projectStageSummary(id,entry));
 if(Object.keys(projectMissing(id,entry)).length)shelf.append(projectNeedChips(id,entry));shelf.append(button(projectFinished(entry)?'Все этапы завершены':'Открыть проект дома',()=>projectPickBuilding('house'),'secondary small'));p.append(shelf);
}
function renderProjectBarnShelf(p){
 const state=projectState(),id=state.active,def=homeProjects()[id],shelf=el('section',null,'project-barn-shelf');shelf.append(el('h3','Материалы проекта','subheading'));
 if(!def){note('Выбери проект в доме — здесь появятся нужные материалы.',shelf);shelf.append(button('Открыть проекты дома',()=>projectPickBuilding('house'),'secondary small'));p.append(shelf);return;}
 const entry=projectEntry(id),finished=projectFinished(entry);shelf.append(el('strong',def.name,'project-barn-name'));
 if(finished){shelf.append(projectStageSummary(id,entry,false),button('Открыть проекты дома',()=>projectPickBuilding('house'),'secondary small'));p.append(shelf);return;}
 shelf.append(projectStageSummary(id,entry,false));const needs=projectMissing(id,entry);
 if(!Object.keys(needs).length)note('На этом этапе материалы не нужны.',shelf);else shelf.append(projectNeedChips(id,entry));
 const canPut=Object.entries(needs).some(([item,q])=>(Number(S.me.inventory?.[item])||0)>0&&Math.max(0,q-(Number(entry.reserved?.[item])||0))>0);
 if(projectHasAll(id,entry))note('Всё собрано — заверши этап в доме Филиныча.',shelf);else note(canPut?'Нужное есть на складе — отложи его для проекта.':'На складе пока нет нужного. Нажми на материал — подскажу, где его взять.',shelf);
 const ready=projectHasAll(id,entry),hasEscrow=Object.values(entry.reserved||{}).some(q=>q>0),actions=el('div',null,'project-actions');
 if(!ready)actions.append(button('Отложить со склада',()=>command('project_reserve',{project:id,stage:entry.stage,revision:entry.revision}),'secondary small',!canPut));
 if(ready)actions.append(button('К дому Филиныча',()=>projectPickBuilding('house'),'primary small'));
 if(hasEscrow)actions.append(button('Освободить запасы',()=>command('project_release',{project:id,stage:entry.stage,revision:entry.revision}),'light small'));
 if(actions.childElementCount)shelf.append(actions);note('Отложенное нельзя продать. Когда этап готов, оно уходит мастерам.',shelf);p.append(shelf);
}
function renderOrders(p){heading('Доска заказов','ДЕЛА НА СЕГОДНЯ');let call=el('div',null,'callout owl-note'),t=el('div');t.append(el('strong','Филиныч уже ждёт урожай'),el('span','Заказы не пропадают. Мельница и курочки готовы к работе — загляни к ним после первого сбора.'));call.append(icon('owl'),t);p.append(call);
 renderLoginWeek(p);
 marketCards(p);FRIEND_REQUESTS.boardCards(p);
 for(let o of S.me.orders){let r=repInfo(o.npc),coins=Math.floor(o.coins*(100+r.bonus)/100),xp=Math.floor(o.xp*(100+r.bonus)/100),c=card(o.npc,o.special?`Особая просьба · ${o.title.replace(/^Особая просьба: /,'')}`:o.title),g=goods(o.needs);if(o.special)c.classList.add('special');c.append(repBar(o.npc));
  // E11: the action never covers the text — goods and reward take the free width and wrap, the button keeps its own column.
  const body=el('div',null,'qw-action-row order-body'),info=el('div',null,'order-info'),rw=el('span',`+${coins} `,'reward');rw.append(el('small',`+${xp} XP${r.bonus?` · репутация +${r.bonus}%`:''}`));info.append(g,rw);
  body.append(info,button('Доставить',()=>command('order',{order:o.id}),'primary order-go',!enough(o.needs)));c.append(body);
  const links=el('div',null,'order-links');FRIEND_REQUESTS.missing(links,o.needs);links.append(button('Другой заказ',()=>command('skip_order',{order:o.id}),'text-button order-skip'));c.append(links);p.append(c);}
 renderWineAgingOrders(p);
 residentsCard(p);
 const claimedQuests=S.me.claimed_quests||[],workshopGoals=(S.catalog.workshop_goals||[]).filter(q=>q.level<=S.me.level&&!claimedQuests.includes(q.id));
 if(workshopGoals.length){p.append(el('h3','Развитие мастерских','subheading'));
  for(const q of workshopGoals){const built=S.me.objects.some(o=>o.type===q.building),hasGoods=enough(q.needs),buildingName=S.catalog.buildings[q.building]?.name||q.building,c=card(q.name,`С ${q.level}-го уровня · ${buildingName}`);note(q.text,c);c.append(goods(q.needs));
   if(!built)note(`Построй мастерскую «${buildingName}», чтобы выполнить цель.`,c);
   if(!hasGoods){const missing=Object.entries(q.needs).filter(([id,qty])=>stock(id)<qty).map(([id,qty])=>`${itemName(id)} ×${qty-stock(id)}`).join(', ');note(`Не хватает: ${missing}.`,c);}
   const row=el('div',null,'qw-action-row order-body'),info=el('div',null,'order-info'),reward=el('span',`${q.coins?`+${q.coins} мон. · `:''}+${q.xp} XP`,'reward');info.append(reward);row.append(info,button('Сдать',()=>command('quest',{quest:q.id}),'primary order-go',!built||!hasGoods));c.append(row);p.append(c);
  }
 }
 p.append(el('h3','Маленькие большие цели','subheading'));
 let quests=S.catalog.quests.filter(q=>!claimedQuests.includes(q.id)).slice(0,3);
 if(!quests.length)note('Все цели этой главы закрыты. Твоя ферма теперь живёт своей жизнью.',p);
 for(let q of quests){let n=S.me.stats[q.stat],c=card(q.name,`${Math.min(n,q.goal)} / ${q.goal}`);note(q.text,c);c.append(meter(n,q.goal));let row=el('div',null,'card-footer');row.append(el('span',`${q.coins?`+${q.coins} монет · `:''}+${q.xp} XP`,'reward'),button('Забрать',()=>command('quest',{quest:q.id}),'secondary small',n<q.goal));c.append(row);p.append(c);}}
const INV_CATS=[['crop','Урожай'],['animal','От животных'],['product','Изделия'],['forest','Лес'],['fish','Рыба'],['expedition','Дальние края'],['other','Прочее']];
const invHas=(o,k)=>!!o&&Object.prototype.hasOwnProperty.call(o,k);
function invNorm(s){return String(s??'').toLowerCase().replace(/ё/g,'е').trim();}
function invEntries(inv){return Object.entries(inv||{}).filter(([,q])=>q>0);}
function invCategory(id,cat){if(Object.values(cat?.animals||{}).some(a=>invHas(a?.outputs,id)))return 'animal';const k=cat?.items?.[id]?.kind;return['crop','product','forest','fish'].includes(k)?k:k==='find'||k==='expedition'||k==='bed_seed'?'expedition':'other';}
function invWorkshop(id,cat){return [...new Set(Object.values(cat?.recipes||{}).filter(r=>invHas(r?.outputs,id)).map(r=>r.building).filter(Boolean))];}
function invShopName(key,cat){return key==='_'?'Без мастерской':cat?.buildings?.[key]?.name||key;}
function invCounts(entries,cat){const c={all:entries.length,cats:{},shops:{}};for(const [id] of entries){const k=invCategory(id,cat);c.cats[k]=(c.cats[k]||0)+1;if(k==='product'){const shops=invWorkshop(id,cat);for(const w of shops.length?shops:['_'])c.shops[w]=(c.shops[w]||0)+1;}}return c;}
function invCatChips(counts){return INV_CATS.filter(([id])=>counts.cats[id]>0).map(([id,name])=>[id,name,counts.cats[id]]);}
function invShopChips(counts,cat){return Object.entries(counts.shops).map(([id,n])=>[id,invShopName(id,cat),n]).sort((a,b)=>b[2]-a[2]||a[1].localeCompare(b[1],'ru'));}
function invNormalizeState(st,counts){if(st.cat!=='all'&&!counts.cats[st.cat])st.cat='all';if(st.cat!=='product'||(st.shop!=='all'&&!counts.shops[st.shop]))st.shop='all';return st;}
function invFilter(entries,st,cat){const q=invNorm(st.q);return entries.filter(([id])=>{const k=invCategory(id,cat);if(st.cat!=='all'&&k!==st.cat)return false;if(st.cat==='product'&&st.shop!=='all'&&!(invWorkshop(id,cat).length?invWorkshop(id,cat):['_']).includes(st.shop))return false;return !q||invNorm(cat?.items?.[id]?.name||id).includes(q);});}
function renderInventory(p){heading('Склад и лавка',gf('ВСЁ, ЧТО ТЫ ВЫРАСТИЛ','ВСЁ, ЧТО ТЫ ВЫРАСТИЛА','ВСЁ, ЧТО ВЫРОСЛО НА ТВОЕЙ ФЕРМЕ'));note(barnBonus()?`Урожай не портится, а склад не требует расширений. Продажа жителям: цена +${barnBonus()}% благодаря улучшенному складу.`:'Урожай не портится, а склад не требует расширений. Улучшенный склад (в его панели) повышает цену продажи.',p);const cup=coffeeCup();if(cup)note(`${itemName(cup.item)} действует ещё ${timeText(cup.until-now())}: ${cup.text}.`,p);renderProjectInventoryShelf(p);
 const entries=invEntries(S.me.inventory);
 if(!entries.length)p.append(el('p','Пусто. Зато на грядках начинается новая история.','empty'));else invMount(p,entries);
 p.append(el('h3','Моя соседская лавка','subheading'));note('После трёх заказов можно выставлять товары принятым соседям. Комиссия сделки — 3%, минимум 1 монета. Стартовые монеты на рынке не тратятся.',p);
 if(!S.me.listings.length)note('Нажми «Ещё» у товара, чтобы выставить его.',p);
 for(let lot of S.me.listings){let c=card(itemName(lot.item),`${lot.qty} шт. × ${lot.unit_price} мон.` ,lot.item);c.append(button('Вернуть на склад',()=>command('cancel_listing',{listing:lot.id}),'secondary small'));p.append(c);}
 p.append(button('Нужны семена на новый старт?',()=>command('rescue'),'text-button'));}
function invRow(id,qty){let row=el('div',null,'item-row'),txt=el('div',null,'item-copy'),actions=el('div',null,'row-actions');txt.append(el('strong',`${itemName(id)} ×${fmt(qty)}`),el('small',MERCH.isBound(S.catalog,id)?MERCH.boundNote(S.catalog,id):`${Math.floor(S.catalog.items[id].price*(100+barnBonus())/100)} монет за штуку`));const use=S.catalog.items[id]?.use;if(use){txt.append(button(use,()=>command('calling_use',{item:id}),'secondary small item-use'));if(S.catalog.items[id].use==='Выпить'&&S.catalog.items[id].about)txt.append(el('small',S.catalog.items[id].about,'item-about'));}if(!MERCH.isBound(S.catalog,id))actions.append(button('−1',()=>command('sell',{item:id,qty:1}),'secondary small'),button('Ещё',()=>itemDialog(id,qty),'light small'));row.append(icon(id),txt,actions);return row;}
function invPaintList(list,rows){list.replaceChildren(...(rows.length?rows.map(([id,q])=>invRow(id,q)):[el('p','Ничего не нашлось','note')]));}
function invBar(label,chips,cur,pick){const g=el('div',null,'find-filters inv-filters');g.setAttribute('role','group');g.setAttribute('aria-label',label);for(const [id,name,n] of chips){const b=el('button');b.type='button';b.setAttribute('aria-pressed',String(cur===id));b.append(el('span',name),el('span',String(n),'count'));b.onclick=()=>pick(id);g.append(b);}
 // The row scrolls sideways without a scrollbar: the mouse wheel moves it on a PC (only when it can move, so the dialog keeps its own wheel otherwise).
 g.addEventListener('wheel',e=>{const d=wheelScrollDelta(e,g.scrollLeft,g.scrollWidth,g.clientWidth);if(!d)return;e.preventDefault();g.scrollLeft+=d;},{passive:false});
 return g;}
function invMount(p,entries){const st=S.inv,counts=invCounts(entries,S.catalog);invNormalizeState(st,counts);
 const sw=el('div',null,'inv-search'),input=el('input'),clr=button('×',()=>{st.q='';input.value='';clr.hidden=true;paintList();input.focus();},'inv-clear'),filters=el('div'),list=el('div',null,'inv-list');
 input.type='search';input.value=st.q;input.placeholder='Найти на складе';input.setAttribute('aria-label','Найти на складе');input.autocomplete='off';input.enterKeyHint='search';clr.hidden=!st.q;clr.setAttribute('aria-label','Очистить поиск');sw.append(input,clr);
 const paintList=()=>invPaintList(list,invFilter(entries,st,S.catalog));
 const paintFilters=()=>{const cats=invCatChips(counts),bars=[];if(cats.length>1)bars.push(invBar('Категория',[['all','Все',counts.all],...cats],st.cat,id=>{st.cat=id;st.shop='all';repaint(0);}));
  if(st.cat==='product'){const shops=invShopChips(counts,S.catalog);if(shops.length>1)bars.push(invBar('Мастерская',[['all','Все изделия',counts.cats.product],...shops],st.shop,id=>{st.shop=id;repaint(1);}));}
  filters.replaceChildren(...bars);};
 const repaint=level=>{paintFilters();paintList();filters.children[level]?.querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});};
 input.oninput=()=>{st.q=input.value;clr.hidden=!st.q;paintList();};
 paintFilters();paintList();p.append(sw,filters,list);}
function itemDialog(id,qty){let w=el('div'),[qwrap,q]=field('Количество','number',Math.min(5,qty));q.min=1;q.max=Math.min(999,qty);let [pwrap,price]=field('Цена в соседской лавке за штуку','number',S.catalog.items[id].price);price.min=S.catalog.items[id].price;price.max=price.min*2;w.append(el('p',`В наличии ${qty}. Продажа жителям: ${Math.floor(S.catalog.items[id].price*(100+barnBonus())/100)} монет за штуку (за 1 шт.).`),qwrap,pwrap);
 modal(itemName(id),w,[button('Продать',safe(async()=>{if(await command('sell',{item:id,qty:Number(q.value)}))$('dialog').close();}),'primary'),button('В лавку',safe(async()=>{if(await command('list',{item:id,qty:Number(q.value),unit_price:Number(price.value)}))$('dialog').close();}),'secondary',S.me.stats.orders<3)]);}
function landExpansion(p){
 const land=S.catalog.land,step=land.steps.find(s=>s.size===S.me.size+2),locked=step&&S.me.level<step.level;
 const row=el('section',null,'land-expansion'),copy=el('div',null,'land-expansion-copy');row.setAttribute('aria-label','Расширение участка');
 copy.append(el('strong',`Участок · ${S.me.size} × ${S.me.size}`),el('small',step?`До ${step.size} × ${step.size} · ${fmt(step.cost)} монет`:'Весь участок открыт'));
 row.append(copy);
 if(step){const expand=button('Расширить участок',()=>command('expand'),'secondary small',locked);expand.setAttribute('aria-label',`Расширить участок до ${step.size} × ${step.size} за ${step.cost} монет`);row.append(expand);if(locked)row.append(el('small',`Доступно с ${step.level} уровня`,'land-expansion-lock'));}
 p.append(row);
}
// «Участок» (menu → Хозяйство): land expansion from the former «Строить» tab. Moving is started on the object itself.
function renderLand(p){
 heading('Участок','ЗЕМЛЯ ПОД ХОЗЯЙСТВО');landExpansion(p);
 const relayout=el('section',null,'land-expansion'),copy=el('div',null,'land-expansion-copy');
 copy.append(el('strong','Перепланировка'),el('small','Переставь сразу много построек, грядок и деревьев, даже местами. Урожай, очереди и животные не сбрасываются.'));
 relayout.append(copy,button('Перепланировка',beginLayout,'secondary small'));p.append(relayout);
 note('Одну постройку, грядку или дерево можно переставить бесплатно: нажми на неё на карте и выбери «Переместить».',p);
 note('Новое ставится из ленты внизу: культуры — сразу, всё остальное — через «Всё».',p);
}
/* ---- E1 catalogue: everything that goes on the map, in one panel with sections and search. The seed bar keeps the crops,
   «Недавнее» and the pinned «Всё». Placement is the one of the former «Строить» tab (beginPlacement). ---- */
const catState={section:'plots',query:'',focus:false,sel:null};
function catalogList(){return NAV.catalogEntries(S.catalog,S.me,S.me.objects,ORCH.saplingRows(S.catalog,S.me,ORCH.view(S.me)));}
function openCatalog(section=null){if(!S.me)return;if(section)catState.section=section;catState.query='';closeFarmMenu();cancelPlacement();if(!own()){backHome();}selectTab('catalog');}
function closeCatalogIfOpen(){if(S.tab==='catalog'&&document.body.classList.contains('panel-open'))closePanel();}
// A miniature from the scene's own drawing (scene.thumb), fitted into a fixed-ratio canvas and anchored to the bottom.
function thumbCanvas(spec,cls='catalog-thumb',w=200,h=150){
 const c=el('canvas',null,cls);c.width=w;c.height=h;c.setAttribute('aria-hidden','true');
 let img=null;try{img=scene.thumb(spec);}catch{}
 if(img){const g=c.getContext('2d'),k=Math.min(w/img.width,h/img.height),dw=img.width*k,dh=img.height*k;g.drawImage(img,(w-dw)/2,h-dh,dw,dh);}
 return c;
}
const entrySpec=e=>e.kind==='tree'?{species:e.id}:{type:e.id,w:e.w,h:e.h,...(e.spec?.tier?{tier:e.spec.tier}:{})};
function entryPicture(e,cls,w,h){if(e.kind==='crop'){const n=el('span',null,`${cls} is-icon`);n.append(icon(e.id));return n;}return thumbCanvas(entrySpec(e),cls,w,h);}
function entryLine(e){
 if(e.locked)return e.lock;
 if(e.giftQty)return `${e.spec?.tapestry?'На складе':'Подарок'} ×${e.giftQty} · ${e.w}×${e.h}`;
 if(e.spec?.statue)return `${e.spec.tierName} · бесплатно`;
 if(e.spec?.shop)return 'твоё · бесплатно';
 if(e.kind==='crop'){const c=S.catalog.crops[e.id],st=seedStats(c,S.catalog.items[c.id].price,S.speed,S.catalog.crop_classes);return `${fmt(c.cost)} мон. · ${seedTimeText(st.seconds)}`;}
 if(e.kind==='tree'){const o=NAV.bestOption(e.row);return o&&!o.price?'саженец есть · 1×1':`${fmt(o?.price??e.cost)} мон. · 1×1`;}
 return `${fmt(e.cost)} мон. · ${e.w}×${e.h}`;
}
function entryDisabled(e){
 if(e.locked)return true;
 if(e.kind==='crop')return false;
 if(e.kind==='tree'){const o=NAV.bestOption(e.row);return !o||!!e.row.blocked||o.price>S.me.coins;}
 return !!e.poor;
}
// One tap = the same action everywhere: a crop becomes the seed in hand, the rest goes to placement on the map.
function placeEntry(e){
 if(entryDisabled(e))return;
 if(e.kind==='crop'){S.seed=e.id;closePanel();renderSeeds();showSeedCard(2600);return;}
 if(e.kind==='tree'){beginPlacement(ORCH.plantSpec(e.row,NAV.bestOption(e.row),S.catalog));return;}
 beginPlacement(e.spec);
}
// «(i)»: details of an entry without choosing it (E13). The catalogue card has its own (i) button; a seed in the strip opens
// the same sheet on a long press or a right click — a 44 px (i) does not fit inside a 56–64 px seed without eating its tap.
function entryInfoNode(e){
 // duration() already applies the server speed, so raw catalogue seconds go in.
 const o=NAV.entryInfo(e,S.catalog,S.me,{duration,
  hidden:recipeHidden,purpose:type=>buildingPurpose(type,S.catalog,recipeHidden),rent:e.kind==='tree'?ORCH.rentSummary(ORCH.view(S.me)):null,levelEffect:(k,lv,t)=>levelEffect(k,lv,t)});
 if(!o)return null;
 const box=el('div',null,'entry-info'),head=el('div',null,'entry-info-head'),pic=el('span',null,'entry-info-pic');pic.append(entryPicture(e,'entry-info-thumb',120,90));
 const t=el('div');t.append(el('p',o.lead,'entry-info-lead'));if(e.locked&&e.lock)t.append(el('p',e.lock,'entry-info-lock'));head.append(pic,t);box.append(head);
 if(o.facts.length){const dl=el('dl',null,'entry-facts');for(const [k,v] of o.facts)dl.append(el('dt',k),el('dd',v));box.append(dl);}
 for(const sct of o.sections){const ul=el('ul',null,'entry-list');for(const line of sct.lines.slice(0,12))ul.append(el('li',line));if(sct.lines.length>12)ul.append(el('li',`и ещё ${sct.lines.length-12}`));box.append(el('h3',sct.title,'entry-info-title'),ul);}
 return {box,o};
}
function showEntryInfo(e){
 if(!e||!S.catalog||!S.me)return;const r=entryInfoNode(e);if(!r)return;
 const go=button(r.o.action.label,()=>{$('dialog').close();placeEntry(e);},'primary',entryDisabled(e));
 modal(r.o.title,r.box,[go]);
 const d=$('dialog');d.classList.add('entry-info-dialog');d.addEventListener('close',()=>d.classList.remove('entry-info-dialog'),{once:true});
}
function infoButton(e){const b=button(null,ev=>{ev.stopPropagation();showEntryInfo(e);},'entry-info-btn');b.setAttribute('aria-label',`Подробнее: ${e.name}`);b.dataset.qwCrumb='entry-info';b.append(el('span','i','entry-info-mark'));return b;}
function bindInfoPress(node,entry){
 let timer=0,x=0,y=0,fired=false;const cancel=()=>clearTimeout(timer);
 node.addEventListener('pointerdown',ev=>{if(ev.button!==0)return;fired=false;x=ev.clientX;y=ev.clientY;cancel();timer=setTimeout(()=>{fired=true;showEntryInfo(entry());},550);});
 node.addEventListener('pointermove',ev=>{if(Math.hypot(ev.clientX-x,ev.clientY-y)>8)cancel();});
 for(const k of ['pointerup','pointercancel','pointerleave'])node.addEventListener(k,cancel);
 node.addEventListener('pointercancel',()=>{fired=false;});
 node.addEventListener('pointerup',()=>{setTimeout(()=>{fired=false;},50);});
 node.addEventListener('click',ev=>{if(!fired)return;fired=false;ev.preventDefault();ev.stopImmediatePropagation();},true);
 node.addEventListener('contextmenu',ev=>{ev.preventDefault();cancel();if(fired)return;fired=true;showEntryInfo(entry());setTimeout(()=>{fired=false;},0);});
}
function catalogCard(e){
 const b=button(null,()=>placeEntry(e),`catalog-card${e.locked?' is-locked':''}`,entryDisabled(e));b.dataset.entry=e.key;
 const pic=el('span',null,'catalog-pic');pic.append(entryPicture(e,'catalog-thumb',200,150));
 const chip=e.kind==='tree'&&e.saplings?`Саженцев: ${e.saplings}`:e.have?`Есть: ${e.have}`:'';
 if(chip)pic.append(el('span',chip,'catalog-chip'));
 if(e.locked){const lock=el('span',null,'catalog-lock');lock.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></svg>';pic.append(lock);}
 const line=entryLine(e),name=e.kind==='tree'?e.name:e.name;
 b.append(pic,el('strong',name),el('small',line,e.poor?'is-short':''));
 const buff=S.catalog.decor_buffs?.[e.id];if(buff&&e.kind!=='tree')b.append(el('small',buff.short,'catalog-buff'));
 if(e.kind==='tree'&&!e.locked&&e.row?.first)b.append(el('small',`1-й урожай через ${duration(e.row.first)}`));
 b.setAttribute('aria-label',[name,line,chip,e.poor?'не хватает монет':''].filter(Boolean).join(' · '));
 const cell=el('div',null,'catalog-cell');cell.append(b,infoButton(e));return cell;
}
const SECTION_PIC={plots:null,trees:{species:'apple'},workshops:{type:'mill',w:2,h:2},animals:{type:'coop',w:2,h:2},decor:{type:'flowerbed',w:1,h:1},roads:{type:'road',w:1,h:1}};
function renderCatalog(p){
 heading('Каталог','НА КАРТУ');
 const title=$('panel-head').querySelector('.panel-title'),coins=el('span',null,'catalog-coins');coins.append(icon('coin'),el('span',fmt(S.me.coins)));coins.setAttribute('aria-label',`Монеты: ${fmt(S.me.coins)}`);title?.querySelector('.panel-close')?.before(coins);
 const entries=catalogList(),search=el('label',null,'catalog-search'),input=el('input'),clear=button(null,()=>{catState.query='';input.value='';draw();input.focus();},'catalog-clear');
 search.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="10.8" cy="10.8" r="6.3"/><path d="m15.5 15.5 5 5"/></svg>';
 input.type='search';input.placeholder='Найти: культура, постройка, товар';input.value=catState.query;input.autocomplete='off';input.enterKeyHint='search';input.setAttribute('aria-label','Найти в каталоге');
 clear.setAttribute('aria-label','Очистить поиск');clear.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m7 7 10 10M17 7 7 17"/></svg>';clear.hidden=!catState.query;
 search.append(input,clear);
 const body=el('div',null,'catalog-body');
 const draw=()=>{clear.hidden=!catState.query;drawCatalogBody(body,entries);};
 // The caret is remembered, so a polling redraw while typing puts it back where it was, not at the end.
 const keepCaret=()=>{catState.sel=[input.selectionStart,input.selectionEnd,input.selectionDirection];};
 input.oninput=()=>{catState.query=input.value;keepCaret();draw();};input.onfocus=()=>{catState.focus=true;};
 // A redraw removes the focused field and Chrome reports that as a blur: only a field still on the page really lost focus.
 input.onblur=()=>{queueMicrotask(()=>{if(input.isConnected)catState.focus=false;});};
 for(const k of ['keyup','select','pointerup'])input.addEventListener(k,keepCaret);
 p.append(search,body);draw();
 if(catState.focus){input.focus({preventScroll:true});const n=input.value.length,[a=n,b=n,dir='none']=catState.sel||[];input.setSelectionRange(Math.min(a??n,n),Math.min(b??n,n),dir||'none');}
}
function drawCatalogBody(body,entries){
 body.replaceChildren();
 const q=catState.query.trim();
 if(q.length>=2){
  const r=NAV.searchCatalog(entries,q,S.catalog,S.me.orders);body.classList.add('is-search');
  if(!r.groups.length&&!r.orders.length){note('Ничего не нашлось. Попробуй название культуры, постройки или товара.',body);return;}
  for(const g of r.groups){const grid=el('div',null,'catalog-grid');for(const e of g.entries)grid.append(catalogCard(e));body.append(el('h3',g.title,'catalog-group'),grid);}
  if(r.orders.length){const list=el('div',null,'qw-btn-stack catalog-orders');for(const o of r.orders.slice(0,4)){const b=button(`«${o.title}» · ${o.npc}`,()=>selectTab('orders'),'qw-btn secondary');list.append(b);}body.append(el('h3','Заказы, где нужно','catalog-group'),list);}
  return;
 }
 body.classList.remove('is-search');
 const counts=NAV.sectionCounts(entries),nav=el('nav',null,'catalog-sections'),grid=el('div',null,'catalog-grid');nav.setAttribute('aria-label','Разделы каталога');
 if(!counts[catState.section])catState.section='plots';
 for(const [id,title] of NAV.CATALOG_SECTIONS){
  if(!counts[id])continue;
  const b=button(null,()=>{catState.section=id;drawCatalogBody(body,entries);body.querySelector('.catalog-sections [aria-pressed=true]')?.focus({preventScroll:true});},'catalog-section');
  b.setAttribute('aria-pressed',String(id===catState.section));b.dataset.section=id;
  const pic=el('span',null,'catalog-section-pic');if(SECTION_PIC[id])pic.append(thumbCanvas(SECTION_PIC[id],'catalog-section-thumb',96,72));else pic.append(icon('wheat'));
  b.append(pic,el('strong',title.length>8?title.slice(0,6)+'\u00ad'+title.slice(6):title),el('small',String(counts[id])));b.setAttribute('aria-label',`${title}: ${counts[id]}`);nav.append(b);
 }
 for(const e of entries.filter(e=>e.section===catState.section))grid.append(catalogCard(e));
 body.append(nav,grid);
}
// «Недавнее» in the seed bar: what was placed from the catalogue lately, newest first (per farm, this browser only).
function recentEntries(){if(!S.me)return [];const keys=NAV.loadRecent(globalThis.localStorage,S.me.id);if(!keys.length)return [];const all=catalogList();return keys.map(k=>all.find(e=>e.key===k)).filter(Boolean);}
function rememberPlaced(spec){if(!S.me||!spec)return;const key=spec.tree?'t:'+spec.tree.species:'b:'+spec.id;NAV.saveRecent(globalThis.localStorage,S.me.id,NAV.pushRecent(NAV.loadRecent(globalThis.localStorage,S.me.id),key));}
/* ---- fruit orchard (docs/tasks/FARM_ORCHARD.md): the «Сад» tab and the card of a tree. Every number comes from the server (S.catalog.orchard, S.me.orchard_view) ---- */
const orchardInfo=o=>ORCH.view(S.me)?.trees?.[o.id]||null;
// Every entry to the orchard (seed bar card, notices) goes through the one «Сад» tab.
function openOrchard(){selectTab('orchard');}
// One-time notice for farms whose fruit beds moved to the orchard, and the level-up line for a newly opened tree species.
let orchardMovedShown=null;
function orchardNotices(prevLevel=null){
 fertNotices();  // the one-time compost hint goes out with the other one-time notices of a fresh state
 if(!S.me||!S.catalog?.orchard)return;
 const go={label:ORCH.OPEN_LABEL,fn:openOrchard};
 if(prevLevel!=null&&S.me.level>prevLevel){const list=ORCH.treeUnlocks(S.catalog,prevLevel,S.me.level);if(list.length)toast(ORCH.unlockText(list),false,go,10000);}
 if(orchardMovedShown===S.me.id||!ORCH.movedNotice(ORCH.view(S.me)))return;
 orchardMovedShown=S.me.id;let seen=null;try{seen=localStorage.getItem('qw-farm.orchard-moved');}catch{}
 if(seen===S.me.id)return;try{localStorage.setItem('qw-farm.orchard-moved',S.me.id);}catch{}
 toast(ORCH.MOVED_TEXT,false,go,10000);
}
/* ---- fertilizer (docs/tasks/FARM_FERTILIZERS.md §4, §7): the bed switch in the seed strip, the orchard switch, «Подкормить» on a tree.
   The server spends humate first, then compost; the client only shows the switches and the stock. ---- */
const FERT_ITEMS=['humate','compost'];
const fertStock=()=>FERT_ITEMS.reduce((n,id)=>n+stock(id),0);
const fertNext=()=>FERT_ITEMS.find(id=>stock(id)>0)||null;
const hasHeap=()=>!!S.me?.objects?.some(o=>o.type==='compost_heap');
// The bed switch appears once feeding means something on this farm: a heap stands, there is stock, or the switch is already on.
const fertShown=()=>own()&&(hasHeap()||fertStock()>0||!!S.me.fert_beds);
const FERT_EMPTY='Подкормки на складе нет. Компост делает компостная куча из навоза и травы.';
function fertToggle(target){
 const flag=target==='beds'?'fert_beds':'fert_trees',on=!!S.me?.[flag];
 return command('fert_toggle',{target,enabled:!on}).then(ok=>{if(ok&&!on&&!fertStock())toast(FERT_EMPTY);return ok;});
}
// [Подкормка][лента][Всё]: a block of the strip itself, never over the seeds; tap = switch, the state and the stock are written on it.
function fertBedsButton(){
 const on=!!S.me.fert_beds,n=fertStock(),b=button(null,()=>fertToggle('beds'),`fert-toggle${on?' is-on':''}${n?'':' is-empty'}`);
 b.id='fert-toggle';b.dataset.qwCrumb='fert-beds';b.setAttribute('role','switch');b.setAttribute('aria-checked',String(on));
 const top=el('span',null,'fert-toggle-top');top.append(icon('humate'),el('span',on?'вкл':'выкл','fert-state'));
 b.append(top,el('span','Подкормка','fert-toggle-name'),el('small',n?`запас ${n}`:'нет запаса','fert-toggle-stock'));
 b.setAttribute('aria-label',`Подкармливать грядки при посадке: ${on?'включено':'выключено'}. ${n?`Подкормок на складе: ${n}.`:FERT_EMPTY}`);
 b.title=`${on?'Подкормка включена':'Подкормка выключена'}: грядка, посаженная тобой, даст на четверть больше урожая. ${n?`На складе: ${n}.`:FERT_EMPTY}`;
 return b;
}
// One-time hint when the first compost (or humate) lands in the warehouse; remembered per farm like the other one-time notices.
let fertHintShown=null;
function fertNotices(){
 if(!S.me||fertHintShown===S.me.id||fertStock()<1)return;
 fertHintShown=S.me.id;let seen=null;try{seen=localStorage.getItem('qw-farm.fert-hint');}catch{}
 if(seen===S.me.id)return;
 if(owlHint(S.me.fert_beds?'Компост готов, «Подкормка» включена: твои посадки дадут на четверть больше.':'Компост готов! Включи «Подкормку» — твои посадки дадут на четверть больше.',S.me.fert_beds?null:{label:'Включить',fn:()=>fertToggle('beds')},12000))try{localStorage.setItem('qw-farm.fert-hint',S.me.id);}catch{}
}
// The orchard page: the switch for new garden years of adult trees, with what it spends and when.
function fertGardenCard(p){
 if(!hasHeap()&&!fertStock()&&!S.me.fert_trees)return;
 const c=card('Подкормка сада','+25% урожая на садовый год','compost'),[wrap,toggle]=checkbox('Подкармливать сад',!!S.me.fert_trees);
 wrap.classList.add('fert-garden-toggle');toggle.onchange=()=>fertToggle('trees');c.append(wrap);
 const n=fertStock();note(`Новый садовый год взрослого дерева начнётся с подкормки, если урожай собран тобой; после сбора помощником подкормка не тратится. Вручную — кнопка «Подкормить» в карточке дерева. ${n?`На складе: ${FERT_ITEMS.filter(id=>stock(id)).map(id=>`${itemName(id).toLowerCase()} ×${stock(id)}`).join(', ')}.`:FERT_EMPTY}`,c);
 p.append(c);
}
// «Подкормить» on the card of a tree: only while this garden year is growing and not yet fed; the reason is written under it.
function fertTreeAction(o,f,stack){
 const fr=o.fruit;if(!fr||fr.fert===1||f.ripe)return;
 const n=fertStock(),item=fertNext();
 stack.append(button('Подкормить',()=>{if(!fertStock()){toast(FERT_EMPTY,true);return;}command(...ORCH.careCommand(o,'fertilize'));},'secondary wide',!n),
  el('small',n?`Уйдёт ${itemName(item).toLowerCase()} ×1 · урожай этого года больше на четверть`:FERT_EMPTY,'note fert-tree-why'));
}
function renderOrchard(p){
 heading('Сад','ДЕРЕВО РАСТЁТ, УРОЖАЙ ВОЗВРАЩАЕТСЯ');
 const v=ORCH.view(S.me),rows=ORCH.saplingRows(S.catalog,S.me,v),mine=ORCH.treeSummary(S.catalog,S.me.objects);
 note('Саженец покупают один раз: дерево плодоносит снова и снова, каждый «садовый год» — это 24 часа. Грядок оно не занимает, но каждому дереву нужна своя свободная клетка. Ничего не гибнет и не портится, а заходить обязательно не нужно.',p);
 if(v)note(`Деревьев: ${v.count}${mine?` · ${mine}`:''}`,p);
 const rent=ORCH.rentSummary(v);if(rent)note(`Аренда сада: все деревья — ${fmt(rent.total)} монет в сутки · следующее дерево — ${fmt(rent.next)} монет в сутки. Без надбавки к аренде: деревьев — ${rent.freeCount}.`,p);
 if(v&&Object.keys(v.discounts||{}).length)note(`Талоны со скидкой: ${Object.entries(v.discounts).map(([id,q])=>`${itemName(id)} ×${q}`).join(', ')}`,p);
 const waiting=rows.filter(r=>!r.locked&&r.free).map(r=>`${r.name} ×${r.free}`);
 if(waiting.length)note(`Ждут посадки: ${waiting.join(', ')}`,p);
 fertGardenCard(p);
 const plant=button('Посадить дерево',()=>openCatalog('trees'),'secondary wide');plant.dataset.qwCrumb='orchard-plant';p.append(plant);
 note('Деревья сажают как постройки: лента внизу → «Всё» → «Деревья». Там же видно, какие откроются дальше.',p);
 note('Редкие сорта и прививки привозит Сорока-коробейница: у них свой облик, а урожай и место в саду те же.',p);
}
function renderTree(o,p){
 const t=now(),mine=own(),v=ORCH.view(S.me),f=ORCH.treeFacts(S.catalog,o,mine?orchardInfo(o):null,t,v?.infusion||0,v?.grafts||{});
 const box=card(f.name,mine&&f.age!==null?`${f.stageName} · ${ORCH.gardenYears(f.age)}`:'Плодовое дерево',f.fruit||'apple');
 box.append(el('p',ORCH.stageNote(f.stage),'note'));
 if(f.lookName)note(`Привито: «${f.lookName}»`,box);
 if(o.fruit){box.append(el('p',f.ripe?'Урожай созрел и ждёт на ветках':o.harvests?'Следующий урожай через:':'Первый урожай через:','note'),timer(o.fruit.ready_at));if(mine&&o.fruit.started_at)box.append(growthMeter(o.fruit.started_at,o.fruit.ready_at));}
 if(!mine&&o.fruit?.fert===1)note('Дерево подкормлено: урожай этого года будет больше.',box);
 if(mine){
  box.append(el('p',`Урожай этого года: ×${f.qty}${f.nextYield&&f.nextYield!==f.qty?` (по возрасту ×${f.nextYield})`:''}${f.goldenPct?` · шанс золотого плода ${f.goldenPct}%`:''}`,'note'));
  if(o.fruit?.fert===1)note('Подкормлено: при сборе этого урожая плодов будет на четверть больше.',box);
  if(f.pest)note(f.pestActive?`${f.pest} на ветке. Урожай не убавится, но золотого плода в этом году не будет.`:`${f.pest}: за деревом присматривает скворечник.`,box);
  if(f.dry)note('На дереве сухие ветки: подрезка бесплатная, даёт древесину и больше плодов на ближайшие семь урожаев. Если не обрезать, ничего не потеряется.',box);
  const stack=el('div',null,'qw-btn-stack');
  stack.append(button('Собрать урожай',()=>command('harvest',{object:o.id,revision:o.revision}).then(ok=>{if(ok)scene.burst(o);}),'primary wide',!f.ripe));
  fertTreeAction(o,f,stack);
  if(f.pestActive)stack.append(button('Опрыскать настоем',()=>command(...ORCH.careCommand(o,'spray')),'secondary wide',!f.canSpray),...(f.canSpray?[]:[el('small',f.sprayWhy,'note')]));
  if(f.dry)stack.append(button('Обрезать ветки',()=>command(...ORCH.careCommand(o,'prune')),'secondary wide'));
  for(const g of f.grafts)stack.append(button(`Привить: ${g.name}`,()=>command(...ORCH.careCommand(o,'graft',g.id)),'secondary wide',g.same));
  box.append(stack);
 }else if(S.farm.permissions.allow_help)box.append(button(f.helped?'Сосед уже помог':'Полить дерево',()=>command('help',{object:o.id,revision:o.revision},S.farm.id),'primary wide',f.helped||f.ripe));
 p.append(box);
 if(mine){
  p.append(button('Переместить дерево',()=>beginPlacement({w:o.w,h:o.h,name:objName(o)},o),'text-button'));
  p.append(button('Выкорчевать',()=>confirmUproot(o),'text-button danger'));
 }else renderVisitActions(p);
}
function confirmUproot(o){
 const u=ORCH.uprootText(S.catalog,o,now(),S.catalog.undo?.window||60);
 modal(`Выкорчевать «${objName(o)}»?`,u.text,[button(u.early?'Отменить посадку':'Выкорчевать',safe(async()=>{
  $('dialog').close();
  if(await command('demolish',{object:o.id,revision:o.revision})){S.selected=null;scene.selected=null;scene.dirty=true;S.tab='orchard';renderRail();renderPanel();}
 }),'primary')]);
}
const decorGiftQty=id=>S.catalog?.buildings?.[id]?.tapestry?stock(id):S.me?.farm_reward_decor?.[id]||0;   // a tapestry: the pieces in the store
function beginPlacement(spec,obj=null){if(villageVisible())exitVillage();S.placing={spec,obj,cell:null,gift:!obj&&decorGiftQty(spec.id)>0};scene.placement={spec,ignore:obj?.id,buff:S.catalog?.decor_buffs?.[obj?.type||spec.id]||null};closePanel();renderPlacement();}
function cancelPlacement(){S.placing=null;scene.placement=null;$('placement').hidden=true;}
/* «Перепланировка» (layout_edit.js): a draft of the whole layout on the map, saved by one `relayout` command. */
function beginLayout(){if(!S.me||!own())return;cancelPlacement();closeFarmMenu();closePanel();S.layout=LAYOUT.begin();navPush('layout',()=>{cancelLayout();});syncLayout();}
function cancelLayout(){if(!S.layout)return;S.layout=null;scene.relayout=null;navPop('layout');layoutChrome(false);$('placement').hidden=true;scene.set(S.farm,S.catalog);}
// While the draft is open its panel sits at the bottom instead of the seed bar and the buttons: the top of the map, where
// the house and the workshops stand, stays free to tap.
function layoutChrome(on){$('farm-canvas').parentElement.classList.toggle('layout-mode',on);$('placement').classList.toggle('layout-panel',on);}
function layoutObject(id){return S.me.objects.find(o=>o.id===id)||null;}
function syncLayout(){
 const st=S.layout;if(!st)return;LAYOUT.prune(st,S.me.objects);
 const objects=LAYOUT.draft(st,S.me.objects),bad=LAYOUT.conflicts(st,S.me.objects,S.me.size),sel=st.selected!=null?layoutObject(st.selected):null;
 scene.set({...S.me,objects},S.catalog);
 scene.relayout={selectedId:sel&&!st.pocket.has(sel.id)?sel.id:null,conflicts:objects.filter(o=>bad.has(o.id)),selected:sel&&!st.pocket.has(sel.id)?{...LAYOUT.place(st,sel)}:null,hold:sel?LAYOUT.place(st,sel):null};
 renderLayout();
}
function layoutTap(o,cell){
 const st=S.layout,sel=st.selected!=null?layoutObject(st.selected):null,hit=o&&o.id?layoutObject(o.id):null;
 if(sel&&hit?.id===sel.id){LAYOUT.select(st,sel.id);}
 else if(sel&&cell){LAYOUT.moveTo(st,sel,cell);}
 else if(hit){LAYOUT.select(st,hit.id);}
 syncLayout();
}
function renderLayout(){
 const n=$('placement'),st=S.layout;if(!st){n.hidden=true;return;}n.hidden=false;layoutChrome(true);
 const sel=st.selected!=null?layoutObject(st.selected):null,count=LAYOUT.moved(st,S.me.objects),why=LAYOUT.blocker(st,S.me.objects,S.me.size);
 const head=el('header',null,'placement-head'),copy=el('span',null,'placement-copy');
 copy.append(el('strong','Перепланировка'),el('small',count?`Изменено: ${count}`:'Урожай и работа не сбрасываются'));head.append(copy);n.replaceChildren(head);
 n.append(el('p',sel?`${objName(sel)}: нажми клетку, куда поставить. Можно и на занятую.`:'Нажми на объект, потом на клетку, куда его поставить.','note'));
 if(sel){const g=el('div',null,'qw-btn-group placement-options');g.setAttribute('role','group');g.setAttribute('aria-label','Действия с объектом');
  if(LAYOUT.rotatable(sel.type,S.catalog)&&!st.pocket.has(sel.id))g.append(button('Повернуть',()=>{LAYOUT.turn(st,sel);syncLayout();}));
  if(!st.pocket.has(sel.id))g.append(button('В карман',()=>{LAYOUT.toPocket(st,sel);syncLayout();}));
  g.append(button('Вернуть',()=>{LAYOUT.restore(st,sel);syncLayout();}));n.append(g);}
 if(st.pocket.size){const g=el('div',null,'qw-btn-group placement-options layout-pocket');g.setAttribute('role','group');g.setAttribute('aria-label','Карман');
  for(const id of st.pocket){const o=layoutObject(id);if(!o)continue;const b=button(objName(o),()=>{LAYOUT.select(st,id);syncLayout();});b.setAttribute('aria-pressed',String(st.selected===id));g.append(b);}
  n.append(el('p','В кармане — достань и поставь на карту:','note'),g);}
 if(why&&count)n.append(el('p',why,'note'));
 const row=el('div',null,'placement-actions');
 row.append(button('Отмена',cancelLayout,'secondary'),button(S.layout.saving?'Сохраняем…':'Сохранить',safe(saveLayout),'primary',!!why||!!st.saving));n.append(row);
}
async function saveLayout(){
 const st=S.layout;if(!st||st.saving||LAYOUT.blocker(st,S.me.objects,S.me.size))return;
 st.saving=true;renderLayout();let ok=false;
 try{ok=await command('relayout',{moves:LAYOUT.changes(st,S.me.objects)});}
 finally{if(S.layout===st){st.saving=false;if(ok)cancelLayout();else syncLayout();}}
}
// Beds and decor can be placed one after another: the mode stays open until «Готово», Esc, or the money/limit runs out.
// A curio, a keepsake, a festival gift, Филиныч's statue and «Лавка Филиныча» decor stand once per farm: after placing one the mode closes.
const repeatable=spec=>{const b=spec&&S.catalog.buildings[spec.id];return !!spec&&!spec.obj&&(spec.id==='plot'||!!b?.decor&&!b.curio&&!b.keepsake&&!b.land_fest&&!b.festival&&!b.statue&&!b.shop);};
function renderPlacement(){let n=$('placement'),p=S.placing;if(!p){n.hidden=true;return;}n.hidden=false;const again=repeatable(p.spec);
 const hint=(p.committing?'Сохраняем размещение…':p.cell?`Клетка ${p.cell.x+1}, ${p.cell.y+1} · нажми ещё раз или «Поставить»`:'Нажми на свободную клетку карты')+(p.count?` · поставлено: ${p.count}`:again?' · можно ставить подряд':'');
 const tree=p.spec.tree?ORCH.saplingRows(S.catalog,S.me,ORCH.view(S.me)).find(r=>r.id===p.spec.tree.species):null;
 const head=el('header',null,'placement-head'),copy=el('span',null,'placement-copy');
 const tier=(p.obj||p.spec)?.tier,spec=p.obj?(p.obj.type==='tree'?{species:p.obj.species}:{type:p.obj.type,w:p.obj.w,h:p.obj.h,tier}):tree?{species:tree.id}:p.spec.id&&S.catalog.buildings[p.spec.id]||p.spec.id==='plot'?{type:p.spec.id,w:p.spec.w||1,h:p.spec.h||1,tier}:null;
 if(spec)head.append(thumbCanvas(spec,'placement-thumb',96,72));
 const gift=decorGiftQty(p.spec.id),payment=p.gift?(gift?`${p.spec.tapestry?'Со склада':'Подарок'} ×${gift} · бесплатно`:'Подарок'):p.spec.cost?`${fmt(p.spec.cost)} мон.`:'бесплатно';
 const sub=p.obj?'Перемещение бесплатно':tree?`Дерево · ${p.spec.cost?`${fmt(p.spec.cost)} мон.`:'саженец'} · 1×1`:`${p.spec.w||1}×${p.spec.h||1} · ${payment}`;
 copy.append(el('strong',p.obj?`Переместить: ${objName(p.obj)}`:tree?tree.name:p.spec.name),el('small',sub));head.append(copy);
 n.replaceChildren(head);
 const purpose=!p.obj&&!tree&&p.spec.id?buildingPurpose(p.spec.id,S.catalog,recipeHidden).slice(0,S.catalog.decor_buffs?.[p.spec.id]?1:undefined):[];if(purpose.length)n.append(el('p',purpose.join(' '),'note placement-purpose'));
 if(tree&&!p.obj&&tree.options.length>1){const g=el('div',null,'qw-btn-group placement-options');g.setAttribute('role','group');g.setAttribute('aria-label','Чем оплатить саженец');
  for(const opt of tree.options){const label=opt.voucher==='free'?`Саженец ×${opt.qty}`:opt.voucher?`Талон · ${fmt(opt.price)} мон.`:`${fmt(opt.price)} мон.`,b=button(label,()=>{if(p.committing)return;p.spec=ORCH.plantSpec(tree,opt,S.catalog);if(scene.placement)scene.placement.spec=p.spec;renderPlacement();},'',p.committing||opt.price>S.me.coins);b.setAttribute('aria-pressed',String((p.spec.tree.voucher||null)===(opt.voucher||null)));b.title=opt.label;g.append(b);}
  n.append(g);}
 n.append(el('p',hint,'note'));
 let row=el('div',null,'placement-actions');row.append(button(p.count?'Готово':'Отмена',()=>{cancelPlacement();renderPanel();},'secondary',p.committing),button(p.committing?'Сохраняем…':tree&&!p.obj?'Посадить':'Поставить',safe(()=>commitPlacement(p)),'primary',!p.cell||p.committing));n.append(row);}
async function commitPlacement(p){if(!p.cell||S.placing!==p||p.committing)return;const cell={x:p.cell.x,y:p.cell.y};p.committing=true;renderPlacement();let ok=false;
 try{if(p.spec.tree)ok=await command(...ORCH.plantCommand(p.spec,cell));else{const data=p.obj?{object:p.obj.id,x:cell.x,y:cell.y,revision:p.obj.revision}:{type:p.spec.id,x:cell.x,y:cell.y};if(p.gift)data.gift=true;ok=await command(p.obj?'move':'build',data);}}
 finally{p.committing=false;if(S.placing===p)renderPlacement();}
 if(S.placing!==p)return;
 if(!ok){if(p.gift&&!decorGiftQty(p.spec.id)){cancelPlacement();renderPanel();}return;}
 if(!p.obj){rememberPlaced(p.spec);renderSeeds();}
 const again=repeatable(p.spec);
 const canRepeat=p.gift?decorGiftQty(p.spec.id)>0:S.me.coins>=p.spec.cost&&S.me.level>=(p.spec.level||1);
 if(again&&canRepeat){p.count=(p.count||0)+1;p.cell=null;scene.placement.cell=null;scene.dirty=true;renderPlacement();}
 else{if(again&&!p.gift)toast('Монет на следующую не хватает — режим закрыт.');cancelPlacement();renderPanel();}}
function renderProduction(p){heading('Мастерские','СЫРЬЁ СТАНОВИТСЯ ЧЕМ-ТО БОЛЬШИМ');note('Работа в очередях продолжается с закрытой вкладкой. Готовые товары ждут на полке, не пропадая.',p);bulkCard(p);for(let o of S.me.objects.filter(o=>o.type!=='plot'&&o.type!=='tree'&&!['house','barn'].includes(o.type)&&!S.catalog.buildings[o.type]?.decor))p.append(objectButton(o));}
// On phones the panel is a sheet over the map: report how many canvas pixels it covers so the camera aims above it.
function sheetInset(){const p=$('panel').getBoundingClientRect(),c=$('farm-canvas').getBoundingClientRect();return matchMedia('(max-width:850px)').matches&&p.height&&p.top<c.bottom?Math.max(0,c.bottom-p.top):0;}
function stateBadge(row){
 const {cat,info,o}=row;
 if(info.state==='ready')return ['Готово','ready'];
 if(info.state==='busy')return [`Идёт · ${timeText(info.at-now())}`,'busy'];
 if(info.state==='idle')return [cat==='animals'?(o.animal?'Ждёт корм':'Пусто'):'Свободно',''];
 return null;
}
function objectButton(o,row=null){
 row=row||{o,cat:categoryOf(o,S.catalog),info:readyInfo(o,now(),S.catalog)};
 let b=button(null,()=>{farmViewEpoch++;S.selected=o.id;S.tab='object';renderPanel();document.body.classList.add('panel-open');scene.focus(o,true,sheetInset());},`object-card${S.selected===o.id?' is-selected':''}`);
 let t=el('span');t.append(el('strong',objName(o)),el('small',` · ${o.x+1}, ${o.y+1}`));b.append(icon(objIcon(o)),t);
 const badge=stateBadge(row);if(badge){const label=el('span',badge[0],`state ${badge[1]}`);if(row.info.state==='busy'){label.dataset.until=row.info.at;label.dataset.untilPrefix='Идёт · ';updateTime(label);}b.append(label);}
 return b;
}
function renderObjects(p){
 heading('Найти на ферме','ВСЁ НА КАРТЕ');
 const t=now(),f=S.find,counts=countByCategory(S.farm.objects,S.catalog,t);
 const bar=el('div',null,'find-filters');bar.setAttribute('role','group');bar.setAttribute('aria-label','Что показать');
 const chip=(id,name,color)=>{
  const b=el('button');b.type='button';b.setAttribute('aria-pressed',String(f.category===id));
  if(color){const d=el('i',null,'dot');d.style.background=color;b.append(d);}
  b.append(el('span',name),el('span',String(counts[id].n),'count'));
  if(counts[id].ready)b.append(el('span',`✓ ${counts[id].ready}`,'ready-count'));
  b.onclick=()=>{f.category=id;renderPanel();};return b;
 };
 bar.append(chip('all','Все'),...CATEGORIES.filter(([id])=>id!=='other').map(([id,name,color])=>chip(id,name,color)));
 const only=el('button','Только готовое');only.type='button';only.setAttribute('aria-pressed',String(f.ready));only.onclick=()=>{f.ready=!f.ready;renderPanel();};bar.append(only);
 p.append(bar);
 const rows=listObjects(S.farm.objects,S.catalog,t,{category:f.category,onlyReady:f.ready});
 if(!rows.length)note(f.ready?'Готового пока нет — всё ещё в работе.':'Здесь пока пусто.',p);
 for(const r of rows)p.append(objectButton(r.o,r));
}
function renderWineAging(o,p){
 const aging=S.me.wine_aging;
 if(!aging)return;
 p.append(el('h3','Семейный запас','subheading'));
 const batch=aging.batch;
 const c=card(batch?`${itemName(batch.item)} ×2`:'Свободная полка',null,batch?.item||'wine_zero');
 if(batch){
  const next=batch.next_at;
  const collect=button('Забрать две бутылки',()=>{
   if(next!=null&&next<=now()){updateWineAgingDeadline();return;}
   command('wine_age_collect',{batch:batch.id,item:batch.item});
  },'primary wide');
  if(next!=null){
   const copy=el('p',null,'note');
   copy.dataset.wineAgingNext=next;
   copy.append(el('span',`Следующая выдержка · ${itemName(batch.next_item)} · `),wineAgingDate(next,true));
   c.append(copy,collect);
   if(next<=now())markWineAgingDue(copy);
  }else c.append(collect);
 }else{
  const needs={wine_zero:2};
  note('Одна партия на всю ферму. Выдержка меняется через 7, 14 и 30 реальных дней. Забрать бутылки можно в любой момент.',c);
  c.append(goods(needs),button('Поставить на выдержку',()=>command('wine_age_start',{object:o.id}),'primary wide',!aging.can_start||!enough(needs)));
 }
 if(aging.label_at!=null){
  const label=el('p',null,'note');
  label.append(el('strong','Долгожитель'),el('span',' · '),wineAgingDate(aging.label_at));
  c.append(label);
 }
 p.append(c);
}
function wineAgingDate(stamp,withTime=false){
 const date=new Date(stamp*1000),options={dateStyle:'medium'};
 if(withTime)options.timeStyle='short';
 const text=el('time',displayDate(date,options));
 text.dateTime=date.toISOString();
 return text;
}
function markWineAgingDue(status){
 const card=status.parentElement;
 card.querySelector('.card-header strong').textContent='Партия на полке';
 card.querySelector('button').disabled=true;
 status.textContent='Обновляем срок выдержки…';
}
function updateWineAgingDeadline(){
 if(S.tab!=='object'||!own()||!S.me.wine_aging?.batch)return;
 const status=$('panel-content').querySelector('[data-wine-aging-next]');
 if(!status||status.dataset.refreshRequested||Number(status.dataset.wineAgingNext)>now())return;
 markWineAgingDue(status);
 status.dataset.refreshRequested='1';
 poll();
}
function renderWineAgingOrders(p){
 const orders=own()&&S.me.wine_aging?.orders;
 if(!orders?.length)return;
 p.append(el('h3','Заказы на выдержанное вино','subheading'));
 for(const order of orders){
  const needs={[order.item]:order.quantity},c=card(order.name,null,order.item);
  const body=el('div',null,'qw-action-row order-body'),info=el('div',null,'order-info');
  info.append(goods(needs),el('span',`+${fmt(order.coins)} монет`,'reward'));
  body.append(info,button('Доставить',()=>command('wine_age_order',{item:order.item}),'primary order-go',!enough(needs)));
  c.append(body);
  p.append(c);
 }
}
// The breeder's «Питомник» (qw_farm/nursery.py): two crops of the store, ten of each, crossed into a pack of sort seeds,
// once a day; a second cross the same day for the cartographer's trail map. Two lists pick the crops.
function renderNursery(p){
 const st=S.me.nursery;if(!st)return;
 const q=st.qty,c=card('Скрещивание',`По ${q} шт. двух культур → сортовые семена ×1`,'sort_seeds');
 note('Пакет посыпают на растущую грядку (кнопка в её карточке): урожай с неё будет на 30 % больше.',c);
 if(st.crossed&&st.extra){note('Сегодня оба скрещивания сделаны. Новое — завтра.',c);p.append(c);return;}
 const crops=Object.values(S.catalog.crops).filter(x=>!x.exotic&&!x.orchard&&stock(x.id)>=q).map(x=>x.id);
 if(crops.length<2){note(`Нужны две разные культуры со склада, по ${q} штук каждой.`,c);p.append(c);return;}
 const pick=S.nurseryPick=(S.nurseryPick||[]).filter(id=>crops.includes(id));
 while(pick.length<2)pick.push(crops.find(id=>!pick.includes(id)));
 const lists=[0,1].map(i=>{const [wrap,sel]=field(i?'Вторая культура':'Первая культура','select');
  for(const id of crops){const opt=el('option',`${itemName(id)} · ${stock(id)}`);opt.value=id;sel.append(opt);}
  sel.value=pick[i];sel.onchange=()=>{pick[i]=sel.value;renderPanel();};c.append(wrap);return sel;});
 const useMap=st.crossed,why=pick[0]===pick[1]?'Нужны две разные культуры.':useMap&&!stock('trail_map')?'Второе скрещивание сегодня — за карту короткой тропы.':'';
 c.append(button(useMap?'Скрестить за карту короткой тропы':'Скрестить',()=>{S.nurseryPick=null;command('nursery_cross',{a:lists[0].value,b:lists[1].value,map:useMap});},'primary wide',!!why));
 if(why)c.append(el('p',why,'qw-btn-hint'));
 p.append(c);
}
function renderObject(p){let o=S.farm.objects.find(o=>o.id===S.selected);if(!o){S.tab='orders';renderPanel();return;}heading(objName(o),own()?'ТВОЁ ХОЗЯЙСТВО':'В ГОСТЯХ У СОСЕДА');
 if(o.type==='plot'){
  let c=o.crop;if(c){let box=card(itemName(c.id),`Урожай ×${c.yield_qty}`,c.id);box.append(timer(c.ready_at));box.append(growthMeter(c.planted_at,c.ready_at));if(c.fert===1)note('Грядка подкормлена: урожай будет больше на четверть.',box);if(c.sort===1)note('Грядка посыпана сортовыми семенами: урожай будет больше на 30 %.',box);else if(own()&&stock('sort_seeds')&&c.ready_at>now())box.append(button(`Посыпать сортовыми семенами · ${stock('sort_seeds')}`,()=>command('sort_sow',{object:o.id,revision:o.revision}),'secondary wide'));if(own()){const acts=el('div',null,'qw-btn-row plot-actions');acts.append(button('Выкопать',()=>confirmDigUp(o),'secondary',c.ready_at<=now()),button('Собрать',()=>command('harvest',{object:o.id,revision:o.revision}),'primary',c.ready_at>now()));box.append(acts);}else if(c.ready_at<=now()&&S.farm.permissions.mischief)box.append(button(c.stolen?'С грядки уже стащили':c.yield_qty<2?'Тут всего одна штука':'Стащить пару штук',()=>command('steal',{object:o.id,revision:o.revision},S.farm.id),'primary wide',!!c.stolen||c.yield_qty<2));
  else if(S.farm.permissions.allow_help)box.append(button(c.helped?'Сосед уже помог':'Полить грядку',()=>command('help',{object:o.id,revision:o.revision},S.farm.id),'primary wide',c.helped||c.ready_at<=now()));p.append(box);}else if(own()){note('Выбери семена внизу и нажми грядку — или посади выбранную культуру здесь.',p);p.append(button(`Посадить: ${itemName(S.seed)}`,()=>command('plant',{object:o.id,crop:S.seed,revision:o.revision}),'primary wide'));}else note('Грядка отдыхает до следующего посева.',p);
 }else if(o.type==='tree'){renderTree(o,p);return;
 }else if(o.type==='house'){note('Дом Филиныча — место, где урожай становится частью фермы.',p);renderMinigame('house',p);renderProjectHouse(p);if(own())p.append(button('Открыть заказы',()=>selectTab('orders'),'primary wide'));}
 else if(!own()){note('Владелец занимается производством сам. Найди растущую грядку, чтобы помочь.',p);renderVisitActions(p);return;}
 else if(o.type==='barn'){note('Здесь сохраняется весь урожай. Ограничения вместимости нет: улучшенный склад приносит больше монет при продаже.',p);renderMinigame('barn',p);renderProjectBarnShelf(p);p.append(button('Открыть склад',()=>selectTab('inventory'),'primary wide'));upgradeCard(o,p);}
 else {
  const purpose=buildingPurpose(o.type,S.catalog,recipeHidden);if(purpose.length)note(purpose.join(' '),p);
  const buff=S.catalog.decor_buffs?.[o.type];if(buff&&own()){const n=DECOR.reached(buff,o,S.me.objects,o.id).length;note(n?`Сейчас рядом под баффом: ${n}.`:'Рядом пока нет подходящих объектов: перемести декор поближе к ним.',p);}
  if(o.type==='cellar')renderWineAging(o,p);
  if(o.type==='nursery'&&own())renderNursery(p);
  let animal=Object.values(S.catalog.animals).find(a=>a.building===o.type);
  if(animal){let c=card(animal.name,'Помощник может повторять кормление на активной смене.',Object.keys(animal.outputs)[0]);if(!o.animal)c.append(button(`Поселить за ${animal.cost} монет`,()=>command('buy_animal',{object:o.id,animal:animal.id}),'primary wide',S.me.coins<animal.cost));else{const repeatOn=o.animal_repeat??true,repeat=repeatToggle(`кормления ${animal.name.toLowerCase()}`,repeatOn,()=>command('set_animal_repeat',{object:o.id,enabled:!repeatOn})),usesGrass=!!animal.inputs?.feed;if(usesGrass){const [wrap,toggle]=checkbox('Кормить травой',o.grass_feed!==false);wrap.classList.add('grass-feed-toggle');toggle.onchange=()=>command('grass_feed',{object:o.id,enabled:toggle.checked});c.append(wrap);}if(o.animal_job){c.append(el('p','Продукция будет готова через:','note'),timer(o.animal_job.ready_at),goods(o.animal_job.outputs,false));const actions=el('div',null,'qw-btn-row animal-production-actions');actions.append(repeat,button('Забрать продукцию',()=>command('collect_animal',{object:o.id}),'primary',o.animal_job.ready_at>now()));c.append(actions);}else{let bt=batchOf(animal,o),feed=bt.inputs.feed||0,grassUsed=usesGrass&&o.grass_feed!==false?Math.min(feed,Math.floor(stock('grass')/2)):0,needs={...bt.inputs};if(grassUsed)needs.feed=feed-grassUsed;c.append(goods(bt.inputs));if(grassUsed)c.append(el('p',`Луговая трава ×${grassUsed*2} заменит зерносмесь ×${grassUsed}.`,'note'));c.append(el('p',`Одна порция: ${duration(bt.seconds)} → ${Object.entries(bt.outputs).map(([id,q])=>`${itemName(id)} ×${q}`).join(', ')}`,'note'));const actions=el('div',null,'qw-btn-row animal-production-actions');actions.append(repeat,button('Накормить',()=>command('feed',{object:o.id}),'primary',!enough(needs)));c.append(actions);}note('Повтор выполняет помощник-животновод на активной смене; без него настройка ждёт.',c);}p.append(c);upgradeCard(o,p);}
  const recipes=Object.values(S.catalog.recipes).filter(r=>r.building===o.type&&!recipeHidden(r));
   if(recipes.length){note(`Мастерская ${lvlOf(o)} уровня · ${o.jobs.length} / ${slotsOf(o)} мест занято`,p);{const mem=recipeMemory(o);if(mem.length){const t=now(),hasMasterOnShift=Object.entries(S.me.helpers||{}).some(([id,helper])=>{const spec=S.catalog.helpers?.[id],shift=helper.shift,z=helper.zone;return spec?.role==='craft'&&shift?.status==='working'&&shift.until>t&&shift.remaining>0&&(!z||(o.x<z.x+z.w&&o.x+o.w>z.x&&o.y<z.y+z.h&&o.y+o.h>z.y));});note(`Автоповтор включён: ${mem.map(id=>S.catalog.recipes[id].name).join(', ')}.`,p);if(!hasMasterOnShift)note('Повтор ждёт мастера на активной смене в зоне этой мастерской.',p);else if(o.jobs.length>=slotsOf(o))note('Повтор ждёт свободного места в очереди.',p);else if(!mem.some(id=>enough(NAV.recipeInputs(S.catalog.recipes[id],o.level))))note('Повтор ждёт сырьё.',p);else note('Мастер повторит включённые рецепты, если хватит смены и лимита действий.',p);const pending=mem.filter(id=>!o.jobs.some(j=>j.recipe===id));if(pending.length){const box=el('div',null,'repeat-chips qw-btn-stack');for(const id of pending){const chip=repeatToggle(S.catalog.recipes[id].name,true,()=>command('set_recipe_repeat',{object:o.id,recipe:id,enabled:false}));chip.append(el('span',S.catalog.recipes[id].name));box.append(chip);}p.append(box);}}else note('Автоповтор выключен. Включи его круговой стрелкой рядом с партией.',p);}
   const readyCount=o.jobs.filter(j=>j.ready_at<=now()).length;
   if(readyCount>=2)p.append(button(`Забрать всё готовое · ${readyCount}`,()=>command('collect_building',{object:o.id}),'primary wide'));
   for(let j of o.jobs){let row=el('div',null,'queue-job'),ready=j.ready_at<=now(),repeating=recipeMemory(o).includes(j.recipe);row.append(repeatToggle(S.catalog.recipes[j.recipe]?.name||'продукции',repeating,()=>command('set_recipe_repeat',{object:o.id,recipe:j.recipe,enabled:!repeating})),button(ready?'Забрать':'Отменить',()=>ready?command('collect',{object:o.id,job:j.id}):(j.starts_at>now()&&!repeating)?command('cancel_job',{object:o.id,job:j.id}):confirmCancelJob(o,j),ready?'primary small':'light small'),el('strong',S.catalog.recipes[j.recipe]?.name||'Продукция'));let s=el('small');s.append(j.starts_at>now()?el('span','В очереди · '):el('span',''),timer(j.ready_at));row.append(s);p.append(row);}
   renderLessonCard(o,p);
   for(let r of recipes){let c=card(r.name,null,Object.keys(r.outputs)[0]);const [row,lock]=recipeRow(o,r);c.append(row);if(lock)note(lock.hint,c);p.append(c);}
   upgradeCard(o,p);
  }
  if(S.catalog.buildings[o.type]?.decor)note('Маленькая деталь, которая делает место твоим. Можно переставить в любой свободный уголок.',p);
 }
 if(own()){
  const move=button('Переместить объект',()=>beginPlacement({w:o.w,h:o.h,name:objName(o)},o),'text-button');
  const lastCellarWithBatch=o.type==='cellar'&&S.me.wine_aging?.batch&&S.me.objects.filter(obj=>obj.type==='cellar').length===1;
  const reason=o.type==='house'||o.type==='barn'?'Дом и склад нельзя снести.':o.crop?'Сначала освободи грядку от урожая.':o.jobs?.length?'Сначала забери или отмени работу в очереди.':o.animal_job?'Сначала забери продукцию животных.':o.animal?'В домике есть животные — убрать его пока нельзя.':lastCellarWithBatch?'Сначала забери бутылки из семейного запаса.':null;
  const label=o.type==='road'?'Убрать дорогу':o.type==='plot'?'Убрать грядку':'Снести постройку';
  const remove=button(label,()=>confirmDemolish(o),'text-button danger',!!reason);
  if(reason){remove.title=reason;note(reason,p);}
  const acts=el('div',null,'qw-btn-row object-actions');acts.append(move,remove);p.append(acts);
 }
}
/* Textile lessons of Кошка Соня: a delivered step opens the recipes marked `teach` sooner (server: textile.recipe_level).
   Dyer's notes are the opposite: a recipe marked `dyeworks` is opened only by its seal, never by the plain level. */
function recipeLock(r){return typeof MERCH==='undefined'?null:MERCH.scrollLock(r,S.me);}
const dyeSealed=()=>(S.me?.dyeworks?.recipes||[]).map(r=>r.recipe);
// A note the farm has not learned yet stays out of the workshop: the farm never says where the riddles are (owner 2026-11-20).
const dyeLocked=r=>!!r.dyeworks&&!dyeSealed().includes(r.dyeworks);
// What this farm never sees: an unlearned dyer's note and another calling's own good (FARM_CALLINGS.md, stage 2) — the workshop,
// its description, the catalogue info and «где взять» all leave them out, so no text promises what the farm cannot make.
const recipeHidden=r=>dyeLocked(r)||!callingOpen(r,S.me?.callings);
// The bed crops of the seed strip and the catalogue: no exotic seed, no orchard fruit, no other calling's sort.
const bedCrops=()=>Object.values(S.catalog.crops).filter(c=>!c.exotic&&!c.orchard&&callingOpen(c,S.me?.callings));
// Every dyeworks recipe a learned note opens (the mordant note also opens «Протрава на квасцах»), each note's own recipe first.
function dyeRecipes(){return dyeSealed().flatMap(id=>Object.values(S.catalog?.recipes||{}).filter(x=>x.building==='dyeworks'&&x.dyeworks===id).sort((a,b)=>(a.id!==id)-(b.id!==id)));}
// One row builder for every workshop card, so the Красильня screen cannot offer what the server would refuse (level, scroll, full queue).
function recipeRow(o,r){
 const inputs=NAV.recipeInputs(r,o?o.level:1),row=el('div',null,'qw-action-row recipe-row'),info=el('div',null,'recipe-info');
 info.append(goods(inputs));
 const out=Object.entries(r.outputs).map(([id,q])=>`${itemName(id)} ×${q}`).join(', ');
 info.append(el('p',`→ ${out} · ${duration(r.seconds*(r.no_level_speedup||!o?1:speedOf(o)))}`,'recipe-time'));
 const lock=o?recipeLock(r):null,lv=o?recipeLevel(r):10**6;
 row.append(info,button(lock?lock.label:o&&lv>S.me.level?`Нужен ${lv} уровень`:'В очередь',()=>command('queue',{object:o&&o.id,recipe:r.id}),'secondary recipe-go',!o||!!lock||lv>S.me.level||!enough(inputs)||o.jobs.length>=slotsOf(o)));
 return [row,lock];
}
const recipeLevel=r=>{if(r.scroll&&!(S.me?.merchant?.scrolls||[]).includes(r.scroll))return 1e6;if(recipeHidden(r))return 1e6;const t=r.teach;return t&&(S.me?.lessons?.[t.track]||0)>=t.step?Math.max(1,r.level-t.early):r.level;};
function renderLessonCard(o,p){
 for(const track of Object.values(S.catalog.lessons||{})){
  const taught=Object.values(S.catalog.recipes).filter(x=>x.teach?.track===track.id);
  if(!taught.some(x=>x.building===o.type))continue;
  const done=S.me?.lessons?.[track.id]||0,step=track.steps[done];
  if(!step){note(`${track.npc}: все уроки пройдены.`,p);continue;}
  const opens=taught.filter(x=>x.teach.step===step.step).map(x=>x.name.toLowerCase()).join(', ');
  const c=card(track.name,`${track.npc}: «${step.text}»${opens?`. Откроет раньше: ${opens}`:''}`,'yarn');
  c.append(goods(step.items),button(S.me.level<step.level?`Нужен ${step.level} уровень`:'Сдать урок',()=>command('lesson_deliver',{track:track.id}),'secondary wide',S.me.level<step.level||!enough(step.items)));
  p.append(c);
 }
}
function confirmDemolish(o){
 modal(`Удалить «${objName(o)}»?`,REFUND.demolishText(S.catalog,o,now(),objName(o)), [
  button('Подтвердить удаление',safe(async()=>{const d=$('dialog');d.close();if(await command('demolish',{object:o.id,revision:o.revision})){
   S.selected=null;scene.selected=null;scene.dirty=true;S.tab='objects';renderRail();renderPanel();
  }}),'primary')
 ]);
}
async function visit(id){if(S.layout)cancelLayout();const epoch=++farmViewEpoch,identity=S.me?.id,tab=S.tab;try{let r=await request(API+'/farms/'+id);if(epoch!==farmViewEpoch||S.me?.id!==identity||S.tab!==tab)return;S.farm=r.farm;S.selected=null;S.tab='neighbors';scene.set(S.farm,S.catalog);scene.fit();updateHUD();renderSeeds();renderPanel();renderRail();showPanel();}catch(e){if(epoch===farmViewEpoch)toast(e.message,true);}}
function backHome(){farmViewEpoch++;S.farm=S.me;S.selected=null;S.tab='orders';scene.set(S.me,S.catalog);scene.fit();updateHUD();renderSeeds();renderRail();renderPanel();}
function renderVisit(p){heading('В гостях','У СОСЕДА ВСЕГДА ЧТО-ТО РАСТЁТ');note('Можно помочь с растущими грядками, а с созревшей — стащить пару штук. Монеты и склад хозяина остаются приватными.',p);renderVisitActions(p);}
// Owner, 2026-12-12: neighbours' mischief needs no consent; the owner's only protection is the guard dog.
function renderMischief(p,f){
 const c=card('Шалости',f.guarded?'У соседа Пёс Дружок: иногда ловит, штраф 20 монет хозяину':'Пса у соседа нет','helper_watchdog');
 note('Подпусти безвредного гостя: хозяин прогонит его одним нажатием.',c);
 const row=el('div',null,'qw-btn-row qw-equal');row.setAttribute('role','group');row.setAttribute('aria-label','Кого подпустить к соседу');
 for(const [kind,label]of [['goose','Гусь'],['raccoon','Енот'],['goat','Коза']])row.append(button(label,()=>command('prank',{kind},f.id),'secondary'));
 const stack=el('div',null,'qw-btn-stack');stack.append(row,button('Стащить мелочь со склада',()=>command('pinch',{},f.id),'secondary wide'));c.append(stack);
 note('Со склада берётся одна штука того, чего у соседа больше двадцати. С созревшей грядки — пара штук: нажми на неё.',c);p.append(c);
}
function renderVisitActions(p){const f=S.farm;let row=el('div',null,'pill-row');row.append(button('На свою ферму',backHome,'secondary'));p.append(row);
 if(f.permissions.mischief)renderMischief(p,f);
 if(f.permissions.allow_gifts){let c=card('Посылка соседу','Открывается после заказа и четырёх сборов','friends');let [iw,i]=field('Товар','select');for(let [id,q]of Object.entries(S.me.inventory).filter(([id,q])=>q>0&&!MERCH.isBound(S.catalog,id))){let op=el('option',`${itemName(id)} · ${q}`);op.value=id;i.append(op);}let[qw,q]=field('Количество','number',1);q.min=1;q.max=10;c.append(iw,qw,button('Подарить',()=>command('gift',{item:i.value,qty:Number(q.value)},f.id),'primary wide',S.me.stats.orders<1||S.me.stats.harvests<4));p.append(c);}
 p.append(el('h3','Лавка соседа','subheading'));
 if(!f.listings.length)note('Сегодня лавка пуста. Загляни позже.',p);
 for(let lot of f.listings){let c=card(itemName(lot.item),`${lot.qty} шт. · ${lot.qty*lot.unit_price} монет`,lot.item);c.append(button('Купить',()=>command('buy',{listing:lot.id},f.id),'primary wide',S.me.stats.orders<3||S.me.coins-S.me.starter_credit<lot.qty*lot.unit_price));p.append(c);}
}
let neighborGeneration=0,neighborRequestEpoch=0,neighborList=null,neighborSnapshot=null,neighborGiftNotice=null;
async function updateNeighbors(){
 const list=neighborList,gen=neighborGeneration,epoch=++neighborRequestEpoch,identity=S.me?.id;
 if(!list||S.tab!=='neighbors'||!own()||!identity)return;
 const r=await request(API+'/neighbors');
 if(gen!==neighborGeneration||epoch!==neighborRequestEpoch||list!==neighborList||S.tab!=='neighbors'||!own()||S.me?.id!==identity||S.farm?.id!==identity)return;
 FRIEND_REQUESTS.setNeighbors(r.neighbors);
 const snapshot=JSON.stringify(r);
 if(snapshot===neighborSnapshot||list.contains(document.activeElement))return;
 neighborSnapshot=snapshot;list.replaceChildren();
 if(neighborGiftNotice){
  neighborGiftNotice.replaceChildren();
  const first=r.neighbors.find(n=>n.reward_claimable);
  if(first){const gift=button(null,()=>command('claim_neighbor_reward',{},first.id),'neighbor-gift-button');gift.append(icon('gift'));gift.setAttribute('aria-label',`Забрать подарок за соседство с ${first.name}`);gift.title='Забрать подарок';neighborGiftNotice.append(gift,el('span',`Доступен подарок за соседство${r.claimable_rewards>1?` · ${r.claimable_rewards}`:''}`));}
  else if(r.pending_rewards)neighborGiftNotice.append(el('span','Подарок за соседство появится, когда обновится лимит.'));
  neighborGiftNotice.hidden=!neighborGiftNotice.childNodes.length;
 }
 const publicCode=id=>String(id).replace(/-/g,'').slice(0,8).toUpperCase().replace(/^(.{4})(.{4})$/,'$1-$2');
 for(let n of r.neighbors){let status=n.status==='outgoing'?'Заявка отправлена · жди принятия владельцем':{incoming:'Просится в соседи',accepted:'Ваше соседство подтверждено'}[n.status],c=card(n.name,status,'friends'),row=el('div',null,'card-footer');c.append(el('small',`Первые 8 знаков ID: ${publicCode(n.id)}`,'farm-public-code'));if(n.status==='incoming')row.append(button('Принять',()=>command('accept_neighbor',{},n.id),'primary small'));if(n.status==='accepted')row.append(button('В гости',()=>visit(n.id),'primary small',!n.can_visit));if(n.reward_claimable){const gift=button(null,()=>command('claim_neighbor_reward',{},n.id),'neighbor-gift-button');gift.append(icon('gift'));gift.setAttribute('aria-label',`Забрать ${r.reward_per_neighbor} монет за соседство с ${n.name}`);gift.title=`Забрать ${r.reward_per_neighbor} монет`;row.append(gift);}else if(n.reward_pending)row.append(el('small','Подарок ждёт лимита','neighbor-gift-pending'));row.append(button(n.status==='outgoing'?'Отменить':'Удалить',()=>command('remove_neighbor',{},n.id),'text-button'),button('Блок',()=>command('block',{},n.id),'text-button danger'));c.append(row);list.append(c);}
 if(!r.neighbors.length)list.append(el('p','Здесь появятся твои настоящие соседи.','empty'));
 if(r.public.length)list.append(el('h3','Открытые фермы','subheading'));
 for(let n of r.public){let c=card(n.name,'Публичная ферма');c.append(el('small',`Первые 8 знаков ID: ${publicCode(n.id)}`,'farm-public-code'),button('Посмотреть',()=>visit(n.id),'secondary small'),button('Пригласить',()=>command('request_neighbor',{},n.id),'text-button'));list.append(c);}
 if(r.blocked.length){list.append(el('h3','Заблокированные','subheading'));for(let id of r.blocked){let c=card('Закрытый доступ',id);c.append(button('Снять блокировку',()=>command('unblock',{},id),'text-button'));list.append(c);}}
}
function renderNeighbors(p){heading(own()?'Соседи':'В гостях','МАЛЕНЬКИЕ ПОСТУПКИ СОЗДАЮТ ИСТОРИИ');if(!own()){renderVisit(p);return;}FRIEND_REQUESTS.renderNeighbors(p);neighborGiftNotice=el('div',null,'neighbor-gift-notice');neighborGiftNotice.hidden=true;p.append(neighborGiftNotice);renderSharing(p);let c=card('Код твоей фермы','Это публичный адрес, не секретный ключ','friends');c.append(el('div',S.me.id,'code'),button('Скопировать код',safe(async()=>{try{await navigator.clipboard.writeText(S.me.id);toast('Код фермы скопирован.');}catch{modal('Код твоей фермы',el('div',S.me.id,'code'));}}),'text-button'));p.append(c);
 const form=el('form'),[w,input]=field('Пригласить соседа по коду фермы');input.placeholder='Код фермы или ссылка из Telegram';input.required=true;let b=button('Пригласить',()=>{},'primary wide');b.type='submit';form.append(w,b);form.onsubmit=async e=>{e.preventDefault();let hint=parseInviteHint(input.value);if(!hint){toast('Вставь код фермы или ссылку-приглашение.',true);return;}if(parseInvite(hint))await command('request_neighbor',{},hint);else await safe(()=>acceptSharedInvite(hint))();};p.append(form);
 neighborList=el('div');neighborSnapshot=null;neighborGeneration++;p.append(neighborList);updateNeighbors().catch(e=>{if(S.tab==='neighbors'&&neighborList?.parentNode===p)note(e.message,neighborList);});}
function renderJournal(p){
 heading('Журнал фермы','ЧТО ПРОИСХОДИЛО У КАЛИТКИ');
 const rewards=S.me.farm_reward_history;
 const appendEvent=(entry,parent)=>{
  const row=el('div',entry.text,'event');
  row.append(el('small',displayDate(new Date(entry.at*1000))));
  const actual=bulkActualDetails(entry);
  if(actual)row.append(actual);
  parent.append(row);
 };
 if(rewards?.length){
  const section=el('section');
  section.append(el('h3','Полученные награды','subheading'));
  for(const entry of rewards)appendEvent(entry,section);
  p.append(section,el('h3','Последние события','subheading'));
 }
 note('История последних событий. Полный экономический журнал хранится отдельно на сервере.',p);
 for(const entry of S.me.events){
  if(!rewards?.length||entry.kind!=='claim_farm_reward')appendEvent(entry,p);
 }
 p.append(button('Показать движения ресурсов',safe(async()=>{let r=await request(API+'/ledger'),wrap=el('div');for(let x of r.entries.slice(0,25)){let n=el('div',`${x.kind} · ${x.coins_delta>=0?'+':''}${x.coins_delta} мон. · ${x.xp_delta>=0?'+':''}${x.xp_delta} XP`,'event');n.append(el('small',Object.entries(x.inventory_delta).map(([id,q])=>`${itemName(id)} ${q>0?'+':''}${q}`).join(', ')||'Без изменения склада'));wrap.append(n);}modal('Последние операции',wrap);}),'secondary wide'));
}
function renderSettings(p){heading('Твоя ферма','НАЗВАНИЕ И СОСЕДИ');renderViewSettings(p);const form=el('form'),[nw,name]=field('Название фермы','text',S.me.name);name.minLength=2;name.maxLength=24;name.required=true;let[vw,v]=field('Кто может смотреть','select');for(let [id,title]of [['friends','Только принятые соседи'],['private','Только я'],['public','Все игроки этого сервера']]){let o=el('option',title);o.value=id;v.append(o);}v.value=S.me.settings.visibility;form.append(nw,vw);// Owner, 2026-12-12: one switch for everything friendly; pranks and theft need no switch (the guard dog protects).
 const friendly=['allow_help','allow_gifts','allow_requests','allow_trade'];let[sw,share]=checkbox('Соседи могут помогать, дарить, просить и покупать в лавке',friendly.every(k=>S.me.settings[k]!==false));form.append(sw);
 note('Шалости соседей и «стырить» с созревших грядок работают всегда. Защита — Пёс Дружок в команде.',form);
 let b=button('Сохранить настройки',()=>{},'primary wide');b.type='submit';form.append(b);form.onsubmit=async e=>{e.preventDefault();await command('settings',{name:name.value,visibility:v.value,...Object.fromEntries(friendly.map(k=>[k,share.checked]))});};p.append(form);
}
// --- Equipment, helpers and exploration -------------------------------------
/* ---- r7: zones and bulk actions. Zone/area = null (whole land) or {x,y,w,h} in 0-based cells; the server decides everything ---- */
const AUTO=()=>S.catalog.automation;
const PRESETS=[['all','Вся ферма'],['left','Левая половина'],['right','Правая половина'],['top','Верхняя половина'],['bottom','Нижняя половина'],['tl','Левый верхний угол'],['tr','Правый верхний угол'],['bl','Левый нижний угол'],['br','Правый нижний угол'],['custom','Своя область…']];
function presetRect(id){
 const n=S.me.size,h=Math.ceil(n/2),r=n-h;
 return {all:null,left:{x:0,y:0,w:h,h:n},right:{x:h,y:0,w:r,h:n},top:{x:0,y:0,w:n,h:h},bottom:{x:0,y:h,w:n,h:r},tl:{x:0,y:0,w:h,h:h},tr:{x:h,y:0,w:r,h:h},bl:{x:0,y:h,w:h,h:r},br:{x:h,y:h,w:r,h:r}}[id];
}
const zoneText=z=>z?`колонки ${z.x+1}–${z.x+z.w}, ряды ${z.y+1}–${z.y+z.h}`:'вся ферма';
function matchPreset(z){for(const [id] of PRESETS)if(id!=='custom'&&JSON.stringify(presetRect(id))===JSON.stringify(z))return id;return 'custom';}
function zonePicker(label,zone,onChange){
 const wrap=el('div',null,'zone-picker'),[sw,sel]=field(label,'select'),custom=el('div',null,'zone-custom'),inputs={};
 for(const [id,name] of PRESETS){const o=el('option',name);o.value=id;sel.append(o);}
 for(const [k,t] of [['x1','Колонки от'],['x2','до'],['y1','Ряды от'],['y2','до']]){const [w,i]=field(t,'number');i.min=1;i.max=S.me.size;i.inputMode='numeric';inputs[k]=i;custom.append(w);}
 const fill=z=>{z=z||presetRect('tl');inputs.x1.value=z.x+1;inputs.x2.value=z.x+z.w;inputs.y1.value=z.y+1;inputs.y2.value=z.y+z.h;};
 const clamp=v=>Math.max(1,Math.min(S.me.size,Math.round(Number(v))||1));
 const get=()=>{
  if(sel.value!=='custom')return presetRect(sel.value);
  const x1=clamp(inputs.x1.value),x2=clamp(inputs.x2.value),y1=clamp(inputs.y1.value),y2=clamp(inputs.y2.value);
  return {x:Math.min(x1,x2)-1,y:Math.min(y1,y2)-1,w:Math.abs(x2-x1)+1,h:Math.abs(y2-y1)+1};
 };
 const sync=()=>{custom.hidden=sel.value!=='custom';onChange?.(get());};
 sel.value=matchPreset(zone||null);fill(zone);custom.hidden=sel.value!=='custom';
 sel.onchange=()=>{if(sel.value==='custom')fill(presetRect('tl'));sync();};
 for(const i of Object.values(inputs))i.onchange=sync;
 wrap.append(sw,custom);return {node:wrap,get};
}
const inArea=(o,z)=>!z||(o.x<z.x+z.w&&o.x+o.w>z.x&&o.y<z.y+z.h&&o.y+o.h>z.y);
// Display-only counters: the server recomputes everything when the command arrives.
// Recipes with workshop auto-repeat enabled, oldest first; falls back to the legacy single last_recipe.
function recipeMemory(o){const raw=Array.isArray(o.recipes_memory)?o.recipes_memory:(o.last_recipe?[o.last_recipe]:[]);return raw.filter(id=>S.catalog.recipes[id]);}
function repeatToggle(name,enabled,onClick){
 const b=button(null,onClick,`repeat-toggle${enabled?' is-on':''}`),ns='http://www.w3.org/2000/svg';
 const svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
 path.setAttribute('d','M12 5a7 7 0 0 1 6.3 4H16v2h6V5h-2v1.8A9 9 0 0 0 3.4 8H6a7 7 0 0 1 6-3zm6 10a7 7 0 0 1-6 4 7 7 0 0 1-6.3-4H8v-2H2v6h2v-1.8A9 9 0 0 0 20.6 16H18z');
 svg.append(path);b.append(svg);b.setAttribute('aria-pressed',String(enabled));
 b.setAttribute('aria-label',`${enabled?'Выключить':'Включить'} автоповтор: ${name}`);b.title=enabled?`Автоповтор включён: ${name}`:`Включить автоповтор: ${name}`;
 return b;
}
function bulkCounts(z){
 const objs=S.me.objects.filter(o=>inArea(o,z)).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0),t=now();
 // Feeding and workshop repeats are separate commands, each starting from the current stock.
 const feedStock={...S.me.inventory};let feed=0;
 for(const o of objs){
  if(!o.animal||o.animal_job||!S.catalog.animals[o.animal])continue;
  const needs={...batchOf(S.catalog.animals[o.animal],o).inputs},feedNeed=needs.feed||0;
  delete needs.feed;
  const grassAvailable=o.grass_feed!==false?Math.min(feedStock.grass||0,feedNeed*2):0;
  const grassUsed=grassAvailable-grassAvailable%2;
  const actualFeed=feedNeed-grassUsed/2;
  if((feedStock.feed||0)<actualFeed||!Object.entries(needs).every(([id,q])=>(feedStock[id]||0)>=q))continue;
  feedStock.grass=(feedStock.grass||0)-grassUsed;feedStock.feed=(feedStock.feed||0)-actualFeed;
  for(const [id,q] of Object.entries(needs))feedStock[id]-=q;
  feed++;
 }
 const once=bulkRepeatPlan(z,'once'),fill=bulkRepeatPlan(z,'fill');
 return {plots:objs.filter(o=>(o.type==='plot'&&o.crop&&o.crop.ready_at<=t)||(o.type==='tree'&&o.fruit&&o.fruit.ready_at<=t)).length,animals:objs.filter(o=>o.animal_job&&o.animal_job.ready_at<=t).length,
  workshops:objs.reduce((a,o)=>a+(o.jobs||[]).filter(j=>j.ready_at<=t).length,0),feed,once,fill,empty:objs.filter(o=>o.type==='plot'&&!o.crop).length};
}
// Display-only preview. The server settles due work and recalculates under its lock.
function bulkRepeatPlan(z,mode){
 const memory=o=>[...new Set(Array.isArray(o.recipes_memory)?o.recipes_memory:(o.last_recipe?[o.last_recipe]:[]))];
 const workshops=S.me.objects.filter(o=>inArea(o,z)&&memory(o).length).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
 const stock={...S.me.inventory},states=workshops.map(o=>({o,ids:memory(o),cursor:(o.recipe_cursor||0)%memory(o).length,left:Math.max(0,slotsOf(o)-(o.jobs||[]).length),seen:new Set()}));
 const entries=[],limits={full:0,locked:0,stock:0},take=needs=>{
  if(!Object.entries(needs).every(([id,q])=>(stock[id]||0)>=q))return false;
  for(const [id,q] of Object.entries(needs))stock[id]-=q;return true;
 };
 for(const state of states)if(!state.left)limits.full++;
 let progress=true;
 while(progress){
  progress=false;
  for(const state of states){
   if(!state.left)continue;
   const {o,ids}=state;let chosen=null;
   for(let step=0;step<ids.length;step++){
    const index=(state.cursor+step)%ids.length,id=ids[index],r=S.catalog.recipes[id];
    if(mode==='once'&&state.seen.has(id))continue;
    if(!r||r.building!==o.type||recipeLevel(r)>S.me.level){limits.locked++;continue;}
    if(!take(NAV.recipeInputs(r,o.level))){limits.stock++;continue;}
    chosen={index,id,r};break;
   }
   if(!chosen)continue;
   state.left--;state.seen.add(chosen.id);state.cursor=(chosen.index+1)%ids.length;
   entries.push({object:o.id,building:`${S.catalog.buildings[o.type]?.name||o.type} (${o.x+1}, ${o.y+1})`,recipe:chosen.id,name:chosen.r.name});progress=true;
  }
 }
 return {count:entries.length,entries,limits,free:states.reduce((n,s)=>n+Math.max(0,slotsOf(s.o)-(s.o.jobs||[]).length),0)};
}
function bulkActualDetails(e){
 if(!['repeat_once','fill_queues'].includes(e?.kind)||!Array.isArray(e.details)||!e.details.length)return null;
 const action=e.kind==='repeat_once'?'Каждый рецепт ×1':'Заполнить очереди';
 const details=el('details',null,'bulk-plan bulk-actual'),summary=el('summary',`Последний запуск: ${action} · ${e.details.length} партий`),list=el('ul'),grouped=new Map();
 for(const item of e.details){
  const o=S.me.objects.find(o=>o.id===item.object),r=S.catalog.recipes[item.recipe],key=`${item.object}:${item.recipe}`;
  const row=grouped.get(key)||{building:o?`${S.catalog.buildings[o.type]?.name||o.type} (${o.x+1}, ${o.y+1})`:item.object,name:r?.name||item.recipe,count:0};
  row.count++;grouped.set(key,row);
 }
 for(const row of grouped.values())list.append(el('li',`${row.building} · ${row.name} ×${row.count}`));
 details.append(summary,list);return details;
}
function bulkInfoButton(title,kind,getPlan){
 const lines=kind==='repeat_once'?
  ['В каждой мастерской выбранной области запускается по одной партии каждого рецепта с включённым повтором.',
   'Нужны свободные места и сырьё с общего склада. Если их не хватит, часть партий не запустится.',
   'Это разовый запуск. Круговые стрелки задают постоянный повтор: мастер на смене запускает включённые рецепты по кругу, пока хватает сырья и мест.']:
  ['В выбранной области свободные места заполняются рецептами с включённым повтором. Один рецепт может запуститься несколько раз.',
   'Все мастерские берут сырьё с общего склада. Заполнение может израсходовать весь доступный запас.',
   'Это разовый запуск. Круговые стрелки задают постоянный повтор: мастер на смене запускает включённые рецепты по кругу, пока хватает сырья и мест.'];
 const info=button(null,()=>{
  const plan=getPlan(),content=el('div',null,'bulk-info-copy'),preview=el('div',null,'bulk-info-preview');
  preview.append(el('strong','Состав запуска'));
  if(plan.count){
   const grouped=new Map();for(const e of plan.entries){const key=`${e.object}:${e.recipe}`,row=grouped.get(key)||{...e,count:0};row.count++;grouped.set(key,row);}
   const list=el('ul');for(const row of grouped.values())list.append(el('li',`${row.building} · ${row.name} ×${row.count}`));preview.append(list);
  }else preview.append(el('p','Сейчас нет доступных партий.','note'));
  const limits=[plan.limits.full?'места заняты':null,plan.limits.locked?'рецепт не открыт по уровню':null,plan.limits.stock?'не хватает сырья':null].filter(Boolean);
  if(limits.length)preview.append(el('p',`Ограничения: ${limits.join(', ')}.`,'note'));
  content.append(preview);for(const line of lines)content.append(el('p',line));modal(title,content);
 },'entry-info-btn bulk-info-btn');
 info.setAttribute('aria-label',`Подробнее: ${title}`);info.dataset.qwCrumb='bulk-info';info.append(el('span','i','entry-info-mark'));return info;
}
function bulkCard(p){
 if(!own())return;
 const c=card('Быстрые действия','Сотни нажатий не нужны: выбери область и действие','tractor'),box=el('div',null,'bulk-grid'),plans=el('div',null,'bulk-plans'),refreshBox=el('div',null,'bulk-refresh');
 let area=S.bulkArea||null;
 const draw=()=>{
  box.replaceChildren();plans.replaceChildren();const k=bulkCounts(area),crop=S.catalog.crops[S.seed],afford=crop&&!crop.exotic?Math.min(k.empty,Math.floor(S.me.coins/crop.cost),crop.seed?stock(crop.seed):Infinity):0;
  const awaiting=S.bulkAwaitingRefresh?.actor===S.me.id&&S.me===S.bulkAwaitingRefresh.view;
  if(!awaiting)S.bulkAwaitingRefresh=null;
  refreshBox.replaceChildren();if(awaiting)refreshBox.append(button('Действие сохранено · обновить результат',safe(()=>refresh()),'secondary wide'));
  const add=(text,kind,data,count,cls='secondary')=>box.append(button(text,()=>command(kind,{...data,area}),cls+' small',count===0));
  add(`Собрать грядки · ${k.plots}`,'collect_group',{group:'plots'},k.plots,'primary');
  add(`Собрать животных · ${k.animals}`,'collect_group',{group:'animals'},k.animals);
  add(`Собрать мастерские · ${k.workshops}`,'collect_group',{group:'workshops'},k.workshops);
  add(`Накормить всех · ${k.feed}`,'feed_all',{},k.feed);
  if(crop)add(`Посадить: ${crop.name} · ${afford}/${k.empty}`,'plant_many',{crop:crop.id},crop.level>S.me.level?0:afford);
  for(const [title,kind,plan] of [['Каждый рецепт ×1','repeat_once',k.once],['Заполнить очереди','fill_queues',k.fill]]){
    const section=el('section',null,'bulk-action'),heading=el('h4',`${title} · ${plan.count} партий`);
    section.append(heading,bulkInfoButton(title,kind,()=>bulkRepeatPlan(area,kind==='repeat_once'?'once':'fill')));
    section.append(button(S.pending?.kind===kind?'Подтверждаем запуск…':awaiting?'Ждём обновления…':title,()=>{const sent=command(kind,{area});draw();return sent;},'secondary wide',!!S.pending||awaiting||!plan.count));
   plans.append(section);
  }
 };
 const picker=zonePicker('Область действия',area,z=>{S.bulkArea=z;area=z;scene.areaPreview=z;scene.dirty=true;draw();});
 scene.areaPreview=area;scene.dirty=true;
 c.append(picker.node,box);
 const actual=bulkActualDetails(S.me.events?.[0]);if(actual)c.append(actual);
 c.append(refreshBox,plans,el('p','Используются рецепты с включённым повтором. План примерный: сервер сообщит фактический результат.','note'),el('p','Посадка берёт культуру из панели «Посадить» и сажает, пока хватает монет; сбор и кормление работают по тем же правилам, что и по одному.','note'));
 draw();p.append(c);
}
function zoneControls(parent,id,owned){
 const picker=zonePicker('Зона работы',owned.zone||null,z=>{scene.areaPreview=z||{x:0,y:0,w:S.me.size,h:S.me.size};scene.dirty=true;});
 parent.append(el('p',`Сейчас работает: ${zoneText(owned.zone)}`,'note'),picker.node,button('Назначить зону',()=>{scene.areaPreview=null;command('set_zone',{worker:id,zone:picker.get()});},'light wide'));
}
function shiftControls(parent,id,owned,spec){
 const shift=owned.shift;
 if(shift?.status==='working'){
   const quota=shift.quota||shift.done+shift.remaining;
   let c=el('div',null,'shift-box');c.append(el('strong',`На смене · сделано ${shift.done} из ${quota}`),meter(shift.done,quota),el('p',`Осталось до ${shift.remaining} действий. Оплачено до:`, 'note'),timer(shift.until));
   c.append(button('Остановить смену',()=>modal('Остановить помощника?','Уже выполненная работа остаётся. Оплата текущей смены не возвращается.',[button('Остановить',safe(async()=>{if(await command('stop_shift',{worker:id}))$('dialog').close();}),'primary')]),'text-button'));
   parent.append(c);zoneControls(parent,id,owned);return;
 }
 if(shift){const quota=shift.quota||shift.done+shift.remaining;note(shift.status==='finished'?(shift.remaining===0?`Лимит смены исчерпан: ${shift.done} из ${quota} действий. Помощник больше не работает до новой смены.`:`Время смены истекло: ${shift.done} из ${quota} действий. Помощник больше не работает до новой смены.`):`Предыдущая смена остановлена: ${shift.done} полезных действий.`,parent);note('Автопродления нет.',parent);}
 const [w,input]=field('Смена для '+spec.name,'select');
 for(let plan of Object.values(S.catalog.shifts)){const locked=(plan.level||1)>S.me.level;let opt=el('option',`${duration(plan.seconds)} · до ${plan.actions} действий · ${plan.cost} мон.${locked?` · с ${plan.level} ур.`:''}`);opt.value=plan.id;opt.disabled=locked;input.append(opt);}
 const saved=S.shiftChoice?.[id],ok=saved&&(S.catalog.shifts[saved].level||1)<=S.me.level;input.value=ok?saved:'short';
 const start=button('Начать смену',()=>command('start_shift',{worker:id,shift:input.value}),'secondary wide');
 const sync=()=>{const plan=S.catalog.shifts[input.value];start.disabled=S.me.coins<plan.cost||(plan.level||1)>S.me.level;};
 input.onchange=()=>{(S.shiftChoice||={})[id]=input.value;sync();};sync();
 parent.append(w,start);zoneControls(parent,id,owned);
}
function renderTeam(p){
 heading('Техника и команда','У КАЖДОГО СВОЁ ДЕЛО');bulkCard(p);scene.zones=Object.fromEntries([...Object.entries(S.me.helpers),...Object.entries(S.me.equipment)].filter(([,v])=>v.zone).map(([k,v])=>[k,v.zone]));
 const switches=el('div',null,'qw-btn-group team-tabs');switches.setAttribute('role','group');switches.setAttribute('aria-label','Раздел команды');for(let [id,label]of [['equipment','Техника'],['helpers','Помощники']]){const on=S.teamTab===id||!S.teamTab&&id==='equipment',b=button(label,()=>{S.teamTab=id;renderPanel();});b.setAttribute('aria-pressed',String(on));switches.append(b);}p.append(switches);
 if((S.teamTab||'equipment')==='equipment'){
  for(let spec of Object.values(S.catalog.equipment)){
   let owned=S.me.equipment[spec.id],c=card(spec.name,owned?'В хозяйстве':`${spec.cost} монет · уровень ${spec.level}`,spec.icon);note(spec.description,c);
   if(!owned)c.append(button(`Купить за ${spec.cost}`,()=>command('buy_equipment',{equipment:spec.id}),'primary wide',S.me.coins<spec.cost||S.me.level<spec.level));
   else if(spec.id==='tractor'){
    const [w,sel]=field('Культура для трактора','select');
    for(let crop of sortSeeds(bedCrops(),S.me.level,expeditionsDone()).filter(c=>!cropLock(c,S.me.level,expeditionsDone()))){const st=seedStats(crop,S.catalog.items[crop.id].price,S.speed,S.catalog.crop_classes);let o=el('option',`${crop.name} · ${st.label} · ${timeText(st.seconds)} · ${crop.cost} мон./грядка`);o.value=crop.id;sel.append(o);}sel.value=S.tractorCrop||S.lastRun?.tractor?.crop||S.seed;if(!sel.value)sel.value=sel.options[0]?.value;
    const info=el('p',null,'note'),go=button('',()=>{S.tractorCrop=sel.value;runPlan(planMachine({machine:spec.id,crop:sel.value,replant:false},S.me,S.catalog,now()));},'secondary wide');
    const upd=()=>{const plan=planMachine({machine:spec.id,crop:sel.value,replant:false},S.me,S.catalog,now());info.textContent=plan.ok?`Засеем ${plan.count} грядок: ${fmt(plan.cost)} монет на семена. За рейс — не больше 24 грядок.`:plan.why;go.textContent=plan.ok?`Засеять свободные · ${plan.count}`:'Засеять свободные';go.disabled=!plan.ok;};
    sel.onchange=()=>{S.tractorCrop=sel.value;upd();};upd();
    c.append(w,info,go);
   }else if(spec.id==='harvester'){
    const [w,replant]=checkbox('Сразу пересеять те же культуры',S.combineReplant!==false),info=el('p',null,'note'),go=button('',()=>{runPlan(planMachine({machine:spec.id,crop:'',replant:replant.checked},S.me,S.catalog,now()));},'secondary wide');
    const upd=()=>{const plan=planMachine({machine:spec.id,crop:'',replant:replant.checked},S.me,S.catalog,now());info.textContent=plan.ok?`Готово зерновых: ${plan.count}.${replant.checked?` Повторный посев: ${fmt(plan.cost)} монет.`:''} За рейс — не больше 24 грядок.`:plan.why;go.textContent='Отправить комбайн';go.disabled=!plan.ok;};
    replant.onchange=()=>{S.combineReplant=replant.checked;upd();};upd();
    c.append(w,info,go);
   }else shiftControls(c,spec.id,owned,spec);
   p.append(c);
  }
 }else{
  for(let spec of Object.values(S.catalog.helpers)){
   const owned=S.me.helpers[spec.id],c=card(spec.name,owned?'В команде':`${spec.cost} монет · уровень ${spec.level}`,spec.icon);note(spec.description,c);if(AUTO().roles[spec.role])c.append(el('span',AUTO().roles[spec.role],'tag'));
   if(!owned&&AVATARS[spec.name]){const pt=el('div',null,'hire-portrait');pt.setAttribute('role','img');pt.setAttribute('aria-label',spec.name);pt.append(icon(AVATARS[spec.name]));c.append(pt);}
   if(!owned)c.append(button(`Нанять за ${spec.cost}`,()=>command('hire_helper',{helper:spec.id}),'primary wide',spec.level>S.me.level||spec.cost>S.me.coins));
   else if(spec.role==='guide'){let trip=S.me.trips.find(t=>t.guide===spec.id||t.helper===spec.id);if(trip){c.append(el('p',tripCategory(trip)==='fishing'?'Сейчас на рыбалке':trip.helper===spec.id?'Сейчас на делянке: пила у тебя':'Сейчас в вылазке','note'),timer(trip.ready_at));}else c.append(button('Выбрать лесную тропу',()=>selectTab('forest'),'secondary wide'),button('Пойти на рыбалку',()=>selectTab('lake'),'secondary wide'));}
   else if(spec.role==='guard')note('Сторожит ферму всегда, смены не нужны.',c);
   else shiftControls(c,spec.id,owned,spec);
   p.append(c);
  }
 }
 note('Смены оплачиваются один раз и имеют предел работы. При отсутствии задач помощник ждёт. Время и результат считает сервер, открытая вкладка не нужна.',p);
}
function undoRules(){return S.catalog.undo||{window:60,late_refund_pct:50,late_loot_pct:50};}
function cropCost(c){return Number.isInteger(c.cost)?c.cost:(S.catalog.crops[c.id]?.cost||0);}
function tripTaken(trip){
 if(trip.taken)return trip.taken;
 const r=S.catalog.routes[trip.route];return {coins:r?r.cost:0,items:r?r.inputs:{}};
}
function undoLeft(since){return Math.ceil(since+undoRules().window-now());}
function undoFull(since){return now()<=since+undoRules().window;}
function digRefund(c){const cost=cropCost(c);return undoFull(c.planted_at)?cost:Math.floor(cost*undoRules().late_refund_pct/100);}
function jobRefund(j){const full=j.starts_at>now()||undoFull(j.starts_at),r={};for(let [k,q] of Object.entries(j.inputs||{})){const v=full?q:Math.floor(q*undoRules().late_refund_pct/100);if(v>0)r[k]=v;}return {items:r,full};}
function confirmCancelJob(o,j){
 const rf=jobRefund(j),name=S.catalog.recipes[j.recipe]?.name||'Партия',list=Object.entries(rf.items).map(([id,q])=>`${itemName(id)} ×${q}`).join(', ');
 const text=rf.full?`Ингредиенты вернутся полностью${list?': '+list:''}.`+(j.starts_at>now()?'':` Это ещё можно отменить без потерь, если подтвердить до истечения срока (ещё ${Math.max(0,undoLeft(j.starts_at))} с).`):`Партия остановится, продукции и опыта не будет. `+(list?`Вернётся половина ингредиентов: ${list}.`:'Ничего не вернётся.');
 const cancel=async()=>{$('dialog').close();await command('cancel_job',{object:o.id,job:j.id});};
 const tail=recipeMemory(o).includes(j.recipe)?' Автоповтор останется включённым; выключи его стрелкой, если не хочешь новой партии.':'';
 modal(`Отменить: ${name}?`,text+tail,[button('Отменить партию',safe(cancel),'primary')]);
}
function confirmDigUp(o){
 const c=o.crop;if(!c)return;
 const full=undoFull(c.planted_at),sum=digRefund(c);
 modal(`Выкопать: ${itemName(c.id)}?`,full?`Это ещё можно отменить без потерь: семена вернутся полностью, +${sum} монет (ещё ${Math.max(0,undoLeft(c.planted_at))} с). Урожая и опыта не будет.`:`Посадка пропадёт, урожая и опыта не будет. Вернётся половина цены семян: +${sum} монет.`,
  [button('Выкопать',safe(async()=>{$('dialog').close();await command('dig_up',{object:o.id,revision:o.revision});}),'primary')]);
}
function tripUndoLabel(trip){return undoFull(trip.started_at)?TRIP_WORDS[tripCategory(trip)].cancel:'Вернуться раньше';}
const TRIP_KINDS=['fishing','expedition','land'];
function routeCategory(route){const k=route?.category||route?.kind;return TRIP_KINDS.includes(k)?k:'forest';}
function tripCategory(trip){return TRIP_KINDS.includes(trip.kind)?trip.kind:routeCategory(S.catalog.routes[trip.route]);}
// Words of the three kinds of trips: the forest walk, fishing, the far expedition.
const TRIP_WORDS={forest:{name:'Вылазка',cancel:'Отменить вылазку',loot:'находок'},fishing:{name:'Рыбалка',cancel:'Отменить рыбалку',loot:'улова'},expedition:{name:'Экспедиция',cancel:'Отменить экспедицию',loot:'добычи'},land:{name:'Работа',cancel:'Отменить работу',loot:'добычи'}};
// Expeditions the farm has come back from: woad and madder beds open after catalog.crops[id].expeditions of them.
function expeditionsDone(){return S.me?.expeditions?.total||0;}
function expeditionLevel(){const l=Object.values(S.catalog?.routes||{}).filter(r=>r.kind==='expedition').map(r=>r.level);return l.length?Math.min(...l):0;}
function tripEarlyLoot(trip){
 const total=Math.max(1,trip.ready_at-trip.started_at),elapsed=Math.max(0,now()-trip.started_at),loot={},pct=undoRules().late_loot_pct;
 for(const [id,q] of Object.entries(trip.outputs)){const n=Math.floor(q*elapsed*pct/(total*100));if(n>0)loot[id]=n;}
 return loot;
}
function confirmTripReturn(trip){
 const box=el('div'),full=undoFull(trip.started_at),taken=tripTaken(trip),fishing=tripCategory(trip)==='fishing',words=TRIP_WORDS[tripCategory(trip)],cancel=words.cancel;
 if(full){
  box.append(el('p',`${words.name} отменится, всё взятое вернётся полностью${taken.coins?`: ${taken.coins} монет`:''}${Object.keys(taken.items).length?' и вещи с собой':''}. ${words.loot[0].toUpperCase()+words.loot.slice(1)} не будет (ещё ${Math.max(0,undoLeft(trip.started_at))} с).`));
  if(Object.keys(taken.items).length)box.append(goods(taken.items,false));
 }else{
  const loot=tripEarlyLoot(trip);
  box.append(el('p',`Ты вернёшься раньше срока и принесёшь только половину ${words.loot} пропорционально пройденному времени. Опыта не будет, взятое с собой и плата за выход не вернутся.${Object.keys(loot).length?' Сейчас это примерно:':fishing?gf(' Сейчас ты ещё ничего не успел поймать.',' Сейчас ты ещё ничего не успела поймать.',' Пока ничего не поймано.'):gf(' Сейчас ты ещё ничего не успел собрать.',' Сейчас ты ещё ничего не успела собрать.',' Пока ничего не собрано.')}`));
  if(Object.keys(loot).length)box.append(goods(loot,false));
 }
 modal(full?`${cancel}?`:'Вернуться раньше срока?',box,[button(full?cancel:'Вернуться',safe(async()=>{$('dialog').close();await command('abort_trip',{trip:trip.id});}),'primary')]);
}
function renderForest(p){
 heading('Лесные вылазки','ЗА ГРИБАМИ, ЯГОДАМИ И ИСТОРИЯМИ');
 renderTrips(p,'forest');
}
// The raven on the knight's stone speaks in a bubble beside it (a DOM card that follows the camera and stays inside the map on phones and desktops).
function showStoneSpeech(){
 const area=document.querySelector('.scene-area');if(!area)return;
 let b=S.stoneSpeech;
 if(!b){b=S.stoneSpeech=el('div',null,'stone-speech');b.setAttribute('role','status');b.append(el('strong','Ворон на камне: «Кар!»'),...['Налево пойдёшь — уху найдёшь,','направо — коня потеряешь,','а прямо — домой, на ферму.'].map(line=>el('span',line,'stone-speech-line')),el('i',null,'stone-speech-tail'));area.append(b)}
 // A thought, not a dialogue: it fades in, lingers a few seconds and fades out; tapping the stone again brings it back.
 b.hidden=false;b.dataset.hideAt=String(Date.now()+5200);placeStoneSpeech();requestAnimationFrame(()=>b.classList.add('on'));
}
function hideStoneSpeech(){const b=S.stoneSpeech;if(!b||b.hidden)return;b.classList.remove('on');setTimeout(()=>{if(!b.classList.contains('on'))b.hidden=true},500)}
function placeStoneSpeech(){
 const b=S.stoneSpeech;if(!b||b.hidden)return;
 const left0=Number(b.dataset.hideAt)-Date.now();
 if(villageVisible()||S.tab==='fields'||left0<-600){b.hidden=true;b.classList.remove('on');return}
 if(left0<500)b.classList.remove('on');
 const rv=scene.stoneRavenPos(),p=scene.worldToScreen(rv.x,rv.y),area=b.parentElement.getBoundingClientRect(),cv=$('farm-canvas').getBoundingClientRect();
 const ax=p.x+cv.left-area.left,ay=p.y+cv.top-area.top,w=b.offsetWidth,h=b.offsetHeight,m=8;
 // The cloud floats up and to the right of the raven so it never covers the bird, and the tail still points at it.
 const left=Math.min(Math.max(m,ax-w*.28),Math.max(m,area.width-w-m));
 let top=ay-h-34,below=false;if(top<m){top=ay+30;below=true}
 b.style.left=`${Math.round(left)}px`;b.style.top=`${Math.round(Math.min(Math.max(m,top),Math.max(m,area.height-h-m)))}px`;
 b.style.setProperty('--tail',`${Math.round(Math.min(Math.max(16,ax-left),w-16))}px`);b.toggleAttribute('data-below',below);
}
// The tea arbor: a rest stop with a summary of what is ready and Филиныч's tea-time question (the same server game and cooldown as in his house).
function renderArbor(p){
 heading('Чайная беседка','ПЕРЕРЫВ С ФИЛИНЫЧЕМ');
 const t=now(),objects=S.me.objects||[],crops=objects.filter(o=>(o.type==='plot'&&o.crop&&o.crop.ready_at<=t)||ORCH.ripe(o,t)).length,jobs=objects.filter(o=>o.jobs?.some(j=>j.ready_at<=t)||(o.animal_job&&o.animal_job.ready_at<=t)).length,orders=(S.me.orders||[]).length;
 note('Присядь, выдохни и посмотри, что на ферме уже ждёт тебя. Филиныч любит задавать вопрос за чаем.',p);
 const c=card('Что ждёт на ферме','Сводка за чаем','home');
 const rows=[[`Готовый урожай: ${crops}`,crops>0,'Собрать',()=>{closePanel();const o=objects.find(o=>(o.type==='plot'&&o.crop&&o.crop.ready_at<=t)||ORCH.ripe(o,t));if(o)scene.focus(o,true,window.innerWidth<=850?Math.round(window.innerHeight*.4):0);}],[`Готово в мастерских и у животных: ${jobs}`,jobs>0,'Показать',()=>selectTab('production')],[`Заказов на доске: ${orders}`,orders>0,'К заказам',()=>selectTab('orders')]];
 for(const [text,active,label,go] of rows){const line=el('div',null,'card-footer');line.append(el('span',text,'reward'),button(label,go,'secondary',!active));c.append(line);}
 p.append(c);
 renderMinigame('house',p);
}
function renderLake(p){
 heading('Озеро','ТИХАЯ ВОДА, ХОРОШИЙ УЛОВ');
 note('Рыбачить можно прямо с берега. Причал строится у Филиныча: собери материалы проекта в складе и заверши этап в доме.',p);
 renderSwans(p);
 renderDuck(p);
 renderTrips(p,'fishing');
 renderFishJournal(p);
}
// «Журнал улова» (FARM_TRIP_MINIGAMES.md §10.5): owner-only, written by the server when a played fishing game lands fish.
// Rare fish live only here: they are never items and never sold.
function renderFishJournal(p){
 const f2=S.catalog?.trip_games?.fish2;if(!f2||!S.me)return;
 const j=S.me.fish_journal||{},ids=Object.keys(f2.species),got=ids.filter(id=>j[id]);
 const place=id=>{const rid=Object.keys(f2.routes).find(r=>f2.routes[r].rare===id);return S.catalog.routes[rid]?.name||'';};
 const c=card('Журнал улова',`Поймано видов: ${got.length} из ${ids.length}`,'journal'),list=el('ul',null,'fish-journal');
 for(const id of ids){
  const sp=f2.species[id],row=j[id],li=el('li',null,`${row?'':'unknown'} ${sp.rare?'rare':''}`.trim()),text=el('div');
  text.append(el('b',row||!sp.rare?sp.name:'Редкая рыба'),el('small',row?`${row.n} шт. · лучшая ${tripGrams(row.g)}`:sp.rare?`${place(id)} · на точный заброс`:'ещё не ловилась'));
  li.append(icon(id),text);list.append(li);
 }
 c.append(el('p','Рыбачь сам, чтобы пополнить журнал: улов игры записывается сюда.','note'),list);p.append(c);
}
// Feeding the lake swans: the server owns cost, XP, the daily limit and the cooldown (S.me.swans); the scene only reacts.
function swanFeedBlock(w,t,have){
 if(!w.unlocked)return `Откроется с ${w.level} уровня`;
 if(swansLeft(w,t)<=0)return 'Сегодня лебеди сыты. Приходи завтра.';
 if(w.next_at>t)return 'wait';
 return have?'':'Не хватает зерна';
}
function renderSwans(p){
 const w=S.me?.swans;if(!w)return;
 const block=swanFeedBlock(w,now(),stock(w.item)>=w.cost),c=card('Лебеди',`Сегодня можно покормить: ${swansLeft(w,now())} из ${w.daily_limit} · +${w.xp} опыта`,'swan');
 c.append(el('p','Лебеди подплывают к берегу за зерном.','note'),goods({[w.item]:w.cost}));
 const stack=el('div',null,'qw-btn-stack');
 stack.append(button('Покормить лебедей',()=>command('feed_swans').then(ok=>{if(ok)scene.feedSwans?.();return ok;}),'qw-btn primary wide',!!block||S.busy));
 if(block==='wait'){const hint=el('p','Лебеди ещё доедают · ','qw-btn-hint');hint.append(timer(w.next_at));stack.append(hint);}
 else if(block)stack.append(el('p',block,'qw-btn-hint'));
 c.append(stack);p.append(c);
}
// Work on the far lands (§4а.2): «Плетёнка» and «Корень марены», labels by the game of the route.
const LAND_PLAY={weave:{play:'Плести самому',game:'«Плетёнка»'},root:{play:'Копать самому',game:'«Корень марены»'},split:{play:'Колоть самому',game:'«Раскол»'},pack:{play:'К верблюду',game:'«Вьюк на двоих»'},shoal:{play:'Ловить самому',game:'«Сеть у косяка»'},herd:{play:'Гнать самому',game:'«Перегон»'},cones:{play:'Бить самому',game:'«Шишкобой»'},stars:{play:'Искать самому',game:'«Звёздная карта»'}};
// «Вьюк на двоих» (§4а.3): the joint load goes in turns; it is the player's turn when the number of moves matches his side.
function packMyTurn(trip,t=now()){const g=trip.game;return !!g&&g.kind==='pack'&&g.state==='open'&&g.expires_at>t&&g.moves.length%2===g.side;}
function landWhy(route){const land=S.catalog.routes[route.land];return (S.me.expeditions?.trips?.[route.land]||0)>=1?'':`Откроется после первой экспедиции «${land?.name||''}».`;}
function renderTrips(p,category,only=null){
 const fishing=category==='fishing',far=category==='expedition',onLand=category==='land',mine=r=>!only||landOf(r)===only;
 for(let trip of S.me.trips.filter(t=>tripCategory(t)===category&&mine(S.catalog.routes[t.route]))){
  let route=S.catalog.routes[trip.route],felling=fellRoute(route),c=card(route.name,trip.guide?S.catalog.helpers[trip.guide].name:trip.partner_name?`${onLand?'Вместе':'Караван вместе'} с соседом: ${trip.partner_name}`:fishing?'Твоя рыбалка':felling?'Твоя делянка':far?'Твоя экспедиция':onLand?'Твоя работа':'Твоя прогулка',route.icon);
  c.append(timer(trip.ready_at),goods(finalOutputs(trip),false));
  if(trip.map)c.append(el('p','По короткой тропе: карта сократила путь на четверть.','note'));
  if(trip.game?.state==='done')c.append(el('p',bonusLine(trip,itemName),'note'));
  // UI_RULES §9: one primary action, the hint under its button, the destructive action apart in its own zone.
  const stack=el('div',null,'qw-btn-stack trip-actions'),ready=trip.ready_at<=now(),playable=trip.game?.state!=='done'&&canPlay(trip,now());
  const pack=trip.game?.kind==='pack',myTurn=pack&&packMyTurn(trip);
  const play=()=>pack?[button(myTurn?'Твой ход у верблюда':'Посмотреть погрузку',()=>launchTripGame(trip),`qw-btn ${myTurn?'primary':'secondary'} wide`),
   el('p',myTurn?'Ходите по очереди — до ×1,6 добычи вам обоим':`Ход соседа (${trip.partner_name}). Придёт событие, когда настанет твой.`,'qw-btn-hint')]:[button(fishing?'Порыбачить самому':felling?'Валить самому':far?'Пройти переход':onLand?LAND_PLAY[route.game]?.play||'Работать самому':'Пройтись самому',()=>launchTripGame(trip),'qw-btn primary wide'),el('p',fishing?'Самому — до +25% улова':felling?'Самому — до ×1,6 древесины':far?'Самому — до +25% добычи и выше шанс редкой находки':onLand?'Самому — до ×1,6 добычи':'Самому — до +25% находок','qw-btn-hint')];
  if(ready){
   const collect=button(fishing?'Забрать улов':felling?'Забрать брёвна':far?'Разобрать обоз':onLand?'Забрать добычу':'Разобрать корзину',()=>command('collect_trip',{trip:trip.id}),'qw-btn primary');
   // Hand play goes first and is the main action (owner 2026-10-30: interactive always matters more); collecting is secondary below it.
   if(playable){const [b,hint]=play();collect.classList.replace('primary','secondary');collect.classList.add('wide');stack.append(b,hint,collect);}else{collect.classList.add('wide');stack.append(collect);}
  }else{
   if(playable)stack.append(...play());
   const wait=el('p',fishing?'Улов можно будет забрать через ':felling?'Брёвна можно будет забрать через ':far?'Обоз вернётся через ':onLand?'Добычу можно будет забрать через ':'Корзину можно будет разобрать через ','note qw-btn-hint');wait.append(timer(trip.ready_at));stack.append(wait);
   const zone=el('div',null,'qw-danger-zone');zone.append(button(tripUndoLabel(trip),()=>confirmTripReturn(trip),'qw-btn danger wide'));stack.append(zone);
  }
  c.append(stack);
  p.append(c);
 }
 if(!onLand&&!only)note(`Лес, рыбалка и экспедиции делят два места: ${S.me.trips.length} / 2 занято. Ты и проводник или два проводника могут заниматься разными делами. ${fishing?'Улов':far?'Добыча':'Собранное'} не портится и ждёт возвращения.`,p);
 const routes=Object.values(S.catalog.routes).filter(r=>routeCategory(r)===category&&mine(r));
 if(!routes.length&&!onLand&&!only)note(fishing?'Места для рыбалки пока недоступны.':far?'Дальние края пока недоступны.':'Лесные тропы пока недоступны.',p);
 for(let route of routes){
  if(route.helper){renderPlotRoute(route,p);continue;}
  if(route.joint){renderCaravanRoute(route,p);continue;}
  const road=roadPerks(route),inputs=road.inputs;
  let c=card(route.name,`${duration(route.seconds*road.speed)} · ${route.cost} монет · ур. ${route.level}`,route.icon);note(route.description,c);c.append(goods(route.outputs,false));
  if(Object.keys(inputs).length){c.append(el('p','Взять с собой','note'),goods(inputs));}
  if(road.text)c.append(el('p',road.text,'note'));
  let[w,guide]=field((fishing?'Кто рыбачит: ':'Кто идёт: ')+route.name,'select');let solo=el('option',fishing?gf('Порыбачу сам','Порыбачу сама','Рыбалка без проводника'):gf('Пойду сам','Пойду сама',far?'Экспедиция без проводника':'Вылазка без проводника'));solo.value='';solo.disabled=soloBusy();guide.append(solo);
  for(let [id,owned]of Object.entries(S.me.helpers)){const h=S.catalog.helpers[id];if(h.role!=='guide')continue;let opt=el('option',`${h.name}${h.specialty===route.specialty?fishing?' · бонус улова':' · бонус находок':''}`);opt.value=id;opt.disabled=S.me.trips.some(t=>t.guide===id||t.helper===id);guide.append(opt);}
  let choices=[...guide.options].filter(x=>!x.disabled);guide.value=choices.find(x=>x.value===S.guideChoice?.[route.id])?.value||choices[0]?.value||'';
  const why=onLand?landWhy(route):'',blocked=!!why||S.me.trips.length>=2||route.level>S.me.level||route.cost>S.me.coins||!enough(route.inputs)||!choices.length,startBox=el('div',null,'trip-start');
  const paintStart=()=>{
   if(guide.value===''){
    const stack=el('div',null,'qw-btn-stack');
    stack.append(button('С мини-игрой',()=>startTrip(route,'',true),'qw-btn primary wide',blocked),el('p',why||(fishing?'Мини-игра — до +25% улова; время и опыт те же.':far?'Мини-игра «Переход» — до +25% добычи; время и опыт те же.':onLand?`Мини-игра ${LAND_PLAY[route.game]?.game||''} — до ×1,6 добычи; время и опыт те же.`:'Мини-игра — до +25% находок; время и опыт те же.'),'qw-btn-hint'),
     button('Без игры',()=>startTrip(route,'',false),'qw-btn secondary wide',blocked));
    startBox.replaceChildren(stack);
   }else{
     const stack=el('div',null,'qw-btn-stack');stack.append(button(fishing?'Отправить на рыбалку':'Отправить',()=>startTrip(route,guide.value,false),'qw-btn primary wide',blocked));
     if(why)stack.append(el('p',why,'qw-btn-hint'));startBox.replaceChildren(stack);
    }
  };
  guide.onchange=()=>{(S.guideChoice||={})[route.id]=guide.value;paintStart();};paintStart();
  c.append(w,startBox);p.append(c);
 }
}
function fellRoute(r){return r?.game==='fell';}
// The player's own place is busy (a caravan with a neighbour takes a slot, not the place: expansion.start_trip).
function soloBusy(){return S.me.trips.some(t=>!t.guide&&!t.partner);}
function renderExpeditions(p){
 if(landsSheet==='road'&&typeof CONSTR!=='undefined'){CONSTR.render(p,'site:road');return;}   // «Большой тракт»: the village's shared build, opened from its site on the map
 if(typeof landsSheet==='string'&&landsSheet.startsWith('story:')){renderStory(p,landsSheet);return;}   // «Карта звездочёта»: a chapter or the finale
 if(landsSheet&&landsSheet!=='list'&&FAR_LANDS.lands[landsSheet]){renderLandSheet(p,landsSheet);return;}
 heading('Экспедиции','ЗА КРАСКОЙ — В ДАЛЬНИЕ КРАЯ');
 const lv=expeditionLevel();
 if(S.me.level<lv){note(`Дальние края откроются с ${lv} уровня. Там растут вайда, марена и шафран — сырьё для своей красильни.`,p);}
 else note('Обоз уходит на 8–24 часа. В дорогу нужен провиант — хлеб, сыр и чай — и плата за выход. Привозит сырьё для красильни и иногда редкие находки.',p);
 renderCaravanInvite(p);
 renderTrips(p,'expedition');
 renderLandWork(p);
 renderExpeditionJournal(p);
 renderStarMap(p);
}
// Work on the lands already reached: short routes with the land's minigame (§4а.2), after the expeditions themselves.
function renderLandWork(p){
 const routes=Object.values(S.catalog.routes).filter(r=>routeCategory(r)==='land');
 if(!routes.length||S.me.level<Math.min(...routes.map(r=>r.level)))return;
 p.append(el('h3','Работа на знакомых землях','subheading'));
 note('Куда экспедиция уже дошла, можно сходить на короткую работу. Сам — мини-игра земли и до ×1,6 добычи; проводник принесёт обычную добычу. Работа занимает одно из двух мест для поездок.',p);
 renderTrips(p,'land');
}
// «Южный караван»: only with a neighbour, each pays half the provisions and the fee, each gets half the loot.
function caravanWhy(route){
 const land=route.kind==='land';
 if(S.me.level<route.level)return `${land?'Работа открывается':'Караван уходит'} с ${route.level} уровня.`;
 if(land&&landWhy(route))return `Откроется после первого похода «${S.catalog.routes[route.land]?.name||''}».`;
 if(S.me.expeditions?.caravan)return 'Приглашение уже ждёт ответа.';
 if(S.me.trips.some(t=>t.route===route.id))return land?'Вы уже работаете на стоянке.':'Ты уже в пути с караваном.';
 if(S.me.trips.length>=2)return 'Заняты оба места для поездок. Сначала разбери один обоз или корзину.';
 const h=Math.floor(route.cost/2);if(h>S.me.coins)return `Не хватает монет: твоя половина — ${h}.`;
 const miss=Object.entries(route.inputs).find(([k,q])=>stock(k)<Math.floor(q/2));
 return miss?`Не хватает: ${itemName(miss[0])}.`:'';
}
const halfOf=o=>Object.fromEntries(Object.entries(o).map(([k,q])=>[k,Math.floor(q/2)]));
function renderCaravanRoute(route,p){
 const c=card(route.name,`${duration(route.seconds)} · с соседом · ур. ${route.level}`,route.icon);note(route.description,c);
 c.append(el('p','Каждому — половина добычи','note'),goods(halfOf(route.outputs),false),el('p',`Твоя половина в дорогу · ${Math.floor(route.cost/2)} монет`,'note'),goods(halfOf(route.inputs)));
 const why=caravanWhy(route),box=el('div',null,'caravan-pick');c.append(box);p.append(c);
 if(why){box.append(el('p',why,'qw-btn-hint'));return;}
 box.append(el('p','Ищем соседей…','note'));
 const tab=S.tab;
 request(API+'/neighbors').then(r=>{
  if(S.tab!==tab||!box.isConnected)return;
  const mates=(r.neighbors||[]).filter(n=>n.status==='accepted');
  if(!mates.length){const stack=el('div',null,'qw-btn-stack');stack.append(button('К соседям',()=>selectTab('neighbors'),'qw-btn secondary wide'),el('p',`${route.kind==='land'?'Здесь работают':'В караван ходят'} только с соседом. Позови кого-нибудь в соседи — и отправляйтесь вместе.`,'qw-btn-hint'));box.replaceChildren(stack);return;}
  const [w,pick]=field('С кем идёшь','select');
  for(const n of mates){const o=el('option',`${n.name}${(n.level||0)<route.level?` · ${n.level||'?'} ур., рано`:''}`);o.value=n.id;o.disabled=(n.level||0)<route.level;pick.append(o);}
  const free=[...pick.options].find(o=>!o.disabled);if(free)pick.value=free.value;
  const stack=el('div',null,'qw-btn-stack');
  const hint=free?'Твоя половина провианта и платы уходит в обоз сразу. Если сосед не ответит за сутки, всё вернётся.':`Соседу тоже нужен ${route.level} уровень.`;
  if(route.game==='pack')stack.append(button('Грузим сами',()=>command('caravan_invite',{route:route.id,play:true},pick.value),'qw-btn primary wide',!free),
   el('p',free?`Мини-игра ${LAND_PLAY.pack.game}: по очереди с соседом, до ×1,6 добычи обоим. Соседу тоже нужен пройденный караван.`:hint,'qw-btn-hint'),
   button('Пусть грузит караванщик',()=>command('caravan_invite',{route:route.id,play:false},pick.value),'qw-btn secondary wide',!free),el('p',hint,'qw-btn-hint'));
  else stack.append(button('Позвать в караван',()=>command('caravan_invite',{},pick.value),'qw-btn primary wide',!free),el('p',hint,'qw-btn-hint'));
  box.replaceChildren(w,stack);
 }).catch(e=>{if(box.isConnected)box.replaceChildren(el('p',e.message,'qw-btn-hint'));});
}
function renderCaravanInvite(p){
 const inv=S.me.expeditions?.caravan;if(!inv)return;
 const route=S.catalog.routes[inv.route||'south_caravan'];if(!route)return;
 const land=route.kind==='land',guest=inv.role==='guest',c=card(guest?`${inv.partner_name} зовёт ${land?`на «${route.name}»`:'в караван'}`:'Ждём ответа соседа',`${route.name} · ответ до `,route.icon);
 c.querySelector('small')?.append(timer(inv.expires_at));
 const stack=el('div',null,'qw-btn-stack');
 if(guest){
  c.append(el('p','Твоя половина в дорогу','note'),goods(halfOf(route.inputs)),el('p',`и ${Math.floor(route.cost/2)} монет. Добыча — пополам.`,'note'));
  if(land)c.append(el('p',inv.play===false?'Верблюда грузит караванщик: без игры, работа на 20% короче.':`Грузите сами: мини-игра ${LAND_PLAY.pack.game} по очереди, до ×1,6 добычи обоим. Твой вьюк — правый.`,'note'));
  const why=S.me.level<route.level?`${land?'Работа открывается':'Караван уходит'} с ${route.level} уровня.`:land&&landWhy(route)?`Сначала сходи в «${S.catalog.routes[route.land]?.name||''}».`:S.me.trips.length>=2?'Заняты оба места для поездок.':Math.floor(route.cost/2)>S.me.coins?'Не хватает монет.':!enough(halfOf(route.inputs))?'Не хватает провианта.':'';
  stack.append(button(land?'Идём вместе':'Идти вместе',()=>command('caravan_join',{},inv.partner),'qw-btn primary wide',!!why),el('p',why||(land?'Работа начнётся сразу у вас обоих.':'Обоз выступит сразу у вас обоих.'),'qw-btn-hint'));
  const zone=el('div',null,'qw-danger-zone');zone.append(button('Отказаться',()=>command('caravan_cancel',{},inv.partner),'qw-btn danger wide'));stack.append(zone);
 }else{
  c.append(el('p',`Приглашение у соседа: ${inv.partner_name}. Твоя половина провианта и платы уже в обозе.`,'note'));
  const zone=el('div',null,'qw-danger-zone');zone.append(button('Отменить приглашение',()=>command('caravan_cancel',{},inv.partner),'qw-btn danger wide'));stack.append(zone);
 }
 c.append(stack);p.append(c);
}
// The expedition journal: the dyer's notes found on the road (their verses) and the rare finds.
function renderExpeditionJournal(p){
 const j=S.me.expeditions;if(!j||!j.total)return;
 const c=card('Журнал экспедиций',`Походов: ${j.total}`,'journal');
 const finds=Object.entries(j.finds||{}).filter(([,n])=>n>0);
 if(finds.length){c.append(el('p','Редкие находки','note'));const g=goods(Object.fromEntries(finds),false);c.append(g);}
 for(const n of j.notes||[]){const box=el('div',null,'expedition-note');box.append(el('b',n.title));for(const line of String(n.text).split('\n'))box.append(el('span',line));c.append(box);}
 if(!(j.notes||[]).length)c.append(el('p','В дороге попадаются записки старого красильщика. Пока ни одной.','note'));
 p.append(c);
}
// «Дальние земли» map (§4а.9): the expeditions tab shows the lands; a plate or a cart opens the land's sheet in the panel.
function landsState(){
 const t=now(),lands={},trips=[];
 for(const tr of S.me.trips){
  const cat=tripCategory(tr),r=S.catalog.routes[tr.route],land=landOf(r);
  if(!['expedition','land'].includes(cat)||!FAR_LANDS.lands[land])continue;
  const ready=tr.ready_at<=t;
  trips.push({id:tr.id,land,kind:cat,started:tr.started_at,ready:tr.ready_at,label:`${r.name}: ${ready?'обоз вернулся, можно разобрать':cat==='land'?'идёт работа на земле':'обоз в пути'}`});
 }
 for(const id of Object.keys(FAR_LANDS.lands)){
  const r=S.catalog.routes[id];if(!r)continue;
  const open=S.me.level>=r.level,mine=trips.filter(x=>x.land===id),ready=mine.some(x=>x.ready<=t);
  const work=Object.values(S.catalog.routes).some(w=>w.kind==='land'&&w.land===id)&&(S.me.expeditions?.trips?.[id]||0)>=1;
  const sm=S.me.star_map?.lands?.[id],lf=S.me.land_fests?.now,fest=open&&lf?.land===id;
  lands[id]={open,ready,story:open&&!!sm&&sm.read<sm.ch,fest,festTask:fest&&lf.camp&&lf.step<lf.steps,status:!open?`с ${r.level} ур.`:mine.length?(ready?'обоз вернулся':mine.some(x=>x.kind==='land')?'идёт работа':'обоз в пути'):work?'экспедиция · работа':'экспедиция'};
 }
 // part 2-3: the residents met (camp stage, qw_farm/land_guides.py) and the «Большой тракт» site (construction.py)
 const road=(S.me.village_build?.projects||[]).find(x=>x.id==='road'),stage=tractStage(road);
 return {lands,trips,selected:landsSheet,guides:S.me.land_guides||{},beyond:!!S.me.star_map?.finale,road:stage<0?null:{stage,status:road.status==='done'?'все экспедиции на 20 % быстрее':road.status==='working'?`${road.stage_name} · работы идут`:`${road.stage_name} · ${typeof CONSTR!=='undefined'?CONSTR.siteLabel('road','Большой тракт').split(' · ').pop():''}`,name:typeof CONSTR!=='undefined'?CONSTR.effects().post:''}};
}
// The map opens over the village end of the roads (bottom middle); phones pan sideways and a little up.
function landsCenter(){const r=$('lands-scene');if(!r||!r.scrollWidth)return;const [vx,vy]=FAR_LANDS.village;r.scrollLeft=Math.max(0,vx/2400*r.scrollWidth-r.clientWidth/2);r.scrollTop=r.scrollHeight<=r.clientHeight*1.2?0:Math.max(0,vy/1800*r.scrollHeight-r.clientHeight*.72);}   // a map that almost fits shows its top: the far plates stay clear of the header
function syncLandsScene(){
 const area=document.querySelector('.scene-area'),visible=landsVisible();if(!area)return;
 let root=$('lands-scene'),fresh=false;
 if(!root){if(!visible)return;fresh=true;root=el('section',null,'village-scene lands-scene');root.id='lands-scene';root.tabIndex=0;root.setAttribute('aria-label','Карта Дальних земель. Прокручивай карту и выбирай землю по табличке; обозы в пути тоже открывают свою землю.');area.append(root);}
 let hud=$('lands-hud');if(!hud){hud=el('div',null,'village-hud lands-hud');hud.id='lands-hud';hud.append(button('Списком',()=>openLand('list'),'qw-btn secondary lands-list'));area.append(hud);}
 const entering=visible&&(fresh||root.hidden);
 root.hidden=!visible;hud.hidden=!visible;document.body.classList.toggle('lands-open',visible);
 if(!landsMap)landsMap=createFarLands({icon,now,onLand:id=>openLand(id),onCart:land=>openLand(land),onTract:()=>openLand('road')});
 landsMap.setActive(visible);
 if(!visible)return;
 if(!landsMap.world){villageBindWorld(root);root.addEventListener('scroll',landsCull,{passive:true});root.replaceChildren(landsMap.build());}
 landsMap.sync(landsState());
 requestAnimationFrame(()=>{if(entering)landsCenter();landsCull();});
}
// A plate, a cart or a place that slides under the header, the «На ферму» card, «Списком» or the open sheet hides until the map is
// panned (as in the village): a plate cut by a button or a sheet reads as one broken control. Both land maps use it.
function mapCull(root,list){
 if(!root||root.hidden)return;
 const sheet=document.body.classList.contains('panel-open')?$('panel'):null;
 const boxes=[document.querySelector('.topbar'),$('farm-card-door'),list,sheet].filter(Boolean).map(n=>n.getBoundingClientRect()).filter(r=>r.width>0&&r.height>0);
 // the header itself only clips what reaches under it; the floating buttons and the sheet keep a 4 px gap round them
 const head=document.querySelector('.topbar')?.getBoundingClientRect();
 for(const b of root.querySelectorAll('.village-world button:not(.land-map-place)')){   // a place's tap area is unseen: it stays
 const r=b.getBoundingClientRect(),hit=boxes.some(q=>{const m=head&&q.top===head.top&&q.bottom===head.bottom?0:4;return r.left<q.right+m&&r.right>q.left-m&&r.top<q.bottom+m&&r.bottom>q.top-m;});b.style.visibility=hit?'hidden':'';b.dataset.headerClipped=String(hit);}
}
function landsCull(){mapCull($('lands-scene'),$('lands-hud')?.querySelector('.lands-list'));}
function landMapCull(){for(const L of Object.values(LAND_MAPS))mapCull($(L.scene),$(L.hud)?.querySelector('.lands-list'));}
// The plate of a tapped place that the open sheet covers: the map pans it clear — right of a computer's side sheet, above a
// phone's bottom one. What the map's edge does not let through, mapCull hides.
function mapReveal(root,plate){
 const sheet=$('panel');if(!root||!plate||plate.hidden||!sheet)return;
 const p=plate.getBoundingClientRect(),s=sheet.getBoundingClientRect();
 if(!(p.left<s.right&&p.right>s.left&&p.top<s.bottom&&p.bottom>s.top))return;
 const o=s.width<innerWidth*.8?{left:root.scrollLeft-(s.right+16-p.left)}:{top:root.scrollTop+(p.bottom-(s.top-16))};
 if(root.scrollTo)root.scrollTo({...o,behavior:villageReduced()?'auto':'smooth'});else Object.assign(root,o.left!=null?{scrollLeft:o.left}:{scrollTop:o.top});
}
// «Кооператив» and «Заводская слобода» as maps (решение 9, LAND_MAPS): the map opens over the land with its «Списком»; a tap
// on a place opens its sheet in the panel, and the map pans the place clear of the sheet.
function landMapUI(tab){return {...coopUI(),sheet:LAND_MAPS[tab].sheet,open:id=>openLandMap(tab,id),repeatToggle,icon};}
function landMapCenter(L){const r=$(L.scene),M=L.center();if(!r||!r.scrollWidth)return;r.scrollLeft=Math.max(0,M[0]*r.scrollWidth-r.clientWidth/2);r.scrollTop=Math.max(0,M[1]*r.scrollHeight-r.clientHeight*.45);}
function syncLandMaps(){
 const area=document.querySelector('.scene-area');if(!area)return;
 for(const [tab,L] of Object.entries(LAND_MAPS)){
  const visible=landMapTab()===tab;
  let root=$(L.scene),fresh=false;
  if(!root){if(!visible)continue;fresh=true;root=el('section',null,`village-scene ${L.cls}`);root.id=L.scene;root.tabIndex=0;root.setAttribute('aria-label',L.label);area.append(root);}
  let hud=$(L.hud);if(!hud){hud=el('div',null,'village-hud lands-hud');hud.id=L.hud;hud.append(button('Списком',()=>openLandMap(tab,'list'),'qw-btn secondary lands-list'));area.append(hud);}
  const entering=visible&&(fresh||root.hidden);
  root.hidden=!visible;hud.hidden=!visible;
  if(!L.map)L.map=L.create(id=>openLandMap(tab,id));
  L.map.setActive(visible);
  if(!visible)continue;
  if(!L.map.world){villageBindWorld(root);root.addEventListener('scroll',landMapCull,{passive:true});root.replaceChildren(L.map.build());}
  L.map.sync({...L.state(),selected:L.sheet});
  requestAnimationFrame(()=>{if(entering)landMapCenter(L);landMapCull();});
 }
}
function openLandMap(tab,id){const L=LAND_MAPS[tab];if(landMapTab()!==tab)selectTab(tab);L.sheet=id;showPanel();renderPanel();const title=$('panel-head').querySelector('h2');if(title){title.tabIndex=-1;title.focus({preventScroll:true});}
 requestAnimationFrame(()=>{const root=$(L.scene);mapReveal(root,root?.querySelector(`.land-map-plate[data-place="${id}"]`));landMapCull();});}
function exitLandMap(){const L=LAND_MAPS[landMapTab()];if(L)L.sheet=null;selectTab('orders');closePanel();}
function openLand(id){if(!landsVisible())selectTab('expeditions');landsSheet=id;showPanel();renderPanel();const title=$('panel-head').querySelector('h2');if(title){title.tabIndex=-1;title.focus({preventScroll:true});}
 requestAnimationFrame(()=>{const root=$('lands-scene');mapReveal(root,root?.querySelector(`.lands-plate[data-land="${id}"]`));landsCull();});}
function exitLands(){landsSheet=null;selectTab('orders');closePanel();}
// A piece of the far lands map (the land's box) as a CSS background: the land sheet's hero, the chapter stage, a sheet of the map.
function landPiece(n,id){
 const [x0,y0,x1,y1]=FAR_LANDS.lands[id].box,w=x1-x0,h=y1-y0;
 for(const [k,v] of Object.entries({'--bs':`${(2400/w*100).toFixed(2)}%`,'--bx':`${(x0/(2400-w)*100).toFixed(2)}%`,'--by':`${(Math.max(0,y0)/(1800-h)*100).toFixed(2)}%`,
  '--bs-n':(2400/w).toFixed(4),'--bx-n':(x0/(2400-w)).toFixed(4),'--by-n':(Math.max(0,y0)/(1800-h)).toFixed(4)}))n.style.setProperty(k,v);
 n.style.aspectRatio=`${w.toFixed(1)} / ${h.toFixed(1)}`;return n;
}
// The land on the map with the paved roads once the «Большой тракт» is open; ``sprites``: the camp and the resident as on the map.
function landHero(id,sprites){
 const land=FAR_LANDS.lands[id],hero=landPiece(el('div',null,'lands-hero'),id);hero.setAttribute('role','img');hero.setAttribute('aria-label',`${land.name} на карте`);
 hero.classList.toggle('is-paved',landsState().road?.stage===3);
 const g=S.me.land_guides?.[id],site=FAR_LANDS.camps.sites[id],kind=g?.camp>=2?'built':g?.camp>=1?'frame':'';
 if(sprites&&g&&site){
  const put=(cls,svg,s,x,y)=>{const n=el('i',null,cls);n.innerHTML=svg;for(const [k,v] of Object.entries({'--px':(x/2400).toFixed(4),'--py':(y/1800).toFixed(4),'--pw':(s.width/2400).toFixed(4),'--ax':s.anchor[0],'--ay':s.anchor[1]}))n.style.setProperty(k,String(v));hero.append(n);};
  if(kind)put('lands-hero-sprite',site[kind],FAR_LANDS.camps,...site.at);
  put('lands-hero-sprite',FAR_LANDS.guides.figures[id]||'',FAR_LANDS.guides,site.at[0]+FAR_LANDS.camps.width*.5,site.at[1]+6);
 }
 return hero;
}
// The land's sheet: its piece of the map, the expedition and the land work (the same cards as the list), the rare find.
function renderLandSheet(p,id){
 const route=S.catalog.routes[id],land=FAR_LANDS.lands[id];
 heading(land.name,'ДАЛЬНИЕ ЗЕМЛИ');
 p.append(landHero(id,true));
 if(S.me.level<route.level)note(`Земля откроется с ${route.level} уровня. Пока над ней туман.`,p);
 if(id==='south_caravan')renderCaravanInvite(p);
 renderLandResident(p,id);
 if(id==='old_observatory')renderStarMap(p);   // Луня keeps the journal of the star-gazer's map
 renderTrips(p,'expedition',id);
 if(Object.values(S.catalog.routes).some(r=>r.kind==='land'&&r.land===id)){p.append(el('h3','Работа на земле','subheading'));renderTrips(p,'land',id);}
 if(route.rare){const n=S.me.expeditions?.finds?.[route.rare]||0;p.append(card(itemName(route.rare),n?`Редкая находка земли · найдено: ${n}`:'Редкая находка земли · ещё не найдена',route.rare));}
 const stack=el('div',null,'qw-btn-stack');stack.append(button('Все земли списком',()=>openLand('list'),'qw-btn secondary wide'));p.append(stack);
}
// «Большой тракт» (construction.py, land_guides.trip_seconds / provisions): an open road makes every expedition 20 % faster;
// a «Помощник» of the road takes one bread less (the server decides; this only shows the same numbers on the card).
function roadPerks(route){
 const p=(S.me.village_build?.projects||[]).find(x=>x.id==='road'),open=route.kind==='expedition'&&p?.status==='done';
 if(!open)return {speed:1,inputs:route.inputs,text:''};
 const inputs={...route.inputs},less=(p.mine?.tier||0)>=1&&(inputs.bread||0)>1;if(less)inputs.bread-=1;
 return {speed:.8,inputs,text:`Большой тракт: дорога на 20 % быстрее${less?', хлеба берёшь на 1 меньше':''}.`};
}
// The land's resident (qw_farm/land_guides.py, §4а.9 part 2): met on the first expedition; the camp in two stages, then
// a daily order and the reputation that adds to the land's haul. Called «житель земли»: «проводник» is a hired helper.
function landPortrait(id){const n=el('span',null,'lands-portrait');n.setAttribute('aria-hidden','true');n.innerHTML=FAR_LANDS.guides.figures[id]||'';return n;}
function renderLandResident(p,id){
 const g=S.me.land_guides?.[id];if(!g)return;
 const r=g.rep,c=card(g.name,`${g.who} · ${r.name}${r.bonus?` · +${r.bonus} % к добыче земли`:''}`,landPortrait(id));c.classList.add('lands-resident');
 c.append(el('p',g.text,'lands-says'));
 const sm=S.me.star_map?.lands?.[id];
 if(sm&&sm.read<sm.ch)c.append(button(`Новая глава · ${sm.read+1} из 4`,()=>openLand(`story:${id}:${sm.read+1}`),'qw-btn primary wide star-new'));
 else if(sm?.read)c.append(button(`Карта звездочёта · глав ${sm.read} из 4`,()=>openLand(`story:${id}:1`),'qw-btn secondary wide'));
 if(r.next!=null){c.append(meter(r.points,r.next),el('p',g.tower?`Дружба: ${r.points} из ${r.next} — Башня картографа: следующий заказ даст +${g.gain}, потом по очереди +2 и +1.`:`Дружба: ${r.points} из ${r.next} — за каждый выполненный заказ +1.`,'note'));}
 if(g.camp<2&&g.camp_need){
  const {coins=0,...items}=g.camp_need,first=g.camp===0;
  c.append(el('h3',first?'Стоянка · первый этап: срубы и навес':'Стоянка · второй этап: обжить','subheading'));
  note(first?'Своя стоянка на земле: после неё житель будет давать заказы каждый день.':'Привези то, что даёт сама земля, — и стоянка готова.',c);
  c.append(goods(items));
  const why=coins>S.me.coins?`Не хватает монет: нужно ${fmt(coins)}.`:Object.entries(items).some(([k,q])=>stock(k)<q)?'Не хватает материалов.':'';
  c.append(button(coins?`Построить · ${fmt(coins)} мон.`:'Построить',()=>command('land_camp',{land:id}),'qw-btn primary wide',!!why));
  if(why)c.append(el('p',why,'qw-btn-hint'));
 }else if(g.order){
  const o=g.order,raw=Object.entries(o.raw||{}).map(([k,q])=>`${itemName(k)} ×${q}`).join(', ');
  c.append(el('h3','Заказ на сегодня','subheading'),goods({[o.item]:o.qty}));
  note(`Награда: ${fmt(o.coins)} мон., ${fmt(o.xp)} опыта${raw?`, ${raw}`:''}${o.done?"":` и +${g.gain||1} к дружбе`}.`,c);
  if(o.done)c.append(el('p','Заказ на сегодня выполнен. Новый будет завтра.','note lands-done'));
  else{const why=stock(o.item)<o.qty?`Не хватает: ${itemName(o.item)}.`:'';c.append(button('Отдать',()=>command('land_order',{land:id,day:o.day,item:o.item}),'qw-btn primary wide',!!why));if(why)c.append(el('p',why,'qw-btn-hint'));}
  landGift(c,id,g.gift);
 }
 renderLandFest(c,id);
 p.append(c);
}
// A tapestry of the dyer's «Гобеленная» (land_guides.gift): once a week per resident, +3 friendship. Shown only when there is
// one in the store or this week's gift is given, so a player without tapestries sees no new block.
function landGift(c,id,gift){
 if(!gift)return;
 const have=Object.values(S.catalog.items).filter(i=>i.tapestry&&stock(i.id)>0);
 if(gift.done){c.append(el('p','Гобелен на этой неделе уже подарен. Следующий — с понедельника.','note lands-done'));return;}
 if(!have.length)return;
 c.append(el('h3','Подарок','subheading'));
 note(`Гобелен житель повесит у стоянки: +${gift.rep} к дружбе, раз в неделю.`,c);
 for(const i of have)c.append(button(`Подарить: ${i.name}`,()=>command('land_gift',{land:id,item:i.id}),'qw-btn secondary wide'));
}
// «События земель» (qw_farm/land_fests.py, §4а.9 part 5): while the land's festival goes, the resident gives a chain of three
// tasks (goods, a work on the land, goods); the chain gives the festival decor once and ×1,5 haul until the festival ends.
function renderLandFest(c,id){
 const f=S.me.land_fests?.now;if(!f||f.land!==id)return;
 const box=el('div',null,'land-fest'),gift=S.catalog.buildings[f.gift],done=f.step>=f.steps;
 box.append(el('h3',`Праздник: ${f.fest} · до ${new Date(f.ends_at*1000-1).toLocaleDateString('ru-RU',{day:'numeric',month:'long'})}`,'subheading'));
 box.append(el('p',done?f.done:f.text,'lands-says'));
 const steps=el('ol',null,'land-fest-steps');
 ['Угощение к празднику','Работа на этой земле','Ещё угощение'].forEach((n,i)=>steps.append(el('li',n,i<f.step?'is-done':i===f.step&&f.camp?'is-now':'')));
 box.append(steps);
 const prize=el('div',null,'land-fest-gift');
 prize.append(thumbCanvas({type:f.gift,w:1,h:1},'star-thumb',120,90),el('span',!f.owned||done?`Подарок за праздник: ${gift?.name}`:'Подарок у тебя уже есть — за повтор житель даст монеты.'));
 box.append(prize);
 if(!f.camp)note('Чтобы участвовать в празднике, дострой стоянку на этой земле.',box);
 else if(f.task){
  const t=f.task;box.append(goods({[t.item]:t.qty}));
  note(`Награда: ${fmt(t.coins)} мон., ${fmt(t.xp)} опыта.`,box);
  const why=stock(t.item)<t.qty?`Не хватает: ${itemName(t.item)}.`:'';
  box.append(button('Отдать к празднику',()=>command('land_fest',{land:id,step:f.step,item:t.item}),'qw-btn primary wide',!!why));
  if(why)box.append(el('p',why,'qw-btn-hint'));
 }else if(!done){box.append(el('p',f.work,'lands-says'));note('Начни работу на этой земле и собери её до конца праздника.',box);}
 else{
  note('До конца праздника добыча экспедиций и работ на этой земле ×1,5.',box);
  if(f.owned&&!starPlaced(f.gift))box.append(button(`Поставить на ферму: ${gift?.name}`,()=>starPlace(f.gift),'qw-btn primary wide'));
 }
 c.append(box);
}
// «Карта звездочёта» (qw_farm/star_map.py, §4а.9 part 4): each resident tells four chapters about the star-gazer Аверьян;
// the fourth gives a sheet of his map and a keepsake for the farm. Луня keeps the journal and tells the finale.
function starPlace(ks){const spec=S.catalog.buildings[ks];if(!spec)return;landsSheet=null;selectTab('orders');beginPlacement(spec);}
const starPlaced=ks=>!!S.me.objects?.some(o=>o.type===ks);
function starGift(sheet,ks,name,got){
 const box=el('div',null,'star-gift'),a=el('div'),b=el('div');
 a.append(sheet,el('b',got.title),el('span',got.sub));
 b.append(thumbCanvas({type:ks,w:1,h:1},'star-thumb',160,120),el('b',name),el('span','памятная вещь для фермы'));
 box.append(a,b);return box;
}
function starButtons(p,rows){const stack=el('div',null,'qw-btn-stack');for(const r of rows)if(r)stack.append(r);p.append(stack);}
function renderStory(p,key){
 const [,id,nn]=key.split(':'),n=Number(nn)||1;
 if(id==='finale'){renderFinale(p);return;}
 const m=S.me.star_map,s=m?.lands?.[id],land=FAR_LANDS.lands[id],g=S.me.land_guides?.[id];
 if(!land){landsSheet='list';renderExpeditions(p);return;}
 if(!s||!g||n>Math.min(s.ch,s.read+1)){landsSheet=id;renderLandSheet(p,id);return;}
 heading(land.name,'КАРТА ЗВЕЗДОЧЁТА');
 const stage=landHero(id,false);stage.classList.add('star-stage');stage.classList.toggle('is-short',n===4);
 const who=el('i',null,'star-who');who.setAttribute('aria-hidden','true');who.innerHTML=FAR_LANDS.guides.figures[id]||'';
 stage.append(who,el('span',`Глава ${n} из 4`,'star-badge'));p.append(stage);
 const says=el('p',null,'lands-says star-says');says.append(el('b',g.name),document.createTextNode(s.chapters[n-1]));p.append(says);
 const fresh=n===s.read+1,back=button('К земле',()=>openLand(id),'qw-btn secondary wide');
 if(n===4){
  const have=(m.sheets||[]).length;
  p.append(starGift(landPiece(el('div',null,'star-parch'),id),s.keepsake,s.keepsake_name,{title:`Лист карты · ${s.sheet}`,sub:fresh?'лист звездочёта':`${have} из ${m.total}`}));
 }
 if(fresh)starButtons(p,[button(n===4?'Забрать лист и подарок':'Дальше',async()=>{if(await command('star_read',{land:id}))openLand(n===4?`story:${id}:4`:n<s.ch?`story:${id}:${n+1}`:id);},'qw-btn primary wide')]);
 else if(n<s.read)starButtons(p,[button('Дальше',()=>openLand(`story:${id}:${n+1}`),'qw-btn primary wide'),back]);
 else if(n===4&&!starPlaced(s.keepsake))starButtons(p,[button(`Поставить на ферму: ${s.keepsake_name}`,()=>starPlace(s.keepsake),'qw-btn primary wide'),back]);
 else starButtons(p,[back]);
}
function renderFinale(p){
 const m=S.me.star_map;
 if(!m?.finale_text){landsSheet='list';renderExpeditions(p);return;}
 heading('Карта звездочёта','СТАРАЯ ОБСЕРВАТОРИЯ');
 const map=el('div',null,'star-parch star-full');map.setAttribute('role','img');map.setAttribute('aria-label','Карта звездочёта из восьми листов: пунктир уходит за перевал');p.append(map);
 const says=el('p',null,'lands-says star-says');says.append(el('b',S.me.land_guides?.old_observatory?.name||'Летучая мышь Луня'),document.createTextNode(m.finale_text));p.append(says);
 const box=el('div',null,'star-gift star-globe');const b=el('div');b.append(thumbCanvas({type:m.globe,w:1,h:1},'star-thumb',160,120),el('b',m.globe_name),el('span','памятная вещь для фермы'));box.append(b);p.append(box);
 const back=button('Все земли',()=>openLand('list'),'qw-btn secondary wide');
 if(!m.finale)starButtons(p,[button('Сложить карту и забрать глобус',async()=>{if(await command('star_read',{land:'finale'}))openLand('story:finale:1');},'qw-btn primary wide')]);
 else starButtons(p,[!starPlaced(m.globe)&&button(`Поставить на ферму: ${m.globe_name}`,()=>starPlace(m.globe),'qw-btn primary wide'),back]);
}
// The journal: eight sheets (the ones not yet given are blank), a tap re-reads the land's chapters; the finale once all are in.
function renderStarMap(p){
 const m=S.me.star_map;if(!m||(!Object.keys(m.lands||{}).length&&!m.finale))return;
 const c=card('Карта звездочёта',`Листов: ${(m.sheets||[]).length} из ${m.total}`,'journal');c.classList.add('star-journal');
 const grid=el('div',null,'star-grid');
 for(const id of Object.keys(FAR_LANDS.lands)){
  const s=m.lands?.[id],have=(m.sheets||[]).includes(id),read=s?.read||0;
  const slot=el(read?'button':'div',null,`star-slot${have?'':' is-empty'}`);
  slot.append(landPiece(el('i',null,'star-parch'),id),el('span',have?s.sheet:FAR_LANDS.lands[id].name));
  if(read){slot.type='button';slot.onclick=()=>openLand(`story:${id}:1`);slot.setAttribute('aria-label',`${FAR_LANDS.lands[id].name}: перечитать главы, прочитано ${read} из 4`);}
  grid.append(slot);
 }
 c.append(grid);
 note(m.finale?'Карта собрана. Главы и финал можно перечитать.':'Лист отдаёт житель земли в четвёртой главе, когда вы станете друзьями. Прочитанные главы можно перечитать.',c);
 if(m.finale_text)starButtons(c,[button(m.finale?'Перечитать финал':'Сложить карту',()=>openLand('story:finale:1'),m.finale?'qw-btn secondary wide':'qw-btn primary wide')]);
 p.append(c);
}
function plotArt(){
 const cv=el('canvas',null,'plot-art');cv.width=320;cv.height=136;cv.setAttribute('role','img');cv.setAttribute('aria-label','Старый ельник: пни, штабель брёвен, пила Степана');
 const g=cv.getContext('2d');if(g){g.scale(2,2);drawPlotCard(g,{night:document.documentElement.dataset.farmTheme==='night'});}
 return cv;
}
// "Делянка": needs a hired Stepan who is free. Two ways: "Пилю сам" (the player's place, the Валка minigame) and "Отправить Степана" (the guide's place, no game).
function plotWhy(route,solo){
 const h=S.catalog.helpers[route.helper],busy=S.me.trips.some(t=>t.guide===route.helper||t.helper===route.helper);
 if(S.me.level<route.level)return `Тропа открывается с уровня ${route.level}.`;
 if(!S.me.helpers[route.helper])return `Для маршрута «${route.name}» сначала найми: ${h.name}.`;
 if(busy)return `${h.name} ещё не вернулся.`;
 if(S.me.trips.length>=2)return 'Заняты оба места для лесных вылазок и рыбалки. Сначала забери одну корзину или улов.';
 if(solo&&S.me.trips.some(t=>!t.guide))return gf('Ты уже занят вылазкой или рыбалкой.','Ты уже занята вылазкой или рыбалкой.','Твоё место для вылазок и рыбалки уже занято.')+' Во вторую можно отправить Степана.';
 if(route.cost>S.me.coins)return `Не хватает монет: нужно ${route.cost}.`;
 const miss=Object.entries(route.inputs).find(([k,q])=>stock(k)<q);
 return miss?`Не хватает: ${itemName(miss[0])}.`:'';
}
function renderPlotRoute(route,p){
 const h=S.catalog.helpers[route.helper],c=card(route.name,`${duration(route.seconds)} · ${route.cost} монет · ур. ${route.level}`,route.icon);
 c.classList.add('plot-card');c.append(plotArt());note(route.description,c);c.append(goods(route.outputs,false));
 if(Object.keys(route.inputs).length){c.append(el('p','Взять с собой','note'),goods(route.inputs));}
 if(!S.me.helpers[route.helper]){
  c.append(el('p',`Нужен ${h.name}: бензопила его.`,'note'),button(`Нанять ${h.name}`,()=>{S.teamTab='helpers';selectTab('team');},'qw-btn secondary wide'));p.append(c);return;
 }
 const solo=plotWhy(route,true),sent=plotWhy(route,false),stack=el('div',null,'qw-btn-stack plot-actions');
 stack.append(button('Пилю сам',()=>startTrip(route,'',true),'qw-btn primary wide',!!solo),el('p',solo||'Место игрока, мини-игра «Валка»: до ×1,6 древесины. Степан даёт пилу и остаётся занят до сбора.','qw-btn-hint'));
 stack.append(button('Отправить Степана',()=>startTrip(route,route.helper,false),'qw-btn secondary wide',!!sent),el('p',sent||'Место проводника, без игры: базовая древесина, на 20% быстрее.','qw-btn-hint'));
 c.append(stack);p.append(c);
}
// «Призвания» (qw_farm/callings.py, docs/tasks/FARM_CALLINGS.md): the path after level 50 — the choice, the rank of the main
// calling, the second one from rank 5 and one change per season. Emblems from calling_art.js; texts from S.catalog.callings.
let callingPick=null;
const callingSpec=id=>(S.catalog.callings||[]).find(c=>c.id===id);
const callingTitle=(c,r)=>r>=10?c.titles[3]:c.titles[Math.floor((r-1)/3)];
const callingPct=pm=>`${String(pm/10).replace('.',',')} %`;
const callingBonus=(c,pm)=>c.bonus.replace('{p}',callingPct(pm));
// Филиныч names the calling once per farm when it opens at level 50 (FARM_CALLINGS.md §2); the menu badge stays until it is chosen.
function syncCallingHint(){const v=S.me?.callings;if(!own()||!v?.open||v.main)return;const key=`qw-farm.calling-hint:${S.me.id}`;let seen=null;try{seen=localStorage.getItem(key);}catch{}if(seen)return;if(owlHint('Открылось призвание! Выбери ремесло, в котором ферма растёт дальше.',{label:'Выбрать',fn:()=>selectTab('calling')},15000)){try{localStorage.setItem(key,'1');}catch{}}}
function callingWaits(v){if(!v?.open)return 0;if(!v.main)return 1;const r=v.all?.[v.main]?.rank||1;return r>=v.second_rank&&!v.second?1:0;}
function emblem(id,size=44){const s=el('span',null,'calling-emblem');s.innerHTML=emblemSvg(id,size);return s;}
function callingGrid(ids,onPick){
 const g=el('div',null,'calling-grid');
 for(const id of ids){const c=callingSpec(id),b=button(null,()=>{callingPick=id;onPick();},'calling-tile');b.setAttribute('aria-pressed',String(callingPick===id));b.append(emblem(id),el('span',c.name));g.append(b);}
 return g;
}
function callingFacts(c,second=false){
 const ul=el('ul',null,'calling-facts');
 ul.append(el('li',`Ранг растёт от: ${c.feeds}.`),el('li',`10-й ранг: ${callingBonus(c,second?50:100)}${second?' (второе — половина бонуса)':''}.`),
  el('li',`Титул над фермой: ${c.titles.join(' → ')}.`));
 return ul;
}
// The goods a calling alone makes (FARM_CALLINGS.md, stage 2): its rank-3 recipe or sort, read off the catalogue.
const callingGoods=cid=>Object.keys(S.catalog.items).filter(id=>S.catalog.items[id].calling===cid);
// «Своё изделие»: what the main and the second calling make, where and from what, and whether it is open yet; a gifted
// grease that still runs is named here too, because it works for any farm.
function callingCraftCard(v){
 const c=card('Своё изделие',`С ${v.craft_rank}-го ранга. Соседи получают его только от тебя: подарком или в лавке.`,callingGoods(v.main)[0]);
 for(const cid of [v.main,v.second].filter(Boolean)){
  const spec=callingSpec(cid),open=v.all[cid].rank>=v.craft_rank;
  for(const id of callingGoods(cid)){
   const item=S.catalog.items[id],row=el('div',null,'calling-craft'),t=el('div');row.append(icon(id),t);
   t.append(el('strong',`${item.name} · ${spec.name}`));
   if(item.about)t.append(el('small',item.about));
   const crop=S.catalog.crops[id];
   if(crop)t.append(el('small',`Грядка, растёт ${duration(crop.seconds)}. Семена — ${crop.cost} мон.`));
   for(const r of Object.values(S.catalog.recipes).filter(r=>r.outputs?.[id])){t.append(el('small',`${S.catalog.buildings[r.building]?.name||r.building}, ${duration(r.seconds)}:`),goods(r.inputs));}
   t.append(el('small',open?'Открыто.':`Откроется на ${v.craft_rank}-м ранге «${spec.name}».`,open?'calling-open':'calling-wait'));
   c.append(row);
  }
 }
 if((v.grease_until||0)>now())c.append(el('p',`Смазка «Ход» действует ещё ${timeText(v.grease_until-now())}: техника на полях не ломается.`,'note'));
 return c;
}
function renderCalling(p){
 const v=S.me.callings;
 heading('Призвание','ПУТЬ ПОСЛЕ 50 УРОВНЯ');
 if(!v?.open){note('Призвание выбирают с 50 уровня.',p);return;}
 const rerender=()=>renderPanel();
 if(!v.main){
  const intro=el('section',null,'card');
  intro.append(el('p','Выбери призвание: ремесло, в котором ферма растёт дальше. Опыт своей ветки поднимает ранг от 1 до 10, а уровни идут дальше, до 100.','note'));
  if(!callingPick||!callingSpec(callingPick))callingPick=CALLING_ORDER[0];
  intro.append(callingGrid(CALLING_ORDER,rerender));p.append(intro);
  const c=callingSpec(callingPick),d=card(c.name,c.role,emblem(c.id,40));
  d.append(callingFacts(c),el('p',`С ${v.second_rank}-го ранга откроется второе призвание: оно растёт вдвое медленнее.`,'note'));
  d.append(button(`Выбрать: ${c.name}`,safe(()=>command('calling_choose',{id:c.id})),'qw-btn primary wide'));
  d.append(el('p','Первый выбор можно один раз поправить. Дальше — смена раз в сезон, очки прежнего не пропадают.','qw-btn-hint'));
  p.append(d);return;
 }
 const main=callingSpec(v.main),m=v.all[v.main],next=v.ranks[m.rank]??null;
 const top=card(callingTitle(main,m.rank)+(m.stars?` ★${m.stars}`:''),`${main.name} · ранг ${m.rank} из 10 · этот титул виден над фермой`,emblem(main.id,40));
 top.classList.add('calling-main');
 if(next!=null){top.append(meter(m.points,next),el('p',`Очки ранга: ${fmt(m.points)} из ${fmt(next)} — ${main.feeds}.`,'note'));}
 else{const star=v.ranks[9]+v.star*(m.stars+1);top.append(meter(m.points-(star-v.star),v.star),el('p',`Звёзды мастерства: ${m.stars}. Следующая — на ${fmt(star)} очков. Первые пять снижают содержание фермы на 2 % каждая.`,'note'));}
 top.append(el('p',`Сейчас: ${callingBonus(main,m.bonus_pm)}${v.upkeep_pct?`, содержание −${v.upkeep_pct} %`:''}.`,'note calling-now'));
 if(m.rank<10){
  const ol=el('ol',null,'calling-ranks'),steps=[m.rank+1],home=Object.values(S.catalog.buildings).find(b=>b.calling===main.id);
  if(m.rank+1<v.second_rank)steps.push(v.second_rank);
  for(const r of [v.craft_rank,4,home?.calling_rank,7,10])if(r&&r>m.rank+1&&!steps.includes(r)&&steps.length<3)steps.push(r);
  for(const r of steps.sort((a,b)=>a-b)){const li=el('li'),what=[`+${r} %`];if(r===v.second_rank)what.unshift('второе призвание');if(r===4||r===7||r===10)what.push(`титул «${callingTitle(main,r)}»`);if(r===v.craft_rank)what.push(`своё изделие «${callingGoods(main.id).map(itemName).join('», «')}»`);if(home&&r===home.calling_rank)what.push(`своё здание «${home.name}»`);what.push('5 золотых перьев');li.append(el('b',`Ранг ${r}`),el('span',what.join(', ')));ol.append(li);}
  top.append(el('h3','Следующие ранги','subheading'),ol);
 }
 p.append(top);
 p.append(callingCraftCard(v));
 const sec=el('section',null,'card calling-sec');sec.append(el('h3','Второе призвание','subheading'));
 if(v.second){const c=callingSpec(v.second),s=v.all[v.second],row=el('div',null,'calling-second');row.append(emblem(c.id,40));const t=el('div');t.append(el('strong',`${c.name} · ранг ${s.rank}`),el('small',`${callingBonus(c,s.bonus_pm)}. Очки идут вдвое медленнее.`));row.append(t);sec.append(row);}
 else if(m.rank<v.second_rank){const row=el('div',null,'calling-sub');row.append(el('span',`Откроется на ${v.second_rank}-м ранге: вдвое медленнее и половина бонуса.`));sec.append(row);}
 else{
  const ids=CALLING_ORDER.filter(id=>id!==v.main);if(!ids.includes(callingPick))callingPick=ids[0];
  sec.append(el('p','Выбери второе призвание: оно растёт вдвое медленнее и даёт половину бонуса.','note'),callingGrid(ids,rerender));
  const c=callingSpec(callingPick);sec.append(callingFacts(c,true),button(`Второе: ${c.name}`,safe(()=>command('calling_second',{id:c.id})),'qw-btn primary wide'));
 }
 p.append(sec);
 const ch=el('details',null,'card calling-change');ch.append(el('summary',v.change?'Сменить призвание':`Сменить призвание · в новом сезоне`));
 if(!v.change)ch.append(el('p',`В этом сезоне (${v.season}) призвание уже меняли. Следующая смена — в новом сезоне.`,'note'));
 else{
  const ids=CALLING_ORDER.filter(id=>id!==v.main);if(!ids.includes(callingPick))callingPick=v.second||ids[0];
  ch.append(el('p',`Раз в сезон можно выбрать другое основное призвание${v.second?' или поменять основное и второе местами':''}. Очки каждого призвания сохраняются.`,'note'),callingGrid(ids,()=>{rerender();p.querySelector('.calling-change')?.setAttribute('open','');}));
  const c=callingSpec(callingPick),swap=callingPick===v.second;
  ch.append(button(swap?`Поменять местами: основное — ${c.name}`:`Основное: ${c.name}`,()=>modal(swap?'Поменять призвания местами?':`Сменить призвание на «${c.name}»?`,`Следующая смена будет только в новом сезоне. Очки ранга «${main.name}» сохранятся.`,[button('Сменить',safe(async()=>{$('dialog').close();await command('calling_choose',{id:c.id});}),'primary')]),'qw-btn secondary wide'));
 }
 p.append(ch);
}
function renderSecrets(p){
 heading('Кабинет находок','ЗНАКОМЫЕ МИРЫ — НЕОЖИДАННЫЕ СЛЕДЫ');
 note('Пасхалки «Алхимии» и «Мафии» открываются прямо на ферме. Они не читают роли игроков и не меняют валюты других игр.',p);
 for(let secret of Object.values(S.catalog.secrets)){
  const found=S.me.secrets.includes(secret.id),c=card(found?secret.name:'Неизвестная находка',secret.world,found?secret.icon:'discovery');
  note(found?secret.text:secret.hint,c);
  if(found){const b=S.catalog.buildings[secret.decor];c.append(button(`Декор: ${b.name} · ${b.cost} мон.`,()=>beginPlacement(b),'secondary wide',b.cost>S.me.coins));}
  if(secret.id==='detective'&&!found){c.append(goods({bread:2,egg:2}),button('Передать ночной завтрак',()=>command('night_delivery'),'primary wide',S.me.stats.orders<3||!enough({bread:2,egg:2})));}
  p.append(c);
 }
}
// Bridge from «Алхимия»: the dyer's notes are riddles solved there; the server seals them and the farm learns the dye.
// The farm never names the Atlas or Alchemy: the player has to make the connection (no hints by design).
const DYE_ICONS={mordant:'mordant',indigo:'dye_indigo',madder:'dye_madder',saffron:'dye_saffron'};
// The hint is cosmetic and keeps nothing: on some days one line of the riddle shows through on the wall, on others
// the wall is blank. Seen it — good; missed it — another day. The pick is fixed per farm and day so a re-render does
// not flicker. It never names the Atlas, Alchemy or the elements (owner's decision 2026-11-20).
// Lines of four riddles (written with another model, chosen by the owner 2026-11-20); any line may show on any day.
const DYE_RIDDLE=[
 'Четыре корня мир сплели в одно,',
 'В чужой тетради теплится зерно.',
 'Где спорят искра, ветер, глубь и пыль —',
 'Очнётся цвет, стряхнув былую быль.',
 'На старых картах прячется ответ,',
 'В пустых котлах не вспыхнет прежний свет.',
 'Сложи четыре вздоха в тишине —',
 'И краски сами вспомнят о тебе.',
 'Мастер унёс секреты за порог,',
 'Где бьётся пульс четырёх дорог.',
 'Смешай чужое — и в глухой тиши',
 'Вернётся цвет в уснувшие ковши.',
 'Чужая книга помнит тайный счёт,',
 'Где из четырёх зёрен росток взойдёт.',
 'Забытый свиток шепчет о былом,',
 'И радуга вернётся в старый дом.'
];
// The owner's favourite («На старых картах…», lines 4–7) shows twice as often as the other three riddles.
const DYE_FAVOURITE=[4,5,6,7],DYE_LINES=[...DYE_RIDDLE,...DYE_FAVOURITE.map(i=>DYE_RIDDLE[i])];
const DYE_LINE_CHANCE=1; // a line shows one day in DYE_LINE_CHANCE on average; 1 = every day (owner: this is only the first step of the riddle)
function dyeworksLineToday(farmId=S.me?.id||'',day=String(Math.floor((Date.now()/1000+3*3600)/86400))){ // Moscow day, like the game's days
 let h=2166136261;for(const ch of `${farmId}:${day}`){h^=ch.charCodeAt(0);h=Math.imul(h,16777619)>>>0;}
 h^=h>>>16;h=Math.imul(h,0x85ebca6b)>>>0;h^=h>>>13;h=Math.imul(h,0xc2b2ae35)>>>0;h=(h^(h>>>16))>>>0; // mix: neighbouring days must not alternate; stay unsigned
 if(h%DYE_LINE_CHANCE)return null;
 return DYE_LINES[Math.floor(h/DYE_LINE_CHANCE)%DYE_LINES.length];
}
function dyeworksRiddle(p){
 const line=dyeworksLineToday();if(!line)return;
 p.append(el('p','На стене над чаном проступает строка:','note'),el('p',line,'note dye-riddle-verse'));
}
function renderDyeworks(p){
 heading('Красильня','ТАЙНА СТАРОГО МАСТЕРА');
 const learned=S.me.dyeworks?.recipes||[];
 const dw=(S.me.objects||[]).find(o=>o.type==='dyeworks');
 // The line about cold vats belongs to a farm that has not rebuilt the workshop: once the dyeworks stands, its own cards say what it does.
 if(!dw)note('Котлы остыли, чаны пересохли. Старый мастер ушёл и не оставил ни одного рецепта — только синее пятно на пороге, которое не смывает дождь.',p);
 if(!learned.length)dyeworksRiddle(p);
 if(learned.length&&!dw)note('Красильни на ферме ещё нет: поставь её среди мастерских, и выученные рецепты заработают.',p);
 for(const spec of dyeRecipes()){
  const c=card(spec.name,spec.dyeworks==='mordant'?'рецепт протравы':'рецепт краски',DYE_ICONS[spec.id]||DYE_ICONS[spec.dyeworks]||'alchemy'),[row]=recipeRow(dw,spec);
  c.append(row);
  if(dw&&dw.jobs.length>=slotsOf(dw))note('Все места заняты: забери партию и вари снова.',c);
  p.append(c);
 }
 if(learned.length&&dw){
  const ready=dw.jobs.filter(j=>j.ready_at<=now()).length,row=el('div',null,'qw-btn-row dyeworks-actions');
  if(ready)row.append(button(`Забрать готовое · ${ready}`,()=>command('collect_building',{object:dw.id}),'secondary'));
  row.append(button('К красильне на карте',()=>projectPickBuilding('dyeworks'),'secondary'));
  p.append(row);
 }
}
// Festivals: the server sends the calendar and the fair (S.me.festival); the device only keeps the show/hide switches.
const festivalView=()=>S.me?.festival||null;
const festivalTab=()=>FEST.tabVisible(festivalView());
let prankHinted='';
// The wild duck (owner 2026-12-12, «Утка и находки»): fed once a Moscow day with bread or grain, she leaves a feather; seven
// feedings bring ducklings to the pond. The server owns the day, the food and the count (S.me.finds.duck).
const FEEDINGS=n=>`${n} ${n%10===1&&n%100!==11?'кормление':n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?'кормления':'кормлений'}`;
function renderDuck(p){
 const d=S.me?.finds?.duck;if(!d)return;
 const c=card('Дикая утка',d.ducklings?'За ней плавают утята':`До утят: ${FEEDINGS(d.to_ducklings)}`,'feather');
 c.append(el('p','Раз в день утка ест хлеб или зерно и оставляет перо: оно идёт в подушки и одеяла.','note'));
 const why=!d.unlocked?`Откроется с ${d.level} уровня`:d.fed_today?'Сегодня утка сыта. Приходи завтра.':'';
 const row=el('div',null,'qw-btn-row qw-equal');row.setAttribute('role','group');row.setAttribute('aria-label','Чем покормить утку');
 for(const [food,label] of [['bread','Хлебом'],['wheat','Зерном']]){const qty=d.food[food];
  row.append(button(`${label} · ${qty}`,()=>command('feed_duck',{food}),'secondary',!!why||S.busy||stock(food)<qty));}
 const stack=el('div',null,'qw-btn-stack');stack.append(row);
 if(why)stack.append(el('p',why,'qw-btn-hint'));
 else if(!['bread','wheat'].some(f=>stock(f)>=d.food[f]))stack.append(el('p','Нужен хлеб из пекарни или пшеница с грядок.','qw-btn-hint'));
 c.append(stack);p.append(c);
}
// «Неделя Филиныча» (qw_farm/login_week.py): one gift a Moscow day, a missed day never resets the week, day 7 is the chest.
// The statue counts every claimed day. The card leads the order board; once a day Филиныч offers the gift in his corner.
const DAYS=n=>`${n} ${n%10===1&&n%100!==11?'день':n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?'дня':'дней'}`;
const WEEK_ICONS=['wheat','wildberry','coin','star','feather','coin','gift'];
// The gift may be taken from the card while Филиныч's bubble still offers it: the bubble goes with the claim.
function claimLogin(){const i=toastList.findIndex(t=>t.hint&&t.action?.fn===claimLogin);if(i>=0){toastList.splice(i,1);renderToasts();}return command('claim_login',{});}
function renderLoginWeek(p){
 const w=S.me?.login_week;if(!w||!own())return;
 const c=card('Неделя Филиныча',w.today?'Сегодняшний подарок у тебя':`День ${w.next_day} — подарок ждёт`,npcIcon('Филиныч'));c.classList.add('login-week');
 const days=el('ol',null,'week-days');days.setAttribute('aria-label','Подарки недели');
 for(const g of w.gifts){const li=el('li',null,`week-day${g.taken?' taken':''}${g.day===w.next_day?' next':''}`);li.append(icon(WEEK_ICONS[g.day-1]),el('span',g.taken?'✓':String(g.day)));
  li.title=`День ${g.day}: ${g.text}`;li.setAttribute('aria-label',`День ${g.day}, ${g.title}${g.taken?', получен':''}`);days.append(li);}
 c.append(days);
 const next=w.gifts.find(g=>g.day===w.next_day)||w.gifts.find(g=>!g.taken);
 if(next)note(`${w.today?'Завтра':'Сегодня'}: ${next.day===7?'сундук — ':''}${next.text}.`,c);
 else note('Неделя собрана. Завтра начнётся новая.',c);
 if(!w.today){const stack=el('div',null,'qw-btn-stack');stack.append(button('Забрать подарок',claimLogin,'primary',S.busy));c.append(stack);}
 const st=w.statue,unplaced=!!st.tier&&!(S.me.objects||[]).some(o=>o.type==='owl_statue');
 const line=(st.next?`${st.name?st.name+'. ':''}До ${st.goal} — ${DAYS(st.left)}.`:`${st.name} — все ступени пройдены.`)+(unplaced?' Поставь её из «Каталога», раздел «Декор».':'');
 const sp=el('p',null,'week-statue');sp.append(el('strong',`Статуя Филиныча: ${DAYS(w.total)} на ферме. `),el('span',line));c.append(sp);
 renderFeathers(S.me.golden_feathers,c);
 note('Пропущенный день не сбрасывает неделю: подарок дождётся тебя.',c);
 p.append(c);
}
// Once a Moscow day per device Филиныч offers the gift in his corner, with a button to take it.
let weekHintDay=null;
// «Золотые перья» (qw_farm/feathers.py): the account's wallet for looks only, and where the feathers came from.
function renderFeathers(gf,c){
 if(!gf)return;
 const box=el('div',null,'week-feathers'),head=el('p',null,'week-feathers-head');
 head.append(icon('gold_feather'),el('strong',`Золотые перья: ${gf.balance}`));box.append(head);
 box.append(el('p','Перья — только для красоты: на них берут наряды Филиныча и декор в «Лавке Филиныча».','note'));
 renderFeatherShop(gf,box);
 if(gf.journal?.length){
  const more=el('details',null,'week-feathers-journal'),list=el('ul');
  more.append(el('summary','Откуда перья и куда ушли'));
  for(const r of gf.journal)list.append(el('li',`${r.title} — ${r.amount>0?'+':'−'}${Math.abs(r.amount)}`));
  more.append(list);box.append(more);
 }
 c.append(box);
}
// «Лавка Филиныча» (qw_farm/feather_shop.py): eight looks for feathers. An outfit goes on at once and is taken off and
// put on freely (one per slot: neck, eyes, head); the decor waits in «Каталог» → «Декор», free, one per farm.
const FEATHER_WORD=n=>n%10===1&&n%100!==11?'перо':n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?'пера':'перьев';
function featherShopPicture(it){
 if(it.kind==='decor')return thumbCanvas({type:it.id,w:S.catalog.buildings[it.id]?.w||1,h:S.catalog.buildings[it.id]?.h||1},'feather-shop-pic',96,72);
 const pic=el('span',null,'feather-shop-pic is-avatar'),n=icon('avatar_filinych');
 n.setAttribute('viewBox','0 0 40 40');n.insertAdjacentHTML('beforeend',OUTFIT_AVATAR[it.look]||'');pic.append(n);return pic;
}
function buyFeatherItem(it){
 modal(`Купить «${it.name}»?`,`Цена — ${it.price} золотых ${FEATHER_WORD(it.price)}. Вещь останется твоей навсегда.${it.kind==='outfit'?' Филиныч наденет её сразу.':' Её можно будет поставить из «Каталога», раздел «Декор», бесплатно.'}`,[
  button(`Купить за ${it.price}`,safe(async()=>{const d=$('dialog');if(await command('shop_buy',{item:it.id}))d.close();}),'primary')]);
}
function renderFeatherShop(gf,box){
 const shop=S.me?.feather_shop;if(!shop)return;
 const sec=el('div',null,'feather-shop');sec.append(el('h3','Лавка Филиныча','feather-shop-title'));
 const list=el('ul',null,'feather-shop-list'),placed=new Set((S.me.objects||[]).map(o=>o.type));
 for(const it of shop.items){
  const li=el('li',null,`feather-shop-item${it.owned?' is-owned':''}`),text=el('div',null,'feather-shop-text');
  const status=!it.owned?`${it.price} ${FEATHER_WORD(it.price)}`:it.kind==='outfit'?(it.worn?'твоё · надето':'твоё'):placed.has(it.id)?'твоё · стоит на ферме':'твоё · в «Каталоге»';
  text.append(el('strong',it.name),el('small',status));
  li.append(featherShopPicture(it),text);
  if(!it.owned){const poor=gf.balance<it.price,b=button(poor?'Мало перьев':'Купить',()=>buyFeatherItem(it),'secondary small',S.busy||poor);li.append(b);}
  else if(it.kind==='outfit')li.append(button(it.worn?'Снять':'Надеть',safe(()=>command('shop_wear',{item:it.id,on:!it.worn})),'secondary small',S.busy));
  list.append(li);
 }
 sec.append(list);box.append(sec);
}
function syncWeekHint(){
 const w=S.me?.login_week;if(!w||!own()||weekHintDay===w.day)return;
 // one bubble at a time: the gift waits until another advice (a festival) is gone
 if(!w.today&&toastList.some(t=>t.hint))return;
 weekHintDay=w.day;if(w.today)return;
 let seen=null;try{seen=localStorage.getItem('qw-farm.week-hint');}catch{}if(seen===String(w.day))return;
 try{localStorage.setItem('qw-farm.week-hint',String(w.day));}catch{}
 owlHint(`Неделя Филиныча, день ${w.next_day}: подарок ждёт.`,{label:'Забрать',fn:claimLogin},12000);
}
const PRANK_TEXT={goose:'По ферме гуляет гусь соседа',raccoon:'Енот соседа опрокинул ведро у амбара',goat:'Коза соседа бродит по огороду'};
function syncPrankHint(){
 if(!own())return;const p=(S.me.pranks||[]).find(g=>g.until>now());if(!p){prankHinted='';return;}
 const key=`${p.kind}:${p.until}`;if(prankHinted===key)return;prankHinted=key;
 const text=`${PRANK_TEXT[p.kind]||PRANK_TEXT.goose}. Ничего не пропало.`,action={label:'Прогнать',fn:()=>command('clear_prank')};
 if(!owlHint(text,action,20000))toast(text,false,action,20000);
}
function syncFestivalWorld(){
 const view=festivalView(),flags=FEST.applyWorld(view);syncVillageFest();
 if(typeof scene!=='undefined')scene.wear?.(festivalDress(S.farm||S.me));
 const cur=view?.current;if(!cur||!own())return;
 const mark=cur.key||`${cur.id}:${cur.starts_at}`;let seen=null;try{seen=localStorage.getItem('qw-farm.festival-seen');}catch{}
 if(seen!==mark){try{localStorage.setItem('qw-farm.festival-seen',mark);}catch{}owlHint(`В деревне праздник: ${cur.name}.`);}
 return flags;
}
function festivalHelpers(){
 return {el,button,card,goods,note,checkbox,stock,fmt,itemName,command,icon,modal,now,
  pie:()=>S.me?.village_games?.agata_pie||null,pieGame:()=>openPieGame(),
  santa:()=>S.me?.village_games?.santa_battle||null,santaGame:()=>openSantaGame(),
  getHorseman:()=>S.me?.horseman||null,pending:()=>S.busy||!!S.pending,closeDialog:()=>$('dialog').close(),
  horsemanCard:parent=>renderHorsemanCard(parent,festivalHelpers()),
  busy:()=>S.busy,coins:()=>S.me?.coins||0,rerender:()=>{if(S.me){syncFestivalWorld();renderPanel();}}};
}
function renderFestivalTab(p){
 heading('Праздник','ДЕРЕВНЯ НАРЯЖАЕТСЯ');
 FEST.renderFestival(p,festivalView(),festivalHelpers());
}
function festivalBanner(p){
 const view=festivalView(),text=FEST.bannerText(view);if(!own()||!text)return;
 const row=el('section',null,'card fest-banner'),line=el('div',null,'card-footer');
 line.append(el('span',text,'reward'),button('Открыть',()=>selectTab('festival'),'qw-btn secondary'));
 row.append(line);p.prepend(row);
}
function closeDashaGame(){if(!dashaGameOpen)return true;dashaGameOpen=false;document.body.classList.remove('dasha-game-open');dashaGame?.destroy();dashaGame=null;navPop('dasha-wager');requestAnimationFrame(()=>document.querySelector('[data-open-dasha]')?.focus({preventScroll:true}));return true;}
async function openDashaGame(){
 if(!own()||!S.me)return;
 if(!S.me.wager){try{await refresh({render:false});}catch(e){toast(e.message,true);return;}}
 if(!S.me?.wager){toast('Игра Даши пока недоступна. Обнови ферму.',true);return;}
 const host=$('dasha-game-view');if(dashaGameOpen){dashaGame?.render();return;}
 dashaGameOpen=true;document.body.classList.add('dasha-game-open');
 dashaGame=mountDashaGame(host,{getState:()=>({wager:S.me?.wager,coins:S.me?.coins}),command,isCommandPending:()=>!!S.pending||S.busy,onBack:closeDashaGame});navPush('dasha-wager',closeDashaGame);
 try{await refresh({render:false});}catch(e){toast(e.message,true);}finally{dashaGame?.render();}
}
// Oleg's chime: the same nested view as Dasha's; oleg.py owns melodies, rounds and the daily reward.
function closeOlegGame(){if(!olegGameOpen)return true;olegGameOpen=false;document.body.classList.remove('oleg-game-open');olegGame?.destroy();olegGame=null;navPop('oleg-chime');requestAnimationFrame(()=>document.querySelector('[data-open-oleg]')?.focus({preventScroll:true}));return true;}
function closeBallistaGame(){if(!ballistaGameOpen)return true;ballistaGameOpen=false;document.body.classList.remove('ballista-game-open');ballistaGame?.destroy();ballistaGame=null;navPop('pukh-ballista');requestAnimationFrame(()=>document.querySelector('[data-open-ballista]')?.focus({preventScroll:true}));return true;}
function closePieGame(){if(!pieGameOpen)return true;pieGameOpen=false;document.body.classList.remove('pie-game-open');pieGame?.destroy();pieGame=null;navPop('agata-pie');requestAnimationFrame(()=>document.querySelector('[data-open-pie]')?.focus({preventScroll:true}));return true;}
// «Битва с Сантой» (FARM_SANTA_BATTLE.md): the same nested view as the pie; the fighter follows the address form.
function closeSantaGame(){if(!santaGameOpen)return true;santaGameOpen=false;document.body.classList.remove('santa-game-open');santaGame?.destroy();santaGame=null;navPop('santa-battle');requestAnimationFrame(()=>document.querySelector('[data-open-santa]')?.focus({preventScroll:true}));return true;}
async function openSantaGame(){
 if(!own()||!S.me)return;
 if(!S.me.village_games?.santa_battle){try{await refresh({render:false});}catch(e){toast(e.message,true);return;}}
 if(!S.me?.village_games?.santa_battle){toast('Битва с Сантой пока недоступна. Обнови ферму.',true);return;}
 const host=$('santa-game-view');if(santaGameOpen){santaGame?.render();return;}
 santaGameOpen=true;document.body.classList.add('santa-game-open');
 santaGame=mountSantaBattle(host,{getState:()=>S.me?.village_games?.santa_battle,command,isCommandPending:()=>!!S.pending||S.busy,onBack:closeSantaGame,stockOf:stock,itemName,icon,look:()=>playerLook(S.form),storageKey:S.me.id});navPush('santa-battle',closeSantaGame);
}
async function openPieGame(){
 if(!own()||!S.me)return;
 if(!S.me.village_games?.agata_pie||!S.me.festival?.fair?.tower){try{await refresh({render:false});}catch(e){toast(e.message,true);return;}}
 if(!S.me?.festival?.fair?.tower){toast('Пирог до небес ждёт ярмарки.',true);return;}
 const host=$('pie-game-view');if(pieGameOpen){pieGame?.render();return;}
 pieGameOpen=true;document.body.classList.add('pie-game-open');
 pieGame=mountPieGame(host,{getState:()=>S.me?.village_games?.agata_pie,tower:()=>S.me?.festival?.fair?.tower||null,command,isCommandPending:()=>!!S.pending||S.busy,onBack:closePieGame,now,storageKey:S.me.id});navPush('agata-pie',closePieGame);
}
async function openBallistaGame(){
 if(!own()||!S.me)return;
 if(!S.me.village_games?.pukh_ballista){try{await refresh({render:false});}catch(e){toast(e.message,true);return;}}
 if(!S.me?.village_games?.pukh_ballista){toast('Игра Пуха пока недоступна. Обнови ферму.',true);return;}
 const host=$('ballista-game-view');if(ballistaGameOpen){ballistaGame?.render();return;}
 ballistaGameOpen=true;document.body.classList.add('ballista-game-open');
 ballistaGame=mountBallistaGame(host,{getState:()=>S.me?.village_games?.pukh_ballista,command,isCommandPending:()=>!!S.pending||S.busy,onBack:closeBallistaGame,now,storageKey:S.me.id});navPush('pukh-ballista',closeBallistaGame);
}
async function openOlegGame(){
 if(!own()||!S.me)return;
 if(!S.me.oleg_game){try{await refresh({render:false});}catch(e){toast(e.message,true);return;}}
 if(!S.me?.oleg_game){toast('Перезвон пока недоступен. Обнови ферму.',true);return;}
 const host=$('oleg-game-view');if(olegGameOpen){olegGame?.render();return;}
 olegGameOpen=true;document.body.classList.add('oleg-game-open');
 olegGame=mountOlegGame(host,{getState:()=>S.me?.oleg_game,command,isCommandPending:()=>!!S.pending||S.busy,onBack:closeOlegGame});navPush('oleg-chime',closeOlegGame);
}
function closePanel(){
 if(villageVisible()){
  const from=villageSheet==='bulletin'?villageBulletinSource:null;villageBulletinSource=null;
  if(from==='resident'||from==='rows'||from==='site:tavern'){
   villageSheet=from;villageResident=from==='resident'?'Почтальон Ёж':null;renderPanel();
   const target=[...$('panel-content').querySelectorAll('[data-village-focus]')].find(n=>n.dataset.villageFocus==='bulletin')||$('panel-head').querySelector('h2');
   target?.focus({preventScroll:true});
   // The parent sheet remains open, so shell Back must retain its panel entry.
   return false;
  }
  const returnSite=villageSheet==='site:tavern';
  const returnTo=from==='post'?'post':villageSheet==='townhall'?'townhall':villageResident;villageSheet=null;S.lastRenderedVillageSheet=null;syncVillageScene();
  const world=$('village-scene');
  const target=returnSite?world.querySelector('[data-village-site="tavern"]'):[...world.querySelectorAll('[data-village-npc],[data-village-townhall],[data-village-place]')].find(n=>n.dataset.villageNpc===returnTo||n.dataset.villageTownhall===returnTo||n.dataset.villagePlace===returnTo);
  target?.focus({preventScroll:true});
 }
 if(landsVisible()&&landsSheet){const was=landsSheet;landsSheet=null;syncLandsScene();$('lands-scene')?.querySelector(`[data-land="${was}"]`)?.focus({preventScroll:true});}
 {const tab=landMapTab(),L=LAND_MAPS[tab];if(L?.sheet){const was=L.sheet;L.sheet=null;syncLandMaps();$(L.scene)?.querySelector(`.land-map-plate[data-place="${was}"]`)?.focus({preventScroll:true});}}
 document.body.classList.remove('panel-open');document.body.classList.add('panel-collapsed');requestAnimationFrame(()=>{scene.resize();landsCull();landMapCull();});
}
function showPanel(){document.body.classList.add('panel-open');document.body.classList.remove('panel-collapsed');requestAnimationFrame(()=>scene.resize());}
function copyText(text,label='Скопировано.'){return safe(async()=>{try{await navigator.clipboard.writeText(text);toast(label);}catch{modal('Скопируй текст',el('div',text,'code'));}});}
function renderInviteRewards(parent,r){
 if(!r)return;
 // One card for both rewards: inviting a friend and a new neighborhood (rules for both under one «Правила и лимиты»).
 let c=card('Награды за соседей','Монеты за приглашения и соседство','friends');
 note(`Приглашение: друг получит ${r.bonus} монет сразу, а ты — ${r.reward} монет, когда он достигнет ${r.level} уровня.`,c);
 if(r.neighbor)note(`Новое соседство: вы оба получите по ${r.neighbor.reward} монет автоматически.`,c);
 const words={rewarded:'награда получена',ready:'награда ждёт свободного места в дневном лимите',growing:'растёт'};
 for(const i of r.invited)c.append(el('p',`${i.name} · уровень ${Math.min(i.level,i.goal)} из ${i.goal} · ${words[i.status]||i.status}`,'note'));
 if(!r.invited.length)note('Пока никто не пришёл по твоему приглашению.',c);
 let limits=el('details',null,'invite-rules');limits.append(el('summary','Правила и лимиты'),el('p',`Приглашения: одна награда за ферму. Не больше ${r.per_day} в день и ${r.total_limit} всего. Сегодня доступно: ${r.today_left}. Получено: ${r.total} (${r.earned} монет).`));
 if(r.neighbor)limits.append(el('p',`Соседство: один раз для пары. Не больше ${r.neighbor.per_day} в день и ${r.neighbor.total_limit} всего. Сегодня доступно: ${r.neighbor.today_left}. Получено: ${r.neighbor.total} (${r.neighbor.earned} монет). За старое неоплаченное соседство подарок можно забрать по кнопке у соседа.`));
 c.append(limits);
 if(r.can_enter_code){
  const form=el('form'),[w,input]=field('Тебя пригласили? Введи код друга');input.placeholder='Код фермы';input.autocomplete='off';
  const b=button('Получить бонус',()=>{},'secondary wide');b.type='submit';form.append(w,b);
  form.onsubmit=e=>{e.preventDefault();safe(async()=>{const code=parseInvite(input.value);if(!code){toast('Вставь код фермы или ссылку-приглашение.',true);return;}
   const done=await request(API+'/invite/accept',{method:'POST',data:{code}});toast(`Бонус получен. Монет: ${done.coins}.`);await refresh();})();};
  c.append(form);
 }
 parent.replaceChildren(c);
}
async function acceptSharedInvite(token){
 const done=await request(API+'/invite/join',{method:'POST',data:{token}});
 toast(done.notice||'Теперь вы соседи!');
 if(S.invite===token){S.invite=null;clearInvite();}
 await refresh({render:false});renderPanel();
}
function renderSharing(p){
 const incoming=S.invite;
 if(incoming&&incoming!==S.me.id){
  const shared=!parseInvite(incoming),c=card('Тебя пригласили на ферму',shared?'Подтверди приглашение — соседство появится у вас обоих.':'Старое приглашение: хозяину нужно подтвердить запрос.','friends');
  if(!shared)c.append(el('div',incoming,'code'));
  c.append(button(shared?'Принять приглашение':'Отправить запрос в соседи',safe(async()=>{
   if(shared)await acceptSharedInvite(incoming);
   else if(await command('request_neighbor',{},incoming)){S.invite=null;clearInvite();renderPanel();}
  }),'primary wide'),button('Убрать приглашение',()=>{S.invite=null;clearInvite();renderPanel();},'text-button'));p.append(c);
 }
 let share=card('Пригласить друга',null,'telegram'),rewardCard=el('div');p.append(share,rewardCard);
 request(API+'/invite').then(info=>{
  if(!share.isConnected)return;
  S.shareInfo=info;
  renderInviteRewards(rewardCard,info.rewards);
  if(info.local_only){
   note('Общей ссылки пока нет. Отправь код фермы игроку на том же сервере: после его запроса подтверди соседство.',share);
   share.append(el('div',info.code,'code'),button('Скопировать код фермы',copyText(info.code,'Код фермы скопирован.'),'secondary wide'));
   return;
  }
  const tgMode=inTelegram(),hasLink=!info.local_only;
  // The server keeps one reusable link per farm (up to max_uses neighbors); every call returns the same link.
  // {telegram:true} also asks for a prepared message (native chat picker via shareMessage), {rotate:true} replaces the link.
  const linkLine=el('p',null,'note invite-link-state');linkLine.hidden=true;
  const showLink=l=>{
   linkLine.hidden=!l;if(!l)return;
   const until=displayDate(new Date(l.expires_at*1000),{day:'numeric',month:'long'});
   linkLine.textContent=`По ссылке вступили ${l.uses} из ${l.max_uses} · действует до ${until}`;
  };
  showLink(info.link);
  const issue=async(data={})=>{const value=await request(API+'/invite/share',{method:'POST',data});showLink(value);return value;};
  const copyIssued=async(value,label)=>{
   const invitation=await issue(),content=value(invitation);
   try{await navigator.clipboard.writeText(content);toast(label);}
   catch{modal('Скопируй текст приглашения',el('div',content,'code'));}
  };
  const draftLink=(title,label,url)=>{
   const link=el('a',label,'primary');link.href=url;link.target='_blank';link.rel='noopener noreferrer';
   modal(title,link);
  };
  const telegramDraft=url=>{
   if(QW?.tg&&typeof QW.tg.openTelegramLink==='function'){
    try{openTelegram(url);return;}catch{}
   }
   draftLink('Приглашение в Telegram','Открыть Telegram',url);
  };
  note('Отправь приглашение другу. Он подтвердит соседство в игре.',share);share.append(linkLine);
  const shareButton=button('Поделиться ссылкой',safe(async()=>{
   const invitation=await issue();
   const result=await shareLink(invitation,async value=>{await navigator.clipboard.writeText(value);});
   if(result==='copied')toast('Ссылка скопирована.');
   else if(result==='failed')modal('Скопируй ссылку',el('div',invitation.mini_app_url||invitation.web_url||invitation.text,'code'));
  }),tgMode&&hasLink?'secondary wide':'primary wide');
  shareButton.textContent='Поделиться приглашением';
  const mailButton=button('Отправить по почте',safe(async()=>{const invitation=await issue();draftLink('Письмо с приглашением','Открыть письмо',mailtoUrl(invitation));}),'secondary wide');
  const telegramButton=hasLink?button('Выбрать чат в Telegram',safe(async()=>{
   const tg=QW?.tg,native=tgMode&&typeof tg?.shareMessage==='function'&&tg.isVersionAtLeast?.('8.0');
   const invitation=await issue(native?{telegram:true}:{});
   if(native&&invitation.prepared_message_id){
    try{tg.shareMessage(invitation.prepared_message_id,sent=>{if(sent)toast('Приглашение отправлено.');});return;}catch{}
   }
   telegramDraft(invitation.share_url);
  }),tgMode?'primary wide':'secondary wide'):null;
  const actions=el('div',null,'invite-actions');
  actions.append(tgMode&&telegramButton?telegramButton:shareButton);
  if(hasLink)actions.append(button('Скопировать ссылку',safe(()=>copyIssued(invitation=>invitation.mini_app_url||invitation.web_url,'Ссылка скопирована.')),'secondary wide'));
  share.append(actions);
  const more=el('details',null,'invite-more'),summary=el('summary','Другие способы отправить'),moreActions=el('div',null,'invite-actions');more.append(summary,moreActions);
  if(tgMode&&telegramButton)moreActions.append(shareButton);else if(!tgMode&&telegramButton)moreActions.append(telegramButton);
  moreActions.append(mailButton,button('Скопировать текст приглашения',safe(()=>copyIssued(invitation=>invitation.text,'Скопировано.')),'secondary wide'));
  const rotate=button('Сменить ссылку',()=>modal('Сменить ссылку?','Старая ссылка перестанет работать. Соседи, которые уже вступили по ней, останутся.',
   [button('Сменить',safe(async()=>{await issue({rotate:true});$('dialog').close();toast('Ссылка обновлена.');}),'secondary danger')]),'text-button danger');
  const [w,input]=field('Telegram @username');input.placeholder='@имя_соседа';input.autocomplete='off';
  let b=button('Открыть чат',safe(async()=>{const value=input.value.trim().replace(/^@/,'');if(!/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(value)){toast('Нужен Telegram @username, не код фермы.',true);return;}const invitation=await issue();telegramDraft('https://t.me/'+value+'?text='+encodeURIComponent(invitation.text));}),'secondary wide');moreActions.append(w,b);
  note('Игра откроет черновик — сообщение отправишь ты.',moreActions);moreActions.append(rotate);
  share.append(more);
 }).catch(e=>note(e.message,share));
}
// Sign-in entry of the logged-out screen only; the way back to the main menu is ⚙ → «Главное меню» (shared shell).
function quizzyLoginLink(){
 const link=el('a',null,'settings-home-link'),mark=el('span','Q','brand-icon');mark.append(el('span','W'));
 const invite=parseInviteHint(S.invite);link.href=invite?`/app?invite=${encodeURIComponent(invite)}`:'/app';
 link.setAttribute('aria-label','Войти через QuizzyWizzy');mark.setAttribute('aria-hidden','true');
 link.append(mark,el('span','Войти через QuizzyWizzy'));return link;
}
function renderViewSettings(p){
 // Owner, 2026-12-12: the settings hold only what is set here. Light, «Только ферма», hints and help live in ⚙;
 // event options live in their event; contrast and animations in the profile. Only a guest without an account sets motion here.
 if(globalThis.QW?.prefs?.hasAccount?.())return;
 let [mw,motion]=checkbox('Спокойный режим: меньше анимаций',!scene.motion);
 motion.onchange=()=>{try{localStorage.setItem('qw-farm.reduced-motion',String(motion.checked));}catch{}syncFarmMotion();motion.checked=!scene.motion;};p.append(mw);
}
// «Управление» (⚙ menu): the former hint paragraphs of the settings tab.
function showControlsHelp(){
 const wrap=el('div'),keys=el('p','F — полный экран; H — скрыть панели; Escape — закрыть панель; WASD или стрелки — двигать карту, + и − — масштаб, 0 — вся ферма. Все действия доступны и через списки.','note hint-desktop'),touch=el('p','Масштабируй двумя пальцами, карту двигай одним. Все действия доступны и через списки.','note hint-touch');
 wrap.append(keys,touch);modal('Управление',wrap);
}
function toggleImmersive(){const hidden=document.body.classList.toggle('immersive');if(hidden){closePanel();closeFarmMenu();}scene.resize();QW?.menu.refresh();}
let viewportFrame=0;
function scheduleSceneResize(){
 if(viewportFrame)cancelAnimationFrame(viewportFrame);
 viewportFrame=requestAnimationFrame(()=>{viewportFrame=0;scene.resize();});
}
function syncFullscreenState(){QW?.menu.refresh();}
async function toggleFullscreen(){
 try{
  if(!QW?.fullscreen.canToggle()){if(!document.body.classList.contains('immersive'))toggleImmersive();toast('Браузер не поддерживает полный экран. Скрыла лишние панели.');return;}
  const entering=!QW.fullscreen.active();
  await QW.fullscreen.toggle();
  if(entering)closePanel();
 }catch{toast('Полный экран недоступен в этом окне. Кнопка H скроет панели.',true);}
}

const scene=new FarmScene($('farm-canvas'),{iconId:FEST.iconId,click:clickObject,cancel:cancelPlacement,minimap:$('minimap'),frame:()=>{if(weekHintDay!==S.me?.login_week?.day)syncWeekHint();if(S.stoneSpeech&&!S.stoneSpeech.hidden)placeStoneSpeech()}});
try{globalThis.addEventListener?.('qw:game-preferences',syncFarmMotion)}catch{}
syncFarmMotion();
updateFarmLighting();
$('lighting-toggle').onclick=()=>setLightingMode({auto:'day',day:'night',night:'auto'}[lightingMode]);
// Mouse wheel over the seed strip scrolls it sideways (only when it can move, so the page keeps its own wheel otherwise).
$('seed-track').addEventListener('wheel',e=>{const sb=$('seed-track'),d=wheelScrollDelta(e,sb.scrollLeft,sb.scrollWidth,sb.clientWidth);if(!d)return;e.preventDefault();sb.scrollLeft+=d;},{passive:false});
// A mouse drag pans the seed strip. Let a stationary click reach its button, but never select a seed after a drag.
const seedbar=$('seed-track');let seedDrag=null,ignoreSeedClick=false;
seedbar.addEventListener('pointerdown',e=>{if(e.pointerType!=='mouse'||e.button!==0||seedbar.scrollWidth<=seedbar.clientWidth)return;seedDrag={id:e.pointerId,x:e.clientX,scroll:seedbar.scrollLeft,moved:false};});
window.addEventListener('pointermove',e=>{if(!seedDrag||e.pointerId!==seedDrag.id)return;const dx=e.clientX-seedDrag.x;if(!seedDrag.moved&&Math.abs(dx)<6)return;seedDrag.moved=true;seedbar.classList.add('dragging');seedbar.scrollLeft=seedDrag.scroll-dx;e.preventDefault();});
function finishSeedDrag(e){if(!seedDrag||e.pointerId!==seedDrag.id)return;if(seedDrag.moved){ignoreSeedClick=true;setTimeout(()=>{ignoreSeedClick=false;},0);}seedDrag=null;seedbar.classList.remove('dragging');}
window.addEventListener('pointerup',finishSeedDrag);window.addEventListener('pointercancel',finishSeedDrag);
seedbar.addEventListener('click',e=>{if(!ignoreSeedClick)return;e.preventDefault();e.stopImmediatePropagation();ignoreSeedClick=false;},true);
$('farm-menu-button').onclick=()=>farmMenuOpen?closeFarmMenu():openFarmMenu();$('farm-menu-scrim').onclick=closeFarmMenu;window.addEventListener('keydown',trapFarmMenu,true);
$('zoom-in').onclick=()=>scene.zoom(1.2);$('zoom-out').onclick=()=>scene.zoom(1/1.2);$('center-map').onclick=()=>scene.fit(true);$('harvest-all').onclick=()=>command('collect_all');$('repeat-run').onclick=safe(async()=>{if(!own()||!S.me||!S.catalog)return;await runPlan(planRepeat(S.lastRun,S.seed,S.me,S.catalog,now()));});$('object-list-button').onclick=()=>selectTab('objects');$('find-button').onclick=()=>selectTab('objects');$('retry').onclick=safe(retryConnection);
// Mini-map: shown by default except on very small screens; the choice is remembered per browser.
function miniPref(){try{const v=localStorage.getItem('qw-farm.minimap');if(v==='on')return true;if(v==='off')return false;}catch{}return !matchMedia('(max-width:420px),(max-height:520px)').matches;}
function setMinimap(on,save=true){scene.mini.setVisible(on);$('minimap-toggle').setAttribute('aria-pressed',String(on));if(save)try{localStorage.setItem('qw-farm.minimap',on?'on':'off');}catch{}}
setMinimap(miniPref(),false);$('minimap-toggle').onclick=()=>setMinimap($('minimap-toggle').getAttribute('aria-pressed')!=='true');
async function retryConnection(){
 if(!S.me){S.config=await request(API+'/config');await enter();}
 else if(S.pending)await sendPending();else await refresh();
}
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'){if(dashaGameOpen){e.preventDefault();closeDashaGame();return;}if(olegGameOpen){e.preventDefault();closeOlegGame();return;}if(ballistaGameOpen){e.preventDefault();closeBallistaGame();return;}if(pieGameOpen){e.preventDefault();closePieGame();return;}if(santaGameOpen){e.preventDefault();closeSantaGame();return;}if(farmMenuOpen){e.preventDefault();closeFarmMenu();$('farm-menu-button')?.focus({preventScroll:true});return;}if(S.layout&&!S.layout.saving){e.preventDefault();cancelLayout();return;}if(!S.placing?.committing)cancelPlacement();closePanel();}
 if(['INPUT','SELECT','TEXTAREA'].includes(document.activeElement?.tagName)||e.ctrlKey||e.metaKey||e.altKey||$('dialog').open)return;
 if(e.key.toLowerCase()==='f'){e.preventDefault();toggleFullscreen();}
 if(e.key.toLowerCase()==='h'){e.preventDefault();toggleImmersive();}
});
// Header picture cards, restored 2026-10-24 at the owner's request; the menu keeps «За околицей» too (UI_RULES §6.1).
$('fields-door').onclick=safe(async()=>{if(!own())await backHome();selectTab('fields');});
$('forest-door').onclick=safe(async()=>{if(!own())await backHome();selectTab('forest');});
const lakeDoor=button(null,safe(async()=>{if(!S.me)return;if(!own())backHome();selectTab('lake');}),'forest-door lake-door');
lakeDoor.id='lake-door';lakeDoor.hidden=true;lakeDoor.setAttribute('aria-label','Перейти к озеру и рыбалке');lakeDoor.setAttribute('aria-controls','panel');lakeDoor.append(lakeDoorArt());$('forest-door').after(lakeDoor);
// Desktop header cards in the same painted style as the forest and lake doors: "to the village" and, inside the village, "to the farm".
// «Кооператив» (coop_view.js): the panel gets the app's own UI helpers.
function coopUI(){return {S,el,button,card,note,heading,meter,growthMeter,timer,fmt,itemName,stock,command,safe,modal,goods,field,toast,duration:MERCH.duration,now,request,API,close:()=>$('dialog').close()};}
function headerCardArt(id,inner){
 const n=document.createElementNS('http://www.w3.org/2000/svg','svg');n.setAttribute('class','forest-door-art');n.setAttribute('viewBox','0 0 160 68');n.setAttribute('preserveAspectRatio','xMidYMid slice');n.setAttribute('aria-hidden','true');n.setAttribute('focusable','false');
 n.innerHTML=`<defs><clipPath id="${id}-clip"><rect width="160" height="68" rx="13"/></clipPath><linearGradient id="${id}-sky" x2="0" y2="1"><stop stop-color="#dcebd1"/><stop offset="1" stop-color="#f3eacb"/></linearGradient></defs><g clip-path="url(#${id}-clip)"><rect width="160" height="68" fill="url(#${id}-sky)"/>${inner}</g>`;
 return n;
}
const VILLAGE_CARD_ART='<circle cx="132" cy="14" r="8" fill="#f7d579" opacity=".8"/><path d="M0 44 36 28l34 16 38-18 52 20v22H0Z" fill="#a9c597"/><path d="M0 55c30-8 60-4 90-2s50 2 70-5v20H0Z" fill="#8fb27f"/><path d="M70 68c2-9 9-13 17-17s13-7 14-12" fill="none" stroke="#e8dcb4" stroke-width="7" stroke-linecap="round"/><path d="M13 57V43l16-10 16 10v14Z" fill="#efe5c8"/><path d="M10 44 29 30l19 14Z" fill="#c98b6a"/><rect x="25" y="48" width="7" height="9" rx="1" fill="#8b6a4a"/><rect x="16" y="46" width="5" height="5" rx="1" fill="#9fc1c4"/><rect x="36" y="46" width="5" height="5" rx="1" fill="#9fc1c4"/><path d="M100 56V44l14-9 14 9v12Z" fill="#f2e8cd"/><path d="M97 45l17-12 17 12Z" fill="#8fa78a"/><rect x="111" y="48" width="6" height="8" rx="1" fill="#8b6a4a"/><rect x="104" y="47" width="4" height="4" rx="1" fill="#9fc1c4"/><path d="M60 56 62 38h8l2 18Z" fill="#e6dbc0"/><path d="M59 39 66 30l7 9Z" fill="#b6926c"/><g stroke="#f6efd6" stroke-width="2" stroke-linecap="round"><path d="M66 38 56 30M66 38l9-8M66 38l-8 9M66 38l9 8"/></g><g fill="#7f9e69"><circle cx="50" cy="52" r="5"/><circle cx="143" cy="52" r="7"/></g><path d="M141 59v-6M50 58v-5" stroke="#9e8a60" stroke-width="2"/>';
// «Кооператив» in the header strip and the menu: the same flat landscape as the other cards — elevator, mill, truck with sacks.
const COOP_CARD_ART='<circle cx="140" cy="13" r="8" fill="#f7d579" opacity=".8"/><path d="M0 42c28-9 56-8 84-4s52 4 76-3v33H0Z" fill="#a9c597"/><path d="M0 54c36-7 74-5 110-2l50 3v13H0Z" fill="#8fb27f"/><path d="M0 63c40-3 100-3 160-1" fill="none" stroke="#e8dcb4" stroke-width="6" stroke-linecap="round"/><g fill="#e3dccb"><rect x="10" y="27" width="10" height="33" rx="2"/><rect x="21" y="27" width="10" height="33" rx="2"/><rect x="32" y="27" width="10" height="33" rx="2"/></g><g fill="#c9bfa5"><path d="M10 29c0-6 10-6 10 0Z"/><path d="M21 29c0-6 10-6 10 0Z"/><path d="M32 29c0-6 10-6 10 0Z"/></g><path d="M10 40h32M10 50h32" stroke="#c9bfa5" stroke-width="1.2"/><rect x="43" y="16" width="11" height="44" rx="1.5" fill="#efe5c8"/><path d="M41 17 48.5 10 56 17Z" fill="#8fa78a"/><rect x="46" y="21" width="5" height="5" rx="1" fill="#9fc1c4"/><rect x="46" y="49" width="5" height="11" rx="1" fill="#8b6a4a"/><path d="M62 60V42h30v18Z" fill="#efe5c8"/><path d="M59 43 77 31l18 12Z" fill="#c98b6a"/><rect x="73" y="49" width="8" height="11" rx="1" fill="#8b6a4a"/><rect x="65" y="46" width="5" height="5" rx="1" fill="#9fc1c4"/><rect x="84" y="46" width="5" height="5" rx="1" fill="#9fc1c4"/><g fill="#f2e6cf" stroke="#b9a27a" stroke-width=".8"><ellipse cx="96" cy="58" rx="3.4" ry="2.6"/><ellipse cx="100" cy="58.4" rx="3.4" ry="2.6"/><ellipse cx="98" cy="55.4" rx="3.4" ry="2.6"/></g><rect x="112" y="47" width="25" height="10" rx="1.5" fill="#b5874f"/><g fill="#f2e6cf" stroke="#b9a27a" stroke-width=".8"><ellipse cx="117" cy="46" rx="4" ry="3"/><ellipse cx="125" cy="46" rx="4" ry="3"/><ellipse cx="121" cy="42.5" rx="4" ry="3"/><ellipse cx="132" cy="46" rx="3.6" ry="3"/></g><path d="M137 57V44h9l6 7v6Z" fill="#7d9b8a"/><path d="M139 46h6l4 5h-10Z" fill="#9fc1c4"/><g fill="#57695b"><circle cx="119" cy="58" r="4"/><circle cx="145" cy="58" r="4"/></g><g fill="#d6d1ab"><circle cx="119" cy="58" r="1.8"/><circle cx="145" cy="58" r="1.8"/></g><g fill="#7f9e69"><circle cx="5" cy="55" r="5"/><circle cx="155" cy="40" r="6"/></g>';
// «Заводская слобода» in the header strip and the menu: the brick canning hall with its banded chimney, the white dairy with the
// steel tanks, the spur with the goods wagon and the shunting locomotive (the palette of kombinat_preview.js).
const KOMBINAT_CARD_ART='<circle cx="146" cy="12" r="8" fill="#f7d579" opacity=".8"/><path d="M0 42c28-9 56-8 84-4s52 4 76-3v33H0Z" fill="#a9c597"/><path d="M0 54c36-7 74-5 110-2l50 3v13H0Z" fill="#8fb27f"/><g fill="#7f9e69"><circle cx="153" cy="41" r="6"/><circle cx="3" cy="50" r="5"/></g><rect x="6" y="34" width="44" height="22" fill="#c98f72"/><path d="M6 50.5h44" stroke="#b57a60" stroke-width=".8"/><path d="M5 35V26l15 8.5V26l15 8.5V26l16 9Z" fill="#8a7466"/><path d="M5.9 27.5v6.6M20.9 27.5v6.6M35.9 27.5v6.6" stroke="#cfe0e2" stroke-width="1.6"/><g fill="#9fc1c4"><rect x="10" y="39" width="5" height="6" rx="1"/><rect x="18" y="39" width="5" height="6" rx="1"/><rect x="26" y="39" width="5" height="6" rx="1"/></g><rect x="35" y="44" width="10" height="12" rx="1" fill="#8b6a4a"/><path d="M40 44v12" stroke="#6f5238" stroke-width=".8"/><g fill="#f3ead2" opacity=".85"><circle cx="57" cy="8" r="3"/><circle cx="61" cy="4.5" r="2.4"/><circle cx="65.5" cy="2" r="1.8"/></g><rect x="52" y="12" width="7" height="44" fill="#c98f72"/><rect x="51" y="10.5" width="9" height="2.5" rx=".6" fill="#8a7466"/><g fill="#f1ece0"><rect x="52" y="17" width="7" height="2.4"/><rect x="52" y="24" width="7" height="2.4"/></g><rect x="64" y="38" width="32" height="18" fill="#e9e6da"/><rect x="63" y="36" width="34" height="2.6" rx=".6" fill="#cfcabb"/><rect x="64" y="43.5" width="32" height="3" fill="#7fa7b8"/><g fill="#9fc1c4"><rect x="68" y="49" width="5" height="4" rx="1"/><rect x="76" y="49" width="5" height="4" rx="1"/><rect x="84" y="49" width="5" height="4" rx="1"/></g><path d="M96 41h4" stroke="#a9b3b5" stroke-width="1.6"/><g fill="#d3d9da"><path d="M99 56V33c0-4 8-4 8 0v23Z"/><path d="M108 56V33c0-4 8-4 8 0v23Z"/></g><g fill="#b8c1c3"><path d="M104.5 56V31.6c1.6.4 2.5 1 2.5 1.4v23Z"/><path d="M113.5 56V31.6c1.6.4 2.5 1 2.5 1.4v23Z"/></g><path d="M0 58.5h160v4.5H0Z" fill="#b9ad98"/><path d="M0 60.8h160" stroke="#7c6a55" stroke-width="3.2" stroke-dasharray="1.6 4.4"/><path d="M0 59.6h160M0 62h160" stroke="#6c685f" stroke-width=".9"/><path d="M124 55h3" stroke="#3f4440" stroke-width="1.2"/><rect x="100" y="47" width="24" height="11" fill="#a65a43"/><rect x="99" y="45.4" width="26" height="2.2" rx=".6" fill="#7f4434"/><rect x="109" y="49" width="6" height="8" fill="#5b2f24"/><rect x="127" y="50" width="19" height="8" rx="1" fill="#5f8f6a"/><rect x="145" y="44.5" width="11" height="13.5" rx="1" fill="#5f8f6a"/><rect x="144" y="43" width="13" height="2.2" rx=".6" fill="#3e4a45"/><rect x="147" y="46.5" width="7" height="4" rx=".8" fill="#8db5b1"/><rect x="127" y="55.6" width="29" height="1.6" fill="#e8cf7a"/><circle cx="156.6" cy="52" r="1.3" fill="#fff1c2"/><g fill="#3f4440"><circle cx="104" cy="59" r="2"/><circle cx="109" cy="59" r="2"/><circle cx="115" cy="59" r="2"/><circle cx="120" cy="59" r="2"/><circle cx="131" cy="59" r="2"/><circle cx="136" cy="59" r="2"/><circle cx="146" cy="59" r="2"/><circle cx="151" cy="59" r="2"/></g>';
// «Трактир» in the header strip: the village tavern «Игривая кобыла» — log house, red roof, the horseshoe sign, barrels.
const TAVERN_CARD_ART='<circle cx="128" cy="14" r="8" fill="#f7d579" opacity=".8"/><path d="M0 44c30-10 62-9 92-4s48 4 68-2v30H0Z" fill="#a9c597"/><path d="M0 56c40-7 82-5 122-1l38 3v10H0Z" fill="#8fb27f"/><path d="M0 64c40-3 100-3 160-1" fill="none" stroke="#e8dcb4" stroke-width="6" stroke-linecap="round"/><g fill="#f3ead2" opacity=".85"><circle cx="92" cy="17" r="3"/><circle cx="95.5" cy="12" r="2.4"/><circle cx="99.5" cy="8" r="1.8"/></g><rect x="88" y="21" width="7" height="12" fill="#9a6a4e"/><rect x="46" y="38" width="56" height="22" fill="#c98f5a"/><path d="M46 42.5h56M46 47h56M46 51.5h56M46 56h56" stroke="#a8784c" stroke-width="1"/><path d="M40 40 74 21l34 19Z" fill="#b5644c"/><path d="M40 40h68" stroke="#9a5240" stroke-width="2" stroke-linecap="round"/><rect x="70" y="48" width="9" height="12" rx="1" fill="#7a5236"/><g fill="#9fbebc"><rect x="52" y="45" width="9" height="7" rx="1"/><rect x="87" y="45" width="9" height="7" rx="1"/></g><path d="M56.5 45v7M52 48.5h9M91.5 45v7M87 48.5h9" stroke="#eadfc4" stroke-width=".8"/><path d="M102 44h17" stroke="#7a5236" stroke-width="1.6" stroke-linecap="round"/><path d="M107 44v2M117 44v2" stroke="#4f4a40" stroke-width=".7"/><rect x="104.5" y="46" width="15" height="9" rx="1.5" fill="#d9a650"/><path d="M109.5 48v2.6a2.5 2.5 0 0 0 5 0V48" fill="none" stroke="#7a5236" stroke-width="1.3" stroke-linecap="round"/><g fill="#a8784c"><rect x="122" y="53" width="8" height="8" rx="2"/><rect x="131" y="55" width="7" height="6" rx="1.8"/></g><path d="M122 55.5h8M122 58.5h8M131 57.2h7M131 59.4h7" stroke="#7a5236" stroke-width=".8"/><rect x="26" y="55" width="15" height="2.5" rx="1" fill="#a8784c"/><path d="M28 57.5v3M39 57.5v3" stroke="#7a5236" stroke-width="1.2"/><path d="M20 61V45" stroke="#4f4a40" stroke-width="1.3"/><rect x="18" y="41" width="4" height="4.5" rx="1" fill="#efd9a0" stroke="#4f4a40" stroke-width=".7"/><g fill="#7f9e69"><circle cx="9" cy="50" r="6"/><circle cx="150" cy="44" r="7"/></g><path d="M9 61v-6M150 58v-8" stroke="#9e8a60" stroke-width="2"/>';
const FARM_CARD_ART='<circle cx="30" cy="15" r="8" fill="#f7d579" opacity=".8"/><path d="M0 44c30-10 60-8 90-3s50 4 70-2v29H0Z" fill="#a9c597"/><path d="M0 56c40-9 80-6 120-2l40 4v10H0Z" fill="#8fb27f"/><g fill="none" stroke-width="3" stroke-linecap="round"><path d="M92 62c14-5 34-8 62-9" stroke="#d6bd78"/><path d="M88 57c16-5 36-8 66-9" stroke="#b9c27c"/><path d="M96 51c14-4 32-6 56-7" stroke="#d6bd78"/></g><path d="M22 60V40l20-10 20 10v20Z" fill="#b55a4d"/><path d="M19 41 42 28l23 13Z" fill="#7a4a3c"/><path d="M33 60V48h18v12Z" fill="#f2e6cf"/><path d="M33 48 51 60M51 48 33 60" stroke="#b55a4d" stroke-width="1.6"/><rect x="38" y="36" width="8" height="6" rx="1" fill="#f2e6cf"/><rect x="68" y="34" width="10" height="26" rx="4" fill="#e3dccb"/><path d="M67 36c0-6 12-6 12 0Z" fill="#c9bfa5"/><path d="M0 62h160" stroke="#9e8a60" stroke-width="1.4" opacity=".7"/><g stroke="#a89063" stroke-width="2"><path d="M86 66v-8M104 66v-8M122 66v-8M140 66v-8M84 61h60"/></g>';
function bindDestinationCarousel(nav, win=window){
 const canScroll=()=>nav.scrollWidth>nav.clientWidth+1;
 const onWheel=e=>{
  if(!canScroll()||e.ctrlKey)return;
  const unit=e.deltaMode===1?16:e.deltaMode===2?nav.clientWidth:1;
  const delta=(Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY)*unit;
  if(!delta)return;
  const max=nav.scrollWidth-nav.clientWidth,next=Math.max(0,Math.min(max,nav.scrollLeft+delta));
  if(next===nav.scrollLeft)return;
  nav.scrollLeft=next;e.preventDefault();
 };
 let drag=null,suppressClick=false,clearSuppression=null;
 const onClick=e=>{if(!suppressClick)return;suppressClick=false;if(clearSuppression)clearTimeout(clearSuppression);e.preventDefault();e.stopPropagation();};
 const onDown=e=>{if(e.pointerType!=='mouse'||e.button!==0||!canScroll())return;drag={id:e.pointerId,x:e.clientX,left:nav.scrollLeft,moved:false};};
 const onMove=e=>{
  if(!drag||e.pointerId!==drag.id)return;
  const dx=e.clientX-drag.x;
  if(!drag.moved&&Math.abs(dx)>5){drag.moved=true;nav.classList.add('dragging');}
  if(!drag.moved)return;
  nav.scrollLeft=Math.max(0,Math.min(nav.scrollWidth-nav.clientWidth,drag.left-dx));e.preventDefault();
 };
 const onEnd=e=>{
  if(!drag||e.pointerId!==drag.id)return;
  if(drag.moved){suppressClick=true;clearSuppression=setTimeout(()=>{suppressClick=false;clearSuppression=null;},0);}
  drag=null;nav.classList.remove('dragging');
 };
 nav.addEventListener('wheel',onWheel,{passive:false});
 nav.addEventListener('pointerdown',onDown);
 nav.addEventListener('click',onClick,true);
 win.addEventListener('pointermove',onMove);
 win.addEventListener('pointerup',onEnd);
 win.addEventListener('pointercancel',onEnd);
}
// The same factory keeps size, caption, carousel scrolling and village-only mode consistent.
// `art` can be an SVG node or the inner SVG of a 160×68 picture.
function addDestinationCard({id,label,art,run,hidden=false,only='',extraClass=''}){
 const b=button(null,run,`forest-door dest-card${only?` dest-only-${only}`:''}${extraClass?` ${extraClass}`:''}`);
 b.id=id;b.hidden=hidden;b.dataset.label=label;b.setAttribute('aria-label',label);
 b.append(typeof art==='string'?headerCardArt(id,art):art,el('span',label,'sr-only'));
 $('fields-door').before(b);return b;
}
addDestinationCard({id:'village-card-door',label:'Деревня',art:VILLAGE_CARD_ART,hidden:true,extraClass:'village-card-door',run:safe(async()=>{if(!S.me)return;if(!own())await backHome();selectTab('village');})});
addDestinationCard({id:'farm-card-door',label:'На ферму',art:FARM_CARD_ART,only:'village',extraClass:'farm-card-door',run:returnToFarm});
// «Трактир» (owner 2026-12-19: every place with its own sheet is in the strip): once the village has built it.
addDestinationCard({id:'tavern-door',label:'Трактир',art:TAVERN_CARD_ART,hidden:true,run:safe(()=>openMenuTab('tavern'))});
for(const id of ['forest-door','lake-door']){const n=$(id);if(n){n.classList.add('dest-card');n.dataset.label=id==='forest-door'?'Лес':'Озеро'}}
// «Поля» and «Плантации» share the same picture row.
{const n=$('fields-door');if(n&&!n.querySelector('svg'))n.prepend(headerCardArt('fields-card',FIELDS_CARD_ART));}
{
 const door=addDestinationCard({id:'plantations-door',label:'Плантации',art:plantationArt('plantation-card','0 0 160 68','forest-door-art'),
  hidden:true,run:safe(()=>openMenuTab('plantations'))});
 door.dataset.tab='plantations';
 door.setAttribute('aria-controls','panel');
 $('fields-door').after(door);
}
// «Экспедиции» (tester's request 2026-12-13): the far trips get a card in the strip like the forest and the lake, from their level.
{
 const door=addDestinationCard({id:'expeditions-door',label:'Экспедиции',art:EXPEDITION_CARD_ART,hidden:true,run:safe(()=>openMenuTab('expeditions'))});
 door.dataset.tab='expeditions';
 door.setAttribute('aria-controls','panel');
 $('plantations-door').after(door);
}
// «Кооператив» (FARM_COOPERATIVE.md): the land beyond the fields, from its level (coopDoorArt shows both cards).
{
 const door=addDestinationCard({id:'coop-door',label:'Кооператив',art:COOP_CARD_ART,hidden:true,run:safe(()=>openMenuTab('cooperative'))});
 door.dataset.tab='cooperative';
 door.setAttribute('aria-controls','panel');
 $('expeditions-door').after(door);
}
// «Заводская слобода» (FARM_KOMBINAT.md): after «Кооператив», from its level (coopDoorArt shows it).
{
 const door=addDestinationCard({id:'kombinat-door',label:'Заводская слобода',art:KOMBINAT_CARD_ART,hidden:true,run:safe(()=>openMenuTab('kombinat'))});
 door.dataset.tab='kombinat';
 door.setAttribute('aria-controls','panel');
 $('coop-door').after(door);
}
function coopDoorArt(){
 const tavern=$('tavern-door');if(tavern)tavern.hidden=!own()||!S.me?.village_build?.tavern;
 const door=$('coop-door'),v=S.me?.cooperative;if(!door)return;
 door.hidden=!own()||!v||S.me.level<v.rules.level;
 const exp=$('expeditions-door');if(exp)exp.hidden=!own()||!expeditionLevel()||S.me.level<expeditionLevel();
 const kb=$('kombinat-door'),kbLevel=S.catalog?.kombinat?.level;if(kb)kb.hidden=!own()||!kbLevel||S.me.level<kbLevel;
}
// On a narrow window the cards form a carousel: the mouse wheel scrolls it sideways and a held mouse button drags it (touch already pans natively).
{const nav=document.querySelector('.header-destinations');
 if(nav)bindDestinationCarousel(nav);
}

// --- Shared shell (window.QW from /app/shell/qw-shell.js): Telegram bridge, ⚙ menu and the back stack ---
function navPush(id,onBack){try{QW?.nav.push({id,onBack});}catch{}}
function navPop(id){try{QW?.nav.pop(id);}catch{}}
// Back stack (UI_RULES NAV-6): village / neighbor's farm below the open panel, a modal <dialog> above everything.
// The mini-games push their own 'minigame' entry (see launchField/launchTripGame) and veto Back until the player confirms.
// history.go(-n) from QW.nav.pop is asynchronous: a pushState issued in the same tick lands BEFORE the traversal and the
// stack drifts one entry (the next Back then leaves the farm for /app). So after a pop that removed history entries, wait
// for the (shell-suppressed) popstate before pushing the replacement entry.
let navSettling=false;
function navSettle(){navSettling=true;let tm=0;const fin=()=>{removeEventListener('popstate',fin);clearTimeout(tm);if(!navSettling)return;navSettling=false;syncNav();};addEventListener('popstate',fin);tm=setTimeout(fin,600);}
function syncNav(){
 if(!QW||navSettling)return;
 const village=!!S.me&&(villageVisible()||!own()),panel=!!S.me&&(document.body.classList.contains('panel-open')||document.body.classList.contains('farm-menu-open')),hist=!!(QW.config.history??QW.config.mode==='game');
 if(village&&!QW.nav.has('village')){const hadPanel=QW.nav.has('panel');navPop('panel');if(hadPanel&&hist){navSettle();return;}navPush('village',returnToFarm);}
 else if(!village&&QW.nav.has('village')){navPop('village');if(panel&&hist){navSettle();return;}}
 if(panel&&!QW.nav.has('panel'))navPush('panel',()=>{if(farmMenuOpen)closeFarmMenu();else return closePanel();});
 else if(!panel&&QW.nav.has('panel'))navPop('panel');
}
new MutationObserver(syncNav).observe(document.body,{attributes:true,attributeFilter:['class']});
new MutationObserver(()=>{if($('dialog').open)navPush('dialog',()=>{$('dialog').close();});else navPop('dialog');}).observe($('dialog'),{attributes:true,attributeFilter:['open']});
const LIGHT_LABELS={auto:'По времени',day:'День',night:'Ночь'};
QW?.boot({mode:'game',gameId:'farm',title:'Весёлый фермер',home:'/app',
 onResize:()=>{syncFullscreenState();scheduleSceneResize();},
 onResume:()=>{if(S.me)poll();},
 onFullscreenFailed:()=>toast('Telegram не поддерживает полный экран в этом клиенте.',true)});
QW?.header.mountGear($('header-actions'));
QW?.menu.register([
 {id:'farm-settings',icon:'sliders',label:'Настройки фермы',hint:'название и соседи',hidden:()=>!S.me,disabled:()=>!!S.fieldGame,onSelect:()=>{if(!own())backHome();selectTab('settings');}},
 {id:'farm-light',icon:'sun',label:'Свет на ферме',value:()=>LIGHT_LABELS[lightingMode],onSelect:()=>setLightingMode({auto:'day',day:'night',night:'auto'}[lightingMode])},
 {id:'farm-immersive',icon:'layers',label:'Только ферма и счётчики',hidden:()=>!S.me,disabled:()=>!!S.fieldGame,toggle:()=>document.body.classList.contains('immersive'),onSelect:toggleImmersive},
 {id:'farm-hints',icon:'<path d="M4 5h16v11H10l-6 4Z"/>',label:'Подсказки Филиныча',toggle:()=>owlHintsOn,onSelect:()=>setOwlHints(!owlHintsOn)},
 {id:'farm-help',icon:'help',label:'Управление',onSelect:showControlsHelp}
],'Весёлый фермер');
document.addEventListener('fullscreenchange',()=>{syncFullscreenState();scheduleSceneResize();});
let resizeTimer;window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{if(farmMenuOpen&&!phoneLayout())closeFarmMenu();if(S.me)renderRail();scene.resize();villageCullHeaderControls();landsCull();},100);});
const RENEW_AFTER=8*60*1000;let sessionRenewing=null;
async function renewPlatformSession(){
 if(!S.me||!['telegram','guest'].includes(mode))return true;
 if(sessionRenewing)return sessionRenewing;
 const identity=S.me.id;
 sessionRenewing=(async()=>{
  try{await requestRaw(mode==='telegram'?'/api/mini/session/renew':'/api/guest/resume',{method:'POST'});lastSessionRenewal=Date.now();return true;}
  catch(e){
   if(e.status===401){if(await recoverFarmSession(true))return true;if(S.me?.id===identity)showLogin(SESSION_ENDED);return false;}
   connection('Не удалось продлить сессию. Проверяем связь…',true);return false;
  }
 })();
 try{return await sessionRenewing;}finally{sessionRenewing=null;}
}
let polling=false;
async function poll(){if(document.hidden||!S.me||S.busy||polling)return;polling=true;try{const identity=S.me.id;if(Date.now()-lastSessionRenewal>=RENEW_AFTER)await renewPlatformSession();if(S.me?.id!==identity||!await refresh({render:false})||S.me?.id!==identity)return;if(S.tab==='neighbors'&&own())await updateNeighbors();else if(panelRenderSignature!==panelSnapshot()&&!['settings','neighbors','catalog'].includes(S.tab)&&!$('dialog').open&&!['INPUT','SELECT','TEXTAREA'].includes(document.activeElement?.tagName)&&!S.placing&&!S.fieldGame)renderPanel();}catch(e){if(e.sessionEnded)return;connection(e.rateBucket?'Можно повторить обновление':'Нет связи с сервером',true);if(e.rateBucket)scheduleRateRecovery();}finally{polling=false;}}
let readyTimer=null,pollTimer=null;
// Performance debugger (docs/FARM_PERF_DEBUG.md): only with ?debug=perf or localStorage qw-farm-perf=1. Otherwise nothing is
// downloaded or wrapped. It must wrap the timers before syncUITimers() hands them to setInterval
// (and stays outside the slices of app.js that farm_sharing/farm_lighting_ui tests evaluate).
if(/[?&]debug=[^&]*perf/.test(location.search)||(()=>{try{return localStorage.getItem('qw-farm-perf')==='1';}catch{return false;}})()){
 try{const PERF=await import('./perf_debug.js');updateReady=PERF.timed('updateReady',updateReady);poll=PERF.timed('poll',poll);refresh=PERF.timed('refresh',refresh);PERF.mountPerfDebug(scene);}
 catch(e){console.warn('perf debug',e);}
}
function syncUITimers(){
 clearInterval(readyTimer);clearInterval(pollTimer);clearInterval(lightingTimer);readyTimer=pollTimer=lightingTimer=null;
 updateFarmLighting();
 if(document.hidden)return;
 lightingTimer=setInterval(updateFarmLighting,60000);
 updateReady();poll();readyTimer=setInterval(updateReady,1000);pollTimer=setInterval(poll,15000);
}
syncUITimers();document.addEventListener('visibilitychange',syncUITimers);window.addEventListener('focus',()=>{if(!document.hidden){updateReady();poll();}});
// A new build after a deploy (owner 2026-12-13): an open Telegram mini app keeps the code it loaded until it is closed. On every
// return to the app and every 10 minutes the page asks which app.js the farm page names now (index.html is no-store); another
// version reloads the page once nothing is in flight — no command waiting for the server (an unconfirmed one is kept in
// sessionStorage and resent after the reload anyway), no mini-game or trip game open, no text being typed, no object being
// placed and no dialog open. Found on the timer while
// the player plays, it also waits for a minute without a touch; found on a return to the app, it reloads at once.
const APP_BUILD=(()=>{try{return new URL(import.meta.url).searchParams.get('v')||'';}catch{return '';}})();
let buildCheckAt=0,buildReloading=false,lastTouchAt=Date.now();
document.addEventListener('pointerdown',()=>{lastTouchAt=Date.now();},{capture:true,passive:true});document.addEventListener('keydown',()=>{lastTouchAt=Date.now();},{capture:true,passive:true});
function buildBusy(){return !!(S.busy||S.pending||S.fieldGame||S.placing||document.querySelector('dialog[open]')||dashaGameOpen||olegGameOpen||ballistaGameOpen||pieGameOpen||santaGameOpen||document.activeElement?.matches?.('input,textarea,select,[contenteditable]'));}
function reloadWhenIdle(quiet=0){if(document.hidden)return;if(buildBusy()||Date.now()-lastTouchAt<quiet){setTimeout(()=>reloadWhenIdle(quiet),5000);return;}location.reload();}
async function checkBuild(returned=false){
 if(!APP_BUILD||buildReloading||document.hidden||Date.now()-buildCheckAt<30000)return;buildCheckAt=Date.now();
 try{const r=await fetch(location.pathname,{cache:'no-store',credentials:'same-origin'});if(!r.ok)return;
  const v=(await r.text()).match(/assets\/app\.js\?v=([^"'&<>\s]+)/)?.[1];if(v&&v!==APP_BUILD){buildReloading=true;reloadWhenIdle(returned?0:60000);}}catch{}
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(buildReloading)reloadWhenIdle();else checkBuild(true);}});setInterval(()=>checkBuild(),600000);
// A valid cookie opens Farm independently of the optional external Telegram SDK.
try{S.config=await request(API+'/config');await enter();}catch(e){S.config={};if(e.status===401||e.status===403)showLogin(e.message);else showLogin(e.message,e);}

// --- r8: residents' reputation, the caravan and daily contracts (all state is server-authoritative) ---
function repInfo(npc){const m=S.catalog.market,pts=S.me.market?.rep?.[npc]||0;let lv=0;m.rep_points.forEach((n,i)=>{if(pts>=n)lv=i;});return {pts,lv,name:m.rep_names[lv],bonus:lv*m.rep_bonus,from:m.rep_points[lv],next:m.rep_points[lv+1]??null};}
function repBar(npc){const r=repInfo(npc),w=el('div',null,'rep-bar'),top=el('div',null,'rep-line');top.append(el('span',r.name,'rep-name'),el('small',r.next===null?`максимум · +${r.bonus}% к наградам`:`${r.pts - r.from} / ${r.next - r.from}${r.bonus?` · +${r.bonus}% к наградам`:''}`));w.append(top,meter(r.next===null?1:r.pts-r.from,r.next===null?1:r.next-r.from));w.title=`${npc}: ${r.name}`;return w;}
function mskMidnight(t){return (Math.floor((t+10800)/86400)+1)*86400-10800;}
function marketCards(p){
 const m=S.me.market;if(!m||!own())return;
 p.append(caravanCard(m),contractsCard(m));
}
// The last caravan's outcome, kept until the next one: a small success strip (coins and XP with the same icons as the card footer)
// or a muted refund strip. Icons are decorative; the words carry the meaning for screen readers.
function caravanResult(lc){
 const box=el('div',null,`caravan-result ${lc.ok?'is-ok':'is-refund'}`),head=el('div',null,'cr-head'),row=el('div',null,'cr-gains');
 head.append(el('strong',lc.ok?'Обоз собран':'Обоз уехал'),el('small',lc.ok?(lc.npc?`${lc.npc} благодарит`:'Спасибо за товар'):(lc.refund>0?'Возврат по цене лавки':'Ничего не погружено, ничего не потеряно')));
 const gain=(id,text,label,cls)=>{const g=el('span',null,`cr-gain ${cls}`);g.append(icon(id),el('b',text),el('span',label,'sr-only'));return g;};
 if(lc.ok)row.append(gain('coin',`+${fmt(lc.coins)}`,' монет','cr-coins'),gain('star',`+${fmt(lc.xp)} XP`,'','cr-xp'));
 else if(lc.refund>0)row.append(gain('coin',`+${fmt(lc.refund)}`,' монет возврата','cr-coins'));
 box.append(head);if(row.childElementCount)box.append(row);return box;
}
function caravanCard(m){
 const cfg=S.catalog.market.caravan,car=m.caravan,c=card('Обоз','Большой заказ · ящик за ящиком','shop');c.classList.add('caravan');
 if(!car){
  if(S.me.level<cfg.level)note(`Обоз заедет на ферму с ${cfg.level} уровня: он просит 3–6 ящиков хороших товаров и щедро платит.`,c);
  else{const lc=m.last_caravan;if(lc)c.append(caravanResult(lc));const row=el('p',null,'note');row.append('Следующий обоз приедет через ',timer(Math.max(m.caravan_next_at,now())),'.');c.append(row);}
  return c;
 }
 const r=repInfo(car.npc),coins=Math.floor(car.coins*(100+r.bonus)/100),xp=Math.floor(car.xp*(100+r.bonus)/100),done=car.crates.filter(x=>x.done).length;
 const head=el('div',null,'caravan-head');head.append(npcIcon(car.npc,'shop'),el('span',`${car.npc} ждёт ${car.crates.length} ящиков`));const left=el('small');left.append('Осталось: ',timer(car.deadline));head.append(left);c.append(head,meter(done,car.crates.length));
 car.crates.forEach((x,i)=>{const row=el('div',null,`crate${x.done?' done':''}`);row.append(icon(x.item),el('span',`${itemName(x.item)} ×${x.qty}${x.color?' · цветной ящик, +50%':''}`),el('small',x.done?'погружен':`на складе ${stock(x.item)}`));row.append(x.done?el('span','✓','crate-mark'):button('Погрузить',()=>command('caravan_fill',{crate:i}),'primary small',stock(x.item)<x.qty));c.append(row);});
 const f=el('div',null,'card-footer'),rw=el('span',`+${coins} `,'reward');rw.append(el('small',`+${xp} XP${car.decor?' · подарок: декор':''}`));f.append(rw,el('small',`${done} / ${car.crates.length}`));c.append(f);
 note('Ящики можно возить по одному. Не успеешь — привезённое вернётся деньгами по цене лавки.',c);return c;
}
function contractText(k){const n=k.item?itemName(k.item):'';return k.kind==='harvest'?`Собрать: ${n} ×${k.goal}`:k.kind==='craft'?`Приготовить: ${n} ×${k.goal}`:`Доставить заказов: ${k.goal}`;}
function contractProgress(k){const key=k.kind==='orders'?'orders':(k.kind==='harvest'?'h:':'p:')+k.item;return Math.max(0,(S.me.market.counts[key]||0)-k.base);}
function contractsCard(m){
 const c=card('Ежедневные контракты',null,'orders');c.classList.add('contracts');
 const items=m.contracts.items,cfg=S.catalog.market.contracts;
 if(S.me.level<cfg.level){note(`Контракты появятся со ${cfg.level} уровня.`,c);return c;}
 const sub=el('p',null,'note');sub.append('Обновятся через ',timer(mskMidnight(now())),' (по Москве).');c.append(sub);
 const day=m.contracts.day,s=m.streak,days=(s.last_day===day||s.last_day===day-1)?s.count:0,streak=Math.min(cfg.streak_max,days)*cfg.streak_step;
 // A claimed contract leaves the list: a finished task that stays on screen as «Готово» confused players (2026-12-11).
 const open=items.filter(k=>!k.claimed),claimed=items.length-open.length;
 for(const k of open){const got=Math.min(contractProgress(k),k.goal),row=el('div',null,'contract'),txt=el('div',null,'contract-copy');txt.append(el('strong',contractText(k)),el('small',`${fmt(got)} / ${fmt(k.goal)} · +${Math.floor(k.coins*(100+streak)/100)} монет, +${Math.floor(k.xp*(100+streak)/100)} XP`));txt.append(meter(got,k.goal));row.append(txt,button('Забрать',()=>command('contract_claim',{contract:k.id}),got<k.goal?'secondary small':'primary small',got<k.goal));c.append(row);}
 if(claimed)note(open.length?`Выполнено сегодня: ${claimed} из ${items.length}.`:'Все контракты на сегодня выполнены.',c);
 c.append(el('small',days?`Серия: ${days} дн. подряд${streak?` · +${streak}% к наградам`:''}`:'Выполни все три контракта — начнётся серия с небольшим бонусом.','streak'));
 return c;
}
function residentsCard(p){
 p.append(el('h3','Жители','subheading'));
 const box=el('section',null,'card residents');
 for(const [npc] of Object.entries(S.catalog.market.tastes)){const r=repInfo(npc),row=el('div',null,'resident');row.append(npcIcon(npc,'owl'));const t=el('div');t.append(el('strong',npc),repBar(npc));if(r.lv>=S.catalog.market.special_level)t.append(el('small','Может попросить любимое лакомство','resident-note'));row.append(t);box.append(row);}
 p.append(box);note(`Каждый доставленный заказ повышает доверие жителя: +${S.catalog.market.rep_bonus}% к наградам за уровень. С уровня «${S.catalog.market.rep_names[S.catalog.market.special_level]}» жители присылают особые просьбы.`,p);
}

/* ---- r9 stage 14: upkeep, village fund and decor shop. Numbers come from S.catalog.economy and S.me.economy_status. ---- */
function ECON(){return S.catalog.economy;}
function eco(){return S.me?.economy_status;}
function earned(){return Math.max(0,S.me.coins-S.me.starter_credit);}
function dayWord(n){const m=n%10,h=n%100;return h>=11&&h<=14?'дней':m===1?'день':m>=2&&m<=4?'дня':'дней';}
function hudDebt(){const d=el('div',null,'hud-token hud-debt');d.append(icon('coin'),el('span',`Долг ${fmt(eco().debt)}`));d.title='Долг по содержанию: пока он не погашен, новые таймеры идут на 20% дольше. Нажми, чтобы оплатить.';d.setAttribute('role','button');d.tabIndex=0;d.onclick=()=>openVillageTownHall('Содержание фермы');d.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openVillageTownHall('Содержание фермы');}};return d;}
function upkeepCard(p,e){
 const c=card('Содержание фермы','СЧЁТ РАЗ В АКТИВНЫЕ МОСКОВСКИЕ СУТКИ','coin');
 if(!e.active){note(`Содержание начнётся с ${ECON().upkeep_level} уровня. До этого ферма живёт без счетов.`,c);p.append(c);return;}
 const beds=S.me.objects.filter(o=>o.type==='plot').length,rate=ECON().plot_upkeep[S.me.size]||0,buildingRate=Number.isFinite(ECON().building_rate_pct)?ECON().building_rate_pct:1;
 c.append(el('p',`Счёт за сутки: ${fmt(e.upkeep)} мон.${e.discount?' (скидка фонда −25% уже учтена)':''}`,'upkeep-total'));
 note(`Грядки: ${beds} × ${rate} мон. и ${buildingRate}% базовой цены каждой постройки; уровень не добавляет. Декор ничего не стоит.`,c);
 note(e.billed_today?'Сегодняшний счёт уже учтён.':'Счёт спишется после первого действия в новые сутки по Москве. Если игры не было, суммы не копятся.',c);
 if(e.debt>0){
  const w=el('div',null,'callout debt-note');w.append(el('strong',`Долг: ${fmt(e.debt)} мон.`),el('span','Не хватило заработанных монет. Пока долг не погашен, новые таймеры идут на 20% дольше. Запасы и постройки никуда не деваются.'));c.append(w);
  c.append(button(`Оплатить ${fmt(Math.min(e.debt,earned()))} мон.`,()=>command('pay_upkeep'),'primary wide',earned()<=0));
 }else note('Долгов нет.',c);
 p.append(c);
}
function fundGoodsDialog(){
 const e=ECON(),w=el('div',null,'fund-goods'),rows=[];
 const ids=Object.keys(S.me.inventory).filter(k=>S.me.inventory[k]>0&&S.catalog.items[k]&&!MERCH.isBound(S.catalog,k)).sort((a,b)=>itemName(a).localeCompare(itemName(b),'ru'));
 const searchWrap=el('label',null,'fund-goods-search');
 const search=el('input');search.type='search';search.placeholder='Найти товар';search.setAttribute('aria-label','Найти товар на складе');searchWrap.append(search);w.append(searchWrap);
 const list=el('div',null,'fund-goods-list');
 if(!ids.length)list.append(el('p','На складе нет товаров, доступных для вклада.','fund-goods-empty'));
 for(const id of ids){
  const item=S.catalog.items[id],quantity=stock(id),unitValue=Math.floor((item.fund_price??item.price)*e.markup/100);
  const row=el('article',null,'fund-goods-item'),copy=el('div',null,'fund-goods-copy');
  copy.append(el('strong',itemName(id)),el('small',`Есть ${fmt(quantity)} · ≈${fmt(unitValue)} мон./шт.`));
  const input=el('input');input.type='number';input.inputMode='numeric';input.min='0';input.max=String(quantity);input.step='1';input.value='0';input.setAttribute('aria-label',`Количество товара «${itemName(id)}» (на складе ${fmt(quantity)})`);
  const entry={id,input,row,name:itemName(id)};rows.push(entry);row.append(copy,input);list.append(row);
 }
 w.append(list);
 const emptySearch=el('p','Ничего не найдено.','fund-goods-empty');emptySearch.hidden=true;list.append(emptySearch);
 search.addEventListener('input',()=>{const query=search.value.trim().toLocaleLowerCase('ru');let shown=0;for(const entry of rows){const visible=entry.name.toLocaleLowerCase('ru').includes(query);entry.row.hidden=!visible;if(visible)shown++;}emptySearch.hidden=shown>0||!query;});
 const summary=el('div','Выбрано 0 · 0 мон.','fund-goods-total');summary.setAttribute('aria-live','polite');summary.setAttribute('aria-atomic','true');
 const contribute=button('Внести',()=>{},'primary',true);let saving=false;
 const chosenItems=()=>{const items={};for(const {id,input} of rows){const q=Math.floor(Number(input.value));if(q>0)items[id]=Math.min(q,stock(id));}return items;};
 const update=()=>{const items=chosenItems();let quantity=0,total=0;for(const [id,q] of Object.entries(items)){quantity+=q;const item=S.catalog.items[id];total+=Math.floor((item.fund_price??item.price)*q*e.markup/100);}summary.textContent=`Выбрано ${fmt(quantity)} · ${fmt(total)}\u00a0мон.`;contribute.disabled=saving||quantity===0;};
 for(const {input,id} of rows){input.addEventListener('input',update);input.addEventListener('change',()=>{input.value=String(Math.max(0,Math.min(stock(id),Math.floor(Number(input.value)||0))));update();});}
 contribute.onclick=safe(async()=>{if(saving)return;const items=chosenItems();if(!Object.keys(items).length)return;saving=true;update();try{if(await command('fund_contribute',{coins:0,items})&&w.isConnected&&$('dialog').open)$('dialog').close();}finally{saving=false;if(w.isConnected&&$('dialog').open)update();}});
 modal('Товары в фонд деревни',w,[contribute]);
 const modalFooter=$('dialog-body').querySelector('.card-footer');modalFooter.classList.add('fund-goods-footer');modalFooter.prepend(summary);
}
// «Рывок деревни» (qw_farm/economy.py rush_pct): the last days of a lagging season count contributions more for the common goal only.
function rushNote(){const r=S.village?.rush_pct;return r>100?`Рывок деревни: цель сезона ещё не набрана, поэтому до конца сезона каждый вклад идёт в общую цель ×${String(r/100).replace('.',',')}. Личная шкала и награды считают вклад как есть.`:'';}
function fundCard(p,e){
 const eC=ECON(),left=Math.max(0,Math.ceil((e.season_ends_at-now())/86400));
 const c=card('Фонд деревни',`СЕЗОН: ЕЩЁ ${left} ${dayWord(left)}`,'friends');
 if(!e.fund_open){note(`Фонд откроется с ${eC.fund_level} уровня: вклады копят личные награды и помогают всей деревне.`,c);p.append(c);return;}
 if(rushNote())note(rushNote(),c);
 if(e.feast_until>now()){const f=el('div',null,'callout feast-note'),left=timer(e.feast_until);left.dataset.untilPrefix=`+${eC.feast[1]}% опыта ещё `;updateTime(left);f.append(el('strong','«Праздник»'),left);c.append(f);}
 c.append(el('h3','Твоя шкала','subheading'),meter(e.personal,e.thresholds[e.thresholds.length-1]));
 c.append(el('p',`Внесено за сезон: ${fmt(e.personal)} из ${fmt(e.thresholds[e.thresholds.length-1])} мон.`,'note'));
 e.thresholds.forEach((th,i)=>{const done=e.tiers>i,row=el('div',null,`fund-tier${done?' done':''}`);row.append(el('span',done?'✓':String(i+1),'fund-mark'),el('span',eC.tier_text[i+1]),el('small',`${fmt(th)} мон.`));c.append(row);});
 if(e.titles.length)note(`Титул: ${e.titles.join(', ')}`,c);
 const v=S.village;
 c.append(el('h3','Вся деревня','subheading'));
 if(v){c.append(meter(v.total,v.goal),el('p',`Деревня собрала ${fmt(v.total)} из ${fmt(v.goal)} мон.`,'note'));}
 note(`Когда цель достигнута, все, кто внёс хотя бы ${fmt(e.min_share)} мон., получают знамя деревни и общий «Праздник». Награда приходит при следующем заходе.`,c);
 if(e.common)note('Общая награда этого сезона уже у тебя.',c);
 else if(e.personal<e.min_share)note(`Внеси ещё ${fmt(e.min_share-e.personal)} мон., чтобы попасть в число награждённых.`,c);
 else if(v&&v.total>=v.goal)note('Цель достигнута: награда придёт при следующем обновлении фермы.',c);
 const [cw,ci]=field('Монеты в фонд','number',Math.max(1,Math.min(earned(),Math.floor(e.ref/10))));ci.min=1;ci.max=Math.max(1,earned());
 c.append(cw,button('Внести монеты',safe(async()=>{const n=Math.floor(Number(ci.value));if(!Number.isInteger(n)||n<1){toast('Укажи, сколько монет внести.',true);return;}await command('fund_contribute',{coins:n,items:{}});}),'primary wide',earned()<1),
  button('Внести товары…',fundGoodsDialog,'secondary wide',!Object.values(S.me.inventory).some(q=>q>0)));
 note(`Монеты идут 1:1, товары по цене ×${(eC.markup/100).toFixed(2).replace('.',',')}. Стартовый подарок в фонд не уходит.`,c);
 p.append(c);
}
// The season that has just ended: the village result, the player's part and the farm that gave the most.
// A new season resets the scale; this keeps the last contribution visible instead of letting it vanish.
function previousSeason(s,c){
 if(!s)return;
 const box=el('section',null,'card village-season');box.append(el('strong','Прошлый сезон'));c.append(box);c=box;
 note(`Деревня собрала ${fmt(s.total)} из ${fmt(s.goal)} мон. — ${s.reached?'цель достигнута':'до цели не дотянули'}.`,c);
 if(s.personal>0)note(`Твой вклад: ${fmt(s.personal)} мон. — ${s.share_pct}% всего, что собрала деревня.`,c);
 if(s.top)note(s.top.own?`Опора деревни — твоя ферма: больше всех, ${fmt(s.top.personal)} мон.`:`Опора деревни — «${s.top.name}»: больше всех, ${fmt(s.top.personal)} мон.`,c);
}
function decorShop(p,e){
 const eC=ECON();
 p.append(el('h3','Украшения','subheading'));
 note('Только красота: у декора нет содержания. Новые ступени открываются с ростом уровня.',p);
 for(let t=1;t<=5;t++){
  const lv=eC.decor_tiers[t][0],items=eC.decor_shop.filter(d=>d.tier===t);
  p.append(el('h4',`Ступень ${t} · с ${lv} уровня${t===5?' · трофеи':''}`,'tier-title'));
  for(const d of items){const b=S.catalog.buildings[d.id],c=card(b.name,`${b.w} × ${b.h} клеток · ${fmt(b.cost)} монет`,'home');if(lv>S.me.level)note(`Откроется на уровне ${lv}`,c);c.append(button('Разместить',()=>beginPlacement(b),'secondary wide',lv>S.me.level||b.cost>S.me.coins));p.append(c);}
 }
 p.append(el('h3','Награды фонда','subheading'));
 for(const r of eC.reward_decor){const b=S.catalog.buildings[r.id],has=e.unlocked.includes(r.id),c=card(b.name,has?'Открыто: размещается бесплатно':'Ещё не получено','discovery');note(r.source,c);if(has)c.append(button('Разместить',()=>beginPlacement(b),'secondary wide'));p.append(c);}
}
// Living village uses existing personal orders and the shared seasonal fund only.
// The two new errands are separate from the three legacy order slots.
function villagePresenceStop(){
 const session=villageSession;villageSession=null;villageEnterPending=null;villageTalkPending=false;if(villagePulseTimer)clearInterval(villagePulseTimer);villagePulseTimer=null;
 if(session)request(API+'/village/presence',{method:'POST',data:{action:'leave',session}}).catch(()=>{});
}
async function villagePresencePulse(action='pulse'){
 const session=villageSession;if(!session||S.tab!=='village'||document.hidden||action==='pulse'&&villageTalkPending)return;
 try{const r=await request(API+'/village/presence',{method:'POST',data:{action,session}});if(session!==villageSession)return;
  if(r.stolen){const fox=$('village-scene')?.querySelector('[data-village-npc="Лиса Даша"]');if(fox){const world=fox.closest('.village-world');fox.style.setProperty('--steal-x',`${(villagePos[0]-parseFloat(fox.style.left))*(world?.offsetWidth||1600)/100}px`);fox.style.setProperty('--steal-y',`${(villagePos[1]-parseFloat(fox.style.top))*(world?.offsetHeight||1200)/100}px`);fox.classList.add('is-stealing');setTimeout(()=>fox.classList.remove('is-stealing'),1800);}toast(r.notice);await refresh({render:false});}
  return true;
 }catch(e){if(e.sessionEnded)return;return false;}
}
// Dasha's theft is possible only for the owner, with coins in the pocket and no cooldown; talking to her cancels it, so the warning belongs to village entry.
function villageTheftPossible(){const e=S.me?.village_errands;return !!(own()&&e&&(Number(S.me.coins)||0)>0&&now()>=(Number(e.theft_next_at)||0));}
function villagePresenceStart(){
 if(!S.me||document.hidden||villageSession||typeof crypto==='undefined')return;
 villageSession=crypto.randomUUID();villageEnterPending=villagePresencePulse('enter');
 if(villageTheftPossible())owlHint('Лиса Даша может стащить пару монет. Подойди к ней и поздоровайся — тогда не тронет.');
 villagePulseTimer=setInterval(()=>villagePresencePulse(),10000);
 if(!villagePresenceBound){villagePresenceBound=true;document.addEventListener('visibilitychange',()=>{if(document.hidden)villagePresenceStop();else if(S.tab==='village')villagePresenceStart();});}
}
function villagePresenceTalk(){if(!villageSession||villageTalkPending)return;const session=villageSession;villageTalkPending=true;Promise.resolve(villageEnterPending).then(()=>villagePresencePulse('talk')).then(ok=>{if(ok===false&&session===villageSession)villageTalkPending=false;},()=>{if(session===villageSession)villageTalkPending=false;});}
function villageQuest(npc){return S.catalog?.market?.village_quests?.[npc]||null;}
function villageQuestPhase(npc){return S.me?.village_errands?.quests?.[npc]||'available';}
function villageNames(){return [...Object.keys(S.catalog.market.tastes),...Object.keys(S.catalog.market.village_quests||{})];}
async function villageQuestAction(npc,action){return command('village_quest',{npc,action});}
function villageStage(){const v=S.village;if(!eco()?.fund_open||!v)return null;const ratio=Math.max(0,v.total/Math.max(1,v.goal));return ratio>=1?3:ratio>=.6?2:ratio>=.25?1:0;}
function villageReady(o){return !!o.needs&&!!enough(o.needs);}
function villageOrders(npc){return (S.me?.orders||[]).filter(o=>o.npc===npc);}
async function deliverVillageOrder(id){const o=villageOrders(villageResident).find(o=>o.id===id);if(!o||!enough(o.needs)||S.busy)return false;return command('order',{order:o.id});}
function chooseVillageResident(npc){if(!villageNames().includes(npc))return;if(npc==='Лиса Даша')villagePresenceTalk();villageResident=npc;villageSheet='resident';syncVillageScene();showPanel();renderPanel();$('panel-content').querySelector('[data-village-focus=resident]')?.focus({preventScroll:true});}
// Camera: native scrolling of the scene container, smooth only on request and never under reduced motion.
// The map's scroll size, measured once per size (the ResizeObserver of villageBindWorld and a rebuilt world drop it): reading
// scrollWidth after a style write lays the whole map out again, and every walking frame and scroll event used to do that.
function villageDims(r){let d=r._vd;if(!d){d={w:r.scrollWidth,h:r.scrollHeight,cw:r.clientWidth,ch:r.clientHeight};if(d.w)r._vd=d;}return d;}
function villageCenter(pct,smooth){const r=$('village-scene');if(!r)return;const d=villageDims(r);if(!d.w)return;const o={left:Math.max(0,pct[0]/100*d.w-d.cw/2),top:Math.max(0,pct[1]/100*d.h-d.ch/2),behavior:smooth&&!villageReduced()?'smooth':'auto'};if(r.scrollTo)r.scrollTo(o);else{r.scrollLeft=o.left;r.scrollTop=o.top;}}
// The compass frame and the header check, once per frame (scroll events come several times a frame while the map pans), all
// reads before the writes: a read after a write lays the page out again, and the walk scrolls the map every frame.
function villageFrame(){
 const r=$('village-scene');if(!villageMini?.frame||!r)return;const d=villageDims(r);if(!d.w)return;
 const f=villageMini.frame,left=r.scrollLeft,top=r.scrollTop,cull=villageCullMeasure();
 f.style.width=`${Math.min(100,d.cw/d.w*100).toFixed(2)}%`;f.style.height=`${Math.min(100,d.ch/d.h*100).toFixed(2)}%`;f.style.translate=`${(left/d.cw*100).toFixed(2)}% ${(top/d.ch*100).toFixed(2)}%`;
 villageCullApply(cull);
}
function villageFrameSoon(){if(villageCullRaf||villageWalkRaf)return;if(typeof requestAnimationFrame!=='function'){villageFrame();return;}villageCullRaf=requestAnimationFrame(()=>{villageCullRaf=0;villageFrame();});}
// A partially clipped map target must not touch the fixed header's controls.
// It becomes available again as soon as the player pans it into the map.
function villageCullMeasure(){
 const root=$('village-scene'),header=document.querySelector('.topbar');
 if(!root||root.hidden||!header)return [];
 const boundary=header.getBoundingClientRect();
 return [...root.querySelectorAll('.village-world button')].map(control=>[control,!clearOfHeader(control.getBoundingClientRect(),boundary)]);
}
function villageCullApply(states){
 for(const [control,clipped] of states){
  const v=clipped?'hidden':'';if(control.style.visibility!==v)control.style.visibility=v;
  if(control.dataset.headerClipped!==String(clipped))control.dataset.headerClipped=String(clipped);
 }
}
function villageCullHeaderControls(){villageCullApply(villageCullMeasure());}
// Walk graph helpers (world units 2400x1800).
// The walk graph as the village stands now (generator: walk.js mergeWalk). An edge with conditions (VILLAGE_WALK.c, bits of the
// keys .k) is left out while one of them holds: site:<id> — that site's works stand there (from the pit on; the rows' stalls
// while the rows are open), fest:<id> — that festival's decorations are out (fest:stages — the village fund's plaza decor).
// Elsewhere the paths cross the empty plot and the meadow straight (owner 2026-12-19: «дорожки не для обходов»).
function villageWalkHolds(key){
 const [kind,id]=key.split(':'),d=globalThis.document?.documentElement?.dataset;
 if(kind==='site'){if(typeof CONSTR==='undefined')return true;if(id==='stalls'&&CONSTR.rowsOpen())return true;return CONSTR.art(id).stage!=='soon';}
 if(kind==='fest'&&id==='stages'){const st=typeof villageWorldEl!=='undefined'?villageWorldEl?.dataset?.stage:'';return !!st&&st!=='0';}
 if(kind==='fest')return d?.festivalDecor==='on'&&d?.festival===id;
 return true;
}
function villageWalkNow(W=VILLAGE_WALK){
 if(!W.c)return W;
 let mask=0;W.k.forEach((key,i)=>{if(villageWalkHolds(key))mask|=1<<i;});
 const memo=villageWalkNow.memo;if(memo?.W===W&&memo.mask===mask)return memo.g;
 const N=W.n.length/2,adj=Array.from({length:N},()=>[]),open=[];
 for(let i=0;i<W.c.length;i++)if(!(W.c[i]&mask)){const a=W.e[2*i],b=W.e[2*i+1];adj[a].push(b);adj[b].push(a);open.push(a,b);}
 // what an open edge alone joined to the closed ones is left out too: a tap must not snap onto an island
 const start=W.a.start??open[0],seen=new Set([start]),todo=[start];
 while(todo.length)for(const v of adj[todo.pop()])if(!seen.has(v)){seen.add(v);todo.push(v);}
 const e=[];for(let k=0;k<open.length;k+=2)if(seen.has(open[k]))e.push(open[k],open[k+1]);
 const g={n:W.n,e,a:W.a,z:W.z};villageWalkNow.memo={W,mask,g};return g;
}
// Snap a point to the nearest point of any edge (README algorithm, pure).
function villageSnap(W,x,y){let best=null;const n=W.n,e=W.e;for(let k=0;k<e.length;k+=2){const ax=n[2*e[k]],ay=n[2*e[k]+1],bx=n[2*e[k+1]],by=n[2*e[k+1]+1],dx=bx-ax,dy=by-ay,t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy||1))),qx=ax+t*dx,qy=ay+t*dy,d=Math.hypot(x-qx,y-qy);if(!best||d<best.d)best={k:k/2,a:e[k],b:e[k+1],t,x:qx,y:qy,d};}return best;}
// Each home sits on a short walk-graph spur. Wander along that spur, extending
// past the doorstep if its first segment is too short to show a step.
function villageResidentDrift(npc,foot){
 const W=villageWalkNow(),start=W.a[npc];
 const neighbors=(node,except)=>W.e.filter((v,i)=>v!==except&&W.e[i^1]===node);
 const delta=node=>[W.n[2*node]-foot[0],W.n[2*node+1]-foot[1]];
 const distance=node=>Math.hypot(...delta(node));
 let end=npc===VILLAGE_POOH?villageSnap(W,...foot).a:neighbors(start)[0];
 if(distance(end)<10)end=neighbors(end,start).find(node=>distance(node)>=10)??end;
 const length=distance(end),scale=Math.min(1,(npc===VILLAGE_POOH?64:36)/length);
 return delta(end).map(v=>v*scale);
}
// A* over graph nodes plus temporary start/end nodes on their edges; returns the polyline [[x,y],...] (first = snapped start, last = snapped goal). `to` may be {node:i} for an approach node.
// `vary` (0..): each edge of this one walk counts up to that share longer, at random — of the near-equal ways over the meadow
// paths a walk takes one or another, never a long way round (owner 2026-12-19: «чтобы у игрока было разнообразие в ходьбе»;
// the player's walks take .25).
function villagePlan(W,from,to,vary=0){
 const N=W.n.length/2,P=i=>i===N?[S.x,S.y]:i===N+1?[T.x,T.y]:[W.n[2*i],W.n[2*i+1]],at=(p,k)=>p.node!==undefined?{x:W.n[2*p.node],y:W.n[2*p.node+1],a:p.node,b:p.node,k}:villageSnap(W,p[0],p[1]);
 if(!W._adj){W._adj=Array.from({length:N},()=>[]);for(let k=0;k<W.e.length;k+=2){const a=W.e[k],b=W.e[k+1],l=Math.hypot(W.n[2*a]-W.n[2*b],W.n[2*a+1]-W.n[2*b+1]);W._adj[a].push([b,l]);W._adj[b].push([a,l]);}}
 const S=at(from,-1),T=at(to,-2),extra=new Map(),link=(i,j)=>{const p=P(i),q=P(j),l=Math.hypot(p[0]-q[0],p[1]-q[1]);for(const [u,v] of [[i,j],[j,i]]){if(!extra.has(u))extra.set(u,[]);extra.get(u).push([v,l]);}};
 for(const a of new Set([S.a,S.b]))link(N,a);for(const a of new Set([T.a,T.b]))link(N+1,a);
 if(S.k===T.k)link(N,N+1);
 const seed=Math.random()*1e4,cost=(u,v,l)=>vary&&u<N&&v<N?l*(1+vary*((Math.sin((Math.min(u,v)*7.31+Math.max(u,v)*3.17+seed)*12.9898)*43758.5453%1+1)%1)):l;
 const nb=i=>i>=N?extra.get(i)||[]:W._adj[i].concat(extra.get(i)||[]),g=new Map([[N,0]]),prev=new Map(),open=[N],done=new Set(),h=i=>{const p=P(i);return Math.hypot(p[0]-T.x,p[1]-T.y);},f=new Map([[N,h(N)]]);
 while(open.length){let bi=0;for(let i=1;i<open.length;i++)if(f.get(open[i])<f.get(open[bi]))bi=i;const u=open.splice(bi,1)[0];if(u===N+1)break;if(done.has(u))continue;done.add(u);for(const [v,l] of nb(u)){if(done.has(v))continue;const c=g.get(u)+cost(u,v,l);if(!g.has(v)||c<g.get(v)){g.set(v,c);prev.set(v,u);f.set(v,c+h(v));if(!open.includes(v))open.push(v);}}}
 if(!prev.has(N+1))return [[S.x,S.y]];
 const pts=[];for(let i=N+1;i!==undefined;i=prev.get(i))pts.unshift(P(i));
 return pts.filter((p,i)=>!i||p[0]!==pts[i-1][0]||p[1]!==pts[i-1][1]);
}
// Walk: constant speed along the planned polyline, one requestAnimationFrame chain (cancelled on re-plan and on leaving the village).
function villageWalkStop(){villageWalkToken++;if(typeof villageRoamRelease==='function')villageRoamRelease();if(villageWalkRaf&&typeof cancelAnimationFrame==='function')cancelAnimationFrame(villageWalkRaf);villageWalkRaf=0;villageWalkSettle(villageWalkPlayer);villageWalkPlayer?.classList?.remove('is-walking');villageWalkPlayer=null;}
// a stopped walk leaves the figure where it is: left/top take the point, the walking offset goes
function villageWalkSettle(p){if(!p?.style?.translate)return;p.style.left=`${villagePos[0]}%`;p.style.top=`${villagePos[1]}%`;p.style.translate='';}
function villageWalk(target,done,instant=false,key){
 const world=$('village-scene')?.children?.[0],player=world?.querySelector?.('.village-player');
 villageWalkStop();
 if(!world||!player){villagePos=[...target];done?.();return;}
 const W=villageWalkNow(),token=villageWalkToken,node=W.a[key],pts=villagePlan(W,[villagePos[0]*24,villagePos[1]*18],node!==undefined?{node}:[target[0]*24,target[1]*18],.25);
 // while walking the figure moves by `translate` from where it set out (left/top would lay the whole map out again every
 // frame: testers' «лагает», 2026-12-19); the map's size comes from villageDims, and the walk's end settles left/top
 const scene=$('village-scene'),dims=scene&&typeof villageDims==='function'?villageDims(scene):null,base=[];
 const put=(x,y,moving)=>{villagePos=[x/24,y/18];player.style.zIndex=String(villageDepth(villagePos[1]));
  if(villageMini?.player)villageMini.player.style.translate=`${villagePos[0].toFixed(2)}% ${villagePos[1].toFixed(2)}%`;
  player.style.transitionDuration='0s';
  if(moving&&dims?.w&&base.length){player.style.translate=`${((villagePos[0]-base[0])/100*dims.w).toFixed(1)}px ${((villagePos[1]-base[1])/100*dims.h).toFixed(1)}px`;return;}
  player.style.left=`${villagePos[0]}%`;player.style.top=`${villagePos[1]}%`;if(player.style.translate)player.style.translate='';};
 const last=pts[pts.length-1],cum=[0];for(let i=1;i<pts.length;i++)cum.push(cum[i-1]+Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]));
 const len=cum[cum.length-1];
 if(instant||villageReduced()||len<1||typeof requestAnimationFrame!=='function'){put(last[0],last[1]);villageCenter(villagePos,false);done?.();return;}
 const speed=Math.max(VILLAGE_SPEED,len/VILLAGE_MAX_WALK);let seg=1,t0=null;
 villageWalkPlayer=player;player.classList.add('is-walking');put(pts[0][0],pts[0][1]);base.push(...villagePos);
 const face=i=>{const dx=pts[i][0]-pts[i-1][0];if(Math.abs(dx)>.5)player.dataset.face=dx<0?'left':'right';};face(1);
 const frame=ts=>{
  if(token!==villageWalkToken)return;villageWalkRaf=0;
  if(t0===null)t0=ts;const d=Math.min(len,(ts-t0)/1000*speed);
  while(seg<pts.length-1&&cum[seg]<d){seg++;face(seg);}
  const a=pts[seg-1],b=pts[seg],l=cum[seg]-cum[seg-1]||1,k=Math.min(1,Math.max(0,(d-cum[seg-1])/l)),x=a[0]+(b[0]-a[0])*k,y=a[1]+(b[1]-a[1])*k;
  // scroll and measure first, write last: one style pass a frame (villageFrameSoon leaves the compass to the walk)
  villagePos=[x/24,y/18];villageCenter(villagePos,false);if(typeof villageFrame==='function')villageFrame();put(x,y,d<len);
  if(d>=len){player.classList.remove('is-walking');villageWalkPlayer=null;done?.();return;}
  villageWalkRaf=requestAnimationFrame(frame);
 };
 villageWalkRaf=requestAnimationFrame(frame);
}
// Mouse click walks there first; keyboard / scripted click (detail 0) jumps and opens at once. The button's data attribute names its graph approach point.
function villageGo(target,open,e){const d=e?.currentTarget?.dataset||{},key=d.villageNpc||(d.villageMerchant?'merchant':d.villagePlace?'place:'+d.villagePlace:d.villageSite?'site:'+d.villageSite:d.villageGate?'gate':d.villageTownhall?'hall':undefined);if(!e||!e.detail){villageWalk(target,open,true,key);return;}villageWalk(target,open,false,key);}
function villageBindWorld(root){
 if(!root.addEventListener||root.dataset.villageBound)return;root.dataset.villageBound='1';let drag=null;
 root.addEventListener('pointerdown',e=>{villageDragged=false;if(e.pointerType!=='mouse'||e.button!==0)return;drag={x:e.clientX,y:e.clientY,l:root.scrollLeft,t:root.scrollTop};});
 root.addEventListener('pointermove',e=>{if(!drag)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(!villageDragged&&Math.hypot(dx,dy)<6)return;villageDragged=true;root.classList.add('is-dragging');root.scrollLeft=drag.l-dx;root.scrollTop=drag.t-dy;});
 const end=()=>{drag=null;root.classList.remove('is-dragging');};
 for(const t of ['pointerup','pointercancel','pointerleave'])root.addEventListener(t,end);
 root.addEventListener('click',e=>{if(villageDragged){e.stopPropagation();e.preventDefault();villageDragged=false;}},true);
 root.addEventListener('scroll',villageFrameSoon,{passive:true});
 if(typeof ResizeObserver==='function'){root._ro=new ResizeObserver(()=>{root._vd=null;});root._ro.observe(root);}
 const keys={ArrowUp:[0,-1],w:[0,-1],ц:[0,-1],ArrowDown:[0,1],s:[0,1],ы:[0,1],ArrowLeft:[-1,0],a:[-1,0],ф:[-1,0],ArrowRight:[1,0],d:[1,0],в:[1,0]};
 root.addEventListener('keydown',e=>{if(e.ctrlKey||e.metaKey||e.altKey||e.target?.closest?.('input,textarea,select'))return;const d=keys[e.key]||keys[String(e.key).toLowerCase()];if(!d)return;e.preventDefault();root.scrollBy({left:d[0]*260,top:d[1]*260,behavior:villageReduced()?'auto':'smooth'});});
}
// Residents stroll the paths round their homes (owner, 2026-11-26): each Moscow day a resident picks one spot within reach along
// the walk graph, walks there, stands a while and walks back home. The route keeps clear of the village's fixed buttons (gate
// board, place signs, hall, guests, site plaques) at phone scale where it stands, as the resting spots do; on the way it may pass
// a button (the signs lie above the residents): a route clear all the way wins, then one passing buttons for at most a third of
// it, and a resident boxed in by buttons (the postman by the market) takes the least crowded ones. One CSS animation per
// resident with generated keyframes at constant speed (villageRoamCss), so the observers still pause it off screen, and the
// layer may be rebuilt without a jump: the phase continues from villageRoamEpoch. A tapped resident stops and waits.
function villageRoamDay(now=Date.now()){return Math.floor((now+3*3600e3)/864e5);}
function villageRoamTargets(){
 const s=2/3,box=(x,y,hw,hh)=>({x:x*s,y:y*s,hw,hh}),[gx,gy,gw,gh]=VILLAGE_GATE_BOARD;
 return [box(gx*24,gy*18,Math.max(22,gw*16),Math.max(22,gh*12)),...VILLAGE_PLACES.map(p=>box(p[3]*24,p[4]*18,22,22)),box(VILLAGE_HALL[0]*24,VILLAGE_HALL[1]*18,31,22),
  ...VILLAGE_VISITOR_SPOTS.map(([x,y])=>box(x*24,y*18,24,24)),...VILLAGE_SITES.map(([,,x,y])=>({...box(x*24,y*18,70,29),y:y*18*s+7})),
  // where the builders stand while a site is worked (a figure's 48×60 box): a stroll never ends inside the crew
  ...Object.values(VILLAGE_BUILD.crew).flat().map(([x,y])=>box(x,y-38.34,24,30))];
}
// a resident's 48×60 button with its foot at x,y (world units) crowds a target at phone scale
function villageRoamCrowds(t,x,y){const s=2/3;return Math.abs(t.x-x*s)<24+t.hw+8&&Math.abs(t.y-(y*s-25.56))<30+t.hh+8;}
function villageResidentRoute(npc,foot,day=villageRoamDay()){
 const W=villageWalkNow(),start=W.a[npc],N=W.n.length/2,P=i=>[W.n[2*i],W.n[2*i+1]];
 const fallback=()=>{const d=villageResidentDrift(npc,foot);return [foot,[foot[0]+d[0],foot[1]+d[1]]];};
 if(start===undefined)return fallback();
 const adj=Array.from({length:N},()=>[]);
 for(let k=0;k<W.e.length;k+=2){const a=W.e[k],b=W.e[k+1],l=Math.hypot(P(a)[0]-P(b)[0],P(a)[1]-P(b)[1]);adj[a].push([b,l]);adj[b].push([a,l]);}
 const dist=new Map([[start,0]]),prev=new Map(),open=[start];
 while(open.length){open.sort((a,b)=>dist.get(a)-dist.get(b));const u=open.shift();if(dist.get(u)>VILLAGE_ROAM.reach[1])continue;for(const [v,l] of adj[u]){const c=dist.get(u)+l;if(!dist.has(v)||c<dist.get(v)){dist.set(v,c);prev.set(v,u);open.push(v);}}}
 const targets=villageRoamTargets().filter(t=>!villageRoamCrowds(t,foot[0],foot[1]));   // a button already beside the home is the home's own business
 const crowded=(x,y)=>targets.some(t=>villageRoamCrowds(t,x,y));
 // the share of the route that passes a button (sampled every 8 units)
 const passing=pts=>{let all=0,hit=0;for(let i=1;i<pts.length;i++){const a=pts[i-1],b=pts[i],n=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/8));for(let k=1;k<=n;k++){all++;if(crowded(a[0]+(b[0]-a[0])*k/n,a[1]+(b[1]-a[1])*k/n))hit++;}}return all?hit/all:0;};
 // stops: points every 16 units along the reached edges (the graph has nodes only at bends), by the nearer end
 const to=v=>{const path=[];for(let i=v;i!==undefined;i=prev.get(i))path.unshift(P(i));return path;},stops=[];
 for(let k=0;k<W.e.length;k+=2){const a=W.e[k],b=W.e[k+1];if(!dist.has(a)&&!dist.has(b))continue;const A=P(a),B=P(b),L=Math.hypot(B[0]-A[0],B[1]-A[1]);
  for(let o=0;o<=L;o+=16){const da=dist.has(a)?dist.get(a)+o:Infinity,db=dist.has(b)?dist.get(b)+L-o:Infinity,d=Math.min(da,db),q=[A[0]+(B[0]-A[0])*o/L,A[1]+(B[1]-A[1])*o/L];
   if(d>=VILLAGE_ROAM.reach[0]&&d<=VILLAGE_ROAM.reach[1])stops.push([...to(da<=db?a:b),q]);}}
 const all=stops.map(path=>[foot,...path]).filter(pts=>!crowded(...pts[pts.length-1])).map(pts=>[pts,passing(pts)]);
 const clear=all.filter(([,f])=>f===0),near=all.filter(([,f])=>f<=1/3),best=Math.min(...all.map(([,f])=>f));
 const routes=(clear.length?clear:near.length?near:all.filter(([,f])=>f<=best+.08)).map(([pts])=>pts);
 if(!routes.length)return fallback();
 let h=Math.imul(day,2654435761)>>>0;for(const ch of npc)h=Math.imul(h^ch.charCodeAt(0),16777619)>>>0;
 routes.sort((a,b)=>a[a.length-1][0]-b[b.length-1][0]||a[a.length-1][1]-b[b.length-1][1]);
 return routes[h%routes.length].filter((p,i,a)=>!i||Math.hypot(p[0]-a[i-1][0],p[1]-a[i-1][1])>.5);
}
// The timeline of a route: stand at home, walk out, stand, walk back. Times in seconds.
function villageRoamPlan(pts){
 const cum=[0];for(let i=1;i<pts.length;i++)cum.push(cum[i-1]+Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]));
 const walk=cum[cum.length-1]/VILLAGE_ROAM.speed,cycle=VILLAGE_ROAM.home+2*walk+VILLAGE_ROAM.away;
 return {pts,cum,walk,cycle,out:VILLAGE_ROAM.home,back:VILLAGE_ROAM.home+walk+VILLAGE_ROAM.away};
}
// where the resident's foot is t seconds into the cycle
function villageRoamAt(r,t){
 t=((t%r.cycle)+r.cycle)%r.cycle;const len=r.cum[r.cum.length-1],v=VILLAGE_ROAM.speed;
 const d=t<r.out?0:t<r.out+r.walk?(t-r.out)*v:t<r.back?len:t<r.back+r.walk?len-(t-r.back)*v:0;
 let i=1;while(i<r.cum.length-1&&r.cum[i]<d)i++;
 const a=r.pts[i-1],b=r.pts[i]||a,l=(r.cum[i]-r.cum[i-1])||1,k=Math.max(0,Math.min(1,(d-r.cum[i-1])/l));
 return [a[0]+(b[0]-a[0])*k,a[1]+(b[1]-a[1])*k];
}
// @keyframes for the button (translate), the figure (facing) and the walker (gait)
function villageRoamCss(id,r){
 const v=VILLAGE_ROAM.speed,len=r.cum[r.cum.length-1],pc=t=>`${(t/r.cycle*100).toFixed(3)}%`;
 const tr=p=>`translate:calc(${((p[0]-r.pts[0][0])/2400).toFixed(5)} * var(--village-width)) calc(${((p[1]-r.pts[0][1])/2400).toFixed(5)} * var(--village-width))`;
 const out=r.pts.map((p,i)=>[r.out+r.cum[i]/v,p]),back=r.pts.map((p,i)=>[r.back+(len-r.cum[i])/v,p]).reverse();
 // translate only: a z-index here kept the whole stroll on the main thread (villageRoamDepth sets the depth instead)
 const move=[[0,r.pts[0]],...out,...back,[r.cycle,r.pts[0]]].map(([t,p])=>`${pc(t)}{${tr(p)}}`).join('');
 let f=1;const flips=[];
 for(const leg of [out,back])for(let i=0;i<leg.length-1;i++){const dx=leg[i+1][1][0]-leg[i][1][0];if(Math.abs(dx)>.5)f=dx<0?-1:1;flips.push([leg[i][0],f]);}
 const flip=`0%{transform:scaleX(${flips.length?flips[flips.length-1][1]:1})}`+flips.map(([t,s])=>`${pc(t)}{transform:scaleX(${s})}`).join('');
 // the gait (owner 2026-12-19: «жители просто прыгают»): a waddle round the feet — the body leans onto each foot as it lands
 // and rises a little as it passes over it; standing, it is upright
 const gait=[],rest='rotate:0deg;translate:0 0',h0=VILLAGE_ROAM.step;
 for(const t0 of [r.out,r.back]){const n=Math.max(2,Math.round(r.walk/h0)),h=r.walk/n;gait.push(`${pc(t0)}{${rest}}`);
  for(let k=0;k<n;k++)gait.push(`${pc(t0+(k+.5)*h)}{rotate:${k%2?-VILLAGE_ROAM.lean:VILLAGE_ROAM.lean}deg;translate:0 0}`,`${pc(t0+(k+1)*h)}{${k<n-1?'rotate:0deg;translate:0 -1.2px':rest}}`);}
 return [`@keyframes vr-${id}{${move}}`,`@keyframes vrf-${id}{${flip}}`,`@keyframes vrg-${id}{0%{${rest}}${gait.join('')}100%{${rest}}}`];
}
// The generated rules live in one constructed sheet of the page (no inline <style>: the CSP has style-src 'self').
function villageRoamRules(id,r){
 if(villageRoamSheet===null){villageRoamSheet=false;try{if(typeof CSSStyleSheet==='function'&&document.adoptedStyleSheets){const sheet=new CSSStyleSheet();document.adoptedStyleSheets=[...document.adoptedStyleSheets,sheet];villageRoamSheet=sheet;}}catch(e){}}
 if(!villageRoamSheet||r.rules===id)return;
 for(const rule of villageRoamCss(id,r))try{villageRoamSheet.insertRule(rule,villageRoamSheet.cssRules.length);}catch(e){}
 r.rules=id;
}
function villageRoam(npc,foot){
 const day=villageRoamDay(),key=String(foot);let r=villageRoamState.get(npc);
 if(!r||r.day!==day||r.key!==key){
  const old=r;let h=0;for(const ch of npc)h=(h*31+ch.charCodeAt(0))%997;
  r={...villageRoamPlan(villageResidentRoute(npc,foot,day)),day,key,id:`${villageRoamState.size}-${day}`,shift:0,frozen:null,waiting:false};
  if(old)r.id=old.id.split('-')[0]+`-${day}`;
  r.shift=-(h%97)/97*r.cycle;   // residents do not all set out at once
  villageRoamState.set(npc,r);
 }
 return r;
}
function villageRoamPhase(r,now=Date.now()/1000){return r.frozen??now-villageRoamEpoch-r.shift;}
function villageRoamFreeze(r,now=Date.now()/1000){if(r.frozen===null)r.frozen=villageRoamPhase(r,now);}
function villageRoamResume(r,now=Date.now()/1000){if(r.frozen===null)return;r.shift=now-villageRoamEpoch-r.frozen;r.frozen=null;}
// put the stroll on a resident's button: rules, cycle, a delay that continues the phase; paused while it waits for the player
function villageRoamApply(b,r,wait){
 villageRoamRules(r.id,r);
 if(wait)villageRoamFreeze(r);else villageRoamResume(r);
 const phase=((villageRoamPhase(r)%r.cycle)+r.cycle)%r.cycle;
 villageVars(b,{'--roam':`vr-${r.id}`,'--roam-face':`vrf-${r.id}`,'--roam-gait':`vrg-${r.id}`,'--cycle':`${r.cycle.toFixed(2)}s`,'--d':`${(-phase).toFixed(2)}s`});
 b.dataset.roam=wait?'wait':'walk';
 // a running CSS animation keeps its own clock when its delay changes (the figure would jump by the time it has been on the
 // map): on a button already on the map the clock restarts, so the new delay is exactly the phase shown
 if(b.isConnected&&typeof b.getAnimations==='function')for(const a of b.getAnimations({subtree:true}))if(/^vr[fg]?-/.test(a.animationName||''))a.currentTime=0;
}
// A tapped resident stops where it is and waits while the player walks up; a walk elsewhere (villageWalkStop) lets it go on.
// The CSS stroll pauses off screen, in a hidden tab and under keyboard focus while the clock runs on: before a resident stops
// or is rebuilt, its phase is taken from the animation on screen, or it would jump to where the clock says it should be.
function villageRoamSync(npc,b){
 const r=villageRoamState.get(npc);if(!r||r.frozen!==null||typeof b?.getAnimations!=='function')return;
 const t=b.getAnimations().find(a=>a.animationName===`vr-${r.id}`)?.effect?.getComputedTiming?.();if(!t||t.progress==null)return;
 r.shift=Date.now()/1000-villageRoamEpoch-((t.currentIteration||0)+t.progress)*r.cycle;
}
function villageRoamWhere(npc){const r=villageRoamState.get(npc);if(!r)return null;const at=villageRoamAt(r,villageRoamPhase(r));return Math.hypot(at[0]-r.pts[0][0],at[1]-r.pts[0][1])<2?null:at;}
function villageRoamWait(npc,b){const r=villageRoamState.get(npc);if(!r||villageResident===npc)return;r.waiting=true;villageRoamApply(b,r,true);}
function villageRoamRelease(){for(const [npc,r] of villageRoamState){if(!r.waiting||villageResident===npc)continue;r.waiting=false;const n=$('village-scene')?.querySelector?.(`[data-village-npc="${npc}"]`);if(n)villageRoamApply(n,r,false);else villageRoamResume(r);}}
// Performance: the art is a static image; every moving thing is a small element animated with transform/opacity only. Elements outside the viewport (and everything while the tab is hidden) are paused by observers, never by a frame loop.
function villageObserve(world){if(typeof IntersectionObserver!=='function'||!world.querySelectorAll)return;const root=$('village-scene');if(!villageIO)villageIO=new IntersectionObserver(list=>{for(const e of list)e.target.classList.toggle('is-off',!e.isIntersecting);},{root,rootMargin:'160px'});villageIO.disconnect();world.querySelectorAll('.va').forEach(n=>villageIO.observe(n));}
// Strollers' depth: the stroll keyframes move `translate` alone (Chrome keeps an animation with z-index on the main thread, and
// ten of them re-styled the map every frame: testers' «лагает», 2026-12-19), so the stacking order follows each resident's
// foot here, four times a second, by the animation's own clock (it pauses off screen, in a hidden tab and under focus).
// A selected resident keeps the z-index of its button (1050: above the map, with its name).
function villageRoamDepth(){
 const root=$('village-scene');if(!root||root.hidden||document.hidden||!root.querySelectorAll)return;
 for(const b of root.querySelectorAll('[data-resident-mode=roaming]:not(.is-off)')){
  const r=villageRoamState.get(b.dataset.villageNpc);if(!r||b.getAttribute('aria-pressed')==='true'||typeof b.getAnimations!=='function')continue;
  // the animation is kept on the button: getAnimations() re-styles every moving thing of the map, getComputedTiming() does not
  const name=`vr-${r.id}`;let t=b._vra?.animationName===name?b._vra.effect?.getComputedTiming?.():null;
  if(!t||t.progress==null){b._vra=b.getAnimations().find(a=>a.animationName===name);t=b._vra?.effect?.getComputedTiming?.();}
  if(!t||t.progress==null)continue;
  const z=String(villageDepth(villageRoamAt(r,t.progress*r.cycle)[1]/18));if(b.style.zIndex!==z)b.style.zIndex=z;
 }
}
function villageRoamDepthStart(){villageRoamDepth();if(!villageRoamDepthTimer&&typeof setInterval==='function')villageRoamDepthTimer=setInterval(villageRoamDepth,250);}
function villageAt(n,x,y){n.style.left=`${(x/24).toFixed(2)}%`;n.style.top=`${(y/18).toFixed(2)}%`;return n;}
function villageFx(){
 const fx=el('div',null,'village-fx');fx.setAttribute('aria-hidden','true');
 VILLAGE_SMOKE.forEach(([x,y],i)=>{const s=villageAt(el('i',null,'vfx-smoke va'),x,y);villageVars(s,{'--d':`${(i*1.7)%5.5}s`});fx.append(s);});
 const sails=villageAt(el('i',null,'vfx-sails va'),1377,396);for(let i=0;i<4;i++)sails.append(el('b'));fx.append(sails,villageAt(el('i',null,'vfx-gear va'),1772,988));
 return fx;
}
// What flies (clouds, birds) goes over everything that stands, the lifted stalls and figures too; only signs are higher.
function villageAir(){
 const fx=el('div',null,'village-fx village-air');fx.setAttribute('aria-hidden','true');
 [[130,0,240],[900,-110,300],[1560,-190,270]].forEach(([y,d,t])=>{const c=villageAt(el('i',null,'vfx-cloud va'),0,y);villageVars(c,{'--d':`${d}s`,'--t':`${t}s`});fx.append(c);});
 [[230,0],[1300,-36]].forEach(([y,d])=>{const b=villageAt(el('i',null,'vfx-birds va'),0,y);villageVars(b,{'--d':`${d}s`});b.append(el('b'),el('b'),el('b'));fx.append(b);});
 return fx;
}
function villageWaterWheel(){const w=el('i',null,'vfx-wheel va');w.style.left='28.82%';w.style.top='28.06%';w.style.width='3.333%';w.style.height='5.278%';w.setAttribute('aria-hidden','true');w.innerHTML=VILLAGE_WHEEL_SVG;return w;}
function villageVisitorsToday(now=Date.now()){const day=Math.floor((now+3*3600e3)/864e5),n=VILLAGE_VISITORS.length-1,a=day%n,b=(a+1+(day*3)%(n-1))%n,list=[VILLAGE_VISITORS[a],VILLAGE_VISITORS[b]];if(day%7===0)list[1]=VILLAGE_VISITORS[n];const out=list.map((v,i)=>({v,spot:VILLAGE_VISITOR_SPOTS[(day+i*2)%VILLAGE_VISITOR_SPOTS.length]}));const egg=villageEggToday(day);if(egg)out.push({v:egg,spot:VILLAGE_VISITOR_SPOTS[(day+1)%VILLAGE_VISITOR_SPOTS.length]});return out;}
function villageEggToday(day){return day%5===3?VILLAGE_EGGS[Math.floor(day/5)%VILLAGE_EGGS.length]:null;}
function openVillageVisitor(id){villageVisitor=id;villageResident=null;villageSheet='visitor';syncVillageScene();showPanel();renderPanel();}
// Static layer built once with the world: place signs, construction sites ("скоро") and today's guests.
function villagePlaces(){
 const layer=el('div',null,'village-places');
 for(const [id,label,ic,x,y,tab,at=[x,y+2.4]] of VILLAGE_PLACES){const b=button(null,e=>id==='halt'?villageGo(at,openVillageHalt,e):id==='post'?villageGo([x,y+2.4],()=>openVillageBulletin('post'),e):id==='market'&&typeof CONSTR!=='undefined'&&CONSTR.rowsOpen()?villageGo([x,y+2.4],()=>openVillageConstruction('rows'),e):villageGo([x,y+2.4],()=>selectTab(tab),e),'village-place');b.style.left=id==='market'?`calc(${x}% - 4px)`:`${x}%`;b.style.top=`${y}%`;b.dataset.villagePlace=id;b.setAttribute('aria-label',label);b.append(icon(ic));layer.append(b);}
 for(const [id,label,x,y] of VILLAGE_SITES){const t=button(typeof CONSTR==='undefined'?`Скоро · ${label}`:CONSTR.siteLabel(id,label),e=>villageGo([x,y+3.2],()=>openVillageConstruction('site:'+id),e),'village-site village-site-btn');t.dataset.villageSite=id;t.dataset.siteName=label;t.dataset.left=`${x}%`;t.dataset.top=`${id==='greenhouse'?23.8:id==='tavern'?72.5:id==='fairground'?78.4:y}%`;t.style.left=t.dataset.left;t.style.top=t.dataset.top;layer.append(t);}
 villageVisitorsToday().forEach(({v,spot},i)=>{const [id,name,face]=v,b=button(null,()=>{villageWalkStop();openVillageVisitor(id);},'village-visitor va');b.style.left=`${spot[0]}%`;b.style.top=`${spot[1]}%`;b.dataset.villageVisitor=id;b.setAttribute('aria-label',`${name}: гость деревни`);b.style.zIndex=String(villageDepth(spot[1]));
  const [wx,wy]=villageGuestStroll(spot,i?-1:1),w=u=>`calc(${(u/2400).toFixed(5)} * var(--village-width))`;
  villageVars(b,{'--wx':w(wx),'--wy':w(wy),'--face':wx<0?'-1':'1','--d':`${i*3}s`,'--cycle':`${19+i*4}s`,'--td':`${2+i*5}s`});
  const walker=el('span',null,'village-walker');walker.setAttribute('aria-hidden','true');const fig=VILLAGE_VISITOR_FIGURES[id];if(fig){b.dataset.figure='1';walker.innerHTML=fig;}else walker.append(el('span',face,'village-visitor-face'));walker.append(el('span','💬','village-thought'));b.append(walker);layer.append(b);});
 layer.append(villageCartButton());
 return layer;
}
function villageMerchantLayer(kind){const n=el('div',null,`village-merchant village-merchant-${kind}`);n.setAttribute('aria-hidden','true');return n;}
function villageMerchantFigure(){const f=el('div',null,'village-merchant-figure');f.setAttribute('aria-hidden','true');f.style.zIndex=String(villageDepth(VILLAGE_MERCHANT.foot[1]/18));f.style.left=`${(VILLAGE_MERCHANT.foot[0]/24).toFixed(2)}%`;f.style.top=`${(VILLAGE_MERCHANT.foot[1]/18).toFixed(2)}%`;f.innerHTML=VILLAGE_MERCHANT.figure;return f;}
// Fills the cart layers once the visit flag is on (the art is fetched on the first visit only).
function syncVillageMerchant(){
 const on=!!globalThis.document?.documentElement?.dataset?.merchant,layers=[...($('village-scene')?.querySelectorAll?.('.village-merchant')||[])];
 if(!on||!layers.length)return;
 const fill=svg=>{for(const n of layers)if(!n.firstChild){n.innerHTML=svg;villageStand(n,VILLAGE_MERCHANT.stand);}};
 if(villageMerchantSvg){fill(villageMerchantSvg);return;}
 if(typeof fetch!=='function')return;
 fetch(`/app/farm/assets/${VILLAGE_MERCHANT.asset}`).then(r=>r.ok?r.text():'').then(svg=>{if(svg.startsWith('<svg')){villageMerchantSvg=svg;fill(svg);}}).catch(()=>{});
}
// Сорока-коробейница: S.me.merchant_view comes from the server (qw_farm/merchant.py). The flag html[data-merchant] shows the cart art while she is in the village;
// the tap target stays on the cart box in both cases (an empty spot says when she is back).
function merchantView(){return typeof MERCH==='undefined'?null:MERCH.view(S.me);}
function merchantLabel(v){return typeof MERCH==='undefined'||typeof now!=='function'?'Тележка Сороки':MERCH.cartLabel(v,now());}
function merchantHelpers(){
 return {...festivalHelpers(),now,view:merchantView,catalog:S.catalog,festivalGoods:()=>S.me?.festival?.fair?.goods||[],
  placed:id=>!!S.farm?.objects?.some(o=>o.type===id),place:id=>{const spec=S.catalog.buildings[id];if(spec)beginPlacement(spec);}};
}
function villageCartButton(){
 const [x,y,w,h]=VILLAGE_MERCHANT.cart,b=button(null,e=>villageGo([VILLAGE_MERCHANT.foot[0]/24,VILLAGE_MERCHANT.foot[1]/18+1.6],openVillageMerchant,e),'village-cart');
 b.style.left=`${(x/24).toFixed(2)}%`;b.style.top=`${(y/18).toFixed(2)}%`;b.style.width=`${(w/24).toFixed(2)}%`;b.style.height=`${(h/18).toFixed(2)}%`;
 b.dataset.villageMerchant='1';b.setAttribute('aria-controls','panel-content');b.setAttribute('aria-label',merchantLabel(merchantView()));
 return b;
}
function syncMerchantFlag(){
 if(typeof MERCH==='undefined')return;
 const v=own()?merchantView():null;MERCH.applyFlag(v);
 const b=$('village-scene')?.querySelector?.('.village-cart');if(b?.setAttribute)b.setAttribute('aria-label',merchantLabel(v));
 const key=MERCH.arrivalKey(v);if(key&&key!==merchantToastKey){merchantToastKey=key;let seen=null;try{seen=localStorage.getItem('qw-farm.merchant-seen');}catch{}if(seen!==key){try{localStorage.setItem('qw-farm.merchant-seen',key);}catch{}owlHint('Сорока приехала на рынок!');}}
}
function openVillageConstruction(sheet){if(!own())return;villageResident=null;villageSheet=sheet;syncVillageScene();showPanel();renderPanel();}
function syncVillageSites(){
 if(typeof CONSTR==='undefined')return;
 for(const b of $('village-scene')?.querySelectorAll?.('[data-village-site]')||[]){
  const id=b.dataset.villageSite,text=CONSTR.siteLabel(id,b.dataset.siteName),art=CONSTR.art(id);
  if(b.textContent!==text)b.textContent=text;
  b.dataset.working=String(art.crew);
  b.classList.toggle('qw-ask',CONSTR.ask(id));
  // a built place (owner 2026-12-19): no plaque, only the «?» over its roof when there is something to do; the name on hover
  const done=art.stage==='done';b.dataset.done=String(done);b.setAttribute('aria-label',text);
  const [x,y]=done?villageHouseTop('site:'+id):[];b.style.left=done?`${x}%`:b.dataset.left;b.style.top=done?`${y}%`:b.dataset.top;
  b.hidden=done&&id==='stalls'&&CONSTR.rowsOpen();   // the open rows are the market's: its sign and the stalls' roof lead there
 }
}
// Houses you can tap (VILLAGE_HOUSES): a transparent shape over each building forwards the tap to the control it stands for —
// its sign, resident, plaque or the hall — so walking up and the sheet are the same; on a computer hovering names the house.
// Figures (residents, guests, the player, the peddler) stack by their feet (owner 2026-12-19: the guest was drawn over the player
// standing in front of him): the lower on screen, the nearer. Signs and plaques stay above every figure (CSS z-index 1100).
function villageDepth(yPct){return 10+Math.round(Math.max(0,Math.min(100,yPct))*10);}
// A thing that stands on the map (a stall, the cart, the fir) goes among the figures by its foot line (world y): behind it they are
// under it. It lies above the night tint then, so style.css gives its base the tint's colour (#vga-night, as the gate arch).
function villageStand(n,y){n.dataset.foot=String(y);n.style.zIndex=String(villageDepth(y/18));return n;}
function villageGateArch(){
 const a=el('div',null,'village-arch'),[x,y,w,h]=VILLAGE_GATE_ARCH.box;a.setAttribute('aria-hidden','true');
 a.style.left=`${x}%`;a.style.top=`${y}%`;a.style.width=`${w}%`;a.style.height=`${h}%`;a.style.zIndex=String(villageDepth(VILLAGE_GATE_ARCH.depth));
 a.innerHTML=VILLAGE_GATE_ARCH.svg;return a;
}
// The train at the halt: a box over the line, cut at the world's edge (and faded out in its edge shade), with the train in it,
// then the platform in front of it; under the night tint like the picture. The night copy (in .village-night, over the tint)
// carries only its headlight. The phase is the clock's (VILLAGE_TRAIN), set again whenever the village is shown. With the
// player's order of the factory land (villageTrainOrder) the train is the longer one, its flat wagon's load in the box's colour.
function villageRail(night=false,order=villageTrainOrder()){
 const R=VILLAGE_RAIL,box=el('div',null,`village-rail${night?' village-rail-night':''}`);box.setAttribute('aria-hidden','true');if(!R.clip)return box;
 const long=!!(order&&R.order),B=long?R.order.train:R.train,L=long?R.order.light:R.light;box.dataset.train=long?`${order.cargo} ${order.col}`:'';
 const [cx,cy,cw,ch]=R.clip,pct=(v,o,s)=>`${((v-o)/s*100).toFixed(3)}%`,put=(n,[x,y,w,h])=>{n.style.left=pct(x,cx,cw);n.style.top=pct(y,cy,ch);n.style.width=pct(x+w,x,cw);n.style.height=pct(y+h,y,ch);return n;};
 box.style.left=`${(cx/24).toFixed(3)}%`;box.style.top=`${(cy/18).toFixed(3)}%`;box.style.width=`${(cw/24).toFixed(3)}%`;box.style.height=`${(ch/18).toFixed(3)}%`;
 const [,,tw,th]=B;villageVars(box,{'--fade':`${(R.fade/ch*100).toFixed(2)}%`,'--ax':`${(R.away[0]/tw*100).toFixed(2)}%`,'--ay':`${(R.away[1]/th*100).toFixed(2)}%`,'--d':`${(-villageTrainPhase()).toFixed(2)}s`});
 const train=put(el('div',null,'village-train'),B);
 if(night){const l=el('i',null,'vr-light');l.style.left=pct(L[0],B[0],tw);l.style.top=pct(L[1],B[1],th);train.append(l);box.append(train);return box;}
 if(long)train.style.color=order.col;   // the load's currentColor in vr-train-crates / vr-train-rolls
 const art=(id,b)=>{const ns='http://www.w3.org/2000/svg',s=document.createElementNS(ns,'svg'),u=document.createElementNS(ns,'use');s.setAttribute('viewBox',b.join(' '));s.setAttribute('preserveAspectRatio','none');s.setAttribute('focusable','false');
  u.setAttribute('href',`/app/farm/assets/${R.asset}#${id}`);for(const [k,i] of [['x',0],['y',1],['width',2],['height',3]])u.setAttribute(k,String(b[i]));s.append(u);return s;};
 if(globalThis.document?.createElementNS){const front=put(el('div',null,'village-rail-front'),R.front);train.append(art(long?`vr-train-${order.cargo}`:'vr-train',B));front.append(art('vr-front',R.front));box.append(train,front);}
 return box;
}
function villageTrainPhase(t=Date.now()){const c=VILLAGE_TRAIN.cycle;return ((t/1000)%c+c)%c;}
// where the train is by the clock: 'coming', 'standing' (with the seconds until it leaves), 'going' or 'gone' (seconds until the next)
function villageTrainState(t=Date.now()){const T=VILLAGE_TRAIN,ph=villageTrainPhase(t);
 return ph<T.arrive?{at:'coming',left:0}:ph<T.leave?{at:'standing',left:T.leave-ph}:ph<T.gone?{at:'going',left:0}:{at:'gone',left:T.cycle-ph};}
// The player's order of the factory land on the train (FARM_KOMBINAT.md «Сбыт»: the wagon leaves the land when an order of the
// city is handed over): on one's own village only, in the trains that start after the hand-over during the first half of the
// wagon's run (its way to the city). A train decides by its cycle's start, so one already at the halt keeps its make-up.
// Returns {cargo, col} (rail.js CARGO: the textile factory's rolls, the combines' crates; the box's colour) or null.
function villageTrainOrder(t=Date.now()){
 const run=own()?S.me?.kombinat?.wagon:null,box=run?.item&&S.catalog?.items?.[run.item];
 if(!box?.kombinat||!/^#[0-9a-f]{6}$/i.test(box.color||''))return null;
 const start=t/1000-villageTrainPhase(t)+(S.offset||0);
 return start>=run.left_at&&start<run.left_at+(run.back_at-run.left_at)/2?{cargo:box.kombinat==='textile'?'rolls':'crates',col:box.color}:null;
}
// the train's layers with the make-up of this cycle's train (a new layer starts at the clock's phase)
function villageTrainMakeUp(t=Date.now()){
 const order=villageTrainOrder(t),key=order&&VILLAGE_RAIL.order?`${order.cargo} ${order.col}`:'';
 for(const b of [...($('village-scene')?.querySelectorAll?.('.village-rail')||[])])if(b.dataset.train!==key)b.replaceWith(villageRail(b.classList.contains('village-rail-night'),order));
}
function villageTrainSync(){
 villageTrainMakeUp();
 for(const b of $('village-scene')?.querySelectorAll?.('.village-rail')||[]){
  villageVars(b,{'--d':`${(-villageTrainPhase()).toFixed(2)}s`});
  // a running animation keeps its own clock when its delay changes (and stood still while the tab was hidden): restart it
  if(typeof b.getAnimations==='function')for(const a of b.getAnimations({subtree:true}))if(a.animationName==='vr-run')a.currentTime=0;
 }
 // the next train may come with the order or without it: look again when this cycle ends (away, out of sight)
 if(typeof setTimeout==='function'){clearTimeout(villageTrainTimer);villageTrainTimer=setTimeout(()=>{villageTrainTimer=0;if(villageVisible())villageTrainSync();},(VILLAGE_TRAIN.cycle-villageTrainPhase())*1000+50);}
}
// A tap on the halt: from the factory land's level the train takes the player there (its map); before it, what the halt is.
function openVillageHalt(){
 const lv=S.catalog?.kombinat?.level;
 if(own()&&lv&&S.me.level>=lv){openMenuTab('kombinat');return;}
 villageResident=null;villageSheet='halt';syncVillageScene();showPanel();renderPanel();
}
function renderVillageHalt(p){
 heading('Полустанок «Деревня»','ЖЕЛЕЗНАЯ ДОРОГА');
 const st=villageTrainState(),min=timeText;
 const c=card('Поезд из города','Молочная цистерна, товарный вагон и тепловоз');
 c.append(el('p',{coming:'Поезд подходит к платформе.',standing:`Поезд стоит у платформы и отправится через ${min(st.left)}.`,going:'Поезд ушёл в город.',gone:`Следующий поезд придёт через ${min(st.left)}.`}[st.at],'village-dialogue'));
 const lv=S.catalog?.kombinat?.level;note(lv?`С ${lv} уровня отсюда можно уехать в Заводскую слободу: нажми на полустанок.`:'Поезд ходит по расписанию: каждые 8 минут.',c);
 p.append(c);
}
// A guest strolls a little along the path nearest to its spot, never across the map (it walked onto a roof): the offset in
// world units along the nearest edge of VILLAGE_WALK, as far as 40 units and not past the edge's ends.
function villageGuestStroll(spot,sign){
 const W=villageWalkNow(),P=[spot[0]*24,spot[1]*18];let best=null;
 for(let i=0;i<W.e.length;i+=2){const a=[W.n[2*W.e[i]],W.n[2*W.e[i]+1]],b=[W.n[2*W.e[i+1]],W.n[2*W.e[i+1]+1]],dx=b[0]-a[0],dy=b[1]-a[1],L2=dx*dx+dy*dy||1;
  const t=Math.max(0,Math.min(1,((P[0]-a[0])*dx+(P[1]-a[1])*dy)/L2)),d=Math.hypot(a[0]+t*dx-P[0],a[1]+t*dy-P[1]);if(!best||d<best.d)best={d,t,dx,dy,L:Math.sqrt(L2)};}
 if(!best)return [0,0];
 const ahead=(1-best.t)*best.L,back=best.t*best.L;if((sign>0?ahead:back)<15)sign=-sign;   // at an edge's end: stroll the other way
 const k=Math.min(40,sign>0?ahead:back)*sign/best.L;
 return [best.dx*k,best.dy*k];
}
function villageHouseTop(id){const poly=VILLAGE_HOUSES.find(h=>h[0]===id)?.[2]||[[0,0]],xs=poly.map(q=>q[0]),top=Math.min(...poly.map(q=>q[1]));
 return [+((Math.min(...xs)+Math.max(...xs))/48).toFixed(2),+(top/18).toFixed(2)];}
function villageHouseTarget(to){
 const w=$('village-scene');if(!w)return null;
 if(to==='hall')return w.querySelector('[data-village-townhall]');
 if(to==='site:stalls'&&typeof CONSTR!=='undefined'&&CONSTR.rowsOpen())return w.querySelector('[data-village-place="market"]');
 const i=to.indexOf(':'),k=to.slice(0,i),v=to.slice(i+1),attr={site:'villageSite',place:'villagePlace',npc:'villageNpc'}[k];
 return attr?[...w.querySelectorAll(`[data-${attr.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())}]`)].find(n=>n.dataset[attr]===v&&!n.hidden)||null:null;
}
function villageHouses(){
 const NS='http://www.w3.org/2000/svg',svg=document.createElementNS(NS,'svg');svg.setAttribute('class','village-houses');svg.setAttribute('viewBox','0 0 2400 1800');
 svg.setAttribute('preserveAspectRatio','none');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');
 // nearer buildings last, so where two overlap on screen the one in front takes the tap
 for(const [id,to,poly] of [...VILLAGE_HOUSES].sort((a,b)=>Math.max(...a[2].map(q=>q[1]))-Math.max(...b[2].map(q=>q[1])))){
  const p=document.createElementNS(NS,'polygon');p.setAttribute('points',poly.map(q=>q.join(',')).join(' '));p.dataset.house=id;p.dataset.to=to;svg.append(p);}
 const hit=e=>{const p=e.target?.closest?.('polygon');return p?{p,c:villageHouseTarget(p.dataset.to)}:{};};
 svg.addEventListener('click',e=>{const {c}=hit(e);if(!c)return;e.stopPropagation();c.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:e.detail||1}));});
 return svg;
}
// On a computer the pointer names what the map does not sign: a house, a place's icon, a built place's «?», a resident, a guest,
// the merchant's cart. The plate stands above the roof or above the thing itself; buttons with their own text keep it.
function villageHoverBind(world){
 const named='.village-place,.village-site-btn[data-done=true],.village-npc:not([aria-pressed=true]),.village-visitor,.village-cart';
 let over=null;
 const at=c=>{const w=world.getBoundingClientRect(),r=c.getBoundingClientRect();return w.width?[((r.left+r.right)/2-w.left)/w.width*100,(r.top-w.top)/w.height*100]:null;};
 world.addEventListener('pointerover',e=>{
  if(e.pointerType!=='mouse')return;
  const p=e.target?.closest?.('.village-houses polygon');
  if(p){over=null;villageHoverName(villageHouseTarget(p.dataset.to),villageHouseTop(p.dataset.house));return;}
  over=e.target?.closest?.(named)||null;
  villageHoverName(over,over&&(over.dataset.done==='true'?villageHouseTop('site:'+over.dataset.villageSite):at(over)));
 });
 // a resident or a guest walks on under the pointer: the plate follows
 world.addEventListener('pointermove',e=>{if(e.pointerType==='mouse'&&over?.isConnected&&over.matches('.village-npc,.village-visitor'))villageHoverName(over,at(over));});
 world.addEventListener('pointerleave',()=>{over=null;villageHoverName(null);});
}
function villageHoverLabel(){const n=el('div',null,'village-hover-name');n.hidden=true;n.setAttribute('aria-hidden','true');return n;}
function villageHoverName(c,at){
 const n=$('village-scene')?.querySelector?.('.village-hover-name');if(!n)return;
 if(!c||!at){n.hidden=true;return;}
 const name=(c.getAttribute('aria-label')||c.title||c.textContent||'').trim();if(!name){n.hidden=true;return;}
 n.textContent=name;n.style.left=`${at[0]}%`;n.style.top=`${at[1]}%`;n.hidden=false;
}
function openVillageMerchant(){if(!own())return;villageResident=null;villageSheet='merchant';syncVillageScene();showPanel();renderPanel();}
function openVillageBulletin(source='post'){villageBulletinSource=source;villageResident=null;villageSheet='bulletin';syncVillageScene();showPanel();renderPanel();const title=$('panel-head').querySelector('h2');if(title){title.tabIndex=-1;title.focus({preventScroll:true});}}
// Construction sites and the market rows: one <svg><use> per piece of village-build.svg, placed by its box (world units → % of
// the world). The stage of a site and the open stalls come from construction.js; the stalls stand once the rows are built.
function villageBuildLayer(kind){const n=el('div',null,`village-build village-build-${kind}`);n.setAttribute('aria-hidden','true');return n;}
function villageCrewLayer(){const n=el('div',null,'village-crew-layer');n.setAttribute('aria-hidden','true');return n;}
function villageBuildPiece(layer,key,id,spec=VILLAGE_BUILD){
 let n=[...layer.children].find(c=>c.dataset?.build===key);
 const box=id&&spec.boxes[id.replace(/-night$/,'')];
 if(!box){n?.remove();return;}
 if(n?.dataset.piece===id)return;
 const ns='http://www.w3.org/2000/svg',u=document.createElementNS(ns,'use');
 if(!n){n=document.createElementNS(ns,'svg');n.dataset.build=key;layer.append(n);}
 n.setAttribute('viewBox',box.join(' '));n.setAttribute('preserveAspectRatio','none');
 n.style.left=`${(box[0]/24).toFixed(3)}%`;n.style.top=`${(box[1]/18).toFixed(3)}%`;n.style.width=`${(box[2]/24).toFixed(3)}%`;n.style.height=`${(box[3]/18).toFixed(3)}%`;
 const foot=VILLAGE_BUILD.feet[key.replace('stall-','')];if(foot)villageStand(n,foot);
 u.setAttribute('href',`/app/farm/assets/${spec.asset}#${id}`);for(const [k,i] of [['x',0],['y',1],['width',2],['height',3]])u.setAttribute(k,String(box[i]));
 n.replaceChildren(u);n.dataset.piece=id;
}
function syncVillageBuild(actors){
 const scene=$('village-scene'),base=scene?.querySelector?.('.village-build-base'),glow=scene?.querySelector?.('.village-build-glow'),crew=scene?.querySelector?.('.village-crew-layer');
 if(typeof CONSTR==='undefined'||!base||!glow||!crew||!globalThis.document?.createElementNS)return;
 for(const id of VILLAGE_BUILD.sites){
  const {stage,crew:work}=CONSTR.art(id);
  villageBuildPiece(base,id,`site-${id}-${stage}`);villageBuildPiece(glow,id,stage==='done'&&id!=='stalls'?`site-${id}-done-night`:'');
  const team=[...crew.children].filter(c=>c.dataset.crewSite===id);
  if(!work){team.forEach(c=>c.remove());continue;}
  const standIns=VILLAGE_CREW_KEYS.filter((_,i)=>!actors.includes(VILLAGE_CREW_NAMES[i]));
  if(team.map(c=>c.dataset.crewMember).join()===standIns.join())continue;
  team.forEach(c=>c.remove());
  VILLAGE_CREW_KEYS.forEach((name,i)=>{if(!standIns.includes(name))return;const [x,y]=VILLAGE_BUILD.crew[id][i],f=el('div',null,`village-crew vc-${name}`);f.dataset.crewSite=id;f.dataset.crewMember=name;
   f.style.left=`${(x/24).toFixed(2)}%`;f.style.top=`${(y/18).toFixed(2)}%`;f.innerHTML=VILLAGE_CREW[name];crew.append(f);});
 }
 const open=CONSTR.rowsOpen(),state=open?CONSTR.stalls():{};
 for(const id of VILLAGE_BUILD.stalls){villageBuildPiece(base,'stall-'+id,open?`stall-${id}-${state[id]}`:'');villageBuildPiece(glow,'stall-'+id,open&&state[id]==='open'?`stall-${id}-open-night`:'');}
 syncVillageBuildingEffects(base);
}
function syncVillageBuildingEffects(layer){
 if(typeof VILLAGE_BUILDING_EFFECTS==='undefined')return;
 const effect=CONSTR.effects(),pieces={
  'tavern-honor-bench':effect.tavern.length>0,'tavern-favorite-menu':effect.tavern.length>0,
  'fairground-honor-flag':effect.flag,'fairground-extra-stall-agata':effect.stalls,
  'fairground-extra-stall-sonya':effect.stalls,'fairground-kaya-podium':effect.podium,'stalls-honor-plate':!!effect.plate};
 for(const [id,show] of Object.entries(pieces))villageBuildPiece(layer,'effect-'+id,show?id:'',VILLAGE_BUILDING_EFFECTS);
 if(effect.plate){
  const plate=[...layer.children].find(n=>n.dataset.build==='effect-stalls-honor-plate');   // on the counter of the players' stall
  if(plate)villageStand(plate,VILLAGE_BUILD.feet.player);
  writeBoard(plate,VILLAGE_BUILDING_EFFECTS.pieces['stalls-honor-plate']?.name,effect.plate);
 }
 const controls=$('village-scene')?.querySelector('.village-places');
 for(const [seller,name] of [['agata','Агата'],['sonya','Соня']]){
  const id='fairground-extra-stall-'+seller,existing=controls?.querySelector(`[data-fair-stall="${seller}"]`);
  if(!effect.stalls){existing?.remove();continue;}
  if(!controls||existing)continue;
  const anchors=['agata','sonya'].map(s=>VILLAGE_BUILDING_EFFECTS.pieces['fairground-extra-stall-'+s].anchor);
  const x=(anchors[0][0]+anchors[1][0])/2+(seller==='agata'?40:-40),y=Math.max(...anchors.map(anchor=>anchor[1]))+75;
  const entry=button(null,e=>villageGo([x/24,y/18],()=>selectTab('festival'),e),'village-place');
  entry.dataset.fairStall=seller;entry.style.left=`${x/24}%`;entry.style.top=`${y/18}%`;
  entry.setAttribute('aria-label',`${name}: дополнительное место праздничной ярмарки`);entry.title=`${name} · праздничная ярмарка`;entry.append(icon('shop'));controls.append(entry);
 }
 const menu=[...layer.children].find(n=>n.dataset.build==='effect-tavern-favorite-menu');
 if(!menu)return;
 const favorite=effect.tavern.find(row=>row.favorite&&S.catalog?.items?.[row.favorite])?.favorite;
 menu.querySelector('[data-favorite-dish]')?.remove();
 const box=VILLAGE_BUILDING_EFFECTS.pieces['tavern-favorite-menu']?.favoriteIcon;
 if(!favorite||!box)return;
 const ns='http://www.w3.org/2000/svg',symbol=document.createElementNS(ns,'svg'),use=document.createElementNS(ns,'use');
 symbol.dataset.favoriteDish=favorite;symbol.setAttribute('viewBox','0 0 48 48');
 for(const [key,i] of [['x',0],['y',1],['width',2],['height',3]])symbol.setAttribute(key,String(box[i]));
 use.setAttribute('href',`/app/farm/assets/icons.svg#${favorite}`);symbol.append(use);menu.append(symbol);
}
function villageFestLayer(kind){const n=el('div',null,`village-fest village-fest-${kind}`);n.setAttribute('aria-hidden','true');return n;}
function syncVillageFest(){
 const d=globalThis.document?.documentElement?.dataset,id=d?.festivalDecor==='on'?d.festival:'',file=VILLAGE_FEST[id];
 const layers=[...($('village-scene')?.querySelectorAll?.('.village-fest-base,.village-fest-glow')||[])];
 syncVillagePet();
 if(!file||!layers.length)return;
 const fill=svg=>{
  const stale=layers.filter(n=>n.dataset.fest!==id);for(const n of stale){n.innerHTML=svg;n.dataset.fest=id;}
  if(stale.length)villagePieces('fest').forEach(n=>{n.dataset.fest=id;});syncVillageOwn();
 };
 if(villageFestCache[id]){fill(villageFestCache[id]);return;}
 if(typeof fetch!=='function')return;
 fetch(`/app/farm/assets/${file}`).then(r=>r.ok?r.text():'').then(svg=>{if(svg.startsWith('<svg')){villageFestCache[id]=svg;fill(svg);}}).catch(()=>{});
}
// The standing things of a decor layer (groups .vf-piece of fest_kit.js: the fir, the ice slide, the balloons of the fund's last stage)
// leave the flat pictures for elements of their own, stacked among the figures; the day and night groups inside follow the same
// rules as the layers' (style.css). layer: 'fest' (village-fest-*) or 'stage' (village-stage-*).
function villagePieces(layer){
 const scene=$('village-scene'),part=k=>scene?.querySelector?.(`.village-${layer}-${k}`),base=part('base'),glow=part('glow'),out=[];if(!base?.after||!glow)return out;
 scene.querySelectorAll(`.village-${layer}-piece`).forEach(n=>n.remove());glow.querySelectorAll('.vf-piece').forEach(g=>g.remove());
 for(const g of base.querySelectorAll('.vf-piece')){
  const n=el('div',null,`village-${layer} village-${layer}-piece village-piece`),svg=g.ownerSVGElement.cloneNode(false),[x,y,w,h]=g.dataset.box.split(' ').map(Number);
  n.setAttribute('aria-hidden','true');n.style.left=`${(x/24).toFixed(3)}%`;n.style.top=`${(y/18).toFixed(3)}%`;n.style.width=`${(w/24).toFixed(3)}%`;n.style.height=`${(h/18).toFixed(3)}%`;
  svg.setAttribute('viewBox',g.dataset.box);villageStand(n,+g.dataset.foot);svg.append(g);n.append(svg);base.after(n);out.push(n);
 }
 return out;
}
// Festival things that take no cells (S.me.festival.dress, qw_farm/festivals.py): the farm in view wears its own, the village the
// player's; both follow the device's «Праздничное оформление» switch.
function festivalDress(farm){return globalThis.document?.documentElement?.dataset?.festivalDecor==='on'?farm?.festival?.dress||[]:[];}
// The player's own things in the festival layer (groups .vf-own-<item> of fest_newyear.js): shown when owned, with the farm's name.
function syncVillageOwn(){
 const worn=festivalDress(S.me),short=boardName(S.me?.name);
 for(const g of $('village-scene')?.querySelectorAll?.('.village-fest .vf-own')||[]){
  const item=[...g.classList].find(c=>c.startsWith('vf-own-'))?.slice(7);g.classList.toggle('is-on',worn.includes(item));
  const text=g.querySelector('text');if(text&&text.textContent!==short){text.textContent=short;text.setAttribute('font-size',String(Math.min(8,+(76/Math.max(8,Array.from(short).length)).toFixed(1))));}
 }
}
// «Снегирь» of the New Year fair flies after the player through the village.
function syncVillagePet(){
 const player=$('village-scene')?.querySelector?.('.village-player');if(!player?.querySelector)return;
 const on=festivalDress(S.me).includes('fest_ny_bullfinch'),pet=player.querySelector('.village-pet');
 if(on===!!pet)return;if(pet){pet.remove();return;}
 const bird=el('span',null,'village-pet');bird.innerHTML=BULLFINCH_SVG;player.append(bird);
}
// «Праздник 1/4…4/4»: one vector layer of the plaza decor (generator: scripts/art/village/fest_stages.js); CSS shows its groups by
// .village-world[data-stage], the glow copy sits above the night tint.
function villageStageLayer(kind){const n=el('div',null,`village-stage village-stage-${kind}`);n.setAttribute('aria-hidden','true');return n;}
function syncVillageStage(stage){
 if(villageWorldEl)villageWorldEl.dataset.stage=stage===null?'':String(stage);
 if(!stage)return;const layers=[...($('village-scene')?.querySelectorAll?.('.village-stage')||[])].filter(n=>!n.firstChild);if(!layers.length)return;
 const fill=svg=>{const empty=layers.filter(n=>!n.firstChild);for(const n of empty)n.innerHTML=svg;if(empty.length)villagePieces('stage');};
 if(villageStageCache.svg){fill(villageStageCache.svg);return;}
 if(typeof fetch!=='function')return;
 fetch(`/app/farm/assets/${VILLAGE_STAGE}`).then(r=>r.ok?r.text():'').then(svg=>{if(svg.startsWith('<svg')){villageStageCache.svg=svg;fill(svg);}}).catch(()=>{});
}
function villageContrastLayer(){const n=el('div',null,'village-contrast');n.setAttribute('aria-hidden','true');return n;}
function syncVillageContrast(){
 const on=globalThis.document?.documentElement?.getAttribute?.('data-qw-contrast')==='1',layer=$('village-scene')?.querySelector?.('.village-contrast');
 if(!on||!layer||layer.firstChild)return;
 if(villageContrastCache.svg){layer.innerHTML=villageContrastCache.svg;return;}
 if(typeof fetch!=='function')return;
 fetch(`/app/farm/assets/${VILLAGE_CONTRAST}`).then(r=>r.ok?r.text():'').then(svg=>{if(svg.startsWith('<svg')){villageContrastCache.svg=svg;if(!layer.firstChild)layer.innerHTML=svg;}}).catch(()=>{});
}
function villageBuildWorld(){
 const world=el('div',null,'village-world'),art=el('img',null,'village-art');art.src='/app/farm/assets/village.svg';art.alt='Большая деревня: площадь с ратушей и колодцем, дома жителей, рынок, почта, мастерская, мельница у реки, пруд, сады и дорога к воротам на ферму';art.draggable=false;art.decoding='async';world.append(art);
 world.onclick=e=>{if(e.target?.closest?.('button'))return;const r=world.getBoundingClientRect();villageWalk([villageClamp((e.clientX-r.left)/r.width*100,2,98),villageClamp((e.clientY-r.top)/r.height*100,3,97)]);};
 const sun=el('div',null,'village-sun');sun.setAttribute('aria-hidden','true');
 const night=el('div',null,'village-night');night.setAttribute('aria-hidden','true');night.append(el('i',null,'vn-tint'));
 VILLAGE_LIGHTS.forEach(([x,y,k])=>night.append(villageAt(el('i',null,`vn-light vn-${k}`),x,y)));
 night.append(villageRail(true));
 VILLAGE_FLIES.forEach(([x,y],i)=>{const n=villageAt(el('i',null,'vn-fly va'),x,y);villageVars(n,{'--d':`${i*1.3}s`,'--fx':`${i%2?-30:26}px`,'--fy':`${i%3?-22:16}px`});night.append(n);});
 const actors=el('div',null,'village-actors');
 // Villagers walk with the camera and may pass under the HUD: they are world objects, not UI buttons (ui_check gaps).
 actors.dataset.qwUiIgnore='';
 const gate=button(null,e=>villageGo([VILLAGE_GATE[0],VILLAGE_GATE[1]-1.2],exitVillage,e),'village-gate');gate.style.left=`${VILLAGE_GATE_BOARD[0]}%`;gate.style.top=`${VILLAGE_GATE_BOARD[1]}%`;gate.style.width=`${VILLAGE_GATE_BOARD[2]}%`;gate.style.height=`${VILLAGE_GATE_BOARD[3]}%`;gate.dataset.villageGate='gate';gate.style.zIndex=String(villageDepth(VILLAGE_GATE_ARCH.depth));gate.setAttribute('aria-label','На ферму: ворота деревни');gate.title='На ферму';gate.innerHTML=VILLAGE_GATE_SIGN;
 const player=el('div',null,'village-player');player.setAttribute('aria-hidden','true');player.style.left=`${villagePos[0]}%`;player.style.top=`${villagePos[1]}%`;player.style.zIndex=String(villageDepth(villagePos[1]));player.dataset.face='right';player.innerHTML=villagePlayerSvg();
 world.append(villageMerchantLayer('base'),villageFestLayer('base'),villageStageLayer('base'),villageContrastLayer(),villageBuildLayer('base'),villageRail(),sun,villageFx(),night,villageFestLayer('glow'),villageStageLayer('glow'),villageBuildLayer('glow'),villageMerchantLayer('glow'),villageMerchantFigure(),villageWaterWheel(),villageCrewLayer(),villageHouses(),villageGateArch(),gate,actors,villagePlaces(),player,villageAir(),villageHoverLabel());
 if(world.addEventListener)villageHoverBind(world);
 return world;
}
function syncVillageScene(){
 let root=$('village-scene');if(!root){root=el('section',null,'village-scene');root.id='village-scene';root.setAttribute('aria-label','Деревенская площадь');root.tabIndex=0;document.querySelector('.scene-area').append(root);}
 let hud=$('village-hud');if(!hud){hud=el('div',null,'village-hud');hud.id='village-hud';document.querySelector('.scene-area').append(hud);}
 const visible=villageVisible(),entering=visible&&root.hidden===true;root.hidden=!visible;hud.hidden=!visible;document.body.classList.toggle('village-open',worldMapVisible());$('farm-canvas').inert=worldMapVisible();if(!visible){villageWalkStop();villageResident=null;villageSheet=null;if(villageRoamDepthTimer&&typeof clearInterval==='function')clearInterval(villageRoamDepthTimer);villageRoamDepthTimer=0;}syncScenePause();if(!visible)return;
 villageBindWorld(root);if(entering)villageCenter(villagePos,false);syncVillageFest();syncMerchantFlag();syncVillageMerchant();
 if(!villageVisBound&&document.addEventListener){villageVisBound=true;document.addEventListener('visibilitychange',()=>{$('village-scene')?.classList?.toggle('village-paused',document.hidden);if(!document.hidden)villageTrainSync();});}
 const names=villageNames(),stage=villageStage(),jack=own()&&horsemanDisplay(S.me.horseman,now())?.stale===false&&S.me.horseman?.active===true,santaGuests=own()&&!!S.me?.village_games?.santa_battle?.available;
 const workSite=typeof CONSTR!=='undefined'?VILLAGE_BUILD.sites.find(id=>CONSTR.art(id).crew):undefined;
 const workingNames=workSite?VILLAGE_CREW_NAMES.filter(name=>names.includes(name)):[];
 const npcSpot=npc=>{
  const foot=workingNames.includes(npc)?VILLAGE_BUILD.crew[workSite][VILLAGE_CREW_NAMES.indexOf(npc)]:VILLAGE_RESIDENT_FIGURES[npc]?.[0];
  return foot&&[foot[0]/24,foot[1]/18];
 };
 const sig=JSON.stringify([S.me.id,stage,villageSheet,villageResident,jack,santaGuests,workSite,names.map(n=>[n,repInfo(n).lv,villageOrders(n).map(o=>[o.id,villageReady(o)]),villageQuestPhase(n)]),filinychLooks(),winterOn()]);
 // The world (image, lights, effects, player) is built once; only the actors layer changes with game state.
 if(!villageWorldEl||root.children?.[0]!==villageWorldEl){villageWorldEl=villageBuildWorld();root.replaceChildren(villageWorldEl);root._vd=null;root._ro?.observe(villageWorldEl);villageCenter(villagePos,false);villageTrainSync();}
 if(entering)villageTrainSync();else villageTrainMakeUp();   // another farm's village: no order on the train
 syncVillageSites();syncVillageBuild(workingNames);syncVillageContrast();syncVillageStage(stage);
 villageRoamDepthStart();
 if(sig===villageSceneSignature){villageCullHeaderControls();return;}villageSceneSignature=sig;
 root.setAttribute('aria-label',(stage===null?(eco()?.fund_open?'Деревня. Данные праздника обновляются.':`Деревня. Сезонный фонд откроется с ${ECON().fund_level} уровня.`):`Деревня. ${['Начало подготовки праздника','Флажки к празднику','Цветы к празднику','Площадь готова к празднику'][stage]}.`)+' Прокручивай карту, нажимай на землю, чтобы идти, или выбирай жителей кнопками.');
 const focused=document.activeElement?.dataset?.villageNpc||document.activeElement?.dataset?.villageTownhall;
 const world=villageWorldEl,actors=world.children.find?world.children.find(n=>n.className==='village-actors'):world.querySelector('.village-actors'),parts=[];
 for(const n of actors?.querySelectorAll?.('[data-resident-mode=roaming]')||[])villageRoamSync(n.dataset.villageNpc,n);
 const badge=el('div',null,`village-stage-badge stage-${stage===null?'locked':stage}`);if(stage===null)badge.append(el('b',eco()?.fund_open?'Праздник: ждём данные':`Праздник с ${ECON().fund_level} ур.`));else{badge.append(el('b',`Праздник ${stage+1}/4`),el('small',VILLAGE_STAGES[stage]));const pips=el('span',null,'village-pips');pips.setAttribute('aria-hidden','true');for(let i=0;i<4;i++)pips.append(el('i',null,i<=stage?'on':''));badge.append(pips);}
 for(const [idx,npc] of names.entries()){
  const figure=VILLAGE_RESIDENT_FIGURES[npc];if(!figure)continue;
  const [foot,roamingArt]=figure,spot=npcSpot(npc),orders=villageOrders(npc),quest=villageQuest(npc),ready=orders.some(villageReady)||!!(quest&&villageQuestPhase(npc)==='active'&&enough({[quest.item]:quest.qty})),selected=villageSheet==='resident'&&npc===villageResident;
  const pooh=npc===VILLAGE_POOH,working=workingNames.includes(npc),mode=working?'working':'roaming';
  const b=button(null,e=>{
   if(npc==='Лиса Даша')villagePresenceTalk();
   const open=()=>chooseVillageResident(npc);
   if(working){villageWalkStop();open();return;}
   villageRoamSync(npc,b);
   const at=e?.detail?villageRoamWhere(npc):null;   // out on a stroll: the player walks up to where the resident stops
   if(at)villageWalk([at[0]/24,at[1]/18+1.6],open,false);else villageGo([spot[0],spot[1]+1.6],open,e);
   villageRoamWait(npc,b);
  },'village-npc va');
  b.style.left=`${spot[0]}%`;b.style.top=`${spot[1]}%`;b.style.zIndex=String(selected?1050:villageDepth(spot[1]));
  if(!working){
   const r=villageRoam(npc,foot);if(selected)r.waiting=false;
   villageRoamApply(b,r,selected||r.waiting);villageVars(b,{'--td':`${idx*3.1%13}s`});
  }
  b.dataset.residentMode=mode;if(pooh)b.dataset.pooh=mode;
  b.dataset.villageNpc=npc;b.dataset.edge=spot[0]<8?'left':'';b.setAttribute('aria-pressed',String(selected));b.setAttribute('aria-controls','panel-content');b.setAttribute('aria-label',`${npc}${orders.length?` · есть просьба${ready?', можно доставить':''}`:''}`);
  const walker=el('span',null,'village-walker');walker.setAttribute('aria-hidden','true');
  walker.innerHTML=working?VILLAGE_CREW[VILLAGE_CREW_KEYS[VILLAGE_CREW_NAMES.indexOf(npc)]]:dressResident(npc,roamingArt);
  b.append(walker);
  if(!orders.length&&!selected){const thought=el('span',VILLAGE_LIFE[npc],'village-thought');thought.setAttribute('aria-hidden','true');b.append(thought);}
  if(selected){const label=el('span',null,'village-npc-name');label.append(el('b',npc));if(!quest){const max=Math.max(1,(S.catalog.market.rep_points?.length||4)-1),lv=Math.min(max,repInfo(npc).lv);label.append(el('i','♥'.repeat(lv)+'♡'.repeat(max-lv),'village-hearts'));}b.append(label);}
  if(orders.length||quest&&villageQuestPhase(npc)!=='done'){const need=orders.length?Object.keys(orders[0].needs||{})[0]:quest.item,mark=el('span',null,`village-order${ready?' is-ready':''}`);mark.setAttribute('aria-hidden','true');if(need)mark.append(icon(need));mark.append(el('b',orders.length>1?`×${orders.length}`:(ready?'✓':'!')));b.append(mark);}
  parts.push(b);}
 if(jack){
  const rider=button(null,e=>villageWalk([1176/24,605/18],()=>openHorsemanDialog(festivalHelpers()),!e.detail,'horseman'),'village-horseman');
  rider.dataset.villageHorseman='1';rider.dataset.qwCrumb='horseman-dialog';rider.setAttribute('aria-label','Джек — призрачный всадник. Бесплатный подарок');
  // a rider at the village figure scale (48-unit adult, rule «Фигурки на карте»): box 62×76.9 units, ground point (1138.6,580.6) kept
  rider.style.left=`${(1108.2/24).toFixed(3)}%`;rider.style.top=`${(508.7/18).toFixed(3)}%`;villageStand(rider,580.6);
  const art=el('img');art.src='/app/farm/assets/pumpkin-jack.svg';art.alt='';art.setAttribute('aria-hidden','true');rider.append(art);parts.push(rider);
 }
 // «Битва с Сантой» (FARM_SANTA_BATTLE.md §2): Дед Мороз, Снегурочка and the guests by the swan pond while the New Year lasts;
 // art, box and approach from scripts/art/village/santa_guests.js (build_village.py -> santa-guests.json)
 if(santaGuests){
  const guests=button(null,e=>villageWalk([1238.26/24,1174.63/18],()=>openSantaGame(),!e.detail,'santa-guests'),'village-santa-guests');
  guests.dataset.villageSanta='1';guests.setAttribute('aria-label','Дед Мороз, Снегурочка и гости — Санта с Крампусом. «Битва с Сантой»');
  guests.style.left=`${(1082.37/24).toFixed(3)}%`;guests.style.top=`${(1156.58/18).toFixed(3)}%`;guests.style.width=`${(144/24).toFixed(3)}%`;guests.style.height=`${(66/18).toFixed(3)}%`;villageStand(guests,1216.58);
  const art=el('img');art.src='/app/farm/assets/santa-guests.svg';art.alt='';art.setAttribute('aria-hidden','true');guests.append(art);parts.push(guests);
 }
 const hall=button(null,e=>villageGo([VILLAGE_HALL[0],VILLAGE_HALL[1]+3.6],()=>openVillageTownHall(),e),'village-townhall');hall.style.left=`${VILLAGE_HALL[0]}%`;hall.style.top=`${VILLAGE_HALL[1]}%`;hall.dataset.villageTownhall='townhall';hall.setAttribute('aria-label','Ратуша: фонд, содержание и украшения');hall.setAttribute('aria-controls','panel-content');hall.setAttribute('aria-pressed',String(villageSheet==='townhall'));hall.append(icon('friends'),el('span','Ратуша'));parts.push(hall);
 actors.replaceChildren(...parts);villageObserve(world);villageRoamDepth();
 if(focused)parts.find(b=>b.dataset?.villageNpc===focused||b.dataset?.villageTownhall===focused)?.focus({preventScroll:true});
 // HUD stays put while the world scrolls: way out, compass minimap, night sky.
 const back=button('На ферму',exitVillage,'secondary village-back'),sky=el('div',null,'village-sky');sky.setAttribute('aria-hidden','true');sky.append(el('i',null,'vs-stars'),el('i',null,'vs-moon'));
 const mini=button(null,e=>{if(!e.detail||!mini.getBoundingClientRect){villageCenter(villagePos,true);return;}const r=mini.getBoundingClientRect();villageCenter([(e.clientX-r.left)/r.width*100,(e.clientY-r.top)/r.height*100],true);},'village-minimap');mini.dataset.villageMinimap='1';mini.setAttribute('aria-label','Мини-карта деревни. Нажми, чтобы переместить камеру; по клавише камера вернётся к тебе.');
 const dot=(cls,pos,title)=>{const d=el('i',null,cls);d.style.left=`${pos[0]}%`;d.style.top=`${pos[1]}%`;if(title)d.title=title;mini.append(d);return d;};
 dot('vm-mark vm-hall',VILLAGE_HALL);dot('vm-mark vm-gate',VILLAGE_GATE);
 for(const npc of names){const spot=npcSpot(npc);if(spot)dot(`vm-mark vm-npc${villageOrders(npc).length?' has-order':''}`,spot,npc);}
 // the player's dot rides a map-sized track and the frame slides: `translate` in % of their own size, no layout per walking frame
 const frame=el('i',null,'vm-frame'),track=el('i',null,'vm-track');track.append(el('i',null,'vm-mark vm-player'));track.style.translate=`${villagePos[0]}% ${villagePos[1]}%`;mini.append(track,frame);villageMini={frame,player:track};
 hud.replaceChildren(sky,back,badge,mini);villageFrame();
}
function appendDashaAction(parent){
 const w=S.me?.wager;if(!own())return;
 const b=button('Играть с Дашей',openDashaGame,'qw-btn primary wide');b.dataset.openDasha='true';parent.append(b);
 if(!w)note('Загружаем условия игры…',parent);else if(!w.active&&!w.eligible)note(dashaReasonText(w.reason),parent);
 else if(w?.active)note('Твой раунд сохранён. Можно продолжить в любой момент.',parent);
}
function appendOlegAction(parent){
 const g=S.me?.oleg_game;if(!own())return;
 const b=button('Сыграть с Олегом',openOlegGame,'qw-btn primary wide');b.dataset.openOleg='true';parent.append(b);
 if(!g)note('Загружаем перезвон…',parent);
 else if(g.active)note(`Перезвон сохранён: мелодия ${(Number(g.active.round)||0)+1} из ${Number(g.active.rounds)||3}.`,parent);
 else if(g.rewarded_today)note('Награда за перезвон сегодня получена — можно играть просто так.',parent);
 else note(`Три мелодии на колокольчиках: +${fmt(g.next_reward?.coins||0)} мон. и +${fmt(g.next_reward?.xp||0)} опыта раз в день.`,parent);
 const budget=cashBonusText(g?.bonus_budget,fmt);if(budget)note(budget,parent);
}
function appendBallistaAction(parent){
 if(!own())return;
 const game=S.me?.village_games?.pukh_ballista;
 const action=button('Энергетос-баллиста',openBallistaGame,'qw-btn primary wide');action.dataset.openBallista='true';parent.append(action);
 if(!game)note('Загружаем баллисту…',parent);
 else if(game.locked)note(`Откроется на ${game.min_level} уровне.`,parent);
 else if(game.active)note('Доставка начата — можно продолжить.',parent);
 else note(`Зачётных доставок осталось: ${game.attempts_left} из 3.`,parent);
 const budget=cashBonusText(game?.bonus_budget,fmt);if(budget)note(budget,parent);
 if(game?.next_cash_reward!=null)note(`Доступная денежная премия сейчас: до ${fmt(game.next_cash_reward)} мон.`,parent);
}
function renderVillageResident(p){
 const spec=villageQuest(villageResident);
 if(spec){
  const npc=villageResident,phase=villageQuestPhase(npc),c=card(npc,'ЖИТЕЛЬ ДЕРЕВНИ');c.classList.add('village-resident');c.tabIndex=-1;c.dataset.villageFocus='resident';
  c.append(el('p',VILLAGE_VOICES[npc]?.[phase==='done'?1:0]||'', 'village-dialogue'));
  if(npc==='Лиса Даша')appendDashaAction(c);
  if(npc==='Петух Олег')appendOlegAction(c);
  if(npc==='Медведь Пух')appendBallistaAction(c);
  p.append(c);
  // A delivered request does not stay as a full card: one line on the resident card is enough (2026-12-11).
  if(phase==='done'){note(`«${spec.title}» — сделано. Новая просьба появится завтра.`,c);return;}
  const q=card(spec.title,phase==='active'?'Задание взято':'Новое задание','orders');
  // E11: goods and reward on the left, «Взять/Сдать задание» in its own column on the right — never over the text.
  const row=el('div',null,'qw-action-row quest-row'),info=el('div',null,'order-info');info.append(goods({[spec.item]:spec.qty},false));
  const reward=el('span',`+${fmt(spec.coins)} мон. · +${fmt(spec.xp)} опыта`,'reward');info.append(reward);row.append(info);q.append(row);
  if(phase==='available')row.append(button('Взять задание',()=>villageQuestAction(npc,'take'),'primary'));
  else if(phase==='active'){const ready=enough({[spec.item]:spec.qty});row.append(button('Сдать задание',()=>villageQuestAction(npc,'deliver'),'primary',!ready));if(!ready)note(`Не хватает: ${itemName(spec.item)} ×${fmt(spec.qty-stock(spec.item))}. Вырасти или приготовь на ферме.`,q);}
  p.append(q);return;
 }
 const npc=villageResident,r=repInfo(npc),c=card(npc,'ЖИТЕЛЬ ДЕРЕВНИ');c.classList.add('village-resident');c.tabIndex=-1;c.dataset.villageFocus='resident';
 if(npc==='Почтальон Ёж'){const news=button('Деревенский вестник',()=>openVillageBulletin('resident'),'qw-btn secondary wide');news.dataset.villageFocus='bulletin';c.append(news);}
 const voices=VILLAGE_VOICES[npc]||['Рады видеть тебя на площади.'];c.append(el('p',voiceFor(voices[Math.min(2,r.lv)]||voices[0]),'village-dialogue'),repBar(npc),el('h3','Любимые товары','subheading'),goods(Object.fromEntries(S.catalog.market.tastes[npc].map(id=>[id,1])),false));if(npc==='Лиса Даша')appendDashaAction(c);if(npc==='Петух Олег')appendOlegAction(c);if(npc==='Медведь Пух')appendBallistaAction(c);p.append(c);
 const orders=villageOrders(npc);p.append(el('h3','Просьбы сегодня','subheading'));if(!orders.length){note('Сейчас просьб нет. Загляни позже: новые заказы появляются на общей доске.',p);return;}
 for(const o of orders){const order=card(o.title,o.special?'Особая просьба':'Заказ с доски','orders'),coins=Math.floor(o.coins*(100+r.bonus)/100),xp=Math.floor(o.xp*(100+r.bonus)/100);order.append(goods(o.needs));const action=button('Доставить',()=>deliverVillageOrder(o.id),'primary',!enough(o.needs));action.dataset.villageFocus=`order:${o.id}`;const footer=el('div',null,'card-footer');footer.append(el('span',`+${fmt(coins)} мон. · +${fmt(xp)} опыта`,'reward'),action);order.append(footer);if(!enough(o.needs))note('Недостающие товары можно вырастить или приготовить на ферме.',order);p.append(order);}
}
function renderVillage(p){
 if(villageSheet==='bulletin'){heading('Деревенский вестник','ПОЧТА ДЕРЕВНИ');renderBulletin(p,S.me,now(),{el,card,note});return;}
 if(typeof CONSTR!=='undefined'&&(villageSheet==='rows'||String(villageSheet).startsWith('rows:')||String(villageSheet).startsWith('site:'))){CONSTR.render(p,villageSheet);return;}
 if(villageSheet==='halt'){renderVillageHalt(p);return;}
 if(villageSheet==='merchant'){heading('Лавка Сороки','ТЕЛЕЖКА НА РЫНКЕ');MERCH.renderShop(p,merchantView(),merchantHelpers());return;}
 if(villageSheet==='visitor'){const v=[...VILLAGE_VISITORS,...VILLAGE_EGGS].find(v=>v[0]===villageVisitor);if(v){heading(v[1],'ГОСТЬ ДЕРЕВНИ');const fig=VILLAGE_VISITOR_FIGURES[v[0]];let face=null;if(fig){face=el('span',null,'village-guest-portrait');face.setAttribute('aria-hidden','true');face.innerHTML=fig;}const c=card(fig?v[1]:`${v[2]} ${v[1]}`,'Сегодня в деревне',face);c.append(el('p',v[3],'village-dialogue'));const go=button(v[4],()=>selectTab(v[5]),'primary');c.append(go);note('Гости меняются каждый день. Своих заданий у них пока нет — они подсказывают, куда заглянуть.',c);p.append(c);return;}}
 if(villageSheet==='resident'&&villageResident){heading(villageResident,'НА ДЕРЕВЕНСКОЙ ПЛОЩАДИ');renderVillageResident(p);return;}if(villageSheet!=='townhall'){heading('Деревня','ЖИТЕЛИ И ОБЩАЯ ПЛОЩАДЬ');return;}heading('Ратуша','СЕЗОННЫЙ ПРАЗДНИК И ДЕЛА ФЕРМЫ');
 const e=eco();if(!e){note('Данные фонда пока недоступны. Обнови ферму.',p);return;}
 const seasonal=el('section',null,'card village-season');seasonal.append(el('strong','Сезонная подготовка праздника'));note('Помогаем вместе: флажки, цветы и угощения появляются по мере наполнения общего фонда. В новом сезоне подготовка начинается заново.',seasonal);
 const stage=villageStage();if(stage===null)note(e.fund_open?'Данные общего фонда пока недоступны. Обнови ферму.':`Фонд и этапы подготовки откроются с ${ECON().fund_level} уровня.`,seasonal);else{seasonal.append(meter(S.village.total,S.village.goal));note(`${fmt(S.village.total)} / ${fmt(S.village.goal)} мон. · этап ${stage+1} из 4`,seasonal);if(rushNote())note(rushNote(),seasonal);}p.append(seasonal);previousSeason(S.village?.previous,p);
 for(const [name,draw] of [['Фонд и праздник',fundCard],['Содержание фермы',upkeepCard],['Украшения фермы',decorShop]]){const details=el('details',null,'village-services');details.dataset.villageService=name;const summary=el('summary',name);summary.dataset.villageFocus=`service:${name}`;details.append(summary);draw(details,e);p.append(details);}
}

/* ---- r9 stage 15B: fields, special machinery and the top-down minigames (rules live on the server: qw_farm/fields.py) ---- */
function FC(){return S.catalog.fields;}
function fieldMachine(id){return S.me.field_machines?.[id];}
// The working width of a field machine (owner 2026-12-19): any width up to the machine's own. A narrow pass gets around rocks
// easily, a wide one ends the run sooner; the time rule gives every width the same seconds per move (fields.time_base).
function fieldWidth(id){const m=fieldMachine(id);if(!m)return 1;const w=(S.fieldWidth||{})[id]??m.use??m.tier;return Math.min(Math.max(1,w),m.tier);}
function fieldWidthPicker(machine,c){
 const m=fieldMachine(machine.id);if(!m||m.tier<2)return;
 const g=el('div',null,'qw-btn-group');g.setAttribute('role','group');g.setAttribute('aria-label',`Ширина: ${machine.name.toLowerCase()}`);
 for(let w=1;w<=m.tier;w++){const b=button(String(w),()=>{S.fieldWidth={...S.fieldWidth,[machine.id]:w};renderPanel();},'secondary');b.setAttribute('aria-label',`Ширина ${w}`);b.setAttribute('aria-pressed',String(w===fieldWidth(machine.id)));g.append(b);}
 c.append(el('p',`${machine.name}, ширина прохода в клетках. Узкий легче объезжает камни, широкий быстрее проходит поле. Время на каждый ход одинаковое.`,'note'),g);
}
function fieldPhase(f){
 if(f.run?.status==='auto')return 'auto';
 if(f.run?.status==='open')return 'open';
 if(f.state==='growing'&&f.crop.ready_at<=now())return 'ripe';
 return f.state;
}
function fieldStateText(ph){return {wild:'Дикое поле',ready:'Подготовлено под посев',growing:'Растёт',ripe:'Созрело',auto:'Автопилот в работе',open:'Машина в поле'}[ph]||ph;}
function pct1(permille){return (permille/10).toFixed(1).replace('.',',')+'%';}
function fieldCropList(){return FC().crops.map(id=>S.catalog.crops[id]).filter(Boolean);}
function fieldFuel(f){return FC().fuel*f.ha;}
function fieldAutoQ(f,F){return f?.run?.rules>=3?F.q_auto_full:F.q_auto;}
function fieldSprayBonus(q,F){return sprayBonus(q,{sprayBonusBase:F.spray_bonus_base,sprayBonusSpan:F.spray_bonus_span,sprayBonusMax:F.spray_bonus_max});}
function plantationArt(symbol,viewBox,cls,overlay=null){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('class',cls);
 svg.setAttribute('viewBox',viewBox);
 svg.setAttribute('preserveAspectRatio','xMidYMid slice');
 svg.setAttribute('aria-hidden','true');
 svg.setAttribute('focusable','false');
 // the overlay (the winter dome) shares the scene's viewBox and lies over it
 for(const id of [symbol,overlay].filter(Boolean)){
  const use=document.createElementNS(svg.namespaceURI,'use');
  use.setAttribute('href',`/app/farm/assets/plantations-art.svg?v=20261209-winter-dome#${id}`);
  svg.append(use);
 }
 return svg;
}

function plantationCard(h,P){
 const spec=P.cultures[h.crop];
 const [stage,status]={
  empty:['','Свободная земля'],
  young:['young','Саженцы растут'],
  growing:['adult','Созревает'],
  ready:['ripe','Урожай готов'],
  winter:['winter','Зимняя пауза']
 }[h.state];
 const c=card(`Гектар ${h.id}${h.dome?' · под куполом':''}`,spec?`${spec.name} · ${status}`:status,spec?.item||'home');
 c.dataset.plantationId=h.id;
 c.dataset.plantationState=h.state;
 if(h.dome)c.dataset.plantationDome='1';
 const winterNow=(S.me?.meadow_view||S.farm?.meadow_view)?.season==='winter';
 c.append(plantationArt(spec?`${h.crop}-${stage}`:'plantation-empty','0 0 640 370','plantation-scene',
  h.dome?(winterNow?'plantation-dome-winter':'plantation-dome'):null));
 const data={plantation:h.id,revision:h.revision};
 const actions=el('div',null,'qw-btn-stack plantation-actions');
 if(!spec){
  for(const [crop,culture] of Object.entries(P.cultures)){
   const b=button(`${culture.name} · ${fmt(culture.cost)} мон.`,()=>plantCulture(h,crop,culture,P),
    'qw-btn secondary',S.me.level<culture.level||S.me.coins<culture.cost);
   b.dataset.plantationCrop=crop;
   actions.append(b);
  }
  note('Выбери культуру для посадки.',c);
  domeOffer(h,P,c,actions);
 }else{
  const activeRun=h.run&&h.run.expires_at>now()?h.run:null;
  const manual=(label,op,kind='secondary')=>{
   const b=button(label,()=>startPlantationWork(h,op),`qw-btn ${kind} wide`);
   b.dataset.plantationWork=op;
   actions.append(b);
  };
  if(activeRun)manual(activeRun.op==='prune'?'Продолжить обрезку':'Продолжить сбор',activeRun.op,'primary');
  else if(h.state==='ready'&&P.manual_work)manual('Собрать вручную','harvest','primary');
  if(h.prune_ready&&!activeRun)manual('Обрезать кусты','prune');
  if(h.prune_remaining)note(`Обрезка · +15% к урожаю. Осталось сборов: ${h.prune_remaining}.`,c);
  if(h.humate)note(`Гумат внесён · +${h.humate}% к урожаю этого сезона.`,c);
  const vintage=S.me.plantation_vintage&&P.vintage?.crop===h.crop?S.me.plantation_vintage:null;
  if(h.state==='ready'){
   note(`Сбор бесплатный · качество ${P.auto_quality} %${vintage?` +${vintage.quality} % в праздник`:''}.`,c);
   const collect=button('Собрать бригадой',()=>command('plantation_auto',data),`qw-btn ${P.manual_work?'secondary':'primary'} wide`);
   collect.dataset.plantationAction='harvest';
   actions.append(collect);
  }else if(h.state==='winter'){
   const ready=displayDate(new Date(h.ready_at*1000),{dateStyle:'long',timeStyle:'short'});
   note(`Зимой рост останавливается. Урожай ожидается ${ready}.`,c);
  }else{
   const countdown=timer(h.ready_at);
   countdown.dataset.untilDone='Проверяем готовность…';
   updateTime(countdown);
   const line=el('p',null,'note');
   line.append('До сбора · ',countdown);
   c.append(line);
   if(sleepsBeforeHarvest(h,spec)){
    const ready=displayDate(new Date(h.ready_at*1000),{dateStyle:'long',timeStyle:'short'});
    note(`С 1 декабря до весны рост остановится. Урожай ожидается ${ready}.`,c);
   }
  }
  if(h.state!=='ready'&&!h.humate)humateOffer(h,P,actions);
  if(spec.winter_pause)domeOffer(h,P,c,actions);
  const uproot=button('Выкорчевать',()=>{
   const confirm=button('Да, выкорчевать',()=>{
    $('dialog').close();
    return command('uproot_plantation',data);
   },'qw-btn danger');
   confirm.dataset.plantationAction='confirm-uproot';
   modal(`Выкорчевать посадку на гектаре ${h.id}?`,
    'Гектар освободится для новой культуры. Текущая посадка и её урожай будут потеряны. Стоимость посадки не вернётся.',[confirm]);
  },'qw-btn danger');
  uproot.dataset.plantationAction='uproot';
  actions.append(uproot);
 }
 c.append(actions);
 return c;
}

// A growing hectare whose harvest falls after the coming winter start sleeps through it (outside a dome): the long countdown
// says why. The server's ready_at already counts the pause; this only names it.
function sleepsBeforeHarvest(h,spec){
 const winter=S.me?.plantation_winter;
 return !!(spec?.winter_pause&&!h.dome&&winter&&now()<winter[0]&&h.ready_at>winter[0]);
}

// A culture that sleeps in winter is planted only after a warning when its first harvest would not ripen before December:
// the planting waits for spring and the hectare pays the winter upkeep meanwhile.
function winterPlantingWarning(h,culture,P){
 const winter=S.me?.plantation_winter;
 if(!culture.winter_pause||h.dome||!winter)return '';
 const [start,end]=winter,at=now(),grow=culture.seconds*(culture.juvenile+1)/(S.speed||1);
 if(at>=end||at+grow<=start)return '';
 // The season edge is a Moscow calendar date (server winter_window), not a moment in the player's zone.
 const spring=new Date(end*1000).toLocaleDateString('ru-RU',{day:'numeric',month:'long',timeZone:'Europe/Moscow'});
 const upkeep=P.winter_upkeep!=null?` Пока посадка спит, гектар платит ${fmt(P.winter_upkeep)} монет в сутки.`:'';
 return (at>=start?`Сейчас зима: ${culture.name.toLowerCase()} начнёт расти только ${spring}.`
  :`${culture.name} не успеет дать первый урожай до зимы. С 1 декабря посадка уснёт и продолжит расти ${spring}.`)+upkeep;
}

function plantCulture(h,crop,culture,P){
 const data={plantation:h.id,revision:h.revision,crop},warning=winterPlantingWarning(h,culture,P);
 if(!warning)return command('plant_plantation',data);
 const confirm=button('Всё равно посадить',()=>{
  $('dialog').close();
  return command('plant_plantation',data);
 },'qw-btn primary');
 confirm.dataset.plantationAction='confirm-plant';
 modal(`Посадить: ${culture.name.toLowerCase()}?`,warning,[confirm]);
}

// Humate on a growing season: a fixed number of units per hectare, +N% to this season's harvest, once a season.
// No workshop makes humate yet (the fertilizer plant of FARM_FERTILIZERS is not built), so the offer shows only to a farm
// that already holds some: a button that can never light up is a promise the game cannot keep.
function humateOffer(h,P,actions){
 const H=P.humate;
 const have=H?S.me.inventory?.[H.item]||0:0,short=have<(H?.per_hectare||0);
 if(!H||!have)return;
 const b=button(`Подкормить гуматом · ${H.per_hectare} шт.`,()=>command('fertilize_plantation',{plantation:h.id,revision:h.revision}),'qw-btn secondary wide',short);
 b.dataset.plantationAction='humate';
 actions.append(b,el('p',`+${H.bonus}% к урожаю этого сезона. На складе: ${fmt(have)}${short?` · нужно ${H.per_hectare}`:''}.`,'qw-btn-hint'));
}

// Winter dome over one hectare: offered only once the farm knows the whole blueprint (S.me.winter_dome).
function domeOffer(h,P,c,actions){
 const offer=S.me.winter_dome;
 if(h.dome||!offer)return;
 const wood=offer.goods.wood||0,have=S.me.inventory?.wood||0;
 const short=[S.me.coins<offer.cost?`${fmt(offer.cost-S.me.coins)} мон.`:'',have<wood?`${fmt(wood-have)} древесины`:''].filter(Boolean);
 note(`Зимний купол · ${fmt(offer.cost)} мон. и ${fmt(wood)} древесины. Под ним виноград и хлопчатник растут и зимой.`,c);
 if(short.length)note(`Не хватает: ${short.join(', ')}.`,c);
 const b=button('Поставить купол',()=>{
  const confirm=button('Поставить',()=>{
   $('dialog').close();
   return command('build_dome',{plantation:h.id,revision:h.revision});
  },'qw-btn primary');
  confirm.dataset.plantationAction='confirm-dome';
  modal(`Поставить купол над гектаром ${h.id}?`,
   `Купол останется на гектаре и после выкорчёвки. Посадка под ним не засыпает на зиму, а виноград и хлопчатник зимой платят полное содержание. Цена · ${fmt(offer.cost)} мон. и ${fmt(wood)} древесины.`,[confirm]);
 },'qw-btn secondary wide',short.length>0);
 b.dataset.plantationAction='dome';
 actions.append(b);
}

async function startPlantationWork(h,op){
 if(S.fieldGame)return;
 const current=()=>(S.me?.plantations||[]).find(x=>x.id===h.id);
 if(!h.run||h.run.expires_at<=now()){
  if(!await command('plantation_start',{plantation:h.id,revision:h.revision,op}))return;
 }
 const run=current()?.run;
 if(!run||run.op!==op||run.expires_at<=now()||S.fieldGame)return;
 const spec=S.catalog.plantations.cultures[h.crop];
 S.fieldGame={};syncScenePause();
 try{
  S.fieldGame=openPlantationGame({run,serverNow:now,currentRun:()=>current()?.run,
   title:`${op==='prune'?'Обрезка':'Ручной сбор'} · ${spec.name}`,
   itemIcon:(item=spec.item)=>icon(item),
   finish:path=>command('plantation_finish',{plantation:h.id,run:run.id,path}),
   onClose:()=>{S.fieldGame=null;syncScenePause();navPop('minigame');if(S.tab==='plantations'){renderPanel();document.querySelector(`[data-plantation-id="${h.id}"] button`)?.focus({preventScroll:true});}}});
  navPush('minigame',()=>S.fieldGame?.requestClose?.()??true);
 }catch(error){S.fieldGame=null;syncScenePause();throw error;}
}

function renderPlantations(p){
 heading('Плантации','ЗА ОКОЛИЦЕЙ');
 const P=S.catalog.plantations;
 if(!P){note('Плантации пока недоступны.',p);return;}
 const panel=el('div',null,'plantations-panel'),mine=S.me.plantations||[],next=NAV.nextPlantationStep(P.steps,mine.length);
 p.append(panel);
 note('На каждом гектаре растёт одна многолетняя культура. После сбора начинается новый сезон.',panel);
 const vintage=S.me.plantation_vintage;
 if(vintage){
  const until=new Date(vintage.ends_at*1000-1).toLocaleDateString('ru-RU',{day:'numeric',month:'long',timeZone:'Europe/Moscow'});
  const fest=card('Праздник сбора винограда',`До ${until} включительно`,'grape');
  fest.dataset.plantationVintage='1';
  note(`Виноград в эти дни собирается с качеством +${vintage.quality} %.`+(vintage.got?` «${vintage.gift}» уже в коллекции праздников.`:` Первый сбор подарит «${vintage.gift}».`),fest);
  panel.append(fest);
 }
 const sleepers=Object.values(P.cultures).filter(c=>c.winter_pause).map(c=>c.name.toLowerCase());
 if(P.winter_upkeep!=null&&sleepers.length)note(`С 1 декабря по 1 марта ${sleepers.join(' и ')} спят. Содержание спящего гектара — ${fmt(P.winter_upkeep)} монет в сутки.`,panel);
 if(mine.length){
  panel.append(el('h3',`Мои плантации · ${mine.length} га`,'subheading'));
  for(const h of mine)panel.append(plantationCard(h,P));
 }else note('Начни с покупки земли под первый гектар.',panel);
 if(!next)return;
 const locked=S.me.level<next.level;
 const c=card(`Купить землю · +${next.ha} га`,`С ${next.level} уровня · ${fmt(next.cost)} монет`,'home');
 note(`Содержание одного гектара · ${fmt(P.upkeep)} монет в сутки.`,c);
 if(locked)note(`Текущий уровень · ${S.me.level}.`,c);
 else if(S.me.coins<next.cost)note(`Не хватает ${fmt(next.cost-S.me.coins)} монет.`,c);
 const buy=button(`Купить за ${fmt(next.cost)} монет`,()=>command('buy_plantation',{step:next.id}),
  'qw-btn primary wide',locked||S.me.coins<next.cost);
 buy.dataset.plantationStep=next.id;
 c.append(buy);
 panel.append(c);
}

function renderFields(p){
 heading('Поля','ЗА ОКОЛИЦЕЙ');
 const F=FC();
 if(!F){note('Поля пока недоступны. Обнови ферму.',p);return;}
 if(S.me.level<F.min_level){
  const c=card(`Откроется на ${F.min_level} уровне`,`Сейчас у тебя ${S.me.level} уровень`,'tractor');
  c.append(el('p','За околицей ждут большие поля от гектара. Купишь культиватор, сеялку, комбайн и опрыскиватель, '+gf('будешь водить их сам или доверишь автопилоту.','будешь водить их сама или доверишь автопилоту.','водить их можно вручную или доверить автопилоту.')+'','note'),meter(S.me.level,F.min_level));
  p.append(c);return;
 }
 note('Поле проходит цикл: дикое → культивация → посев → рост → обработка (по желанию) → уборка. Каждую операцию можно '+gf('проехать самому','проехать самой','проехать вручную')+' (качество до 125%) или отдать автопилоту (90%). Маршрут проверяет сервер.',p);
 note('Если заходишь раз в сутки, на полях окупаются культуры со сроком роста около 24 часов.',p);
 p.append(el('h3','Мои поля','subheading'));
 const mine=S.me.fields||[];
 if(!mine.length)note('Полей пока нет — купи первое ниже.',p);
 for(const f of mine)p.append(fieldCard(f));
 p.append(el('h3','Техника','subheading'));
 for(const m of Object.values(F.machines))p.append(machineCard(m));
 p.append(el('h3','Купить поле','subheading'));
 const owned=new Set(mine.map(f=>f.step));
 for(const st of F.steps){
  if(owned.has(st.step))continue;
  const c=card(`Поле ${st.ha} га`,`С ${st.level} уровня · ${fmt(st.cost)} монет`,'wheat');
  note(`Сетка ${F.w} × ${F.w*st.ha}. Содержание — ${fmt(F.upkeep*st.ha)} монет в сутки.`,c);
  if(S.me.level<st.level)note(`Откроется на ${st.level} уровне.`,c);
  c.append(button(`Купить за ${fmt(st.cost)} монет`,()=>command('buy_field',{step:st.step}),'primary wide',S.me.level<st.level||S.me.coins<st.cost));
  p.append(c);
 }
}
function machineCard(m){
 const own1=fieldMachine(m.id),tier=own1?.tier||0,max=m.costs.length;
 const c=card(m.name,tier?`Ширина захвата ${tier} из ${max}`:'Не куплена',m.icon);
 note(m.description,c);
 if(tier>=max){note('Максимальная ширина захвата.',c);return c;}
 const lv=m.levels[tier],cost=m.costs[tier];
 if(S.me.level<lv)note(`Откроется на ${lv} уровне.`,c);
 c.append(button(tier?`Улучшить до ширины ${tier+1} — ${fmt(cost)} монет`:`Купить — ${fmt(cost)} монет`,()=>command(tier?'upgrade_machine':'buy_machine',{machine:m.id}),tier?'light wide':'primary wide',S.me.level<lv||S.me.coins<cost));
 return c;
}
function fieldCard(f){
 const F=FC(),ph=fieldPhase(f),c=card(`Поле ${f.ha} га`,fieldStateText(ph),'wheat');
 c.dataset.field=f.id;
 const fuel=fieldFuel(f),opOf={wild:'cultivate',ready:'sow',ripe:'harvest'}[ph],spec=opOf&&F.ops[opOf],machine=spec&&F.machines[spec.machine],have=machine&&fieldMachine(machine.id);
 if(ph==='open'){
  const row=el('p',null,'note');row.append('Машина в поле, осталось ',timer(f.run.expires_at),'. Потом работу закончит автопилот.');c.append(row);
  c.append(button('Продолжить за рулём',()=>launchField(f),'primary wide'),button(`Автопилот: качество ${pct1(fieldAutoQ(f,F))}`,()=>command('field_finish',{field:f.id,run:f.run.id,path:null}),'secondary wide'));
  cancelSowButton(f,c);
 }else if(ph==='auto'){
  const row=el('p',null,'note');row.append('Автопилот закончит через ',timer(f.run.done_at),` (качество ${pct1(fieldAutoQ(f,F))}).`);c.append(row);
  cancelSowButton(f,c);
 }else if(ph==='growing'){
  const cr=S.catalog.crops[f.crop.id],row=el('p',null,'note');row.append(`${cr?.name||f.crop.id}: созреет через `,timer(f.crop.ready_at),`. Качество посева ${pct1(f.crop.q_sow)}.`);c.append(row);
  cancelSowButton(f,c);
 }else if(opOf){
  if(!have)note(`Нужна машина: ${machine.name}. Купи её ниже.`,c);
  else fieldWidthPicker(machine,c);
  if(ph==='wild'){
   note(`Культивация срезает сорняки: чем чище работа, тем быстрее растёт урожай (до −${F.grow_cut/10}% времени). Топливо — ${fmt(fuel)} монет.`,c);
   c.append(button(`Культивировать — ${fmt(fuel)} монет`,()=>startFieldOp(f,'cultivate'),'primary wide',!have||S.me.coins<fuel));
  }else if(ph==='ready'){
   const crops=fieldCropList().filter(x=>x.level<=S.me.level);
   S.fieldCrop=S.fieldCrop||{};
   if(!crops.length)note('Для полей пока нет открытых культур.',c);
   else{
    let cur=crops.find(x=>x.id===S.fieldCrop[f.id])||crops[0];
    const sel=el('select');sel.setAttribute('aria-label','Культура для посева');
    for(const x of crops){const o=el('option',x.name);o.value=x.id;sel.append(o);}
    sel.value=cur.id;
    const info=el('p',null,'note'),go=button('',()=>startFieldOp(f,'sow',sel.value),'primary wide');
    const upd=()=>{cur=crops.find(x=>x.id===sel.value)||crops[0];S.fieldCrop[f.id]=cur.id;const seeds=cur.cost*F.seed_mult*f.ha,secs=Math.max(cur.seconds,F.min_grow)*growthPermille(f.q_cult)/1000;
     info.textContent=`Семена ${fmt(seeds)} + топливо ${fmt(fuel)} монет. Растёт ${duration(secs)}. Культивация: качество ${pct1(f.q_cult)}.`;
     go.textContent=`Сеять — ${fmt(seeds+fuel)} монет`;go.disabled=!have||S.me.coins<seeds+fuel;};
    sel.onchange=upd;upd();c.append(sel,info,go);
   }
  }else{
   const cr=S.catalog.crops[f.crop.id],full=F.field_rules>=3;
   const qAuto=full?F.q_auto_full:F.q_auto,qMax=full?F.q_base_full+F.q_span_full:F.q_base+F.q_span;
   const spray=fieldSprayBonus(f.crop.q_spray,F);
   const qty=yieldQty(f.crop.base,f.crop.q_sow,qAuto,spray),best=yieldQty(f.crop.base,f.crop.q_sow,qMax,spray);
   note(`${cr?.name||f.crop.id}: примерно ${fmt(qty)} шт. на автопилоте, до ${fmt(best)} за рулём.${f.crop.q_spray?` Обработка: +${((spray-1000)/10).toFixed(1).replace('.',',')}% к урожаю.`:''} Топливо — ${fmt(fuel)} монет за операцию.`,c);
   if(!f.crop.q_spray){
    const sprayer=F.machines.sprayer,sprayHave=sprayer&&fieldMachine(sprayer.id);
    if(!sprayHave)note('Опрыскиватель не куплен — обработка недоступна.',c);
    else{fieldWidthPicker(sprayer,c);c.append(button(`Опрыскать — ${fmt(fuel)} монет`,()=>startFieldOp(f,'spray'),'secondary wide',S.me.coins<fuel));}
   }
   c.append(button(`Убирать — ${fmt(fuel)} монет`,()=>startFieldOp(f,'harvest'),'primary wide',!have||S.me.coins<fuel));
  }
 }
 return c;
}
// «Отменить посев» (E27 F4): the first minute of an unfinished sowing run or of a freshly sown crop; the server returns seeds and fuel in full.
function cancelSowButton(f,c){
 const info=REFUND.cancelSowing(S.catalog,f,now());
 if(!info)return;
 const b=button('',()=>command(...REFUND.cancelCommand(f)),'light wide field-cancel');
 const left=el('span','');left.dataset.until=String(now()+Math.max(0,info.left));left.dataset.untilDone='0 с';
 b.append('Отменить посев · ',left);updateTime(left);
 b.title=`Семена и топливо вернутся полностью: +${fmt(info.refund)} монет. Отмена доступна первую минуту.`;
 c.append(b,el('p',`Ошибся с культурой? В первую минуту посев отменяется: вернутся семена и топливо, +${fmt(info.refund)} монет.`,'note'));
}
async function startFieldOp(f,op,crop=''){
 const F=FC(),id=F.ops[op].machine;
 const ok=await command('field_start',{field:f.id,op,crop,revision:f.revision,width:fieldWidth(id)});
 if(!ok)return;
 const nf=(S.me.fields||[]).find(x=>x.id===f.id);
 if(nf?.run?.status==='open')launchField(nf);
}
async function startTrip(route,guideId,play){
 const ok=await command('start_trip',{route:route.id,guide:guideId});
 if(!ok||!play)return;
 const trip=S.me.trips.filter(t=>!t.guide&&t.route===route.id&&t.game?.state==='open').pop();
 if(trip)launchTripGame(trip);
}
function launchTripGame(trip){
 if(S.fieldGame||!canPlay(trip,now()))return;
 const id=trip.id;
 S.fieldGame={};syncScenePause();
 try{S.fieldGame=openTripGame({trip,route:S.catalog.routes[trip.route],rules:S.catalog.trip_games,serverNow:now,itemName,timeText,
  inventory:{...(S.me.inventory||{})},journal:{...(S.me.fish_journal||{})},
  onFinish:log=>command('trip_play',{trip:id,log}),icon:id=>icon(id),
  onMove:(bundle,col)=>command('pack_move',{trip:id,bundle,col},trip.partner),refresh:()=>refresh({render:false}),
  tripNow:()=>(S.me.trips||[]).find(t=>t.id===id)||null,
  look:S.form==='f'?'f':'m',
  onClose:()=>{S.fieldGame=null;syncScenePause();navPop('minigame');if(['forest','lake','expeditions'].includes(S.tab))renderPanel();}});
  navPush('minigame',()=>S.fieldGame?.requestClose?.()??true);
 }catch(e){S.fieldGame=null;syncScenePause();throw e;}
}
function launchField(f){
 if(S.fieldGame||!f.run||f.run.status!=='open')return;
 const run=f.run,id=f.id,crop=f.crop?{...f.crop}:null;
 S.fieldGame={};syncScenePause();
 try{S.fieldGame=openFieldGame({field:f,run,cfg:FC(),speed:S.speed,serverNow:now,timeText,itemName,g:gf,cropSnapshot:crop,
  onFinish:path=>command('field_finish',{field:id,run:run.id,path}),
  fieldNow:()=>(S.me.fields||[]).find(x=>x.id===id)||null,
  onClose:()=>{S.fieldGame=null;syncScenePause();navPop('minigame');if(S.tab==='fields')renderPanel();}});
  navPush('minigame',()=>S.fieldGame?.requestClose?.()??true);
 }catch(e){S.fieldGame=null;syncScenePause();throw e;}
}
