import csv
from datetime import date, datetime
from decimal import Decimal
import io
import statistics
from typing import Any
from uuid import uuid4

from fastapi import HTTPException, status
import openpyxl
from sqlalchemy import Select, select
from sqlalchemy.orm import Session

from app.core.audit import write_audit_log
from app.core.security import verify_office_scope
from app.db.models.analytics import Anomaly
from app.db.models.geo import Tariff
from app.db.models.office import Meter, MeterReading, PostOffice
from app.db.models.user import User
from app.schemas.readings import (
    ImportCommitResponse,
    ImportCommitRow,
    ImportPreviewErrorRow,
    ImportPreviewResponse,
    ImportPreviewValidRow,
    MeterOut,
    ReadingCreate,
    ReadingOut,
)
from app.services.analytics_engine import recalculate_office


MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024

TEMPLATE_HEADERS = [
    "postal_code",
    "resource_type",
    "period_year",
    "period_month",
    "reading_date",
    "value_cumulative",
    "is_counter_reset",
    "validation_note",
]


class PossibleTypoError(Exception):
    """Raised when reading consumption exceeds 3x 6-month average without confirmation."""

    def __init__(self, calculated_consumption: float, avg_6m: float) -> None:
        self.calculated_consumption = round(calculated_consumption, 3)
        self.avg_6m = round(avg_6m, 3)
        ratio = calculated_consumption / avg_6m if avg_6m > 0 else 0.0
        self.message = (
            f"Расход ({self.calculated_consumption:.3f}) в {ratio:.1f} раза выше "
            f"среднего за 6 мес ({self.avg_6m:.3f}). Возможна опечатка — "
            "подтвердите показание с комментарием."
        )
        super().__init__(self.message)


def apply_reading_office_scope(stmt: Select, user: User) -> Select:
    """Filter MeterReading query by user RBAC scope."""
    if user.role in ("ops", "admin"):
        return stmt
    if user.role in ("staff", "manager"):
        if user.post_office_id is None:
            return stmt.where(MeterReading.id == -1)
        return stmt.where(MeterReading.post_office_id == user.post_office_id)
    if user.role == "regional":
        if user.region_id is None:
            return stmt.where(MeterReading.id == -1)
        office_ids_subq = select(PostOffice.id).where(
            PostOffice.region_id == user.region_id
        )
        return stmt.where(MeterReading.post_office_id.in_(office_ids_subq))
    return stmt.where(MeterReading.id == -1)


def build_meter_out(db: Session, meter: Meter, reference_date: date | None = None) -> MeterOut:
    """Build MeterOut enriched with latest reading and verification status."""
    today = reference_date or date.today()
    last_reading = db.scalar(
        select(MeterReading)
        .where(MeterReading.meter_id == meter.id)
        .order_by(MeterReading.period_year.desc(), MeterReading.period_month.desc())
        .limit(1)
    )
    days_left = (meter.next_verification_date - today).days
    if days_left < 0:
        verif_status = "overdue"
    elif days_left <= 30:
        verif_status = "due_soon"
    else:
        verif_status = "ok"

    return MeterOut(
        id=meter.id,
        post_office_id=meter.post_office_id,
        resource_type=meter.resource_type,
        serial_number=meter.serial_number,
        unit=meter.unit,
        installed_at=meter.installed_at,
        verification_interval_months=meter.verification_interval_months,
        next_verification_date=meter.next_verification_date,
        is_active=meter.is_active,
        last_reading_value=(
            round(float(last_reading.value_cumulative), 3)
            if last_reading is not None
            else None
        ),
        last_reading_date=last_reading.reading_date if last_reading is not None else None,
        days_to_verification=days_left,
        verification_status=verif_status,  # type: ignore[arg-type]
    )


