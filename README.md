# rankedin-team-scoreboard

Праздничное командное табло для индивидуальных турниров по сквошу на RankedIn: игроки разбиты на команды, а очки, которые они набирают в своих матчах, в реальном времени складываются в линейные графики команд. Статическая страница на GitHub Pages, по одному конфигу на турнир.

Сайт: https://sautin1.github.io/rankedin-team-scoreboard/ — список турниров. Табло турнира — `?t=<имя файла конфига>`, репетиция на выдуманных матчах — `&demo=1` (ещё `speed`, `window` в минутах, `matches`). Двойной клик — полный экран.

## Новый турнир

1. Скопировать `tournaments/christmas-squash-party-2026.json` в `tournaments/<slug>.json`.
2. Указать `rankedinId` (число из ссылки RankedIn; название турнира табло берёт из RankedIn), `url`, формат матча:
   `gamesToWin` (2 — до двух побед), `pointsPerGame` (11), `decider` (`goldenPoint` или `fullGame`).
3. Команды: `id`, `name`, `color`, `icon` (`icons/reindeer-<цвет>.png`), `players`.
   Список заявившихся игроков в нужном виде печатает `npm run players -- <rankedinId>`.
4. Необязательно: `windowMinutes` (видимая часть следа, по умолчанию 30), `walkoverPoints` и `byePoints` (по умолчанию максимум за матч).
5. Закоммитить и запушить — GitHub Actions соберёт и опубликует сайт.

Скриншоты и прочие медиафайлы — на Google Drive: https://drive.google.com/drive/folders/1HR2Q7klZ8h36ahYlx6-Yz-T6LXfiL4Vk

Правила подсчёта — в `GLOSSARY.md` и `src/scoring.ts`.

Ограничение: формат матча один на весь турнир. Если отдельный матч играют до большего числа побед, геймы после победы по формату конфига не считаются (Fitland 2026: матч до трёх побед в W2). Пока такого на наших турнирах нет, не доделываем.

## Разработка

`npm run dev`, `npm test`, `npm run build`.
