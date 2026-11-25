from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


UserRoleLiteral = Literal["staff", "manager", "ops", "regional", "admin"]
OfficeStaffRoleLiteral = Literal["staff", "manager"]


class UserOut(BaseModel):
    """Public user representation matching API_CONTRACTS.md."""

    id: int
    email: str
    full_name: str
    role: UserRoleLiteral
    region_id: int | None = None
    post_office_id: int | None = None

    model_config = ConfigDict(from_attributes=True)


class OfficeStaffOut(BaseModel):
    """Office employee or manager account view with demo password hint when applicable."""

    id: int
    email: str
    full_name: str
    role: UserRoleLiteral
    region_id: int | None = None
    post_office_id: int | None = None
    is_demo: bool = False
    demo_password: str | None = None
    created_at: datetime


class OfficeStaffCreate(BaseModel):
    """Payload to create an office employee (staff) or manager login."""

    full_name: str = Field(..., min_length=2, max_length=255)
    role: OfficeStaffRoleLiteral = "staff"
    email: str | None = Field(default=None, max_length=255)
    password: str | None = Field(default=None, min_length=6, max_length=128)


class OfficeStaffResetPassword(BaseModel):
    """Optional explicit new password; generates a random one if omitted."""

    password: str | None = Field(default=None, min_length=6, max_length=128)


class OfficeStaffCredentialsOut(BaseModel):
    """Issued login credentials returned on staff creation or password reset."""

    user: OfficeStaffOut
    email: str
    password: str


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
