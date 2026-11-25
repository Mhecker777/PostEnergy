from collections.abc import Generator

from fastapi import HTTPException
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.security import create_access_token, hash_password
from app.db.base import Base
from app.db.models.geo import Region
from app.db.models.office import PostOffice
from app.db.models.user import AuditLog, User
from app.db.session import get_db
from app.main import app
from app.services.custom_fields import (
    apply_custom_field_filters,
    parse_custom_field_filters,
    validate_custom_fields,
)


@pytest.fixture()
def db_session() -> Generator[Session, None, None]:
    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )
    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(
        bind=engine, autocommit=False, autoflush=False, class_=Session
    )

    with TestingSessionLocal() as session:
        pw_hash = hash_password("demo1234")
        admin = User(
            email="admin@post-energy.ru",
            password_hash=pw_hash,
            full_name="Администратор",
            role="admin",
            is_demo=True,
        )
        ops = User(
            email="ops@post-energy.ru",
            password_hash=pw_hash,
            full_name="Инженер",
            role="ops",
            is_demo=True,
        )
        staff = User(
            email="staff@post-energy.ru",
            password_hash=pw_hash,
            full_name="Сотрудник",
            role="staff",
            is_demo=True,
        )
        session.add_all([admin, ops, staff])
        session.commit()

        def _override_get_db() -> Generator[Session, None, None]:
            with TestingSessionLocal() as s:
                yield s

        app.dependency_overrides[get_db] = _override_get_db
        try:
            yield session
        finally:
            app.dependency_overrides.clear()


def _auth_header(db: Session, role: str) -> dict[str, str]:
    user = db.scalar(select(User).where(User.role == role))
    assert user is not None
    token = create_access_token(user.id, user.role)
    return {"Authorization": f"Bearer {token}"}


