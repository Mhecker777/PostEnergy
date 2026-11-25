import calendar
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
import random

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.db.models.analytics import MaintenanceTask
from app.db.models.constructor import (
    CustomFieldDefinition,
    Dictionary,
    DictionaryItem,
)
from app.db.models.geo import Region, Tariff, WeatherMonthly
from app.db.models.office import Equipment, Meter, MeterReading, PostOffice
from app.db.models.user import AuditLog, User
from app.db.session import SessionLocal
from app.services.analytics_engine import calc_hdd_gsop, recalculate_all


PERIOD_MONTHS: list[tuple[int, int]] = [
    (2025, 10),
    (2025, 11),
    (2025, 12),
    (2026, 1),
    (2026, 2),
    (2026, 3),
    (2026, 4),
    (2026, 5),
    (2026, 6),
    (2026, 7),
    (2026, 8),
    (2026, 9),
    (2026, 10),
    (2026, 11),
]

WEATHER_TEMPS_C: dict[str, dict[tuple[int, int], float]] = {
    "MSK": {
        (2025, 10): 5.8,
        (2025, 11): 0.2,
        (2025, 12): -4.5,
        (2026, 1): -7.8,
        (2026, 2): -6.9,
        (2026, 3): -0.5,
        (2026, 4): 7.4,
        (2026, 5): 14.2,
        (2026, 6): 18.5,
        (2026, 7): 20.6,
        (2026, 8): 18.9,
        (2026, 9): 12.8,
        (2026, 10): 5.5,
        (2026, 11): -0.4,
    },
    "SPB": {
        (2025, 10): 6.1,
        (2025, 11): 1.4,
        (2025, 12): -2.8,
        (2026, 1): -5.9,
        (2026, 2): -5.4,
        (2026, 3): 0.3,
        (2026, 4): 6.2,
        (2026, 5): 12.5,
        (2026, 6): 16.9,
        (2026, 7): 19.2,
        (2026, 8): 17.6,
        (2026, 9): 12.1,
        (2026, 10): 5.9,
        (2026, 11): 1.1,
    },
    "EKB": {
        (2025, 10): 2.5,
        (2025, 11): -5.5,
        (2025, 12): -11.8,
        (2026, 1): -14.6,
        (2026, 2): -12.4,
        (2026, 3): -4.2,
        (2026, 4): 5.1,
        (2026, 5): 12.8,
        (2026, 6): 17.4,
        (2026, 7): 19.5,
        (2026, 8): 16.8,
        (2026, 9): 9.8,
        (2026, 10): 1.9,
        (2026, 11): -9.5,
    },
    "KRD": {
        (2025, 10): 13.8,
        (2025, 11): 7.2,
        (2025, 12): 2.6,
        (2026, 1): 0.8,
        (2026, 2): 2.1,
        (2026, 3): 7.5,
        (2026, 4): 13.6,
        (2026, 5): 18.8,
        (2026, 6): 22.9,
        (2026, 7): 25.4,
        (2026, 8): 24.8,
        (2026, 9): 19.3,
        (2026, 10): 13.4,
        (2026, 11): 6.8,
    },
}

TARIFF_MATRIX: dict[str, dict[str, tuple[str, Decimal]]] = {
    "MSK": {
        "electricity": ("кВт·ч", Decimal("8.60")),
        "heat": ("Гкал", Decimal("3350.00")),
        "water": ("м³", Decimal("112.00")),
        "gas": ("м³", Decimal("8.90")),
    },
    "SPB": {
        "electricity": ("кВт·ч", Decimal("7.90")),
        "heat": ("Гкал", Decimal("3100.00")),
        "water": ("м³", Decimal("98.00")),
        "gas": ("м³", Decimal("8.70")),
    },
    "EKB": {
        "electricity": ("кВт·ч", Decimal("7.10")),
        "heat": ("Гкал", Decimal("2750.00")),
        "water": ("м³", Decimal("86.00")),
        "gas": ("м³", Decimal("8.10")),
    },
    "KRD": {
        "electricity": ("кВт·ч", Decimal("7.40")),
        "heat": ("Гкал", Decimal("2950.00")),
        "water": ("м³", Decimal("92.00")),
        "gas": ("м³", Decimal("8.40")),
    },
}

