from typing import Any

from sqlalchemy.orm import Session

from app.db.models.user import AuditLog, User


def write_audit_log(
    db: Session,
    user: User | None,
    action: str,
    entity_type: str,
    entity_id: int | None = None,
    old_data: dict[str, Any] | None = None,
    new_data: dict[str, Any] | None = None,
    ip: str | None = None,
    *,
    user_role: str | None = None,
    commit: bool = False,
) -> AuditLog:
    """Append an immutable audit log entry to the audit_logs table."""
    entry = AuditLog(
        user_id=user.id if user is not None else None,
        user_role=user_role or (user.role if user is not None else "system"),
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        diff_json={
            "old": old_data,
            "new": new_data,
        },
        ip_address=ip,
    )
    db.add(entry)
    if commit:
        db.commit()
        db.refresh(entry)
    else:
        db.flush()
    return entry
