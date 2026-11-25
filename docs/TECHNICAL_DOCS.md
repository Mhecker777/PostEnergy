# Техническая документация — Веб-сервис «Энергоэффективность отделений почтовой связи»

---

## 1. Архитектура, стек и инструкция локального / VPS запуска

### 1.1. Общая архитектура и схема контейнеров

Система реализована как модульное клиент-серверное веб-приложение с тремя основными сервисами в Docker Compose:

```text
Браузер / Смартфон (390px+)
        │  HTTP/HTTPS
        ▼
  [frontend] (Nginx Alpine :80 -> 8080)
     ├── Статика React SPA (Vite production build, локальный шрифт @fontsource/inter)
     ├── /api/*     ──► proxy_pass http://backend:8000
     └── /uploads/* ──► proxy_pass http://backend:8000
        │
        ▼
  [backend] (Python 3.12 + FastAPI + Uvicorn :8000)
     ├── При старте (entrypoint.sh): alembic upgrade head -> python -m app.seed
     ├── Детерминированная математика (analytics_engine.py, simulator.py)
     ├── Экспорт Excel/CSV и API 1С (exporter.py, integrations_1c.py)
     ├── ИИ-контур (PlusVibe DeepSeek / GigaChat / Deterministic Fallback + OCR)
     └── Локальное хранилище фото (/app/uploads -> Docker volume uploads_data)
        │
        ▼
  [db] (PostgreSQL 16 Alpine :5432, Docker volume pg_data)
```

### 1.2. Стек технологий (100% OSS и соответствие требованиям РФ)

- **Backend:** Python 3.12, FastAPI, SQLAlchemy 2.0, Alembic, Pydantic v2, `openpyxl`, `httpx`, `passlib`/`bcrypt`, `python-jose`/`PyJWT`, `pytest`.
- **База данных:** PostgreSQL 16 (`postgres:16-alpine`), JSONB + GIN-индексы для динамических полей без миграций.
- **Frontend:** React 18, TypeScript (`strict: true`), Vite, Tailwind CSS, Lucide React (единая библиотека иконок), Apache ECharts (`echarts`), Leaflet + OpenStreetMap (BSD-2 + открытые тайлы), локальные шрифты `@fontsource/inter`.
- **ИИ-контур и импортонезависимость:**
  - Запрещены OpenAI, Anthropic, Google Gemini, Google Fonts, Google Maps, Firebase, Auth0 и зарубежные облачные S3.
  - Основная LLM-модель: **`deepseek-v4.1-flash`** через OpenAI-совместимый шлюз PlusVibe, плюс встроенный адаптер **`GigaChatProvider`** (`AI_PROVIDER=gigachat`) и автоматический автономный режим **`DeterministicFallbackProvider`** при отсутствии API-ключа или таймауте (`> 15 с`).

### 1.3. Локальный запуск (разработка и проверка)

**Вариант A — через Docker Compose (одной командой):**

```bash
cp .env.example .env
docker compose up -d --build
```

Проверка готовности и чистого перезапуска с пересозданием БД и повторным сидированием:

```bash
docker compose down -v && docker compose up -d --build
```

**Вариант B — локально без Docker (для разработки и тестов):**

Backend (из папки `backend/`):
```bash
python -m venv .venv
# Windows: .venv\Scripts\activate  |  Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
alembic upgrade head
python -m app.seed
uvicorn app.main:app --reload --port 8000
```

Frontend (из папки `frontend/`):
```bash
npm install
npm run dev      # http://localhost:5173 (проксирует /api и /uploads на :8000)
```

Автотесты:
```bash
# Backend (SQLite in-memory, 59 тестов включая E2E)
cd backend && pytest -q

# Frontend (сборка TypeScript + Vite и unit-тесты Vitest)
cd frontend && npm run build && npm test
```

### 1.4. Продакшн-запуск на Linux VPS