OFFICE_SPECS: list[dict[str, object]] = [
    # MSK (9: 2 flagship, 4 urban, 2 suburban, 1 rural)
    {
        "postal_code": "101000",
        "name": "ОПС №101000 Главпочтамт",
        "region": "MSK",
        "type": "flagship",
        "heating": "central",
        "address": "г. Москва, ул. Мясницкая, д. 26",
        "lat": 55.7623,
        "lon": 37.6383,
        "area_m2": 290.0,
        "floors": 2,
        "visitors": 12400,
        "schedule": "Пн-Вс 08:00-22:00",
        "led": False,
        "renovation_year": 2018,
    },
    {
        "postal_code": "119019",
        "name": "ОПС №119019 Арбат",
        "region": "MSK",
        "type": "flagship",
        "heating": "central",
        "address": "г. Москва, ул. Новый Арбат, д. 2",
        "lat": 55.7521,
        "lon": 37.5992,
        "area_m2": 245.0,
        "floors": 2,
        "visitors": 10800,
        "schedule": "Пн-Вс 08:00-22:00",
        "led": True,
        "renovation_year": 2022,
    },
    {
        "postal_code": "125009",
        "name": "ОПС №125009 Тверское",
        "region": "MSK",
        "type": "urban",
        "heating": "central",
        "address": "г. Москва, ул. Тверская, д. 9",
        "lat": 55.7604,
        "lon": 37.6095,
        "area_m2": 135.0,
        "floors": 1,
        "visitors": 5900,
        "schedule": "Пн-Сб 08:00-20:00",
        "led": True,
        "renovation_year": 2025,
    },
    {
        "postal_code": "141000",
        "name": "ОПС №141000 Мытищи",
        "region": "MSK",
        "type": "urban",
        "heating": "central",
        "address": "Московская обл., г. Мытищи, Новомытищинский пр-т, д. 30",
        "lat": 55.9105,
        "lon": 37.7364,
        "area_m2": 125.0,
        "floors": 1,
        "visitors": 4800,
        "schedule": "Пн-Сб 08:00-20:00",
        "led": True,
        "renovation_year": 2021,
    },
    {
        "postal_code": "115184",
        "name": "ОПС №115184 Замоскворечье",
        "region": "MSK",
        "type": "urban",
        "heating": "central",
        "address": "г. Москва, ул. Пятницкая, д. 41",
        "lat": 55.7386,
        "lon": 37.6285,
        "area_m2": 115.0,
        "floors": 1,
        "visitors": 4400,
        "schedule": "Пн-Сб 08:00-20:00",
        "led": True,
        "renovation_year": 2022,
    },
    {
        "postal_code": "127018",
        "name": "ОПС №127018 Марьина Роща",
        "region": "MSK",
        "type": "urban",
        "heating": "central",
        "address": "г. Москва, ул. Сущёвский Вал, д. 23",
        "lat": 55.7924,
        "lon": 37.6042,
        "area_m2": 110.0,
        "floors": 1,
        "visitors": 4100,
        "schedule": "Пн-Сб 08:00-20:00",
        "led": False,
        "renovation_year": 2019,
    },
    {
        "postal_code": "143000",
        "name": "ОПС №143000 Одинцово",
        "region": "MSK",
        "type": "suburban",
        "heating": "gas_boiler",
        "address": "Московская обл., г. Одинцово, Можайское ш., д. 71",
        "lat": 55.6789,
        "lon": 37.2639,
        "area_m2": 76.0,
        "floors": 1,
        "visitors": 2200,
        "schedule": "Пн-Сб 09:00-19:00",
        "led": True,
        "renovation_year": 2021,
    },
    {
        "postal_code": "140000",
        "name": "ОПС №140000 Люберцы",
        "region": "MSK",
        "type": "suburban",
        "heating": "gas_boiler",
        "address": "Московская обл., г. Люберцы, Октябрьский пр-т, д. 145",
        "lat": 55.6772,
        "lon": 37.8935,
        "area_m2": 72.0,
        "floors": 1,
        "visitors": 2100,
        "schedule": "Пн-Сб 09:00-19:00",
        "led": True,
        "renovation_year": 2020,
    },
    {
        "postal_code": "142100",
        "name": "ОПС №142100 Подольск-Сельское",
        "region": "MSK",
        "type": "rural",
        "heating": "electric",
        "address": "Московская обл., г.о. Подольск, с. Сынково, д. 12",
        "lat": 55.3832,
        "lon": 37.6194,
        "area_m2": 42.0,
        "floors": 1,
        "visitors": 820,
        "schedule": "Вт-Сб 09:00-17:00",
        "led": False,
        "renovation_year": 2017,
    },
    # SPB (7: 1 flagship, 3 urban, 2 suburban, 1 rural)
    {
        "postal_code": "190000",
        "name": "ОПС №190000 Почтамтская",
        "region": "SPB",
        "type": "flagship",
        "heating": "central",
        "address": "г. Санкт-Петербург, ул. Почтамтская, д. 9",
        "lat": 59.9323,
        "lon": 30.2994,
        "area_m2": 265.0,
        "floors": 2,
        "visitors": 11200,
        "schedule": "Пн-Вс 08:00-21:00",
        "led": True,
        "renovation_year": 2023,
    },
    {
        "postal_code": "191025",
        "name": "ОПС №191025 Невский",
        "region": "SPB",
        "type": "urban",
        "heating": "central",
        "address": "г. Санкт-Петербург, Невский пр., д. 87",
        "lat": 59.9311,
        "lon": 30.3609,
        "area_m2": 120.0,
        "floors": 1,
        "visitors": 5400,
        "schedule": "Пн-Сб 08:00-20:00",
        "led": True,
        "renovation_year": 2021,
    },
    {
        "postal_code": "197198",
        "name": "ОПС №197198 Петроградское",
        "region": "SPB",
        "type": "urban",
        "heating": "central",
        "address": "г. Санкт-Петербург, Большой пр. П.С., д. 35",
        "lat": 59.9574,
        "lon": 30.3016,
        "area_m2": 108.0,
        "floors": 1,
        "visitors": 4300,
        "schedule": "Пн-Сб 08:00-20:00",
        "led": True,
        "renovation_year": 2022,
    },
    {
        "postal_code": "195112",
        "name": "ОПС №195112 Малая Охта",
        "region": "SPB",
        "type": "urban",
        "heating": "central",
        "address": "г. Санкт-Петербург, Заневский пр., д. 28",
        "lat": 59.9301,
        "lon": 30.4227,
        "area_m2": 116.0,
        "floors": 1,
        "visitors": 4600,
        "schedule": "Пн-Сб 08:00-20:00",
        "led": False,
        "renovation_year": 2019,
    },
    {
        "postal_code": "196601",
        "name": "ОПС №196601 Пушкин",
        "region": "SPB",
        "type": "suburban",
        "heating": "gas_boiler",
        "address": "г. Санкт-Петербург, г. Пушкин, ул. Московская, д. 25",
        "lat": 59.7195,
        "lon": 30.4092,
        "area_m2": 70.0,
        "floors": 1,
        "visitors": 1950,
        "schedule": "Пн-Сб 09:00-19:00",
        "led": True,
        "renovation_year": 2021,
    },
    {
        "postal_code": "198510",
        "name": "ОПС №198510 Петергоф",
        "region": "SPB",
        "type": "suburban",
        "heating": "gas_boiler",
        "address": "г. Санкт-Петербург, г. Петергоф, Санкт-Петербургский пр., д. 42",
        "lat": 59.8825,
        "lon": 29.9086,
        "area_m2": 68.0,
        "floors": 1,
        "visitors": 1800,
        "schedule": "Пн-Сб 09:00-19:00",
        "led": True,
        "renovation_year": 2020,
    },
    {
        "postal_code": "188640",
        "name": "ОПС №188640 Всеволожск",
        "region": "SPB",
        "type": "rural",
        "heating": "electric",
        "address": "Ленинградская обл., г. Всеволожск, Всеволожский пр., д. 14",
        "lat": 60.0226,
        "lon": 30.6542,
        "area_m2": 40.0,
        "floors": 1,
        "visitors": 760,
        "schedule": "Вт-Сб 09:00-17:00",
        "led": False,
        "renovation_year": 2018,
    },
    # EKB (7: 1 flagship, 3 urban, 2 suburban, 1 rural)
    {
        "postal_code": "620000",
        "name": "ОПС №620000 Екатеринбург-Центр",
        "region": "EKB",
        "type": "flagship",
        "heating": "central",
        "address": "г. Екатеринбург, пр. Ленина, д. 39",
        "lat": 56.8384,
        "lon": 60.6107,
        "area_m2": 250.0,
        "floors": 2,
        "visitors": 9800,
        "schedule": "Пн-Вс 08:00-21:00",
        "led": True,
        "renovation_year": 2023,
    },
    {
        "postal_code": "620014",
        "name": "ОПС №620014 Малышева",
        "region": "EKB",
        "type": "urban",
        "heating": "central",
        "address": "г. Екатеринбург, ул. Малышева, д. 15",
        "lat": 56.8348,
        "lon": 60.5912,
        "area_m2": 128.0,
        "floors": 1,
        "visitors": 4900,
        "schedule": "Пн-Сб 08:00-20:00",
        "led": True,
        "renovation_year": 2020,
    },
    {
        "postal_code": "620075",
        "name": "ОПС №620075 Восточное",
        "region": "EKB",
        "type": "urban",
        "heating": "central",
        "address": "г. Екатеринбург, ул. Восточная, д. 68",
        "lat": 56.8435,
        "lon": 60.6318,
        "area_m2": 118.0,
        "floors": 1,
        "visitors": 4200,
        "schedule": "Пн-Сб 08:00-20:00",
        "led": True,
        "renovation_year": 2022,
    },
    {
        "postal_code": "620102",
        "name": "ОПС №620102 Юго-Западное",
        "region": "EKB",
        "type": "urban",
        "heating": "central",
        "address": "г. Екатеринбург, ул. Белореченская, д. 18",
        "lat": 56.8194,
        "lon": 60.5623,
        "area_m2": 112.0,
        "floors": 1,
        "visitors": 3900,
        "schedule": "Пн-Сб 08:00-20:00",
        "led": True,
        "renovation_year": 2021,
    },
    {
        "postal_code": "623700",
        "name": "ОПС №623700 Берёзовский",
        "region": "EKB",
        "type": "suburban",
        "heating": "gas_boiler",
        "address": "Свердловская обл., г. Берёзовский, ул. Театральная, д. 11",
        "lat": 56.9083,
        "lon": 60.8021,
        "area_m2": 74.0,
        "floors": 1,
        "visitors": 1850,
        "schedule": "Пн-Сб 09:00-19:00",
        "led": True,
        "renovation_year": 2019,
    },
    {
        "postal_code": "624090",
        "name": "ОПС №624090 Верхняя Пышма",
        "region": "EKB",
        "type": "suburban",
        "heating": "gas_boiler",
        "address": "Свердловская обл., г. Верхняя Пышма, Успенский пр., д. 52",
        "lat": 56.9735,
        "lon": 60.5819,
        "area_m2": 78.0,
        "floors": 1,
        "visitors": 2050,
        "schedule": "Пн-Сб 09:00-19:00",
        "led": True,
        "renovation_year": 2022,
    },
    {
        "postal_code": "624000",
        "name": "ОПС №624000 Арамиль",
        "region": "EKB",
        "type": "rural",
        "heating": "electric",
        "address": "Свердловская обл., г. Арамиль, ул. Рабочая, д. 120",
        "lat": 56.6968,
        "lon": 60.8342,
        "area_m2": 44.0,
        "floors": 1,
        "visitors": 790,
        "schedule": "Вт-Сб 09:00-17:00",
        "led": False,
        "renovation_year": 2018,
    },
    # KRD (7: 1 flagship, 3 urban, 2 suburban, 1 rural)
    {
        "postal_code": "350000",
        "name": "ОПС №350000 Краснодар-Главное",
        "region": "KRD",
        "type": "flagship",
        "heating": "central",
        "address": "г. Краснодар, ул. Красная, д. 72",
        "lat": 45.0328,
        "lon": 38.9762,
        "area_m2": 230.0,
        "floors": 2,
        "visitors": 9400,
        "schedule": "Пн-Вс 08:00-21:00",
        "led": True,
        "renovation_year": 2022,
    },
    {
        "postal_code": "350020",
        "name": "ОПС №350020 Северное",
        "region": "KRD",
        "type": "urban",
        "heating": "central",
        "address": "г. Краснодар, ул. Северная, д. 320",
        "lat": 45.0489,
        "lon": 38.9794,
        "area_m2": 105.0,
        "floors": 1,
        "visitors": 3950,
        "schedule": "Пн-Сб 08:00-20:00",
        "led": True,
        "renovation_year": 2021,
    },
    {
        "postal_code": "350063",
        "name": "ОПС №350063 Кубанское",
        "region": "KRD",
        "type": "urban",
        "heating": "central",
        "address": "г. Краснодар, ул. Кубанская Набережная, д. 37",
        "lat": 45.0211,
        "lon": 38.9604,
        "area_m2": 112.0,
        "floors": 1,
        "visitors": 4100,
        "schedule": "Пн-Сб 08:00-20:00",
        "led": True,
        "renovation_year": 2023,
    },
    {
        "postal_code": "350072",
        "name": "ОПС №350072 Московское",
        "region": "KRD",
        "type": "urban",
        "heating": "central",
        "address": "г. Краснодар, ул. Московская, д. 69",
        "lat": 45.0637,
        "lon": 39.0012,
        "area_m2": 98.0,
        "floors": 1,
        "visitors": 3600,
        "schedule": "Пн-Сб 08:00-20:00",
        "led": False,
        "renovation_year": 2020,
    },
    {
        "postal_code": "353204",
        "name": "ОПС №353204 Динская",
        "region": "KRD",
        "type": "suburban",
        "heating": "gas_boiler",
        "address": "Краснодарский край, ст. Динская, ул. Красная, д. 55",
        "lat": 45.2145,
        "lon": 39.2248,
        "area_m2": 64.0,
        "floors": 1,
        "visitors": 1650,
        "schedule": "Пн-Сб 09:00-19:00",
        "led": True,
        "renovation_year": 2021,
    },
    {
        "postal_code": "353290",
        "name": "ОПС №353290 Горячий Ключ",
        "region": "KRD",
        "type": "suburban",
        "heating": "gas_boiler",
        "address": "Краснодарский край, г. Горячий Ключ, ул. Ленина, д. 191",
        "lat": 44.6347,
        "lon": 39.1325,
        "area_m2": 62.0,
        "floors": 1,
        "visitors": 1520,
        "schedule": "Пн-Сб 09:00-19:00",
        "led": True,
        "renovation_year": 2020,
    },
    {
        "postal_code": "353211",
        "name": "ОПС №353211 Новотитаровская",
        "region": "KRD",
        "type": "rural",
        "heating": "electric",
        "address": "Краснодарский край, ст. Новотитаровская, ул. Советская, д. 63",
        "lat": 45.2364,
        "lon": 38.9852,
        "area_m2": 38.0,
        "floors": 1,
        "visitors": 680,
        "schedule": "Вт-Сб 09:00-17:00",
        "led": False,
        "renovation_year": 2019,
    },
]