def test_create_boolean_and_number_fields_and_rbac(db_session: Session) -> None:
    client = TestClient(app)
    admin_headers = _auth_header(db_session, "admin")
    staff_headers = _auth_header(db_session, "staff")

    # staff cannot create fields or dictionaries -> 403
    denied_field = client.post(
        "/api/v1/constructor/fields",
        headers=staff_headers,
        json={
            "entity_type": "post_office",
            "field_key": "has_solar",
            "label": "Солнечные панели",
            "field_type": "boolean",
            "is_filterable": True,
        },
    )
    assert denied_field.status_code == 403

    denied_dict = client.post(
        "/api/v1/constructor/dictionaries",
        headers=staff_headers,
        json={"code": "wall_material", "name": "Материал стен"},
    )
    assert denied_dict.status_code == 403

    # admin creates boolean and number fields
    bool_resp = client.post(
        "/api/v1/constructor/fields",
        headers=admin_headers,
        json={
            "entity_type": "post_office",
            "field_key": "has_solar",
            "label": "Солнечные панели",
            "field_type": "boolean",
            "is_filterable": True,
        },
    )
    assert bool_resp.status_code == 201
    assert bool_resp.json()["field_type"] == "boolean"

    num_resp = client.post(
        "/api/v1/constructor/fields",
        headers=admin_headers,
        json={
            "entity_type": "post_office",
            "field_key": "boiler_age_years",
            "label": "Возраст котла",
            "field_type": "number",
            "unit": "лет",
            "is_required": True,
            "is_filterable": True,
        },
    )
    assert num_resp.status_code == 201
    assert num_resp.json()["unit"] == "лет"

    # staff CAN read fields
    list_resp = client.get(
        "/api/v1/constructor/fields",
        headers=staff_headers,
        params={"entity_type": "post_office"},
    )
    assert list_resp.status_code == 200
    assert len(list_resp.json()) == 2

    # patch field
    patch_resp = client.patch(
        f"/api/v1/constructor/fields/{num_resp.json()['id']}",
        headers=admin_headers,
        json={"label": "Возраст оборудования"},
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["label"] == "Возраст оборудования"

    # audit logs recorded
    logs = db_session.scalars(
        select(AuditLog).where(AuditLog.entity_type == "custom_field_definition")
    ).all()
    assert len(logs) == 3


def test_dictionary_workflow_and_ops_permissions(db_session: Session) -> None:
    client = TestClient(app)
    admin_headers = _auth_header(db_session, "admin")
    ops_headers = _auth_header(db_session, "ops")
    staff_headers = _auth_header(db_session, "staff")

    # admin creates dictionary
    dict_resp = client.post(
        "/api/v1/constructor/dictionaries",
        headers=admin_headers,
        json={"code": "window_types", "name": "Тип остекления"},
    )
    assert dict_resp.status_code == 201
    dict_id = dict_resp.json()["id"]

    # ops cannot create dictionary, CAN add items
    assert (
        client.post(
            "/api/v1/constructor/dictionaries",
            headers=ops_headers,
            json={"code": "other_dict", "name": "Другой"},
        ).status_code
        == 403
    )

    item_resp = client.post(
        f"/api/v1/constructor/dictionaries/{dict_id}/items",
        headers=ops_headers,
        json={"code": "pvc_double", "label": "ПВХ двухкамерный", "sort_order": 1},
    )
    assert item_resp.status_code == 201
    item_id = item_resp.json()["id"]

    # staff cannot add dictionary item
    assert (
        client.post(
            f"/api/v1/constructor/dictionaries/{dict_id}/items",
            headers=staff_headers,
            json={"code": "wood", "label": "Деревянные рамы"},
        ).status_code
        == 403
    )

    # archive item
    patch_item = client.patch(
        f"/api/v1/constructor/dictionaries/items/{item_id}",
        headers=ops_headers,
        json={"is_active": False},
    )
    assert patch_item.status_code == 200
    assert patch_item.json()["is_active"] is False

    # read dictionaries
    list_dicts = client.get("/api/v1/constructor/dictionaries", headers=staff_headers)
    assert list_dicts.status_code == 200
    assert len(list_dicts.json()) == 1
    assert len(list_dicts.json()[0]["items"]) == 1


def test_validate_custom_fields_types_and_whitelist_filter(db_session: Session) -> None:
    client = TestClient(app)
    admin_headers = _auth_header(db_session, "admin")

    # Create dictionary + item + all 5 field types
    dict_id = client.post(
        "/api/v1/constructor/dictionaries",
        headers=admin_headers,
        json={"code": "roof_type", "name": "Тип кровли"},
    ).json()["id"]
    client.post(
        f"/api/v1/constructor/dictionaries/{dict_id}/items",
        headers=admin_headers,
        json={"code": "metal", "label": "Металлочерепица"},
    )

    for payload in [
        {
            "entity_type": "post_office",
            "field_key": "has_solar",
            "label": "Солнечные панели",
            "field_type": "boolean",
            "is_filterable": True,
        },
        {
            "entity_type": "post_office",
            "field_key": "renovation_year",
            "label": "Год ремонта",
            "field_type": "number",
            "is_required": True,
            "is_filterable": True,
        },
        {
            "entity_type": "post_office",
            "field_key": "audit_date",
            "label": "Дата энергоаудита",
            "field_type": "date",
            "is_filterable": False,
        },
        {
            "entity_type": "post_office",
            "field_key": "note",
            "label": "Примечание",
            "field_type": "text",
        },
        {
            "entity_type": "post_office",
            "field_key": "roof",
            "label": "Кровля",
            "field_type": "dictionary",
            "dictionary_id": dict_id,
        },
    ]:
        r = client.post(
            "/api/v1/constructor/fields", headers=admin_headers, json=payload
        )
        assert r.status_code == 201

    # Valid payload passes
    valid = validate_custom_fields(
        db_session,
        "post_office",
        {
            "has_solar": True,
            "renovation_year": 2024,
            "audit_date": "2026-11-10",
            "note": "  Установлен ИТП  ",
            "roof": "metal",
        },
    )
    assert valid["note"] == "Установлен ИТП"
    assert valid["has_solar"] is True
    assert valid["renovation_year"] == 2024

    # Invalid number (string or bool) -> 422
    with pytest.raises(HTTPException) as exc_num:
        validate_custom_fields(
            db_session, "post_office", {"renovation_year": "не число"}
        )
    assert exc_num.value.status_code == 422

    with pytest.raises(HTTPException) as exc_bool_as_num:
        validate_custom_fields(db_session, "post_office", {"renovation_year": True})
    assert exc_bool_as_num.value.status_code == 422

    # Invalid boolean -> 422
    with pytest.raises(HTTPException) as exc_bool:
        validate_custom_fields(
            db_session,
            "post_office",
            {"renovation_year": 2024, "has_solar": "yes"},
        )
    assert exc_bool.value.status_code == 422

    # Invalid date -> 422
    with pytest.raises(HTTPException) as exc_date:
        validate_custom_fields(
            db_session,
            "post_office",
            {"renovation_year": 2024, "audit_date": "24.11.2026"},
        )
    assert exc_date.value.status_code == 422

    # Invalid dictionary item -> 422
    with pytest.raises(HTTPException) as exc_dict:
        validate_custom_fields(
            db_session,
            "post_office",
            {"renovation_year": 2024, "roof": "nonexistent"},
        )
    assert exc_dict.value.status_code == 422

    # Missing required field -> 422
    with pytest.raises(HTTPException) as exc_req:
        validate_custom_fields(db_session, "post_office", {"has_solar": False})
    assert exc_req.value.status_code == 422

    # Unknown key -> 422
    with pytest.raises(HTTPException) as exc_unk:
        validate_custom_fields(
            db_session,
            "post_office",
            {"renovation_year": 2024, "sql_inject_key": "1=1"},
        )
    assert exc_unk.value.status_code == 422

    # Whitelist filter test against real PostOffice rows
    region = Region(
        code="MSK",
        name="Москва",
        center_lat=55.7558,
        center_lon=37.6173,
        default_zoom=10,
    )
    db_session.add(region)
    db_session.flush()
    db_session.add_all(
        [
            PostOffice(
                postal_code="101000",
                name="ОПС 1",
                region_id=region.id,
                office_type_code="urban",
                address="ул. 1",
                lat=55.7,
                lon=37.6,
                area_m2=100.0,
                floors=1,
                work_schedule="08-20",
                monthly_visitors=1000,
                heating_type="central",
                custom_fields={"has_solar": True, "renovation_year": 2024},
            ),
            PostOffice(
                postal_code="102000",
                name="ОПС 2",
                region_id=region.id,
                office_type_code="urban",
                address="ул. 2",
                lat=55.7,
                lon=37.6,
                area_m2=100.0,
                floors=1,
                work_schedule="08-20",
                monthly_visitors=1000,
                heating_type="central",
                custom_fields={"has_solar": False, "renovation_year": 2019},
            ),
        ]
    )
    db_session.commit()

    filters = parse_custom_field_filters(
        db_session, "post_office", {"cf_has_solar": "true"}
    )
    stmt = apply_custom_field_filters(
        select(PostOffice), PostOffice.custom_fields, filters
    )
    matched = db_session.scalars(stmt).all()
    assert [o.postal_code for o in matched] == ["101000"]

    # Non-filterable or unknown cf_* query param is rejected
    with pytest.raises(HTTPException) as exc_nonfilter:
        parse_custom_field_filters(
            db_session, "post_office", {"cf_audit_date": "2026-11-10"}
        )
    assert exc_nonfilter.value.status_code == 422

    with pytest.raises(HTTPException) as exc_unknown_cf:
        parse_custom_field_filters(
            db_session, "post_office", {"cf_unknown_key": "foo"}
        )
    assert exc_unknown_cf.value.status_code == 422