Для развёртывания на VPS используется базовый [docker-compose.yml](../docker-compose.yml) с оверлеем `docker-compose.prod.yml` и конфигом `deploy/Caddyfile`:

- Отключена публикация портов БД (`5432`) и бэкенда (`8000`) наружу (`ports: !reset []`).
- Включены `restart: unless-stopped`, ротация логов (`json-file`, `max-size: 10m`, `max-file: 5`) и Docker `healthcheck` на `db`, `backend`, `frontend`.
- Frontend слушает `127.0.0.1:8080:80` за внешним Nginx/Caddy либо поднимается с готовым профилем `https` для автоматического Let's Encrypt TLS:

```bash
cp .env.example .env
# Заполните безопасные POSTGRES_PASSWORD, JWT_SECRET_KEY, API_1C_TOKEN и PLUSVIBE_API_KEY
SITE_ADDRESS=energy.example.ru docker compose -f docker-compose.yml -f docker-compose.prod.yml --profile https up -d --build
```

---

## 2. Роли и матрица прав доступа (RBAC + ИБ-аудит)

### 2.1. Ролевая модель (5 ролей)

| Роль | Область видимости (Scope) | Основной сценарий |
| :--- | :--- | :--- |
| `staff` | Строго `post_office_id == user.post_office_id` | Сотрудник ОПС: мобильный экран «Моё отделение», передача показаний, OCR фото, отметка задач «Выполнено», создание заявок на ремонт (`task_type_code="repair"`). |
| `manager` | Строго `post_office_id == user.post_office_id` | Руководитель ОПС: контроль показателей своего ОПС, редактирование графика/контактов ОПС, смена статуса аномалий/рекомендаций своего ОПС, HR-рейтинг. |
| `ops` | Вся сеть ОПС | Инженер службы эксплуатации: карта сети, реестр/карточка ОПС, аномалии и ИБ-алерты, календарь ТО/поверок 261-ФЗ, добавление приборов учёта и элементов справочников ТО/оборудования. |
| `regional` | Строго `region_id == user.region_id` (для сетевых отчётов — read-only по своему региону) | Региональный менеджер: сводная аналитика региона, создание/редактирование ОПС региона, симулятор «Что если», журнал аудита по региону, выгрузки 1С. |
| `admin` | Вся сеть без ограничений | Администратор / ИТ / ИБ: полный доступ ко всем разделам, включая No-code Конструктор полей/справочников, региональные тарифы, климат/ГСОП, полный аудит-лог и интеграции 1С. |

### 2.2. Матрица прав по модулям (HTTP `200/201` vs `403`)

| Модуль / Эндпоинт | `staff` | `manager` | `ops` | `regional` | `admin` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `GET /offices`, `GET /offices/{id}` | Своё ОПС | Своё ОПС | Все | Свой регион | Все |
| `POST /offices` | 403 | 403 | 403 | Свой регион | Да |
| `PATCH /offices/{id}` | 403 | Контакты/график своего ОПС | Да | Свой регион | Да |
| `POST /readings`, `POST /readings/ocr-photo` | Своё ОПС | Своё ОПС | Все | Свой регион | Все |
| `POST /tasks` | Только `repair` своего ОПС | Своё ОПС | Все | Свой регион | Все |
| `GET /analytics/network`, `/analytics/compare` | 403 | 403 | Вся сеть | Свой регион | Вся сеть |
| `GET /analytics/hr-rating` | Да | Да | Да | Да | Да |
| `POST /analytics/what-if` (`network`/`region`) | 403 | 403 | Да | Да | Да |
| `POST /constructor/fields`, `PATCH /constructor/fields/{id}` | 403 | 403 | 403 | 403 | Да |
| `POST /constructor/dictionaries/{id}/items` | 403 | 403 | Да | 403 | Да |
| `GET/POST /admin/tariffs`, `/admin/weather` | 403 | 403 | 403 | 403 | Да |
| `GET /admin/audit-logs` | 403 | 403 | Вся сеть | Свой регион | Вся сеть |
| `GET /integrations/1c/accruals` | 403 | 403 | 403 | Свой регион | Да (`+ X-API-Key`) |

