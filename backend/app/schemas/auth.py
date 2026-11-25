from typing import Literal

from pydantic import BaseModel, ConfigDict


UserRoleLiteral = Literal["staff", "manager", "ops", "regional", "admin"]


class UserOut(BaseModel):
    """Public user representation matching API_CONTRACTS.md."""

    id: int
    email: str
    full_name: str
    role: UserRoleLiteral
    region_id: int | None = None
    post_office_id: int | None = None

    model_config = ConfigDict(from_attributes=True)


class LoginRequest(BaseModel):
    """Email/password login payload."""

    email: str
    password: str


class DemoSwitchRequest(BaseModel):
    """Demo role switch payload."""

    role: UserRoleLiteral


class TokenResponse(BaseModel):
    """JWT access token response."""

    access_token: str
    token_type: str = "bearer"
    user: UserOut
