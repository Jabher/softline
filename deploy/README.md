# Softline на общей VM Клея

Адрес: https://softline.kleyapp.ru. SSH: `jabher@kleyapp.ru` (87.242.86.221).
Размещение: `/opt/softline-forge`, отдельный Compose-проект `softline-forge`.
DNS уже указывает на эту VM. Новые облачные ресурсы не требуются.

## Прямой деплой

Из корня репозитория:

```sh
./deploy/deploy.sh
```

Нужны локальные SOPS, Python 3, Docker Compose (проверка конфигурации) и SSH.
По умолчанию используется `~/.ssh/id_ec25519_merklebonsai`; можно переопределить
`DEPLOY_KEY`, `DEPLOY_HOST`, `DEPLOY_USER`, `SOPS_AGE_KEY_FILE`.
SSH host key должен быть известен; проверка ключа не отключается.

Скрипт проверяет конфигурацию, передаёт рабочую копию по SSH, собирает образ на VM,
запускает контейнеры с ожиданием healthchecks, затем подключает маршрут Caddy.
CI и реестр образов для Softline не используются. Повторный запуск обновляет приложение.
Локальные `.env`, ключи, node_modules и outputs не передаются с исходниками.

## Совместное размещение

Inspector ограничен 1,5 CPU / 1536 МБ RAM, PostgreSQL — 0,5 CPU / 384 МБ RAM.
Это ограничения runtime; сборка образа также использует ресурсы VM.
Сервисы не публикуют порты хоста. Отдельные volumes содержат outputs и PostgreSQL.
База доступна только внутри сети Softline, а Inspector — также в сети `softline-edge`.
В эту сеть подключён существующий `kley-demo-edge-1`.

Caddy Клея завершает HTTPS и требует Basic Auth для Softline. Основные маршруты
Клея сохраняются; конфигурация проверяется и применяется через `caddy reload` без
перезапуска контейнера. Предыдущая конфигурация сохраняется в
`/opt/softline-forge/edge-backups/`.

Таймер `softline-edge.timer` раз в минуту проверяет маршрут и Docker-сеть.
После пересоздания edge основным деплоем Клея он восстанавливает маршрут в течение
примерно минуты. При неизменной конфигурации reload не выполняется. Скрипт координируется
с `/opt/kley/release.lock`; исходники и CI Клея не изменяются.

```sh
ssh jabher@kleyapp.ru 'sudo systemctl status softline-edge.timer'
ssh jabher@kleyapp.ru 'sudo sh -c "cd /opt/softline-forge && docker compose --env-file deploy/.env -f deploy/compose.yml ps"'
```

API/worker почтового pipeline не запускаются: это окружение веб-инспектора.
Почта сохраняется в файлы (`MAIL_MODE=file`). Резервное копирование volumes Softline
пока не настроено; существующие бэкапы Клея их автоматически не включают.
Не запускайте `docker compose down -v`: это удалит данные.

## Секреты: SOPS + age

В git хранится `deploy/secrets.enc.json`; правило шифрования — `.sops.yaml`.
Приватный age-ключ: `~/.config/sops/age/softline-forge.txt`. Он не передаётся на VM.
Сохраните отдельную копию ключа в менеджере паролей: без него секреты не восстановить.

```sh
export SOPS_AGE_KEY_FILE="$HOME/.config/sops/age/softline-forge.txt"
sops deploy/secrets.enc.json
# Логин веб-интерфейса: softline. Показать пароль:
jnkb

При смене пароля обновите также bcrypt `BASIC_AUTH_HASH` (например, через
`htpasswd -niB -C 12 softline`) и повторите деплой. Для другого оператора добавьте
его публичный age-ключ в `.sops.yaml` и выполните `sops updatekeys deploy/secrets.enc.json`.

Расшифрованный env-файл существует локально только во время деплоя, затем удаляется.
На VM runtime-конфигурация хранится в `/opt/softline-forge/deploy/.env` с правами 0600;
root и пользователи с доступом к Docker могут её прочитать. В Caddy передаётся
только bcrypt-хеш пароля. Не коммитьте приватные ключи и расшифрованные файлы.

## Отключение маршрута

Остановите `softline-edge.timer`, удалите блок между `# BEGIN SOFTLINE MANAGED` и
`# END SOFTLINE MANAGED` из Caddyfile контейнера edge, проверьте конфигурацию и
выполните `caddy reload`. Затем можно остановить Compose Softline без удаления volumes.
Основной Клей останавливать не требуется.