SYSTEM_DICTIONARIES: list[tuple[str, str, str, list[tuple[str, str]]]] = [
    (
        "office_types",
        "Типы отделений почтовой связи",
        "Классификация ОПС по масштабу и потоку посетителей",
        [
            ("flagship", "Флагман"),
            ("urban", "Городское"),
            ("suburban", "Пригородное"),
            ("rural", "Сельское"),
        ],
    ),
    (
        "equipment_types",
        "Типы инженерного оборудования",
        "Справочник узлов и систем жизнеобеспечения ОПС",
        [
            ("itp", "Тепловой узел (ИТП)"),
            ("gas_boiler", "Газовый котёл"),
            ("led_lighting", "Система освещения"),
            ("hvac", "Вентиляция и кондиционирование"),
            ("electric_heater", "Электроотопление"),
        ],
    ),
    (
        "resources",
        "Коммунальные ресурсы",
        "Учитываемые виды энергоресурсов и воды",
        [
            ("electricity", "Электроэнергия"),
            ("heat", "Тепловая энергия"),
            ("water", "Холодное и горячее водоснабжение"),
            ("gas", "Природный газ"),
        ],
    ),
    (
        "task_types",
        "Типы эксплуатационных работ",
        "Категории задач календаря и заявок ОПС",
        [
            ("cleaning", "Уборка"),
            ("to", "Техобслуживание"),
            ("verification", "Поверка прибора"),
            ("repair", "Ремонт"),
        ],
    ),
    (
        "contractors",
        "Подрядные организации",
        "Аккредитованные сервисные и метрологические подрядчики",
        [
            ("teplo_service", "ООО «ТеплоСервис»"),
            ("electro_montazh", "АО «ЭлектроМонтаж»"),
            ("vodokanal_rem", "ООО «АкваКонтроль»"),
            ("clean_post", "ООО «Чистая Почта»"),
            ("metrolog_rf", "ФБУ «РосМетрология»"),
        ],
    ),
]


