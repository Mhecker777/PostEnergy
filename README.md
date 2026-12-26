# PostEnergy

Показывает на карте, какие почтовые отделения тратят лишний свет, тепло, воду и газ и сколько можно сэкономить. Следит за сроками поверки счётчиков, а по данным сети можно спросить ИИ-помощника.

Сделано на хакатоне PostCode Challenge 2.0 от Почтатеха, ноябрь 2026.

![Карта PostEnergy: у Главпочтамта перерасход электроэнергии 34%](docs/screenshots/map.jpg)

## Главное

- **Перерасход с поправкой на погоду.** Если ноябрь холоднее прошлогоднего, рост платежа за тепло не считается проблемой.
- **Конкретные причины.** Система отличает ночной перерасход света, протечку воды, перетоп и износ газового котла и считает экономию в рублях.
- **ИИ-помощник** отвечает по данным сети через DeepSeek или GigaChat. Без ключа включается режим ответов по фактам из базы.
- **Фото счётчика вместо ручного ввода:** показания распознаёт ИИ (нужен ключ), подозрительные значения система просит подтвердить.
- **Пять ролей** от сотрудника отделения до администратора и журнал всех изменений.
- **61 тест** на pytest: расчёты, права доступа, показания счётчиков, сквозные сценарии.

**Данные учебные:** 30 отделений в 4 регионах за 14 месяцев созданы генератором, это не настоящие счета Почты России.

## Технологии

- **Backend:** Python 3.12, FastAPI, SQLAlchemy 2.0, Alembic, Pydantic v2, openpyxl, httpx, pytest
- **База данных:** PostgreSQL 16 (`postgres:16-alpine`), `JSONB` + GIN-индексы для пользовательских полей
- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, Lucide React, Apache ECharts, Leaflet + OpenStreetMap, `@fontsource/inter`
- **ИИ-контур:** адаптер `LLMProvider` с поддержкой **DeepSeek** (`deepseek-v4.1-flash` через PlusVibe), **GigaChat API** (OAuth) и детерминированного автономного `fallback` на фактах БД и базе знаний
- **Инфраструктура:** Docker Compose (`docker-compose.yml` + продакшн-оверлей `docker-compose.prod.yml` и `deploy/Caddyfile`), Nginx

## Быстрый старт (одной командой)

1. Скопируйте файл переменных окружения:

```bash
git clone https://github.com/Mhecker777/PostEnergy.git && cd PostEnergy
cp .env.example .env
```

2. Соберите и запустите весь стек (PostgreSQL, автоприменение миграций Alembic, автоматическое заполнение синтетических данных 30 ОПС × 14 месяцев, Backend API и Frontend SPA):

```bash
docker compose up -d --build
```

3. Для продакшн-деплоя на Linux VPS (с ротацией логов, закрытыми внешними портами БД/API и опциональным HTTPS через Caddy):

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

С профилем встроенного HTTPS reverse-proxy Caddy:

```bash
SITE_ADDRESS=energy.example.ru docker compose -f docker-compose.yml -f docker-compose.prod.yml --profile https up -d --build
```

## Ссылки после запуска

- **Веб-интерфейс (MVP):** `http://localhost:8080`
- **Swagger / OpenAPI документация (через Nginx-прокси):** `http://localhost:8080/api/docs` (или напрямую на бэкенде `http://localhost:8000/api/docs`)
- **OpenAPI JSON:** `http://localhost:8080/api/openapi.json`
- **Healthcheck API:** `http://localhost:8080/api/v1/health`

## Демо-аккаунты (5 ролей)

В шапке приложения при `DEMO_MODE=true` доступен **быстрый переключатель 5 ролей** (через `POST /api/v1/auth/demo-switch`), а также возможен классический вход на `/login` с единым паролем **`demo1234`**:

| Роль в системе | Email | Пароль | Описание доступа |
| :--- | :--- | :--- | :--- |
| `staff` (Сотрудник ОПС) | `staff@post-energy.ru` | `demo1234` | Только своё ОПС (`101000`): сдача показаний, OCR, задачи, заявки на ремонт |
| `manager` (Руководитель ОПС) | `manager@post-energy.ru` | `demo1234` | Только своё ОПС (`101000`): показатели, задачи, HR-рейтинг и контакты ОПС |
| `ops` (Инженер эксплуатации) | `ops@post-energy.ru` | `demo1234` | Вся сеть: карта проблемных зон, ТО, поверки 261-ФЗ, аномалии и ИБ-алерты |
| `regional` (Региональный менеджер) | `regional@post-energy.ru` | `demo1234` | Свой регион (`EKB` — Екатеринбург и область), сводная аналитика, выгрузка 1С |
| `admin` (Администратор) | `admin@post-energy.ru` | `demo1234` | Полный доступ: No-code Конструктор, тарифы, ГСОП, журнал аудита, 1С API |

## Переменные окружения (`.env`)

Основные настройки задаются в `.env` на базе [.env.example](.env.example):

| Переменная | Назначение | Значение по умолчанию |
| :--- | :--- | :--- |
| `APP_NAME`, `APP_VERSION`, `APP_ENV` | Название, версия и среда (`development` / `production`) | `development` |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Параметры базы PostgreSQL в Docker Compose | `post_energy` |
| `DATABASE_URL` | Строка подключения SQLAlchemy (`postgresql+psycopg2://...`) | `postgresql+psycopg2://...` |
| `JWT_SECRET_KEY`, `JWT_ALGORITHM`, `JWT_EXPIRE_MINUTES` | Подпись и время жизни JWT-токена | `HS256`, `1440` мин |
| `DEMO_MODE` | Разрешает быстрый переключатель 5 демо-ролей (`POST /api/v1/auth/demo-switch`) | `true` |
| `AI_PROVIDER`, `AI_MODEL` | Провайдер ИИ (`plusvibe` / `gigachat`) и модель | `plusvibe`, `deepseek-v4.1-flash` |
| `PLUSVIBE_BASE_URL`, `PLUSVIBE_API_KEY` | Endpoint и ключ OpenAI-совместимого шлюза PlusVibe (при пустом ключе включается `fallback`) | — |
| `GIGACHAT_CLIENT_ID`, `GIGACHAT_CLIENT_SECRET`, `GIGACHAT_SCOPE` | Учётные данные OAuth для адаптера GigaChat | `GIGACHAT_API_PERS` |
| `API_1C_TOKEN` | Секретный ключ `X-API-Key` для интеграции с 1С | `CHANGE_ME_1C_TOKEN` |
| `UPLOADS_DIR` | Каталог хранения фото ОПС и актов работ (Docker volume) | `/app/uploads` |
| `CORS_ORIGINS` | Разрешённые origin-адреса для фронтенда | `http://localhost:8080,http://localhost:5173` |

## Документация проекта

[Техническая документация](docs/TECHNICAL_DOCS.md): архитектура, база данных, роли, формулы и допущения, работа ИИ-помощника.