### 2.3. Журнал аудита (`audit_logs`) и ИБ-алерты

- **Неизменяемость аудита (append-only):** API не предоставляет эндпоинтов `PATCH`/`DELETE` для `audit_logs`. Фиксируются все действия `create`, `update`, `delete`, `import`, `confirm_anomaly`, `role_switch` с сохранением `user_id`, `user_role`, `entity_type`, `entity_id`, `ip_address`, `created_at` и структуры `diff_json = {"old": ..., "new": ...}`.
- **Флаг инцидента безопасности (`is_safety_alert = true`)** выставляется автоматически при:
  1. критической протечке воды (`water_leak`, `severity = critical`, расход воды > `2×` от среднего за 6 мес.);
  2. аварийном скачке электроэнергии (`electric_overuse`, превышение > `+40%` от базы — риск перегрузки сети и пожароопасности);
  3. просроченной поверке прибора учёта (`verification_risk`, `days_left < 0` — прямое нарушение 261-ФЗ).

---

## 3. Структура БД (15 таблиц) и описание синтетического датасета

### 3.1. Схема базы данных PostgreSQL (15 таблиц)

1. `users` — учётные записи пользователей (RBAC-роль, хэш пароля `bcrypt`, привязка к `region_id`/`post_office_id`, признак `is_demo`).
2. `audit_logs` — append-only журнал аудита изменений (`diff_json` в формате `JSONB`).
3. `regions` — 4 региона присутствия (`MSK`, `SPB`, `EKB`, `KRD`) с координатами центра и масштабом карты.
4. `weather_monthly` — помесячная среднемесячная температура `avg_temp_c`, число дней, рассчитанный `hdd_gsop` и источник (`seed` / `open_meteo` / `manual`). Уникальный ключ `(region_id, year, month)`.
5. `tariffs` — региональные тарифы на 4 ресурса (`electricity`, `heat`, `water`, `gas`) со сроками действия.
6. `dictionaries` — справочники no-code конструктора (системные и пользовательские).
7. `dictionary_items` — значения справочников (`code`, `label`, `meta_json`, `is_active`, `sort_order`).
8. `custom_field_definitions` — схема динамических полей для сущностей `post_office`, `equipment`, `maintenance_task` (поддержка 5 типов: `text`, `number`, `date`, `boolean`, `dictionary`, флаги `is_required`, `is_filterable`, `is_active`).
9. `post_offices` — отделения почтовой связи (индекс, тип, координаты `lat`/`lon`, площадь, этажность, график, посещаемость, тип отопления, фото, **`custom_fields` типа `JSONB` с GIN-индексом**).
10. `equipment` — инженерное оборудование ОПС (котлы, кондиционеры, освещение, ИТП) с `custom_fields`.
11. `meters` — приборы учёта (`resource_type`, серийный номер, единица измерения, интервал и дата следующей поверки `next_verification_date`).
12. `meter_readings` — помесячные показания счётчиков (`value_cumulative`, дельта `consumption`, `cost_rub`, статус валидации `ok`/`warning_confirmed`, источник `manual`/`csv`/`photo_ai`/`seed`). Уникальный ключ `(meter_id, period_year, period_month)`.
13. `maintenance_tasks` — график ТО, уборок, поверок и ремонтов (`status`: `planned`/`in_progress`/`done`/`overdue`, плановая и фактическая стоимость, `proof_photo_url`, `custom_fields`).
14. `anomalies` — детерминированно выявленные аномалии (`anomaly_type`, `severity`, `is_safety_alert`, `actual_value`, `baseline_value`, `deviation_pct`, `overpay_rub_month`, `norm_ref`, `status`).
15. `recommendations` — конкретные энергомеры с расчётом годовой/месячной экономии, `capex_rub`, окупаемости `payback_months` и ссылкой на норматив.