def _seed_dictionaries_and_fields(db: Session) -> None:
    for code, name, desc, items in SYSTEM_DICTIONARIES:
        dictionary = Dictionary(
            code=code,
            name=name,
            description=desc,
            is_system=True,
        )
        db.add(dictionary)
        db.flush()
        for idx, (item_code, item_label) in enumerate(items, start=1):
            db.add(
                DictionaryItem(
                    dictionary_id=dictionary.id,
                    code=item_code,
                    label=item_label,
                    meta_json={},
                    is_active=True,
                    sort_order=idx,
                )
            )

    db.add_all(
        [
            CustomFieldDefinition(
                entity_type="post_office",
                field_key="has_led_lighting",
                label="LED-освещение",
                field_type="boolean",
                unit=None,
                is_required=False,
                is_filterable=True,
                is_active=True,
            ),
            CustomFieldDefinition(
                entity_type="post_office",
                field_key="last_renovation_year",
                label="Год последнего капремонта",
                field_type="number",
                unit="г.",
                is_required=False,
                is_filterable=True,
                is_active=True,
            ),
        ]
    )


def _base_electricity_e_m2(office_type: str, heating: str) -> float:
    base = {
        "flagship": 14.5,
        "urban": 12.0,
        "suburban": 10.5,
        "rural": 9.0,
    }[office_type]
    if heating == "electric":
        return base + 4.5
    return base


