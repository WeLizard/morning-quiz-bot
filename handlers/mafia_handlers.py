"""Telegram presentation adapter for the shared Night City application service."""

from datetime import datetime, timezone
from html import escape
import logging
import math
import os
import time
from zoneinfo import ZoneInfo

from telegram import InputPollOption, InlineKeyboardButton as Button, InlineKeyboardMarkup, Poll, ReplyParameters, Update
from telegram.error import BadRequest, ChatMigrated, Forbidden, RetryAfter, TelegramError
from telegram.ext import CallbackQueryHandler, CommandHandler

from application.mafia import MafiaApplicationService
from domain.night_case_time import moment_name
from handlers.night_group_handlers import errand_lines, errand_url, render_talk
from handlers.night_survey_handlers import render_invitation
from modules.mini_app_launch import direct_mafia_link, direct_photo_link, room_url
from modules.telegram_menu import acknowledge, card
from storage.repositories import OperationalRepository

logger = logging.getLogger(__name__)


def command_id(query):
    value = getattr(query, 'id', None)
    return f'tg:{value}' if value else None


ROOM_PHASE_LINES = {
    'night': 'наступила ночь — загляни в партию.',
    'day': 'наступил день — время обсуждения.',
    'voting': 'открыто голосование — отдай свой голос.',
    'finished': 'партия завершена — итоги за столом.',
}


# «Ночной город» case nudges (application/night_case_nudges.py): public facts only.
NIGHT_NUDGE_LINES = {
    'start': 'дело началось. Переверни карту — узнай свою роль.',
    'window': '{moment} У тебя {count}.{next}',
    'final_hearing': '{moment} Это развязка: назови виновного.{ends}',
    'hearing': 'у камина слушание, обвиняют: {suspect}.{votes}',
    'whisper': 'тебе шепнули. Прочитать можно в деле.',
    'letter': 'тебе пришло письмо.',
    'final': 'дело закрыто. Итог и «кто был кем» — в деле.',
    'called': 'к тебе обратились в «Гостиной»: {by}. Прочитать и ответить можно в деле.',
    'invite': '{by} зовёт тебя. «{text}»\nГде: {place}. Разговор стоит одно действие.',
    'find': 'на столе новая находка, её показывает {by}.',
    'moves': 'у тебя остались действия. Если их не потратить, {closing} они пропадут.',
}
# How the hearing that has just closed ended: with the message about the window that opens then, in private and in the group.
NIGHT_VERDICT_LINES = {
    'wrong': '⚖️ Слушание закончилось, обвиняли: {suspect}. Стол ошибся, этот герой выбывает из дела.',
    'cancelled': '⚖️ Слушание не состоялось, обвиняли: {suspect}.',
    'none': '⚖️ Слушание закончилось, обвиняли: {suspect}. Обвинение не подтвердилось.',
}
# Added to the 'window' line of a player who missed the last windows (application/night_case_nudges.py absence).
NIGHT_ABSENCE_LINES = {
    'fog': 'В прошлый раз тебя в доме не было. Не зайдёшь и сейчас — твой герой уйдёт в тень: на вопросы за него ответит ИИ, пока ты не вернёшься.',
    'hidden': 'Твой герой в тени: тебя давно не было, и на вопросы за него отвечает ИИ. Зайди в дело — и он снова твой. Так можно в любой день до развязки.',
    # Only in parties started before 2026-12-23: by their rule four missed windows give the hero to the host.
    'last': '⚠️ Это последний раз, когда ещё можно вернуться. Не зайдёшь — героя насовсем заберёт ведущий.',
}


# Open summaries in the company's group (owner decision В11): no names of roles, no secrets, no ending text
# (the ending of a case gives its answer away to anyone in the group who has not played it yet).
NIGHT_GROUP_LINES = {
    'start': 'Дело началось. Роль каждого у меня в личных сообщениях.',
    'reminder': 'Напоминаю про задания: у каждого своё, и все они в личных сообщениях со мной, а не здесь.',
    'window': '{moment} У каждого {count}.{next}',
    'final_hearing': '{moment} Это развязка: пора назвать виновного.{ends}',
    'hearing': 'У камина слушание, обвиняют: {suspect}.{votes}',
    'final': 'Дело закрыто: {result}. Кто был кем — в деле.',
}
NIGHT_GROUP_RESULTS = {
    'solved': 'дело раскрыто, доказательства сошлись',
    'shadow_framed': 'обвинили не того, Тень ушла от ответа',
    'no_investigators': 'расследовать стало некому',
    'unresolved': 'метель кончилась раньше, чем стол договорился',
    'forgotten': 'партию оставили без выводов',
}
MONTHS = ('января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря')
DOSSIER_PAGES = {'r': 'Роль', 's': 'Тайна', 'g': 'Цель'}
DOSSIER_CALLBACK = 'ncd'


def _night_title(payload: dict) -> str:
    title = f'🌒 <b>{escape(str(payload.get("case_title") or "Ночной город"))}</b>'
    if payload.get('room_title'):
        title += ' · ' + escape(str(payload['room_title']))
    return title


def _closing(payload: dict) -> str:
    """«19:00 по Москве»: when the actions of now are gone and the new ones come; '' in a message queued before 2026-12-25."""
    return _clock(payload, 'closes_at')


def _clock(payload: dict, key: str, *, day: bool = False) -> str:
    try:
        at = datetime.fromisoformat(str(payload[key]).replace('Z', '+00:00')).astimezone(ZoneInfo(payload['timezone']))
    except (KeyError, ValueError):
        return ''
    return f'{at:%H:%M}' + (f' {at.day} {MONTHS[at.month - 1]}' if day else '') + (' по Москве' if payload['timezone'] == 'Europe/Moscow' else '')