### 3.2. Синтетический датасет (`backend/app/seed.py`)

Генератор строго **идемпотентен** (пропуск при непустой `post_offices`) и **детерминирован** (`random.Random(42)`). Запускается автоматически при старте контейнера `backend`:

- **Горизонт:** 14 месяцев (`2025-10` — `2026-11`), текущий отчётный период — **`2026-11`**.
- **Масштаб:** 4 региона (**30 ОПС** суммарно: Москва — 9, СПб — 7, Екатеринбург — 7, Краснодар — 7), 4 типа отделений (`flagship`, `urban`, `suburban`, `rural`), ~120 задач в календаре работ (включая 4–5 просроченных), 5 системных справочников, 2 предсозданных поля конструктора (`has_led_lighting`, `last_renovation_year`), 15–20 стартовых записей `audit_logs`.
- **Погодный кейс ГСОП:** в Екатеринбурге (`EKB`) ноябрь 2026 (`-9.5 °C`) смоделирован на `4 °C` холоднее ноября 2025 (`-5.5 °C`) — для обычных ОПС рост платежа полностью объясняется климатом (`E_climate` в норме), и ложные аномалии не создаются.
- **6 обязательных демо-кейсов:**
  1. **ОПС `101000` (Москва, Флагман):** ночной перерасход электроэнергии (`+34%` к базе в сен–ноя 2026) → `electric_overuse` (`critical`), рекомендация по LED + графику отключения вывесок/ПК.
  2. **ОПС `191025` (СПб, Городское):** скрытая протечка воды (`2.8×` к среднему в окт–ноя 2026) → `water_leak` (`critical`, `is_safety_alert = true`).
  3. **ОПС `620014` (Екатеринбург, Городское):** перетоп ИТП сверх ГСОП (`+29%` по `E_climate` в окт–ноя 2026) → `heat_overheat_gsop` (`critical`), рекомендация по балансировке ИТП.
  4. **ОПС `623700` (Свердловская обл., Пригородное):** деградация газового котла (рост газопотребления на 1 ГСОП три месяца подряд: `+10% → +17% → +24%`) → `gas_boiler_degradation`.
  5. **Поверки по 261-ФЗ:**
     - **ОПС `350000` (Краснодар):** поверка счётчика воды истекает через 11 дней (`2026-12-05`) → `verification_risk` (`warning`).
     - **ОПС `141000` (Мытищи, МО):** поверка счётчика тепла просрочена на 5 дней (`2026-11-19`) → `verification_risk` (`critical`, `is_safety_alert = true`, финансовый риск норматива ×1,5).
  6. **ОПС `125009` (Москва, Городское):** эталонное «Зелёное ОПС №1» (`−23%` ЭЭ с марта 2026, 100% SLA по работам, класс `A++`, 1-е место в HR-рейтинге).

---

## 4. Правила расчётов и явный список допущений

Вся расчётная математика выполняется **только детерминированным движком на бэкенде** ([analytics_engine.py](../backend/app/services/analytics_engine.py), [simulator.py](../backend/app/services/simulator.py)). LLM-модель не вычисляет показатели и получает готовые факты из БД.

### 4.1. Потребление и защита от ошибок ввода

- Потребление за период: $Q_t = V_t - V_{t-1}$ (либо $Q_t = V_t$, если передан флаг `is_counter_reset = true`).
- Защита от отрицательной дельты: при $V_t < V_{t-1}$ и `is_counter_reset = false` сервер возвращает `HTTP 422`.
- Защита от опечатки (`> 3×`): при наличии истории $\ge 2$ месяцев вычисляется среднее потребление за последние 6 месяцев $\overline{Q}_{6\text{м}}$. Если $Q_t > 3 \cdot \overline{Q}_{6\text{м}}$ и не передан `confirm_anomaly = true`, сервер возвращает `HTTP 409 POSSIBLE_TYPO` с деталями расхода; при подтверждении с комментарием выставляется `validation_status = "warning_confirmed"` и создаётся запись `confirm_anomaly` в `audit_logs`.
- Стоимость: $C_t = Q_t \cdot \text{rate}(\text{region}, \text{resource}, \text{period})$.

