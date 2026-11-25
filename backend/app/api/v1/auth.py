from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.audit import write_audit_log
from app.core.config import settings
from app.core.security import create_access_token, get_current_user, verify_password
from app.db.models.user import User
from app.db.session import get_db
from app.schemas.auth import (
    DemoSwitchRequest,
    LoginRequest,
    TokenResponse,
    UserOut,
)

router = APIRouter()


@router.post("/login", response_model=TokenResponse, summary="Вход по email и паролю")
def login(payload: LoginRequest, db: Session = Depends(get_db)) -> TokenResponse:
    """Authenticate a user by email and password and issue a JWT token."""
    normalized_email = payload.email.strip().lower()
    user = db.scalar(select(User).where(User.email == normalized_email))
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Неверный email или пароль",
        )

    access_token = create_access_token(subject=user.id, role=user.role)
    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        user=UserOut.model_validate(user),
    )


@router.post(
    "/demo-switch",
    response_model=TokenResponse,
    summary="Демо-переключение роли",
)
def demo_switch(
    payload: DemoSwitchRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> TokenResponse:
    """Switch to a demo user account for the requested role when DEMO_MODE is enabled."""
    if not settings.DEMO_MODE:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Демо-переключение ролей отключено конфигурацией",
        )

    demo_user = db.scalar(
        select(User)
        .where(User.role == payload.role, User.is_demo.is_(True))
        .order_by(User.id.asc())
    )
    if demo_user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Демо-пользователь для выбранной роли не найден",
        )

    client_ip = request.client.host if request.client is not None else None
    write_audit_log(
        db=db,
        user=demo_user,
        action="role_switch",
        entity_type="user",
        entity_id=demo_user.id,
        old_data=None,
        new_data={"role": demo_user.role, "email": demo_user.email},
        ip=client_ip,
    )
    db.commit()

    access_token = create_access_token(subject=demo_user.id, role=demo_user.role)
    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        user=UserOut.model_validate(demo_user),
    )


@router.get("/me", response_model=UserOut, summary="Текущий пользователь")
def get_me(current_user: User = Depends(get_current_user)) -> UserOut:
    """Return profile details of the authenticated user."""
    return UserOut.model_validate(current_user)