def _line_values(payload: dict) -> dict:
    """What the lines of the messages are filled with."""
    values = {key: escape(str(payload.get(key, ''))) for key in ('suspect', 'by', 'text', 'place')}
    count, closing, moment = payload.get('actions'), _closing(payload), payload.get('moment')
    votes = _clock(payload, 'votes_until', day=True)
    name = moment_name(moment) if moment else 'дело идёт дальше'      # queued before 2026-12-30
    count = f'снова {count} {"действие" if count == 1 else "действия" if count in (2, 3, 4) else "действий"}' if type(count) is int else 'снова есть действия'
    last = payload.get('window_idx') == payload.get('window_count')
    return {**values, 'closing': f'в {closing}' if closing else 'скоро', 'count': count, 'moment': name[0].upper() + name[1:] + ('. Все управились раньше, идём дальше.' if moment and moment.get('again') else '.'),
            'next': f' Новые придут в {closing}.' if closing and not last else '', 'ends': f' Дело закроется в {closing}.' if closing else '',
            'votes': f' Голосовать можно до {votes}, а если все управятся раньше, решится раньше.' if votes else ' Голос ждут в деле.'}


def _verdict(payload: dict) -> list[str]:
    verdict = payload.get('verdict') if payload.get('event') == 'window' else None
    line = NIGHT_VERDICT_LINES.get(verdict.get('outcome')) if isinstance(verdict, dict) else None
    return [line.format(suspect=escape(str(verdict.get('suspect', ''))))] if line else []


def render_night_nudge(payload: dict, *, url: str | None = None, item_id: str | None = None):
    """Private nudge about a «Ночной город» case. Never a clue or the text of a message.

    The start nudge of a player may carry their own «Досье» (role, secret, goal; owner decision В12): it is
    sent only to that player, in their private chat, and is paged by the buttons «Роль / Тайна / Цель».
    """
    event = payload.get('event')
    line = NIGHT_NUDGE_LINES.get('final_hearing' if event == 'window' and payload.get('final_hearing') else event)
    if line is None:
        return None
    if event == 'start' and item_id and isinstance(payload.get('dossier'), dict):
        return render_night_dossier(payload, 'r', url=url, item_id=item_id)
    values = _line_values(payload)
    rows = [[Button('Открыть дело', url=url)]] if url else []
    warning = NIGHT_ABSENCE_LINES.get(payload.get('absence')) if event == 'window' else None
    parts = [f'{_night_title(payload)}\n{line.format(**values)}', *_verdict(payload)]
    if event == 'window' and isinstance(payload.get('task'), dict):
        parts.append('\n'.join(errand_lines(payload['task'])))
    if event == 'window' and payload.get('vote'):
        parts.append(f'⚖️ Слушание ещё идёт, обвиняют: {escape(str(payload["vote"]))}. Твоего голоса пока нет, а решится всё{f" в {_closing(payload)}" if _closing(payload) else " совсем скоро"}.')
    return '\n\n'.join([*parts, *([warning] if warning else [])]), rows


def render_night_group(payload: dict, *, url: str | None = None, errands: str | None = None):
    """An open summary for the company's group. Public facts only, the same ones the case shows everyone.

    ``errands`` opens the private chat with the bot: the errands of the window are there, here is only its open question."""
    event = payload.get('event')
    line = NIGHT_GROUP_LINES.get('final_hearing' if event == 'window' and payload.get('final_hearing') else event)
    if line is None:
        return None
    values = _line_values(payload)
    values['result'] = NIGHT_GROUP_RESULTS.get(payload.get('final_code'), 'итог — в деле')
    rows = [[Button('Открыть дело', url=url)]] if url else []
    text = f'{_night_title(payload)}\n{line.format(**values)}' + (f' Неистраченные действия пропадут в {_closing(payload)}.' if event == 'reminder' and _closing(payload) else '')
    text = '\n\n'.join([text, *_verdict(payload)])
    if payload.get('question'):
        text += f'\n\n🔎 Выясняем: <b>{escape(str(payload["question"]))}</b>'
        text += '' if event == 'reminder' else '\nЗадания разослал в личные сообщения: у каждого своё.'
        if errands:
            text += '\nПрочитать своё можно по кнопке «Моё задание».'
            rows.insert(0, [Button('Моё задание', url=errands)])
    return text, rows


def render_night_dossier(payload: dict, page: str, *, url: str | None, item_id: str):
    """One page of the private «Досье» card: role and side, secrets, or goal."""
    card = payload['dossier']
    lines = [_night_title(payload), 'Дело началось. Это твоё досье — никому его не показывай.', '']
    if page == 's':
        lines.append('<b>Тайна</b>')
        lines.extend(f'• {escape(text)}' for text in card.get('secrets') or [] if text)
        if not card.get('secrets'):
            lines.append('Тайн у тебя нет.')
        if card.get('shadow'):
            lines.extend(['', 'Как всё было на самом деле — в деле, во вкладке «Досье».'])
    elif page == 'g':
        lines.append('<b>Цель</b>')
        lines.append(escape(card.get('goal') or 'Цель — в деле.'))
        if card.get('criteria'):
            lines.extend(['', f'<i>Засчитают, если: {escape(card["criteria"])}</i>'])
    else:
        page = 'r'
        head = f'<b>Роль: {escape(card.get("title") or "—")}</b>'
        if card.get('age'):
            head += f', {card["age"]}'
        lines.extend([head, escape(card.get('side') or '')])
        if card.get('bio'):
            lines.extend(['', escape(card['bio'])])
        if isinstance(payload.get('task'), dict):
            lines.extend(['', *errand_lines(payload['task'])])
        if type(payload.get('actions')) is int and _closing(payload):
            lines.extend(['', f'Действий у тебя сейчас: {payload["actions"]}. Новые придут в {_closing(payload)}, я напишу сюда.'])
    tabs = [Button(('· ' + name + ' ·') if key == page else name, callback_data=f'{DOSSIER_CALLBACK}:{item_id}:{key}')
            for key, name in DOSSIER_PAGES.items()]
    rows = [tabs] + ([[Button('Открыть дело', url=url)]] if url else [])
    return '\n'.join(lines), rows


def render_room_phase(payload: dict, *, url: str | None = None):
    """Private phase nudge for a room game. Public facts only: never roles, targets or votes."""
    status = payload.get('status')
    line = ROOM_PHASE_LINES.get(status)
    if line is None:
        return None
    title = escape(str(payload.get('room_title') or 'комната'))
    text = f'🌒 <b>Ночной город</b> · {title}: {line}'
    rows = [[Button('Открыть партию', url=url)]] if url else []
    return text, rows