def build_reading_out(
    reading: MeterReading,
    office: PostOffice | None = None,
    meter: Meter | None = None,
) -> ReadingOut:
    """Serialize MeterReading ORM row with rounded numeric values."""
    return ReadingOut(
        id=reading.id,
        meter_id=reading.meter_id,
        post_office_id=reading.post_office_id,
        postal_code=office.postal_code if office else None,
        post_office_name=office.name if office else None,
        resource_type=meter.resource_type if meter else None,
        unit=meter.unit if meter else None,
        period_year=reading.period_year,
        period_month=reading.period_month,
        reading_date=reading.reading_date,
        value_cumulative=round(float(reading.value_cumulative), 3),
        consumption=round(float(reading.consumption), 3),
        cost_rub=round(float(reading.cost_rub), 2),
        is_counter_reset=reading.is_counter_reset,
        validation_status=reading.validation_status,
        validation_note=reading.validation_note,
        source=reading.source,
        created_at=reading.created_at,
    )


def _resolve_active_tariff_rate(
    db: Session,
    region_id: int,
    resource_type: str,
    period_date: date,
) -> Decimal:
    tariffs = db.scalars(
        select(Tariff)
        .where(
            Tariff.region_id == region_id,
            Tariff.resource_type == resource_type,
            Tariff.effective_from <= period_date,
        )
        .order_by(Tariff.effective_from.desc())
    ).all()
    for tariff in tariffs:
        if tariff.effective_to is None or tariff.effective_to >= period_date:
            return tariff.rate_rub
    return Decimal("0.00")


def _get_previous_readings(
    db: Session,
    meter_id: int,
    year: int,
    month: int,
    limit: int = 6,
) -> list[MeterReading]:
    all_prior = db.scalars(
        select(MeterReading)
        .where(
            MeterReading.meter_id == meter_id,
            (MeterReading.period_year * 100 + MeterReading.period_month)
            < (year * 100 + month),
        )
        .order_by(MeterReading.period_year.desc(), MeterReading.period_month.desc())
        .limit(limit)
    ).all()
    return list(all_prior)


def evaluate_reading_values(
    db: Session,
    meter: Meter,
    office: PostOffice,
    *,
    period_year: int,
    period_month: int,
    value_cumulative: float,
    is_counter_reset: bool,
    confirm_anomaly: bool,
    validation_note: str | None,
) -> tuple[Decimal, Decimal, str]:
    """Validate cumulative reading, calculate consumption & cost, and check typo guard."""
    duplicate = db.scalar(
        select(MeterReading).where(
            MeterReading.meter_id == meter.id,
            MeterReading.period_year == period_year,
            MeterReading.period_month == period_month,
        )
    )
    if duplicate is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Показание за {period_month:02d}.{period_year} для счётчика {meter.serial_number} уже существует",
        )

    prior_readings = _get_previous_readings(db, meter.id, period_year, period_month, limit=6)
    prev_reading = prior_readings[0] if prior_readings else None

    if prev_reading is None or is_counter_reset:
        consumption = float(value_cumulative)
    else:
        prev_val = float(prev_reading.value_cumulative)
        if value_cumulative < prev_val:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=(
                    f"Новое показание ({value_cumulative:.3f}) меньше предыдущего "
                    f"({prev_val:.3f}). Отметьте сброс/замену счётчика или исправьте значение."
                ),
            )
        consumption = float(value_cumulative) - prev_val

    hist_consumptions = [
        float(r.consumption) for r in prior_readings if float(r.consumption) > 0
    ]
    validation_status = "ok"
    if hist_consumptions:
        avg_6m = statistics.mean(hist_consumptions)
        if avg_6m > 0 and consumption > 3.0 * avg_6m:
            if not (confirm_anomaly and validation_note and validation_note.strip()):
                raise PossibleTypoError(
                    calculated_consumption=consumption,
                    avg_6m=avg_6m,
                )
            validation_status = "warning_confirmed"

    rate = _resolve_active_tariff_rate(
        db,
        office.region_id,
        meter.resource_type,
        date(period_year, period_month, 1),
    )
    consumption_dec = Decimal(str(round(consumption, 3)))
    cost_dec = (consumption_dec * rate).quantize(Decimal("0.01"))
    return consumption_dec, cost_dec, validation_status