### 4.2. Погодная нормализация (ГСОП / HDD) и EnPI / EnB (ИСО 50001)

- Градусо-сутки отопительного периода:
  $$\text{HDD}_{\text{ГСОП}} = \max(0,\; 20.0 - t_{\text{ср}}) \cdot N_{\text{дней}}$$
- При $t_{\text{ср}} \ge 12.0\;^\circ\text{C}$ (неотопительный период) погодная нормализация тепла и газа не применяется.
- Показатели энергетической результативности (**EnPI**):
  - $E_{\text{м}^2} = Q / S_{\text{м}^2}$, $C_{\text{м}^2} = C / S_{\text{м}^2}$
  - $E_{\text{посет.}} = Q / N_{\text{посет.}}$, $C_{\text{посет.}} = C / N_{\text{посет.}}$
  - Погодонормализованный EnPI для отопления: $E_{\text{climate}} = Q / (S_{\text{м}^2} \cdot \text{HDD}_{\text{ГСОП}})$
- Базовая линия (**EnB**, ГОСТ Р ИСО 50001): приоритетно — показатель этого же ОПС за аналогичный месяц прошлого года (YoY); при отсутствии годовой истории — медиана кластера (`office_type_code` + `heating_type`).
- Отклонение от базы:
  $$\Delta\% = \frac{\text{actual} - \text{baseline}}{\text{baseline}} \cdot 100\%$$

### 4.3. Классы энергоэффективности (`A++`–`E`)

Определяются по процентному отклонению удельных затрат $\text{₽/м}^2$ (с учётом ГСОП) от медианы кластера:

| Отклонение от медианы кластера | `<= -30%` | `-30%..-20%` | `-20%..-10%` | `-10%..+5%` | `+5%..+15%` | `+15%..+30%` | `> +30%` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Класс** | `A++` | `A+` | `A` | `B` | `C` | `D` | `E` |

### 4.4. Пять правил детекции аномалий и риск поверки 261-ФЗ

1. **`electric_overuse`:** $E_{\text{м}^2}$ выше базы $> 15\%$ (`warning`) / $> 25\%$ (`critical`); при превышении $> 40\%$ дополнительно ставится `is_safety_alert = true`. Переплата: $(Q - Q_{\text{base}}) \cdot \text{rate}$.
2. **`water_leak`:** расход воды выше $\overline{Q}_{6\text{м}}$ на $> 50\%$ (`warning`) / $> 100\%$ (`critical`, `is_safety_alert = true`). Переплата: $(Q - \overline{Q}_{6\text{м}}) \cdot \text{rate}$.
3. **`heat_overheat_gsop`:** $E_{\text{climate}}$ тепла выше базы $> 15\%$ (`warning`) / $> 25\%$ (`critical`). Переплата: $(E_{\text{climate}} - E_{\text{base}}) \cdot S_{\text{м}^2} \cdot \text{HDD}_{\text{ГСОП}} \cdot \text{rate}$.
4. **`gas_boiler_degradation`:** $E_{\text{climate}}$ газа растёт 3 месяца подряд и в текущем месяце превышает базу $> 15\%$. Переплата рассчитывается аналогично теплу с учётом $\text{HDD}_{\text{ГСОП}}$.
5. **`verification_risk` (261-ФЗ):** до даты `next_verification_date` осталось $\le 30$ дней (`warning`) либо срок истёк (`critical`, `is_safety_alert = true`). **Риск переплаты по нормативу с повышающим коэффициентом ×1,5:**
   $$\text{Risk}_{\text{₽/мес}} = 0.5 \cdot \overline{C}_{6\text{м}}$$