def render_classic_result(result: dict) -> str:
    players = result.get('players') or []
    lines = [
        '🏁 <b>Викторина завершена</b>',
        f'Вопросов: {int(result.get("question_count") or 0)}',
    ]
    if not players:
        lines.extend(['', 'Пока без ответов — следующий раунд всё изменит.'])
        return '\n'.join(lines)
    lines.extend(['', '<b>Итоги</b>'])
    for place, player in enumerate(players[:10], 1):
        lines.append(
            f'{place}. {escape(str(player["name"]))} — '
            f'{escape(str(player["points"]))} баллов · '
            f'{int(player["correct"])} верных'
        )
    return '\n'.join(lines)


def render_lobby(lobby: dict | None, *, mini_url: str | None = None):
    """Return a group-safe Telegram card without per-player secrets."""
    if lobby is None:
        text = (
            '🌒 <b>Ночной город</b>\n\n'
            'Стол ещё не собран. Первый участник станет ведущим лобби.'
        )
        rows = [[Button('Сесть за стол', callback_data='mafia:join', style='primary')]]
    else:
        active = lobby['status'] != 'lobby'
        players = '\n'.join(
            f'{("◉" if player.get("alive", True) else "×") if active else ("✅" if player["ready"] else "○")} '
            f'{escape(player["name"])}'
            for player in lobby['players']
        )
        text = f'🌒 <b>Ночной город</b> · {len(lobby["players"])} из 12\n\n{players}'
        status = lobby['status']
        revision = lobby['revision']
        if status == 'night':
            text += (
                f'\n\n<b>Ночь {lobby.get("round", 1)}.</b> Город засыпает. '
                'Тайные роли делают выбор в личной карточке.'
            )
            rows = [[Button('Узнать роль и сделать ход', callback_data='mafia:role', style='primary')]]
            if lobby.get('can_advance'):
                rows.append([Button('Объявить итоги ночи', callback_data=f'mafia:advance:{revision}', style='success')])
        elif status == 'day':
            text += f'\n\n<b>День {lobby.get("round", 1)}.</b> Обсудите события и подозреваемых.'
            rows = [[Button('Моя карточка', callback_data='mafia:role')]]
            if lobby.get('can_advance'):
                rows.append([Button('Открыть голосование', callback_data=f'mafia:advance:{revision}', style='primary')])
        elif status == 'voting':
            text += (
                f'\n\n<b>Голосование.</b> Голоса: '
                f'<b>{lobby.get("votes_cast", 0)}/{lobby.get("votes_needed", 0)}</b>. '
                'Выбор делается в личной карточке.'
            )
            rows = [[Button('Открыть бюллетень', callback_data='mafia:role', style='primary')]]
            if lobby.get('can_advance'):
                rows.append([Button('Подвести итоги', callback_data=f'mafia:advance:{revision}', style='success')])
        elif status == 'finished':
            winner = ('Город победил — мафия раскрыта.' if lobby.get('winner') == 'citizens'
                      else 'Стол опустел: несколько раундов подряд никто не играл.' if lobby.get('abandoned')
                      else 'Мафия подчинила Ночной город.')
            text += f'\n\n<b>Дело закрыто.</b> {winner}'
            rows = ([[Button('Собрать реванш', callback_data=f'mafia:restart:{revision}', style='primary')]]
                    if lobby.get('is_host') else [])
        else:
            ready = sum(player['ready'] for player in lobby['players'])
            text += f'\n\nГотовы: <b>{ready}/{len(lobby["players"])}</b>. Для старта нужно минимум 4.'
            rows = [
                [Button('Сесть за стол', callback_data='mafia:join')],
                [Button('Я готов', callback_data=f'mafia:ready:1:{revision}', style='success'),
                 Button('Не готов', callback_data=f'mafia:ready:0:{revision}')],
            ]
            if lobby['can_start']:
                rows.append([Button('Начать ночь', callback_data=f'mafia:start:{revision}', style='primary')])

        history = lobby.get('history') or []
        if history:
            latest = history[-1]
            if latest.get('type') == 'night_result':
                result = (f'После ночи выбыл {latest["eliminated"]}.' if latest.get('eliminated')
                          else 'Доктор спас цель мафии.' if latest.get('saved')
                          else 'Ночь прошла без потерь.')
                text += f'\n\n<i>{result}</i>'
            elif latest.get('type') == 'vote_result':
                result = (f'Город вывел из игры {latest["eliminated"]}.' if latest.get('eliminated')
                          else 'Голоса разделились — никто не выбыл.')
                text += f'\n\n<i>{result}</i>'
        rows.append([Button('Обновить стол', callback_data='mafia:refresh')])
    if mini_url:
        rows.append([Button('Открыть этот стол в Mini App', url=mini_url)])
    return text, rows


def render_private_card(role: dict, lobby: dict, *, group_chat_id: int):
    """Return a private role/action card; never render it in a group chat."""
    phase = role['phase']
    phase_title = {
        'night': f'Ночь {role.get("round", 1)}',
        'day': f'День {role.get("round", 1)}',
        'voting': 'Голосование',
        'finished': 'Дело закрыто',
    }.get(phase, phase)
    text = f'🌒 <b>{escape(phase_title)}</b>\n\nТвоя роль: <b>{escape(role["title"])}</b>'
    rows = []
    revision = lobby.get('phase_revision', lobby['revision'])
    if not role.get('alive', True):
        text += '\n\nТы выбыл из дела. Наблюдай за ходом партии в общем чате.'
    elif phase == 'night':
        if role['role'] == 'citizen':
            text += '\n\nГород спит. Дождись итогов ночи.'
        elif role.get('acted'):
            text += '\n\nВыбор принят. Ведущий продолжит, когда все роли сделают ход.'
        else:
            prompt = {'mafia': 'Кого убрать этой ночью?', 'doctor': 'Кого защитить?',
                      'detective': 'Кого проверить?'}[role['role']]
            text += f'\n\n{prompt}'
            rows = [[Button(target['name'][:40], callback_data=(
                f'mafia:act:{group_chat_id}:{target["seat"]}:{revision}'
            ))] for target in role.get('targets', [])]
    elif phase == 'day':
        text += '\n\nОбсудите события в общем чате. Ведущий откроет голосование.'
    elif phase == 'voting':
        if role.get('voted'):
            text += '\n\nГолос принят. Ждём остальных игроков.'
        else:
            text += '\n\nКого город должен вывести из игры?'
            rows = [[Button(target['name'][:40], callback_data=(
                f'mafia:vote:{group_chat_id}:{target["seat"]}:{revision}'
            ))] for target in role.get('targets', [])]
    elif phase == 'finished':
        text += ('\n\nГород победил — мафия раскрыта.' if role.get('winner') == 'citizens'
                 else '\n\nСтол опустел: несколько раундов подряд никто не играл.' if role.get('winner') is None
                 else '\n\nМафия подчинила Ночной город.')
    investigation = role.get('investigation')
    if investigation:
        verdict = 'это мафия' if investigation['is_mafia'] else 'это не мафия'
        text += f'\n\n🔎 Последняя проверка: <b>{investigation["seat"]}</b> — {verdict}.'
    rows.append([Button('Обновить карточку', callback_data=f'mafia:private:{group_chat_id}')])
    return text, rows