def create_single_reading(
    db: Session,
    current_user: User,
    payload: ReadingCreate,
    ip: str | None = None,
) -> tuple[ReadingOut, list[Anomaly]]:
    """Create a validated meter reading, write audit log, and recalculate office anomalies."""
    meter = db.get(Meter, payload.meter_id)
    if meter is None or not meter.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Активный прибор учёта не найден",
        )
    office = db.get(PostOffice, meter.post_office_id)
    if office is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Отделение не найдено",
        )
    verify_office_scope(current_user, office)

    consumption_dec, cost_dec, validation_status = evaluate_reading_values(
        db,
        meter,
        office,
        period_year=payload.period_year,
        period_month=payload.period_month,
        value_cumulative=payload.value_cumulative,
        is_counter_reset=payload.is_counter_reset,
        confirm_anomaly=payload.confirm_anomaly,
        validation_note=payload.validation_note,
    )

    reading = MeterReading(
        meter_id=meter.id,
        post_office_id=office.id,
        period_year=payload.period_year,
        period_month=payload.period_month,
        reading_date=payload.reading_date,
        value_cumulative=Decimal(str(round(payload.value_cumulative, 3))),
        consumption=consumption_dec,
        cost_rub=cost_dec,
        is_counter_reset=payload.is_counter_reset,
        validation_status=validation_status,
        validation_note=payload.validation_note.strip() if payload.validation_note else None,
        source=payload.source,
        created_by=current_user.id,
    )
    db.add(reading)
    db.flush()

    write_audit_log(
        db=db,
        user=current_user,
        action="confirm_anomaly" if validation_status == "warning_confirmed" else "create",
        entity_type="meter_reading",
        entity_id=reading.id,
        old_data=None,
        new_data={
            "meter_id": meter.id,
            "period": f"{payload.period_year}-{payload.period_month:02d}",
            "value_cumulative": float(reading.value_cumulative),
            "consumption": float(reading.consumption),
            "validation_status": validation_status,
        },
        ip=ip,
    )

    recalculate_office(
        db,
        office.id,
        year=payload.period_year,
        month=payload.period_month,
        commit=False,
    )
    db.commit()
    db.refresh(reading)

    anomalies = db.scalars(
        select(Anomaly).where(
            Anomaly.post_office_id == office.id,
            Anomaly.period_year == payload.period_year,
            Anomaly.period_month == payload.period_month,
        )
    ).all()
    return build_reading_out(reading, office=office, meter=meter), list(anomalies)


def build_import_template_bytes() -> bytes:
    """Generate an XLSX import template workbook using openpyxl."""
    wb = openpyxl.Workbook()
    ws = wb.active
    assert ws is not None
    ws.title = "Показания"
    ws.append(TEMPLATE_HEADERS)
    ws.append(["101000", "electricity", 2026, 11, "2026-11-24", 15420.5, 0, ""])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _parse_bool(raw: Any) -> bool:
    if isinstance(raw, bool):
        return raw
    if isinstance(raw, (int, float)):
        return bool(int(raw))
    if isinstance(raw, str):
        return raw.strip().lower() in ("1", "true", "yes", "да")
    return False


def _parse_date(raw: Any) -> date:
    if isinstance(raw, datetime):
        return raw.date()
    if isinstance(raw, date):
        return raw
    if isinstance(raw, str):
        text = raw.strip()
        try:
            return date.fromisoformat(text)
        except ValueError:
            return datetime.strptime(text, "%d.%m.%Y").date()
    raise ValueError("Некорректный формат даты")


