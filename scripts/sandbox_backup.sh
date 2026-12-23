#!/usr/bin/env bash
# Ежедневная копия базы песочницы: это настоящие данные игроков.
#
# Запуск — cron пользователя на serverold (docs/DEPLOYMENT.md, «Копии базы и сторож»):
#   20 4 * * * /home/lizard/mqb-rehearsal/scripts/sandbox_backup.sh >> .../logs/sandbox_backup.log 2>&1
# Копия сначала пишется во временный файл, проверяется чтением оглавления и только потом получает имя:
# оборванный дамп за готовый не сойдёт. Хранится KEEP_DAILY последних и KEEP_WEEKLY понедельничных.
# Проверка восстановлением: python scripts/verify_rehearsal_backup.py --backup <файл> --report .local/restore.json
set -euo pipefail
umask 077

CONTAINER="${MQB_PG_CONTAINER:-morning-quiz-postgres}"
DB="${MQB_BACKUP_DB:-morning_quiz_rehearsal}"
DIR="${MQB_BACKUP_DIR:-/home/lizard/mqb-rehearsal/backups/daily}"
KEEP_DAILY="${KEEP_DAILY:-14}"
KEEP_WEEKLY="${KEEP_WEEKLY:-8}"
MIN_BYTES="${MIN_BYTES:-1000000}"

mkdir -p "$DIR/weekly"
exec 9>"$DIR/.lock"
flock -n 9 || { echo "$(date -Is) копия уже снимается" >&2; exit 1; }

tmp="$(mktemp "$DIR/.partial.XXXXXX")"
trap 'rm -f "$tmp"' EXIT

docker exec "$CONTAINER" sh -c 'exec pg_dump -U "$POSTGRES_USER" -Fc "$1"' sh "$DB" > "$tmp"
size="$(stat -c %s "$tmp")"
[ "$size" -ge "$MIN_BYTES" ] || { echo "$(date -Is) дамп подозрительно мал: $size байт" >&2; exit 1; }
tables="$(docker exec -i "$CONTAINER" pg_restore --list < "$tmp" | grep -c ' TABLE DATA ')"

name="$DB-$(date +%Y-%m-%d).dump"
mv -f "$tmp" "$DIR/$name"
[ "$(date +%u)" != 1 ] || ln -f "$DIR/$name" "$DIR/weekly/$name"

# Удаляем только свои файлы с датой в имени: ручные копии в соседних папках не трогаем.
prune() {
    find "$1" -maxdepth 1 -type f -name "$DB-????-??-??.dump" -printf '%f\n' | sort -r | tail -n "+$(($2 + 1))" |
        while read -r old; do rm -f -- "$1/$old"; done
}
prune "$DIR" "$KEEP_DAILY"
prune "$DIR/weekly" "$KEEP_WEEKLY"
echo "$(date -Is) $name: $size байт, таблиц с данными $tables"