### 4.5. Симулятор «Что если» (`simulator.py`)

Моделирует 5 мероприятий с охватом $p_i \in [0, 1]$ (`led_upgrade`, `night_heating`, `fix_leaks`, `motion_sensors`, `pc_signage_schedule`). Для исключения двойного счёта при комбинации мер на одном ресурсе используется мультипликативная формула:

$$k_{\text{total}} = 1 - \prod_{i} (1 - p_i \cdot k_i)$$

Годовая экономия рассчитывается с коэффициентом сезонности: `× 12` месяцев для электроэнергии/воды и `× 7` отопительных месяцев для тепла/газа. Индикатор `fz261_achieved = true` при общем снижении затрат $\ge 3.0\%$.

### 4.6. HR-рейтинг «Зелёных ОПС» (`0–100` баллов)

$$\text{Score} = 0.50 \cdot \text{EnergyScore} + 0.30 \cdot \text{SLAScore} + 0.20 \cdot \text{DisciplineScore}$$

Где `EnergyScore` оценивает снижение удельного энергопотребления и класс ОПС, `SLAScore` — долю работ (`cleaning`, `to`, `repair`), выполненных в срок без просрочек, `DisciplineScore` — своевременность сдачи показаний без пропусков и неподтверждённых отклонений.

### 4.7. Явный список допущений MVP

1. **Единые региональные тарифы:** тариф на ресурс привязан к региону и периоду (без разделения на зонные тарифы день/ночь и ступенчатые диапазоны мощности).
2. **Отопительный сезон:** для годовых пересчётов тепла/газа в симуляторе принят усреднённый отопительный сезон 7 месяцев и пороговая температура нормализации $+12\;^\circ\text{C}$ при базовой внутренней температуре $+20\;^\circ\text{C}$.
3. **Показания раз в месяц:** модель данных хранит агрегированное месячное показание на счётчик (`UNIQUE (meter_id, period_year, period_month)`), без 15-минутных/почасовых профилей АСКУЭ.
4. **OCR фото счётчика и Open-Meteo:** при отсутствии внешнего ключа ИИ или недоступности внешнего API Open-Meteo система детерминированно переходит в резервный автономный режим (`mode = "fallback"`).

---

## 5. REST API, экспорт Excel/CSV, 1С, архитектура ИИ-контура и ограничения MVP

### 5.1. Ключевые группы REST API (`/api/v1`)

Подробные схемы запросов и ответов зафиксированы в [docs/API_CONTRACTS.md](API_CONTRACTS.md) и в интерактивном Swagger UI `/api/docs`:

- **Health & Auth:** `GET /health`, `POST /auth/login`, `POST /auth/demo-switch`, `GET /auth/me`.
- **Карта и реестр ОПС:** `GET /map/offices`, `GET/POST /offices`, `GET/PATCH /offices/{id}`, `POST /offices/{id}/photos`.
- **Счётчики, показания, импорт, OCR:** `GET/POST /offices/{id}/meters`, `GET/POST /readings`, `GET /readings/import/template`, `POST /readings/import/preview`, `POST /readings/import/commit`, `POST /readings/ocr-photo`.
- **Работы и поверки 261-ФЗ:** `GET/POST /tasks`, `PATCH /tasks/{id}`, `POST /tasks/{id}/proof-photo`, `GET /tasks/verifications-risk`.
- **No-code Конструктор:** `GET/POST /constructor/dictionaries`, `POST /constructor/dictionaries/{id}/items`, `PATCH /constructor/dictionaries/items/{item_id}`, `GET/POST /constructor/fields`, `PATCH /constructor/fields/{id}`.
- **Аналитика и «Что если»:** `GET /analytics/network`, `GET /analytics/office/{id}`, `GET /analytics/compare`, `GET/PATCH /analytics/anomalies`, `GET/PATCH /analytics/recommendations`, `POST /analytics/what-if`, `GET /analytics/hr-rating`.
- **ИИ-ассистент:** `POST /ai/chat`.
- **Экспорт, 1С и Администрирование:** `GET /export/offices.xlsx`, `GET /export/readings-1c.csv`, `GET /export/recommendations.xlsx`, `GET /integrations/1c/accruals`, `POST /integrations/1c/readings`, `GET/POST /admin/tariffs`, `GET/POST /admin/weather`, `POST /admin/weather/sync-open-meteo`, `GET /admin/audit-logs`.