def _parse_tabular_rows(filename: str, content: bytes) -> list[dict[str, Any]]:
    ext = "." + filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext == ".csv":
        decoded: str | None = None
        for encoding in ("utf-8-sig", "utf-8", "cp1251"):
            try:
                decoded = content.decode(encoding)
                break
            except UnicodeDecodeError:
                continue
        if decoded is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Не удалось декодировать CSV-файл (используйте UTF-8 или Windows-1251)",
            )
        sample = decoded[:2048]
        delimiter = ";" if sample.count(";") >= sample.count(",") else ","
        reader = csv.DictReader(io.StringIO(decoded), delimiter=delimiter)
        return [dict(row) for row in reader]

    if ext == ".xlsx":
        try:
            wb = openpyxl.load_workbook(
                io.BytesIO(content), read_only=True, data_only=True
            )
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Не удалось прочитать файл .xlsx",
            ) from exc
        ws = wb.active
        if ws is None:
            return []
        rows_iter = ws.iter_rows(values_only=True)
        try:
            header_row = next(rows_iter)
        except StopIteration:
            return []
        headers = [str(h).strip() if h is not None else "" for h in header_row]
        result: list[dict[str, Any]] = []
        for row_vals in rows_iter:
            if all(v is None or str(v).strip() == "" for v in row_vals):
                continue
            row_dict = {
                headers[idx]: row_vals[idx] if idx < len(row_vals) else None
                for idx in range(len(headers))
                if headers[idx]
            }
            result.append(row_dict)
        return result

    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Поддерживаются только файлы формата .csv или .xlsx",
    )


def preview_readings_import(
    db: Session,
    current_user: User,
    filename: str,
    content: bytes,
) -> ImportPreviewResponse:
    """Parse and validate CSV/XLSX rows without persisting to database."""
    raw_rows = _parse_tabular_rows(filename, content)
    valid_rows: list[ImportPreviewValidRow] = []
    error_rows: list[ImportPreviewErrorRow] = []

    for idx, raw in enumerate(raw_rows, start=2):
        errors: list[str] = []
        postal_code = str(raw.get("postal_code") or "").strip()
        resource_type = str(raw.get("resource_type") or "").strip()

        if not postal_code:
            errors.append("Не указан postal_code")
        if resource_type not in ("electricity", "heat", "water", "gas"):
            errors.append("Некорректный resource_type")

        try:
            period_year = int(str(raw.get("period_year") or "").strip())
            period_month = int(str(raw.get("period_month") or "").strip())
            if not (1 <= period_month <= 12):
                raise ValueError
        except ValueError:
            errors.append("Некорректный period_year или period_month")
            period_year, period_month = 0, 0

        try:
            reading_dt = _parse_date(raw.get("reading_date"))
        except Exception:
            errors.append("Некорректный reading_date (ожидается YYYY-MM-DD)")
            reading_dt = date.today()

        try:
            val_raw = str(raw.get("value_cumulative") or "").replace(",", ".").strip()
            value_cumulative = float(val_raw)
            if value_cumulative < 0:
                raise ValueError
        except ValueError:
            errors.append("Некорректное числовое показание value_cumulative")
            value_cumulative = -1.0

        is_reset = _parse_bool(raw.get("is_counter_reset"))
        note = str(raw.get("validation_note") or "").strip() or None

        office = (
            db.scalar(select(PostOffice).where(PostOffice.postal_code == postal_code))
            if postal_code
            else None
        )
        if postal_code and office is None:
            errors.append(f"Отделение {postal_code} не найдено")
        elif office is not None:
            try:
                verify_office_scope(current_user, office)
            except HTTPException:
                errors.append(f"Нет доступа к отделению {postal_code}")

        meter = (
            db.scalar(
                select(Meter).where(
                    Meter.post_office_id == office.id,
                    Meter.resource_type == resource_type,
                    Meter.is_active.is_(True),
                )
            )
            if office is not None and resource_type in ("electricity", "heat", "water", "gas")
            else None
        )
        if office is not None and not errors and meter is None:
            errors.append(f"У ОПС {postal_code} нет активного счётчика ({resource_type})")

        if errors or office is None or meter is None:
            error_rows.append(
                ImportPreviewErrorRow(
                    row=idx,
                    errors=errors,
                    raw={k: str(v) if v is not None else "" for k, v in raw.items()},
                )
            )
            continue

        warning_msg: str | None = None
        confirm_anomaly = False
        try:
            consumption_dec, cost_dec, _ = evaluate_reading_values(
                db,
                meter,
                office,
                period_year=period_year,
                period_month=period_month,
                value_cumulative=value_cumulative,
                is_counter_reset=is_reset,
                confirm_anomaly=False,
                validation_note=note,
            )
        except PossibleTypoError as typo:
            if note:
                confirm_anomaly = True
                consumption_dec, cost_dec, _ = evaluate_reading_values(
                    db,
                    meter,
                    office,
                    period_year=period_year,
                    period_month=period_month,
                    value_cumulative=value_cumulative,
                    is_counter_reset=is_reset,
                    confirm_anomaly=True,
                    validation_note=note,
                )
                warning_msg = typo.message
            else:
                error_rows.append(
                    ImportPreviewErrorRow(
                        row=idx,
                        errors=[typo.message],
                        raw={k: str(v) if v is not None else "" for k, v in raw.items()},
                    )
                )
                continue
        except HTTPException as exc:
            error_rows.append(
                ImportPreviewErrorRow(
                    row=idx,
                    errors=[str(exc.detail)],
                    raw={k: str(v) if v is not None else "" for k, v in raw.items()},
                )
            )
            continue

        valid_rows.append(
            ImportPreviewValidRow(
                row=idx,
                post_office_id=office.id,
                postal_code=office.postal_code,
                meter_id=meter.id,
                resource_type=meter.resource_type,
                period_year=period_year,
                period_month=period_month,
                reading_date=reading_dt,
                value_cumulative=round(value_cumulative, 3),
                calculated_consumption=round(float(consumption_dec), 3),
                estimated_cost_rub=round(float(cost_dec), 2),
                is_counter_reset=is_reset,
                confirm_anomaly=confirm_anomaly,
                validation_note=note,
                warning=warning_msg,
            )
        )

    return ImportPreviewResponse(
        valid_rows=valid_rows,
        error_rows=error_rows,
        preview_token=uuid4().hex,
    )


