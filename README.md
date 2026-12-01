# FitCore

Дневник питания, тренировок и прогресса. Профиль и записи хранятся в IndexedDB в браузере. Резервную копию можно экспортировать в JSON и импортировать на другом устройстве.

[Открыть FitCore](https://alligator112.github.io/fitcore/)

## Где лежит код

| Папка | Содержимое |
|---|---|
| [src/pages](src/pages) | Страницы приложения |
| [src/modules](src/modules) | Питание, тренировки, профиль, прогресс и аналитика |
| [src/core](src/core) | Расчёты, локальная база и события |
| [src/app](src/app) | Подключение сервисов и обновление интерфейса при изменении базы |
| [src/ui](src/ui) | Компоненты и стили |
| [functions/api](functions/api) | Серверная функция распознавания еды |
| [e2e](e2e) | Браузерные тесты |

Основной язык — TypeScript. Интерфейс сделан на React. Серверная функция написана на JavaScript.

## Локальный запуск

В папке проекта выполните команды с Node.js 26.

```sh
npm ci
npm run dev
```

Откройте адрес из строки Local в терминале.

| Команда | Назначение |
|---|---|
| `npm test` | Модульные тесты |
| `npm run typecheck` | Проверка типов TypeScript |
| `npm run test:e2e` | Браузерные тесты в Microsoft Edge |
| `npm run build` | Сборка в папку `dist` |
| `npm run build:artifact` | Сборка в один HTML-файл |

## Публикация и распознавание еды

GitHub Actions собирает и публикует сайт в GitHub Pages при изменении ветки `main`.

Фото или описание еды обрабатывает Google Gemma через Cloudflare Workers AI. Пользователь проверяет предложенные позиции перед сохранением. URL функции задаётся переменной репозитория `FOOD_RECOGNITION_URL`. Код доступа хранится в Cloudflare в секрете `FOOD_ACCESS_CODE`.

Для отдельной публикации на Cloudflare Pages используйте `npm run build -- --mode cloudflare` и `npx wrangler pages deploy dist --project-name <имя-проекта>`.

## Документация

- [Архитектура](docs/01-CONCEPT.md)
- [Схема базы данных](docs/02-DATABASE.md)
- [Сценарии и интерфейс](docs/03-SCENARIOS-AND-UI.md)
- [Обзор аналогов](docs/04-COMPETITORS.md)
- [Дорожная карта](docs/05-ROADMAP.md)