class MafiaHandlers:
    """Translate Telegram updates to transport-independent Mafia commands."""

    def __init__(self, database):
        self.database = database

    @staticmethod
    def _group(update):
        chat = update.effective_chat
        return chat if chat and chat.type in {'group', 'supergroup'} else None

    @staticmethod
    async def _remember(session, chat, user):
        repository = OperationalRepository(session)
        await repository.ensure_chat({
            'id': chat.id,
            'type': chat.type,
            'title': chat.title or 'Ночной город',
            'username': chat.username,
        })
        await repository.ensure_user({'id': user.id, 'display_name': user.full_name})
        await repository.ensure_member({'chat_id': chat.id, 'user_id': user.id})

    @staticmethod
    def _mini_url(context, chat_id):
        try:
            return direct_mafia_link(getattr(context.bot, 'username', None), chat_id)
        except ValueError:
            logger.warning('Invalid Mini App launch configuration; chat game remains available')
            return None

    async def _show(self, update, context, lobby):
        text, rows = render_lobby(
            lobby, mini_url=self._mini_url(context, update.effective_chat.id)
        )
        await card(update, context, text, rows)

    @staticmethod
    async def _show_private(query, context, *, group_chat_id, role, lobby, send=False):
        text, rows = render_private_card(role, lobby, group_chat_id=group_chat_id)
        markup = InlineKeyboardMarkup(rows)
        if send:
            return await context.bot.send_message(
                query.from_user.id, text, reply_markup=markup, parse_mode='HTML'
            )
        return await context.bot.edit_message_text(
            chat_id=query.message.chat.id,
            message_id=query.message.message_id,
            text=text,
            reply_markup=markup,
            parse_mode='HTML',
        )

    async def open(self, update: Update, context):
        user, chat = update.effective_user, self._group(update)
        if not user or not update.effective_chat:
            return
        if chat is None:
            # /mafia in private and the menus sent before 2026-12-26: the same place as «Ночной город» of the menu today.
            from handlers.night_group_handlers import NightGroupHandlers
            await NightGroupHandlers(self.database).menu(update, context)
            return
        async with self.database.transaction() as session:
            await self._remember(session, chat, user)
            service = MafiaApplicationService(session)
            lobby = await service.lobby(chat_id=chat.id, viewer_id=user.id)
            if lobby is None:
                lobby = (await service.join(
                    chat_id=chat.id, user_id=user.id, name=user.full_name,
                    command_id=(f'tg:update:{update.update_id}'
                                if getattr(update, 'update_id', None) is not None else None),
                ))['lobby']
        await acknowledge(update.callback_query)
        await self._show(update, context, lobby)

    async def _private_callback(self, query, user, context, action, parts):
        expected_lengths = {'private': 3, 'act': 5, 'vote': 5}
        if len(parts) != expected_lengths[action]:
            await acknowledge(query, 'Личная карточка устарела.', alert=True)
            return
        try:
            group_chat_id = int(parts[2])
            async with self.database.transaction() as session:
                service = MafiaApplicationService(session)
                if action == 'act':
                    result = await service.action(
                        chat_id=group_chat_id, user_id=user.id, target_seat=parts[3],
                        expected_revision=int(parts[4]), command_id=command_id(query),
                    )
                elif action == 'vote':
                    result = await service.vote(
                        chat_id=group_chat_id, user_id=user.id, target_seat=parts[3],
                        expected_revision=int(parts[4]), command_id=command_id(query),
                    )
                else:
                    lobby = await service.lobby(chat_id=group_chat_id, viewer_id=user.id)
                    role = await service.role(chat_id=group_chat_id, user_id=user.id)
                    if lobby is None or role is None:
                        raise LookupError('Партия не найдена.')
                    result = {'lobby': lobby, 'role': role}
            await acknowledge(query, 'Выбор принят.' if action != 'private' else None)
            await self._show_private(
                query, context, group_chat_id=group_chat_id,
                role=result['role'], lobby=result['lobby'],
            )
        except (LookupError, PermissionError, RuntimeError, ValueError) as error:
            await acknowledge(query, str(error)[:180], alert=True)

    async def callback(self, update: Update, context):
        query, user, group = update.callback_query, update.effective_user, self._group(update)
        if not query or not user:
            return
        parts = query.data.split(':') if isinstance(query.data, str) else []
        if len(parts) < 2:
            await acknowledge(query, 'Кнопка устарела.', alert=True)
            return
        action = parts[1]
        if action == 'open':
            return await self.open(update, context)
        if action in {'act', 'vote', 'private'}:
            if group is not None:
                await acknowledge(query, 'Тайные действия доступны только в личной карточке.', alert=True)
                return
            await self._private_callback(query, user, context, action, parts)
            return
        if group is None:
            await acknowledge(query, 'Откройте стол в групповом чате.', alert=True)
            return

        role = None
        try:
            async with self.database.transaction() as session:
                await self._remember(session, group, user)
                service = MafiaApplicationService(session)
                if action == 'role':
                    role = await service.role(chat_id=group.id, user_id=user.id)
                    if role is None:
                        raise ValueError('Роль появится после начала ночи.')
                    lobby = await service.lobby(chat_id=group.id, viewer_id=user.id)
                elif action == 'join' and len(parts) == 2:
                    lobby = (await service.join(
                        chat_id=group.id, user_id=user.id, name=user.full_name,
                        command_id=command_id(query),
                    ))['lobby']
                elif action == 'refresh' and len(parts) == 2:
                    lobby = await service.lobby(chat_id=group.id, viewer_id=user.id)
                elif action == 'ready' and len(parts) == 4 and parts[2] in {'0', '1'}:
                    lobby = await service.ready(
                        chat_id=group.id, user_id=user.id, ready=parts[2] == '1',
                        expected_revision=int(parts[3]), command_id=command_id(query),
                    )
                elif action == 'start' and len(parts) == 3:
                    lobby = await service.start(
                        chat_id=group.id, user_id=user.id, expected_revision=int(parts[2]),
                        command_id=command_id(query),
                    )
                elif action == 'advance' and len(parts) == 3:
                    lobby = (await service.advance(
                        chat_id=group.id, user_id=user.id, expected_revision=int(parts[2]),
                        command_id=command_id(query),
                    ))['lobby']
                elif action == 'restart' and len(parts) == 3:
                    lobby = await service.restart(
                        chat_id=group.id, user_id=user.id, expected_revision=int(parts[2]),
                        command_id=command_id(query),
                    )
                else:
                    raise ValueError('Кнопка устарела. Обновите стол.')
        except (LookupError, PermissionError, RuntimeError, ValueError) as error:
            await acknowledge(query, str(error)[:180], alert=True)
            return

        if action == 'role':
            try:
                await self._show_private(
                    query, context, group_chat_id=group.id, role=role, lobby=lobby, send=True
                )
            except TelegramError:
                await acknowledge(
                    query,
                    'Не могу написать в личку. Сначала открой бота лично через /start или используй Mini App.',
                    alert=True,
                )
                return
            await acknowledge(query, 'Личная карточка отправлена.')
            return
        await acknowledge(query)
        await self._show(update, context, lobby)

    async def notification_job(self, context):
        """Telegram is only a delivery adapter; game rules run in game-worker."""
        await self._deliver_notifications(context)

    async def _deliver_notifications(self, context):
        from storage.notifications import NotificationQueue
        queue = NotificationQueue(self.database)
        worker_id = 'telegram:mafia-deadlines'
        kinds = {'mafia.phase', 'classic.question', 'classic.finished',
                 'photo.question', 'photo.hint', 'photo.feedback',
                 'photo.result', 'photo.finished', 'farm.request',
                 'problem_report.text', 'problem_report.images', 'mafia.room_phase',
                 'night_case.nudge', 'night_case.group', 'night_case.survey'}
        # Pause this delivery kind before claiming: pending rows and their deadlines stay intact.
        if os.getenv('MQB_FARM_REQUEST_DELIVERY_ENABLED', '1') == '0':
            kinds.discard('farm.request')
        # Private room-phase nudges can be paused independently; pending rows are kept.
        if os.getenv('MQB_ROOM_MAFIA_DELIVERY_ENABLED', '1') == '0':
            kinds.discard('mafia.room_phase')
        # «Ночной город» case nudges, the same way.
        if os.getenv('MQB_NIGHT_CASE_DELIVERY_ENABLED', '1') == '0':
            kinds.discard('night_case.nudge')
            kinds.discard('night_case.group')
            kinds.discard('night_case.survey')
        for _ in range(20):
            item = await queue.claim(worker_id, kinds=kinds)
            if item is None:
                return
            if not item['chat_id']:
                await queue.uncertain(item['id'], worker_id, 'MissingChatId', claim_version=item['claim_version'])
                continue
            try:
                if item['kind'].startswith('problem_report.'):
                    from handlers.problem_report_delivery import deliver as deliver_problem_report
                    await deliver_problem_report(context, self.database, item)
                    await queue.delivered(item['id'], worker_id, claim_version=item['claim_version'])
                    continue
                if item['kind'] == 'mafia.room_phase':
                    await self._deliver_room_phase(context, queue, worker_id, item)
                    continue
                if item['kind'] == 'night_case.nudge':
                    await self._deliver_night_nudge(context, queue, worker_id, item)
                    continue
                if item['kind'] == 'night_case.group':
                    await self._deliver_night_group(context, queue, worker_id, item)
                    continue
                if item['kind'] == 'night_case.survey':
                    await self._deliver_night_survey(context, queue, worker_id, item)
                    continue
                if item['kind'] == 'farm.request':
                    payload = item['payload']
                    from sqlalchemy import text as sql_text
                    async with self.database.transaction() as session:
                        await session.execute(sql_text(
                            "SELECT pg_advisory_xact_lock(728312, hashtext(CAST(:user_id AS text)))"
                        ), {'user_id': str(item['user_id'])})
                        allowed = await session.scalar(sql_text(
                            "SELECT COALESCE((payload->'settings'->>'notify_requests')::boolean, true) "
                            "FROM farm_states WHERE id=:farm_id"
                        ), {'farm_id': payload.get('recipient_farm')})
                        if not allowed:
                            await queue.skipped(item['id'], worker_id, claim_version=item['claim_version'])
                            continue
                        last_sent = await session.scalar(sql_text(
                            "SELECT EXTRACT(EPOCH FROM MAX(CASE "
                            "WHEN status='delivered' THEN delivered_at "
                            "WHEN status='uncertain' THEN claimed_at END)) "
                            "FROM notification_outbox WHERE kind='farm.request' AND user_id=:user_id "
                            "AND status IN ('delivered','uncertain')"
                        ), {'user_id': item['user_id']})
                        if last_sent is not None and time.time() - float(last_sent) < 3600:
                            await queue.retry_after(item['id'], worker_id,
                                                    3600 - (time.time() - float(last_sent)),
                                                    claim_version=item['claim_version'])
                            continue
                        if payload.get('event') == 'reminder':
                            still_pending = await session.scalar(sql_text(
                                "SELECT 1 FROM farm_requests WHERE id=:id AND status='delivered' "
                                "AND settle_by > :now"
                            ), {'id': payload.get('request'), 'now': time.time()})
                            if not still_pending:
                                await queue.skipped(item['id'], worker_id, claim_version=item['claim_version'])
                                continue
                        url = payload.get('url')
                        markup = InlineKeyboardMarkup([[Button('Открыть ферму', url=url)]]) if url else None
                        await context.bot.send_message(
                            item['chat_id'], escape(str(payload.get('text', 'Новости фермы'))),
                            reply_markup=markup,
                        )
                        await queue.delivered(item['id'], worker_id, claim_version=item['claim_version'])
                    continue
                if item['kind'] == 'classic.question':
                    await self._deliver_classic_question(context, queue, worker_id, item)
                    continue
                if item['kind'] == 'classic.finished':
                    await self._deliver_classic_result(context, queue, worker_id, item)
                    continue
                if item['kind'] == 'photo.question':
                    await self._deliver_photo_question(context, item)
                elif item['kind'].startswith('photo.'):
                    await self._deliver_photo_text(context, item)
                else:
                    lobby = item['payload']['lobby']
                    text, rows = render_lobby(
                        lobby, mini_url=self._mini_url(context, item['chat_id'])
                    )
                    await context.bot.send_message(
                        item['chat_id'], text,
                        reply_markup=InlineKeyboardMarkup(rows), parse_mode='HTML',
                    )
            except RetryAfter as error:
                seconds = error.retry_after
                if hasattr(seconds, 'total_seconds'):
                    seconds = seconds.total_seconds()
                await queue.retry_after(item['id'], worker_id, float(seconds), claim_version=item['claim_version'])
            except Exception as error:
                await self._not_delivered(queue, worker_id, item, error)
            else:
                await queue.delivered(item['id'], worker_id, claim_version=item['claim_version'])

    async def _not_delivered(self, queue, worker_id, item, error, delivery_id=None):
        """Record a failed send: an explicit refusal as ``rejected`` with its reason, anything else as ``uncertain``.

        Telegram has no idempotency key for sendMessage. A lost HTTP response is an unknown outcome, so an automatic
        resend could duplicate. ``BadRequest`` and ``Forbidden`` are answers: nothing was sent. (BadRequest is a
        NetworkError to python-telegram-bot, so it must be told apart by name.)
        """
        from storage.chat_availability import set_chat_active
        from storage.game_deliveries import GameDeliveries
        refused = isinstance(error, (BadRequest, Forbidden))
        note = f'{type(error).__name__}: {error}' if refused else type(error).__name__
        if delivery_id is not None:
            async with self.database.transaction() as session:
                deliveries = GameDeliveries(session)
                await (deliveries.rejected if refused else deliveries.uncertain)(delivery_id=delivery_id, error=note)
        close = queue.rejected if refused else queue.uncertain
        await close(item['id'], worker_id, note, claim_version=item['claim_version'])
        gone = isinstance(error, Forbidden) or 'chat not found' in str(error).lower()
        if refused and gone and item['chat_id'] < 0:
            # The bot was removed from the group while it was down: my_chat_member never came.
            await set_chat_active(self.database, item['chat_id'], False)

    async def _deliver_room_phase(self, context, queue, worker_id, item):
        """One private room-phase nudge of a room mafia game."""
        payload = item['payload']
        rendered = render_room_phase(
            payload, url=room_url(getattr(context.bot, 'username', None), payload.get('room_id', '')))

        async def current(session):
            return await MafiaApplicationService(session).room_phase_is_current(
                game_id=item['game_id'], phase_revision=payload.get('phase_revision'))
        await self._send_private_nudge(context, queue, worker_id, item, rendered, current)

    async def _deliver_night_nudge(self, context, queue, worker_id, item):
        """One private nudge about a «Ночной город» case; the button opens its company."""
        from application.night_case_nudges import nudge_is_current
        payload = item['payload']
        rendered = render_night_nudge(
            payload, url=room_url(getattr(context.bot, 'username', None), payload.get('room_id', '')),
            item_id=item['id'])
        await self._send_private_nudge(context, queue, worker_id, item, rendered,
                                       lambda session: nudge_is_current(session, payload))

    async def _deliver_night_group(self, context, queue, worker_id, item):
        """One open summary or one word of the talk in the company's group; a group the bot was removed from is unlinked."""
        from application.night_case_nudges import TALK_EVENTS, summary_is_current
        from application.room_group import forget_group, move_group
        payload, chat_id = item['payload'], item['chat_id']
        render = render_talk if payload.get('event') in TALK_EVENTS else render_night_group
        username = getattr(context.bot, 'username', None)
        rendered = render(payload, url=room_url(username, payload.get('room_id', '')), **({'errands': errand_url(username)} if render is render_night_group else {}))

        async def remember(message):
            # An answer to this message is a word to the one who speaks in it (application/night_group_talk.py).
            from application.night_group_talk import sent
            async with self.database.transaction() as session:
                await sent(session, chat_id=message.chat_id, message_id=message.message_id, game_id=item['game_id'],
                           voice=payload.get('voice') or 'host', now=datetime.now(timezone.utc))

        async def unlink(_error):
            async with self.database.transaction() as session:
                await forget_group(session, chat_id)

        async def migrated(error):
            # A group upgraded to a supergroup: the old id is dead for good, so the one send to the new id is safe.
            async with self.database.transaction() as session:
                await move_group(session, chat_id, error.new_chat_id)
            text, rows = rendered
            await remember(await context.bot.send_message(error.new_chat_id, text, parse_mode='HTML',
                                                          reply_markup=InlineKeyboardMarkup(rows) if rows else None))
        await self._send_private_nudge(context, queue, worker_id, item, rendered,
                                       lambda session: summary_is_current(session, payload, chat_id),
                                       on_forbidden=unlink, on_migrated=migrated, on_sent=remember, reply_to=payload.get('reply_to'))

    async def _deliver_night_survey(self, context, queue, worker_id, item):
        """The host's question to one player of a closed case, or the one reminder about it."""
        from application.night_case_survey import asked, prepare
        payload = item['payload']
        async with self.database.transaction() as session:
            asking = await prepare(session, payload)

        async def current(session):   # answered in the app between the two looks: not a word more
            return await prepare(session, payload) == asking

        async def remember(message):
            async with self.database.transaction() as session:
                await asked(session, payload=payload, user_id=item['user_id'], message_id=message.message_id,
                            question=asking.question, now=datetime.now(timezone.utc))
        await self._send_private_nudge(context, queue, worker_id, item, render_invitation(payload, asking) if asking else None,
                                       current, on_sent=remember)

    async def night_dossier(self, update: Update, context):
        """Page the private «Досье» card. Only the player it was sent to can turn its pages."""
        from storage.models import NotificationOutbox
        query, user = update.callback_query, update.effective_user
        if not query or not user:
            return
        parts = query.data.split(':') if isinstance(query.data, str) else []
        item = None
        if len(parts) == 3 and parts[2] in DOSSIER_PAGES:
            async with self.database.transaction() as session:
                item = await session.get(NotificationOutbox, parts[1])
        payload = item.payload if item is not None else None
        if (item is None or item.kind != 'night_case.nudge' or item.user_id != user.id
                or not isinstance(payload, dict) or not isinstance(payload.get('dossier'), dict)):
            await acknowledge(query, 'Досье — в деле, во вкладке «Досье».', alert=True)
            return
        text, rows = render_night_dossier(
            payload, parts[2], item_id=item.id,
            url=room_url(getattr(context.bot, 'username', None), payload.get('room_id', '')))
        await acknowledge(query)
        try:
            await query.edit_message_text(text, parse_mode='HTML', reply_markup=InlineKeyboardMarkup(rows))
        except TelegramError as error:
            # The same page pressed twice: Telegram refuses an unchanged message, nothing to do.
            if 'not modified' not in str(error).lower():
                raise

    async def _send_private_nudge(self, context, queue, worker_id, item, rendered, is_current, *,
                                  on_forbidden=None, on_migrated=None, on_sent=None, reply_to=None):
        """Send one nudge; a stale one or a chat closed to the bot is a quiet skip."""
        stale = rendered is None
        if not stale:
            async with self.database.transaction() as session:
                stale = not await is_current(session)
        if stale:
            await queue.skipped(item['id'], worker_id, claim_version=item['claim_version'])
            return
        text, rows = rendered
        try:
            message = await context.bot.send_message(
                item['chat_id'], text, parse_mode='HTML',
                reply_markup=InlineKeyboardMarkup(rows) if rows else None,
                **({'reply_parameters': ReplyParameters(reply_to, allow_sending_without_reply=True)} if reply_to else {}),
            )
        except Forbidden as error:
            # The player never opened the bot or blocked it (or the bot left the group): nothing to retry.
            if on_forbidden is not None:
                await on_forbidden(error)
            await queue.skipped(item['id'], worker_id, claim_version=item['claim_version'])
        except ChatMigrated as error:
            if on_migrated is None:
                await queue.uncertain(item['id'], worker_id, 'ChatMigrated', claim_version=item['claim_version'])
                return
            await on_migrated(error)
            await queue.delivered(item['id'], worker_id, claim_version=item['claim_version'])
        except RetryAfter as error:
            seconds = error.retry_after
            if hasattr(seconds, 'total_seconds'):
                seconds = seconds.total_seconds()
            await queue.retry_after(item['id'], worker_id, float(seconds), claim_version=item['claim_version'])
        except Exception as error:
            await self._not_delivered(queue, worker_id, item, error)
        else:
            await queue.delivered(item['id'], worker_id, claim_version=item['claim_version'])
            if on_sent is not None:
                try:
                    await on_sent(message)
                except Exception:   # the message is in the chat already: nothing to repeat
                    logger.exception('Sent message %s not remembered', item['id'])

    async def _deliver_photo_question(self, context, item):
        from application.photo import PhotoApplicationService
        async with self.database.transaction() as session:
            effect = await PhotoApplicationService(
                self.database, session
            ).question_delivery(
                game_id=item['game_id'], round_id=item['payload'].get('round_id', '')
            )
        if effect is None or effect['closes_at'] - time.time() < 5:
            return
        lines = [
            f'🖼️ <b>Фото-загадка {effect["question_number"]}/{effect["question_count"]}</b>',
            f'Время: {max(1, math.ceil(effect["closes_at"] - time.time()))} сек.',
        ]
        if effect['mask']:
            lines.append(f'Слово: <code>{escape(effect["mask"])}</code>')
        keyboard = None
        if effect.get('answer_policy') == 'group_private_deadline':
            url = direct_photo_link(getattr(context.bot, 'username', None), effect['chat_id'], effect['round_id'])
            if not url:
                raise RuntimeError('Для группового Photo нужна настроенная личная форма Mini App')
            lines.extend(['', 'Ответь в личной форме. Чужие ответы и очки скрыты до конца раунда.'])
            keyboard = InlineKeyboardMarkup([[Button('Ответить лично', url=url)]])
        else:
            lines.extend(['', 'Напишите ответ обычным сообщением.'])
        with open(effect['image_path'], 'rb') as photo:
            await context.bot.send_photo(
                chat_id=effect['chat_id'], photo=photo,
                caption='\n'.join(lines), parse_mode='HTML',
                reply_markup=keyboard,
            )

    async def _deliver_photo_text(self, context, item):
        payload = item['payload']
        if item['kind'] == 'photo.hint':
            text = f'💡 Подсказка {int(payload["level"])}: <code>{escape(str(payload["mask"]))}</code>'
        elif item['kind'] == 'photo.feedback':
            text = ('🔥 Очень близко! Соберите точное слово.' if payload.get('verdict') == 'almost'
                    else '❌ Пока мимо. Попробуйте ещё раз.')
        elif item['kind'] == 'photo.result':
            if 'solvers' in payload:
                lines = [f'⏰ Раунд завершён. Ответ: <b>{escape(str(payload.get("answer") or "—"))}</b>']
                solvers = payload.get('solvers') or []
                lines.extend(f'{escape(str(player.get("name") or "Игрок"))}: +{escape(str(player.get("points") or 0))}'
                             for player in solvers)
                if not solvers:
                    lines.append('Правильных ответов в этом раунде нет.')
                text = '\n'.join(lines)
            elif payload.get('correct'):
                winner = (f' Отгадал(а): {escape(str(payload["winner_name"]))}.'
                          if payload.get('winner_name') else '')
                text = (f'🎉 <b>Правильно!</b> {escape(str(payload.get("answer") or ""))}{winner}\n'
                        f'+{escape(str(payload.get("points") or 0))} баллов')
            else:
                text = (f'⏰ Время вышло. Ответ: '
                        f'<b>{escape(str(payload.get("answer") or "—"))}</b>')
        else:
            reason = payload.get('reason')
            if reason == 'stopped':
                text = '🛑 Фото-викторина остановлена. Все заработанные баллы сохранены.'
            elif payload.get('answer_policy') == 'group_private_deadline':
                text = (f'🏁 <b>Фото-викторина завершена</b>\n'
                        f'Вопросов в серии: {int(payload.get("question_count") or 0)}. '
                        f'Верных ответов участников: {int(payload.get("correct") or 0)}.\n'
                        f'Всего очков: {escape(str(payload.get("score") or 0))}')
            else:
                text = (f'🏁 <b>Фото-викторина завершена</b>\n'
                        f'{int(payload.get("correct") or 0)} из {int(payload.get("question_count") or 0)} · '
                        f'{escape(str(payload.get("score") or 0))} баллов')
        await context.bot.send_message(item['chat_id'], text, parse_mode='HTML')

    async def _deliver_classic_question(self, context, queue, worker_id, item):
        """Deliver one internal round once and bind Telegram's external poll id."""
        from application.classic import ClassicApplicationService
        from storage.game_deliveries import GameDeliveries
        async with self.database.transaction() as session:
            effect = await ClassicApplicationService(
                self.database, session
            ).question_delivery(
                game_id=item['game_id'], round_id=item['payload'].get('round_id', '')
            )
            if effect is None:
                delivery = None
                created = False
            else:
                created, row = await GameDeliveries(session).reserve(
                    game_id=effect['game_id'], round_id=effect['round_id'],
                    channel='telegram', kind='quiz_poll', chat_id=effect['chat_id'],
                    metadata={'revision': effect['revision']},
                )
                delivery = {'id': row.id, 'status': row.status}
        if effect is None:
            await queue.delivered(item['id'], worker_id, claim_version=item['claim_version'])
            return
        if not created:
            if delivery['status'] in {'sent', 'skipped'}:
                await queue.delivered(item['id'], worker_id, claim_version=item['claim_version'])
            else:
                await queue.uncertain(item['id'], worker_id, 'DeliveryAlreadyReserved', claim_version=item['claim_version'])
            return
        remaining = math.ceil(effect['closes_at'] - time.time())
        if remaining < 5:
            async with self.database.transaction() as session:
                await GameDeliveries(session).skipped(
                    delivery_id=delivery['id'], reason='deadline_too_close'
                )
            await queue.delivered(item['id'], worker_id, claim_version=item['claim_version'])
            return
        try:
            sent = await context.bot.send_poll(
                chat_id=effect['chat_id'],
                question=effect['question'],
                question_parse_mode=None,
                options=[InputPollOption(option, text_parse_mode=None)
                         for option in effect['options']],
                type=Poll.QUIZ,
                correct_option_ids=[effect['correct_option']],
                open_period=min(600, remaining),
                is_anonymous=False,
                allows_multiple_answers=False,
                allows_revoting=False,
                shuffle_options=False,
            )
            if sent is None or sent.poll is None:
                raise TelegramError('No poll acknowledgement')
            async with self.database.transaction() as session:
                await GameDeliveries(session).acknowledge(
                    delivery_id=delivery['id'], external_id=sent.poll.id,
                    message_id=sent.message_id,
                    metadata={
                        'option_persistent_ids': [
                            option.persistent_id for option in sent.poll.options
                        ],
                    },
                )
        except RetryAfter as error:
            async with self.database.transaction() as session:
                await GameDeliveries(session).retryable(delivery_id=delivery['id'])
            seconds = error.retry_after
            if hasattr(seconds, 'total_seconds'):
                seconds = seconds.total_seconds()
            await queue.retry_after(item['id'], worker_id, float(seconds), claim_version=item['claim_version'])
        except Exception as error:
            await self._not_delivered(queue, worker_id, item, error, delivery['id'])
        else:
            await queue.delivered(item['id'], worker_id, claim_version=item['claim_version'])

    async def _deliver_classic_result(self, context, queue, worker_id, item):
        """Publish one durable Classic summary without risking a blind resend."""
        from application.classic import ClassicApplicationService
        from storage.game_deliveries import GameDeliveries
        async with self.database.transaction() as session:
            result = await ClassicApplicationService(
                self.database, session
            ).result_delivery(game_id=item['game_id'])
            if result is None:
                delivery = None
                created = False
            else:
                created, row = await GameDeliveries(session).reserve(
                    game_id=result['game_id'], round_id='result',
                    channel='telegram', kind='summary', chat_id=result['chat_id'],
                    metadata={'revision': result['revision']},
                )
                delivery = {'id': row.id, 'status': row.status}
        if result is None:
            await queue.delivered(item['id'], worker_id, claim_version=item['claim_version'])
            return
        if not created:
            if delivery['status'] in {'sent', 'skipped'}:
                await queue.delivered(item['id'], worker_id, claim_version=item['claim_version'])
            else:
                await queue.uncertain(item['id'], worker_id, 'DeliveryAlreadyReserved', claim_version=item['claim_version'])
            return
        try:
            sent = await context.bot.send_message(
                chat_id=result['chat_id'], text=render_classic_result(result),
                parse_mode='HTML',
            )
            if sent is None:
                raise TelegramError('No result acknowledgement')
            async with self.database.transaction() as session:
                await GameDeliveries(session).acknowledge(
                    delivery_id=delivery['id'],
                    external_id=f'message:{sent.message_id}',
                    message_id=sent.message_id,
                )
        except RetryAfter as error:
            async with self.database.transaction() as session:
                await GameDeliveries(session).retryable(delivery_id=delivery['id'])
            seconds = error.retry_after
            if hasattr(seconds, 'total_seconds'):
                seconds = seconds.total_seconds()
            await queue.retry_after(item['id'], worker_id, float(seconds), claim_version=item['claim_version'])
        except Exception as error:
            await self._not_delivered(queue, worker_id, item, error, delivery['id'])
        else:
            await queue.delivered(item['id'], worker_id, claim_version=item['claim_version'])

    def install_notification_delivery(self, job_queue):
        if job_queue is None:
            return None
        name = 'game_notification_delivery'
        for job in job_queue.get_jobs_by_name(name):
            job.schedule_removal()
        return job_queue.run_repeating(
            self.notification_job, interval=2, first=1, name=name,   # somebody in a group waits for a hero's answer
        )

    def get_handlers(self):
        return [
            CommandHandler('mafia', self.open),
            CallbackQueryHandler(self.callback, pattern=r'^mafia:'),
            CallbackQueryHandler(self.night_dossier, pattern=rf'^{DOSSIER_CALLBACK}:'),
        ]