### 5.2. Форматы экспорта Excel/CSV и интеграция с 1С

- **`GET /api/v1/export/offices.xlsx`:** экспортирует отфильтрованный список ОПС вместе с динамически созданными активными полями из Конструктора (`custom_fields`).
- **`GET /api/v1/export/recommendations.xlsx`:** перечень мероприятий, экономия, CAPEX, окупаемость и ссылки на 261-ФЗ / ИСО 50001.
- **`GET /api/v1/export/readings-1c.csv`:** CSV-файл в кодировке **`UTF-8` с BOM (`\xef\xbb\xbf`)** и разделителем точка с запятой (`;`) для корректного открытия в российском Excel и загрузки в 1С без искажения кириллицы.
- **Прямой REST-обмен с 1С:** защищён заголовком `X-API-Key: <API_1C_TOKEN>` (или JWT `admin`/`regional` для просмотра начислений):
  - `GET /api/v1/integrations/1c/accruals` — агрегированные начисления по индексам ОПС и видам ресурсов;
  - `POST /api/v1/integrations/1c/readings` — пакетный приём показаний из внешней учётной системы 1С с пересчётом аномалий.

### 5.3. Архитектура ИИ-контура (`backend/app/services/ai/`)

1. **`context_builder.py`:** принимает `screen_context` (`page`, `office_id`, `region_id`, `period`, `filters`), применяет RBAC-фильтрацию (маскирование email/телефонов регулярными выражениями, запрет утечки токенов/ПДн), выгружает актуальные цифры из БД и 3–5 релевантных карточек из `knowledge_base.json` (261-ФЗ, ГОСТ Р ИСО 50001, каталог энергомер).
2. **Провайдеры (`provider.py`):**
   - `PlusVibeProvider` (по умолчанию, модель `deepseek-v4.1-flash`, OpenAI-compatible HTTP client);
   - `GigaChatProvider` (готовый OAuth + REST адаптер под Сбер GigaChat при `AI_PROVIDER=gigachat`);
   - `DeterministicFallbackProvider` (автоматически формирует структурированный Markdown-ответ и список источников при отсутствии ключа или таймауте > 15 сек).
3. **Защита и производительность:** TTL-кэш в памяти на 10 мин для частых контекстных запросов, rate-limit `20 запросов/мин` на пользователя/IP, `max_tokens = 900`.
4. **OCR фото счётчиков (`ocr_service.py`):** `POST /api/v1/readings/ocr-photo` принимает JPEG/PNG/WebP до 5 МБ, извлекает показание через LLM Vision либо безопасный fallback и возвращает `recognized_value`, `confidence`, `raw_text` и `mode`.

### 5.4. Ограничения MVP

- Загружаемые фото ОПС и акты выполненных работ хранятся в локальном volume Docker `/app/uploads` (при масштабировании на несколько реплик бэкенда требуется общий сетевой volume или S3-совместимое объектное хранилище внутри контура РФ).
- Кэш быстрых ИИ-ответов и rate-limiter хранятся в памяти процесса Python (для кластера из нескольких воркеров на продакшне целесообразен вынос в Redis).
- Интеграция с внешними приборами АСКУЭ на уровне MVP эмулируется через пакетный импорт CSV/XLSX, OCR по фото и REST API 1С.