def _seed_impl(db: Session) -> None:
    if db.scalar(select(PostOffice.id).limit(1)) is not None:
        return

    rng = random.Random(42)

    region_defs = [
        ("MSK", "Москва и область", 55.7558, 37.6173, 10),
        ("SPB", "Санкт-Петербург и ЛО", 59.9343, 30.3351, 10),
        ("EKB", "Екатеринбург и область", 56.8389, 60.6057, 10),
        ("KRD", "Краснодар и край", 45.0355, 38.9753, 10),
    ]
    regions_by_code: dict[str, Region] = {}
    for code, name, lat, lon, zoom in region_defs:
        reg = Region(
            code=code,
            name=name,
            center_lat=lat,
            center_lon=lon,
            default_zoom=zoom,
        )
        db.add(reg)
        regions_by_code[code] = reg
    db.flush()

    weather_by_key: dict[tuple[str, int, int], WeatherMonthly] = {}
    for region_code, months_map in WEATHER_TEMPS_C.items():
        region = regions_by_code[region_code]
        for year, month in PERIOD_MONTHS:
            avg_temp = months_map[(year, month)]
            days = calendar.monthrange(year, month)[1]
            hdd = calc_hdd_gsop(avg_temp, days)
            wm = WeatherMonthly(
                region_id=region.id,
                year=year,
                month=month,
                avg_temp_c=avg_temp,
                days_in_month=days,
                hdd_gsop=hdd,
                source="seed",
            )
            db.add(wm)
            weather_by_key[(region_code, year, month)] = wm

    for region_code, res_map in TARIFF_MATRIX.items():
        region = regions_by_code[region_code]
        for res_type, (unit, rate) in res_map.items():
            db.add(
                Tariff(
                    region_id=region.id,
                    resource_type=res_type,
                    unit=unit,
                    rate_rub=rate,
                    effective_from=date(2025, 1, 1),
                    effective_to=None,
                )
            )

    _seed_dictionaries_and_fields(db)

    offices_by_code: dict[str, PostOffice] = {}
    manager_names = [
        "Смирнова Е.А.",
        "Кузнецова О.В.",
        "Попова Н.И.",
        "Соколова М.С.",
        "Лебедева Т.П.",
    ]
    engineer_names = [
        "Волков А.Н.",
        "Морозов Д.С.",
        "Новиков И.В.",
        "Козлов П.А.",
    ]

    for idx, spec in enumerate(OFFICE_SPECS):
        reg_code = str(spec["region"])
        region = regions_by_code[reg_code]
        office = PostOffice(
            postal_code=str(spec["postal_code"]),
            name=str(spec["name"]),
            region_id=region.id,
            office_type_code=str(spec["type"]),
            address=str(spec["address"]),
            lat=float(spec["lat"]),
            lon=float(spec["lon"]),
            area_m2=float(spec["area_m2"]),
            floors=int(spec["floors"]),
            work_schedule=str(spec["schedule"]),
            monthly_visitors=int(spec["visitors"]),
            heating_type=str(spec["heating"]),
            manager_name=manager_names[idx % len(manager_names)],
            engineer_name=engineer_names[idx % len(engineer_names)],
            photos_json=[],
            custom_fields={
                "has_led_lighting": bool(spec["led"]),
                "last_renovation_year": int(spec["renovation_year"]),
            },
        )
        db.add(office)
        offices_by_code[office.postal_code] = office
    db.flush()

    # Demo users (password: demo1234)
    pw_hash = hash_password("demo1234")
    demo_users = [
        User(
            email="staff@post-energy.ru",
            password_hash=pw_hash,
            full_name="Алексеева Анна (Сотрудник ОПС 101000)",
            role="staff",
            region_id=regions_by_code["MSK"].id,
            post_office_id=offices_by_code["101000"].id,
            is_demo=True,
        ),
        User(
            email="manager@post-energy.ru",
            password_hash=pw_hash,
            full_name="Соколов Сергей (Руководитель ОПС 101000)",
            role="manager",
            region_id=regions_by_code["MSK"].id,
            post_office_id=offices_by_code["101000"].id,
            is_demo=True,
        ),
        User(
            email="ops@post-energy.ru",
            password_hash=pw_hash,
            full_name="Громов Дмитрий (Инженер эксплуатации)",
            role="ops",
            region_id=None,
            post_office_id=None,
            is_demo=True,
        ),
        User(
            email="regional@post-energy.ru",
            password_hash=pw_hash,
            full_name="Орлова Елена (Региональный менеджер ЕКБ)",
            role="regional",
            region_id=regions_by_code["EKB"].id,
            post_office_id=None,
            is_demo=True,
        ),
        User(
            email="admin@post-energy.ru",
            password_hash=pw_hash,
            full_name="Воронов Михаил (Администратор)",
            role="admin",
            region_id=None,
            post_office_id=None,
            is_demo=True,
        ),
    ]
    db.add_all(demo_users)
    db.flush()

    admin_user = demo_users[4]
    ops_user = demo_users[2]

    # Equipment, Meters & 14-month MeterReadings
    meters_by_office: dict[str, list[Meter]] = {}
    for spec in OFFICE_SPECS:
        code = str(spec["postal_code"])
        reg_code = str(spec["region"])
        office = offices_by_code[code]
        heating = str(spec["heating"])
        area_m2 = float(spec["area_m2"])
        visitors = int(spec["visitors"])
        office_type = str(spec["type"])

        # Equipment
        db.add(
            Equipment(
                post_office_id=office.id,
                equipment_type_code="led_lighting",
                name="Щит освещения клиентского зала",
                power_kw=round(area_m2 * 0.025, 1),
                install_year=int(spec["renovation_year"]),
                status="active",
                custom_fields={},
            )
        )
        if heating == "central":
            db.add(
                Equipment(
                    post_office_id=office.id,
                    equipment_type_code="itp",
                    name="Тепловой узел ИТП",
                    power_kw=round(area_m2 * 0.12, 1),
                    install_year=int(spec["renovation_year"]),
                    status="needs_service" if code == "620014" else "active",
                    custom_fields={},
                )
            )
        elif heating == "gas_boiler":
            db.add(
                Equipment(
                    post_office_id=office.id,
                    equipment_type_code="gas_boiler",
                    name="Газовый котёл Baxi Eco",
                    power_kw=round(area_m2 * 0.14, 1),
                    install_year=int(spec["renovation_year"]),
                    status="needs_service" if code == "623700" else "active",
                    custom_fields={},
                )
            )
        else:
            db.add(
                Equipment(
                    post_office_id=office.id,
                    equipment_type_code="electric_heater",
                    name="Конвекторы электроотопления",
                    power_kw=round(area_m2 * 0.11, 1),
                    install_year=int(spec["renovation_year"]),
                    status="active",
                    custom_fields={},
                )
            )

        # Meters
        resource_list = ["electricity", "water"]
        if heating == "central":
            resource_list.append("heat")
        elif heating == "gas_boiler":
            resource_list.append("gas")

        office_meters: list[Meter] = []
        for r_idx, res in enumerate(resource_list, start=1):
            unit, _ = TARIFF_MATRIX[reg_code][res]
            next_verif = date(2028 + (int(code) + r_idx) % 3, 6, 15)
            if code == "350000" and res == "water":
                next_verif = date(2026, 12, 5)  # Demo Case 5a: 11 days left
            elif code == "141000" and res == "heat":
                next_verif = date(2026, 11, 19)  # Demo Case 5b: 5 days overdue

            meter = Meter(
                post_office_id=office.id,
                resource_type=res,
                serial_number=f"{res[:2].upper()}-{code}-{r_idx:02d}",
                unit=unit,
                installed_at=date(2023, 3, 1),
                verification_interval_months=48 if res == "water" else 72,
                next_verification_date=next_verif,
                is_active=True,
            )
            db.add(meter)
            office_meters.append(meter)
        db.flush()
        meters_by_office[code] = office_meters

        # Readings for 14 months
        base_elec_m2 = _base_electricity_e_m2(office_type, heating)
        base_water_m3 = max(6.0, round(visitors / 220.0, 2))
        base_heat_e_clim = 0.00018
        base_gas_e_clim = 0.0115

        for meter in office_meters:
            res = meter.resource_type
            _, rate = TARIFF_MATRIX[reg_code][res]
            cumulative = Decimal(str(1000 + (int(code) % 500)))

            for year, month in PERIOD_MONTHS:
                wm = weather_by_key[(reg_code, year, month)]
                jitter = 1.0 + rng.uniform(-0.03, 0.03)

                if res == "electricity":
                    factor = 1.0
                    if heating == "electric" and wm.avg_temp_c < 12.0:
                        factor = 1.0 + max(0.0, (12.0 - wm.avg_temp_c) * 0.025)
                    if code == "101000" and (year, month) in (
                        (2026, 9),
                        (2026, 10),
                        (2026, 11),
                    ):
                        factor *= 1.34  # Demo Case 1: +34% electric overuse
                    elif code == "125009" and (year, month) >= (2026, 3):
                        factor *= 0.77  # Demo Case 6: -23% green benchmark
                    q_val = base_elec_m2 * area_m2 * factor * (
                        1.0 if code in ("101000", "125009") else jitter
                    )
                elif res == "water":
                    factor = 1.0
                    if code == "191025" and (year, month) in ((2026, 10), (2026, 11)):
                        factor = 2.8  # Demo Case 2: 2.8x hidden water leak
                    q_val = base_water_m3 * factor * (
                        1.0 if code == "191025" else jitter
                    )
                elif res == "heat":
                    if wm.avg_temp_c >= 12.0:
                        q_val = 0.0
                    else:
                        factor = 1.0
                        if code == "620014" and (year, month) in (
                            (2026, 10),
                            (2026, 11),
                        ):
                            factor = 1.29  # Demo Case 3: +29% heat overheat vs GSOP
                        q_val = (
                            base_heat_e_clim
                            * area_m2
                            * wm.hdd_gsop
                            * factor
                            * (1.0 if code == "620014" else jitter)
                        )
                else:  # gas
                    if wm.avg_temp_c >= 12.0:
                        q_val = 0.0
                    else:
                        factor = 1.0
                        if code == "623700":
                            if (year, month) == (2026, 9):
                                factor = 1.10
                            elif (year, month) == (2026, 10):
                                factor = 1.17
                            elif (year, month) == (2026, 11):
                                factor = 1.24  # Demo Case 4: 3-month boiler degradation
                        q_val = (
                            base_gas_e_clim
                            * area_m2
                            * wm.hdd_gsop
                            * factor
                            * (1.0 if code == "623700" else jitter)
                        )

                consumption = Decimal(str(round(max(0.0, q_val), 3)))
                cumulative += consumption
                cost_rub = (consumption * rate).quantize(Decimal("0.01"))
                reading_day = min(24, wm.days_in_month)

                db.add(
                    MeterReading(
                        meter_id=meter.id,
                        post_office_id=office.id,
                        period_year=year,
                        period_month=month,
                        reading_date=date(year, month, reading_day),
                        value_cumulative=cumulative,
                        consumption=consumption,
                        cost_rub=cost_rub,
                        is_counter_reset=False,
                        validation_status="ok",
                        source="seed",
                        created_by=admin_user.id,
                    )
                )

    # ~120 maintenance_tasks (4 per office = 120, including 5 overdue tasks)
    overdue_codes = {"101000", "191025", "620014", "623700", "141000"}
    task_templates = [
        ("cleaning", "Плановая уборка клиентского зала", "ООО «Чистая Почта»"),
        ("to", "Плановое ТО инженерных систем", "ООО «ТеплоСервис»"),
        ("verification", "Контроль и поверка прибора учёта", "ФБУ «РосМетрология»"),
        ("repair", "Ревизия освещения и электрощита", "АО «ЭлектроМонтаж»"),
    ]
    ref_day = date(2026, 11, 24)
    for o_idx, spec in enumerate(OFFICE_SPECS):
        code = str(spec["postal_code"])
        office = offices_by_code[code]
        office_meter = meters_by_office[code][0]

        for t_idx, (t_type, title, contractor) in enumerate(task_templates):
            if code == "125009":
                status = "done"
                due = ref_day - timedelta(days=3 + t_idx)
                completed_at = datetime(
                    due.year, due.month, due.day, 16, 0, tzinfo=timezone.utc
                )
                actual_cost = Decimal("2500.00")
            elif t_idx == 1 and code in overdue_codes:
                status = "overdue"
                due = ref_day - timedelta(days=4 + (o_idx % 5))
                completed_at = None
                actual_cost = None
            elif t_idx == 0:
                status = "done"
                due = ref_day - timedelta(days=2)
                completed_at = datetime(
                    due.year, due.month, due.day, 18, 0, tzinfo=timezone.utc
                )
                actual_cost = Decimal("3200.00")
            elif t_idx == 2:
                status = "in_progress" if o_idx % 2 == 0 else "planned"
                due = ref_day + timedelta(days=5 + (o_idx % 12))
                completed_at = None
                actual_cost = None
            else:
                status = "planned"
                due = ref_day + timedelta(days=10 + (o_idx % 18))
                completed_at = None
                actual_cost = None

            db.add(
                MaintenanceTask(
                    post_office_id=office.id,
                    meter_id=office_meter.id if t_type == "verification" else None,
                    task_type_code=t_type,
                    title=f"{title} ({code})",
                    description=f"Регламентная задача для {office.name}",
                    contractor_name=contractor,
                    status=status,
                    due_date=due,
                    completed_at=completed_at,
                    recurrence_rule="monthly" if t_type == "cleaning" else None,
                    estimated_cost_rub=Decimal("4500.00"),
                    actual_cost_rub=actual_cost,
                    custom_fields={},
                    created_by=ops_user.id,
                )
            )

    # 18 initial audit_logs
    for i in range(18):
        spec = OFFICE_SPECS[i]
        office = offices_by_code[str(spec["postal_code"])]
        actor = demo_users[i % len(demo_users)]
        action = ("create", "update", "import", "confirm_anomaly")[i % 4]
        db.add(
            AuditLog(
                user_id=actor.id,
                user_role=actor.role,
                action=action,
                entity_type="post_office" if i % 2 == 0 else "meter_reading",
                entity_id=office.id,
                diff_json={
                    "old": {"status": "pending"} if action == "update" else None,
                    "new": {"postal_code": office.postal_code, "period": "2026-11"},
                },
                ip_address="127.0.0.1",
            )
        )

    db.flush()
    recalculate_all(db, year=2026, month=11, commit=False)
    db.commit()


def seed(db: Session | None = None) -> None:
    """Populate database with deterministic synthetic dataset (strictly idempotent)."""
    if db is not None:
        _seed_impl(db)
        return

    with SessionLocal() as session:
        _seed_impl(session)


if __name__ == "__main__":
    seed()
