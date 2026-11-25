import csv
import io
from typing import Any

import openpyxl
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models.analytics import Recommendation
from app.db.models.constructor import CustomFieldDefinition
from app.db.models.geo import Region
from app.db.models.office import Meter, MeterReading, PostOffice
from app.db.models.user import User
from app.services.office_summary import (
    apply_office_scope_filter,
    compute_office_summaries,
    get_regions_map,
)


HEATING_RU = {
    "central": "Центральное",
    "gas_boiler": "Газовый котёл",
    "electric": "Электроотопление",
}

STATUS_RU = {
    "ok": "Норма",
    "warning": "Внимание",
    "critical": "Аномалия",
}

RESOURCE_RU = {
    "electricity": "Электроэнергия",
    "heat": "Тепловая энергия",
    "water": "Вода",
    "gas": "Природный газ",
}

REC_STATUS_RU = {
    "new": "Новая",
    "in_progress": "В работе",
    "implemented": "Внедрена",
    "dismissed": "Отклонена",
}


def _format_custom_value(val: Any) -> Any:
    if val is None:
        return ""
    if isinstance(val, bool):
        return "Да" if val else "Нет"
    return val


def export_offices_xlsx(
    db: Session,
    offices: list[PostOffice],
) -> bytes:
    """Build an XLSX workbook of post offices including active custom constructor fields."""
    custom_defs = db.scalars(
        select(CustomFieldDefinition)
        .where(
            CustomFieldDefinition.entity_type == "post_office",
            CustomFieldDefinition.is_active.is_(True),
        )
        .order_by(CustomFieldDefinition.id.asc())
    ).all()

    summaries = compute_office_summaries(db, offices)
    regions = get_regions_map(db)

    wb = openpyxl.Workbook()
    ws = wb.active
    assert ws is not None
    ws.title = "Реестр ОПС"

    headers = [
        "Индекс",
        "Наименование ОПС",
        "Регион",
        "Тип ОПС",
        "Адрес",
        "Площадь (м²)",
        "Отопление",
        "Класс",
        "Статус",
        "Затраты (₽/мес)",
        "Удельные (₽/м²)",
        "Открытых аномалий",
    ]
    for cf in custom_defs:
        headers.append(f"{cf.label} ({cf.unit})" if cf.unit else cf.label)
    ws.append(headers)

    for office in offices:
        summary = summaries[office.id]
        region = regions.get(office.region_id)
        cf_map = dict(office.custom_fields or {})
        row: list[Any] = [
            office.postal_code,
            office.name,
            region.name if region else "",
            office.office_type_code,
            office.address,
            round(office.area_m2, 2),
            HEATING_RU.get(office.heating_type, office.heating_type),
            summary.efficiency_class,
            STATUS_RU.get(summary.status, summary.status),
            summary.cost_rub_month,
            summary.cost_per_m2,
            summary.open_anomalies_count,
        ]
        for cf in custom_defs:
            row.append(_format_custom_value(cf_map.get(cf.field_key)))
        ws.append(row)

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def export_readings_1c_csv(
    db: Session,
    current_user: User,
    *,
    year: int | None = None,
    month: int | None = None,
    region_id: int | None = None,
) -> bytes:
    """Build UTF-8 BOM CSV with semicolon delimiter for 1C and Russian Excel."""
    offices_stmt = apply_office_scope_filter(select(PostOffice), current_user)
    if region_id is not None:
        offices_stmt = offices_stmt.where(PostOffice.region_id == region_id)
    offices = db.scalars(offices_stmt).all()
    offices_by_id = {o.id: o for o in offices}
    regions_by_id = {r.id: r for r in db.scalars(select(Region)).all()}

    buf = io.StringIO()
    writer = csv.writer(buf, delimiter=";", lineterminator="\r\n")
    writer.writerow(
        [
            "Индекс ОПС",
            "Наименование ОПС",
            "Регион",
            "Ресурс",
            "Серийный номер",
            "Год",
            "Месяц",
            "Дата показания",
            "Показание",
            "Расход",
            "Ед. изм.",
            "Начислено (руб)",
            "Статус валидации",
        ]
    )

    if offices_by_id:
        stmt = (
            select(MeterReading)
            .where(MeterReading.post_office_id.in_(list(offices_by_id.keys())))
            .order_by(
                MeterReading.period_year.desc(),
                MeterReading.period_month.desc(),
                MeterReading.post_office_id.asc(),
            )
        )
        if year is not None:
            stmt = stmt.where(MeterReading.period_year == year)
        if month is not None:
            stmt = stmt.where(MeterReading.period_month == month)

        readings = db.scalars(stmt).all()
        meters_by_id = {
            m.id: m
            for m in db.scalars(
                select(Meter).where(
                    Meter.post_office_id.in_(list(offices_by_id.keys()))
                )
            ).all()
        }

        for r in readings:
            office = offices_by_id.get(r.post_office_id)
            meter = meters_by_id.get(r.meter_id)
            if office is None or meter is None:
                continue
            region = regions_by_id.get(office.region_id)
            writer.writerow(
                [
                    office.postal_code,
                    office.name,
                    region.name if region else "",
                    RESOURCE_RU.get(meter.resource_type, meter.resource_type),
                    meter.serial_number,
                    r.period_year,
                    r.period_month,
                    r.reading_date.isoformat(),
                    f"{float(r.value_cumulative):.3f}",
                    f"{float(r.consumption):.3f}",
                    meter.unit,
                    f"{float(r.cost_rub):.2f}",
                    r.validation_status,
                ]
            )

    return ("\ufeff" + buf.getvalue()).encode("utf-8")


def export_recommendations_xlsx(
    db: Session,
    current_user: User,
) -> bytes:
    """Build an XLSX workbook of energy-saving recommendations within RBAC scope."""
    offices = db.scalars(
        apply_office_scope_filter(select(PostOffice), current_user)
    ).all()
    offices_by_id = {o.id: o for o in offices}

    wb = openpyxl.Workbook()
    ws = wb.active
    assert ws is not None
    ws.title = "Рекомендации"
    ws.append(
        [
            "Индекс ОПС",
            "Отделение",
            "Код меры",
            "Мероприятие",
            "Экономия (₽/мес)",
            "Экономия (₽/год)",
            "CAPEX (₽)",
            "Окупаемость (мес)",
            "Статус",
            "Нормативная база",
        ]
    )

    if offices_by_id:
        recs = db.scalars(
            select(Recommendation)
            .where(Recommendation.post_office_id.in_(list(offices_by_id.keys())))
            .order_by(Recommendation.saving_rub_year.desc(), Recommendation.id.asc())
        ).all()
        for rec in recs:
            office = offices_by_id.get(rec.post_office_id)
            ws.append(
                [
                    office.postal_code if office else "",
                    office.name if office else "",
                    rec.measure_code,
                    rec.title,
                    round(float(rec.saving_rub_month), 2),
                    round(float(rec.saving_rub_year), 2),
                    round(float(rec.capex_rub), 2),
                    rec.payback_months if rec.payback_months is not None else "",
                    REC_STATUS_RU.get(rec.status, rec.status),
                    rec.norm_ref,
                ]
            )

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