def commit_readings_import(
    db: Session,
    current_user: User,
    rows: list[ImportCommitRow],
    ip: str | None = None,
) -> ImportCommitResponse:
    """Persist validated batch rows, log import in audit_logs, and recalculate affected offices."""
    imported_count = 0
    affected_periods: set[tuple[int, int, int]] = set()

    for row in rows:
        meter = db.get(Meter, row.meter_id)
        if meter is None or not meter.is_active:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Счётчик id={row.meter_id} не найден",
            )
        office = db.get(PostOffice, meter.post_office_id)
        if office is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Отделение не найдено",
            )
        verify_office_scope(current_user, office)

        consumption_dec, cost_dec, validation_status = evaluate_reading_values(
            db,
            meter,
            office,
            period_year=row.period_year,
            period_month=row.period_month,
            value_cumulative=row.value_cumulative,
            is_counter_reset=row.is_counter_reset,
            confirm_anomaly=row.confirm_anomaly,
            validation_note=row.validation_note,
        )
        reading = MeterReading(
            meter_id=meter.id,
            post_office_id=office.id,
            period_year=row.period_year,
            period_month=row.period_month,
            reading_date=row.reading_date,
            value_cumulative=Decimal(str(round(row.value_cumulative, 3))),
            consumption=consumption_dec,
            cost_rub=cost_dec,
            is_counter_reset=row.is_counter_reset,
            validation_status=validation_status,
            validation_note=row.validation_note.strip() if row.validation_note else None,
            source="csv",
            created_by=current_user.id,
        )
        db.add(reading)
        imported_count += 1
        affected_periods.add((office.id, row.period_year, row.period_month))

    db.flush()
    anomalies_created = 0
    for office_id, year, month in sorted(affected_periods):
        res = recalculate_office(db, office_id, year=year, month=month, commit=False)
        anomalies_created += res["anomalies_created"]

    write_audit_log(
        db=db,
        user=current_user,
        action="import",
        entity_type="meter_reading",
        entity_id=None,
        old_data=None,
        new_data={
            "imported_count": imported_count,
            "anomalies_created": anomalies_created,
        },
        ip=ip,
    )
    db.commit()
    return ImportCommitResponse(
        imported_count=imported_count,
        anomalies_created=anomalies_created,
    )
