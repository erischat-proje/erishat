from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .username_rules import validate_username


class UserCreate(BaseModel):
    nickname: str = Field(min_length=1, max_length=32)
    gender: Literal["female", "male"]
    avatar: str = Field(default="👤", min_length=1, max_length=16)

    @field_validator("nickname")
    @classmethod
    def validate_nickname(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("nickname boş olamaz")
        return validate_username(value)


class OnboardingRequest(BaseModel):
    first_name: str = Field(min_length=1, max_length=64)
    last_name: str = Field(min_length=1, max_length=64)
    birth_date: str = Field(min_length=10, max_length=10)
    gender: Literal["female", "male"]
    username: str = Field(min_length=3, max_length=32)
    bio: str = Field(default="", max_length=300)
    avatar_asset: str = Field(min_length=1, max_length=255)
    frame_asset: str = Field(min_length=1, max_length=255)
    terms_accepted: bool = Field(strict=True)
    terms_version: str = Field(min_length=1,max_length=40)
    terms_digest: str = Field(pattern=r"^[a-f0-9]{64}$")

    @field_validator("terms_accepted")
    @classmethod
    def validate_terms_accepted(cls, value: bool) -> bool:
        if not value:
            raise ValueError("Kullanıcı sözleşmesini kabul etmelisin")
        return value

    @field_validator("first_name", "last_name", "username", "bio")
    @classmethod
    def clean_text(cls, value: str) -> str:
        return value.strip()

    @field_validator("username")
    @classmethod
    def validate_username_field(cls, value: str) -> str:
        return validate_username(value)

    @field_validator("birth_date")
    @classmethod
    def validate_birth_date(cls, value: str) -> str:
        from datetime import date
        try:
            parsed = date.fromisoformat(value)
        except ValueError as exc:
            raise ValueError("Doğum tarihi YYYY-AA-GG formatında olmalı") from exc
        if parsed.isoformat() != value:
            raise ValueError("Doğum tarihi YYYY-AA-GG formatında olmalı")
        from .onboarding_policy import is_adult
        if not is_adult(value):
            raise ValueError("LidyaChat yalnızca 18 yaşını doldurmuş kişiler içindir")
        return value

    @field_validator("bio")
    @classmethod
    def validate_bio(cls, value: str) -> str:
        if len(value) > 300:
            raise ValueError("Biyografi en fazla 300 karakter olabilir")
        return value


class UserUpdate(BaseModel):
    nickname: str | None = Field(default=None, min_length=1, max_length=32)
    avatar: str | None = Field(default=None, min_length=1, max_length=16)
    first_name: str | None = Field(default=None, min_length=1, max_length=64)
    last_name: str | None = Field(default=None, min_length=1, max_length=64)
    bio: str | None = Field(default=None, max_length=300)
    notifications_enabled: bool | None = None

    @field_validator("nickname")
    @classmethod
    def validate_optional_nickname(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if not value:
            raise ValueError("İsim boş olamaz")
        return validate_username(value)

    @field_validator("first_name", "last_name")
    @classmethod
    def validate_profile_name(cls, value: str | None) -> str | None:
        if value is not None and not value.strip():
            raise ValueError("Ad veya soyad boş olamaz")
        return value.strip() if value is not None else None

    @field_validator("bio")
    @classmethod
    def clean_profile_bio(cls, value: str | None) -> str | None:
        return value.strip() if value is not None else None


class NicknameChange(BaseModel):
    nickname: str = Field(min_length=1, max_length=32)

    @field_validator("nickname")
    @classmethod
    def validate_nickname(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("İsim boş olamaz")
        return validate_username(value)


class UserOut(BaseModel):
    nobility: dict | None = None

    admin_role: str | None = None
    management_locked: bool = False
    management_badges: list[str] = Field(default_factory=list)
    bubble_asset: str | None = None
    title_asset: str | None = None
    profile_asset: str | None = None
    model_config = ConfigDict(from_attributes=True)
    id: str
    public_id: str
    nickname: str
    avatar: str
    gender: str
    avatar_asset: str | None = None
    frame_asset: str | None = None
    wallpaper_asset: str | None = None
    is_active: bool
    lidya: int
    total_lidya: int | None = None
    lidya_gem: int = 0
    notifications_enabled: bool
    first_name: str | None = None
    last_name: str | None = None
    birth_date: str | None = None
    age: int | None = None
    bio: str | None = None
    profile_completed: bool = False
    welcome_gift_claimed: bool = False
    created_at: datetime

    @model_validator(mode='after')
    def management_profile(self):
        from .profile_age import age_years
        self.age = None if self.management_locked else age_years(self.birth_date)
        if self.management_locked:
            self.first_name = 'LidyaChat'
            self.last_name = 'Yönetim'
            self.bio = 'Resmî LidyaChat Yönetim Hesabı'
            self.birth_date = None
            self.gender = 'unspecified'
            self.title_asset = None
            self.profile_asset = None
        return self


class CosmeticOut(BaseModel):
    cosmetic_type: Literal["avatar", "frame", "wallpaper", "bubble", "entrance", "title", "profile"]
    asset_key: str
    gender: str | None = None
    price: int = 1000
    vip: bool = False


class CosmeticPurchase(BaseModel):
    cosmetic_type: Literal["avatar", "frame", "wallpaper", "bubble", "entrance", "title", "profile"]
    asset_key: str = Field(min_length=1, max_length=255)


class CosmeticApply(BaseModel):
    cosmetic_type: Literal["avatar", "frame", "wallpaper", "bubble", "entrance", "title", "profile"]
    asset_key: str = Field(min_length=1, max_length=255)


class SessionOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class ConversationCreate(BaseModel):
    participant_id: str = Field(min_length=1, max_length=64)


class ConversationMemberOut(BaseModel):
    nobility: dict | None = None
    model_config = ConfigDict(from_attributes=True)
    user_id: str
    nickname: str | None = None
    avatar: str | None = None
    avatar_asset: str | None = None
    frame_asset: str | None = None


class ConversationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    type: str
    created_at: datetime
    members: list[ConversationMemberOut] = Field(default_factory=list)
    name: str | None = None
    is_muted: bool = False
    muted_until: datetime | None = None
    unread_count: int = 0
    pinned: bool = False
    manual_unread: bool = False
    last_message: str | None = None
    last_message_at: datetime | None = None
    avatar_url: str | None = None


class MessageCreate(BaseModel):
    reply_to_id: int | None = Field(default=None,gt=0)
    text: str = Field(min_length=1, max_length=2000)

    @field_validator("text")
    @classmethod
    def validate_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Mesaj boş olamaz")
        return value


class MessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    conversation_id: str
    sender_id: str
    text: str
    created_at: datetime
    edited_at: datetime | None = None
    poll: dict | None = None
    protected_message: bool = False
    forwarded: bool = False
    reactions: list[dict] = Field(default_factory=list)
    reply_to_id: int | None = None
    reply: dict | None = None
    sender_nickname: str | None = None
    sender_avatar: str | None = None
    sender_avatar_asset: str | None = None
    sender_frame_asset: str | None = None
    sender_nobility: dict | None = None
    bubble_asset: str | None = None
    gift_image_url: str | None = None
    gift_price: int | None = None
    is_read: bool = False
    read_count: int | None = None
    recipient_count: int | None = None
    is_pinned: bool = False
    is_starred: bool = False
    gift_key: str | None = None
    gift_id: int | None = None
    caption: str | None = None
    media_name: str | None = None
    media_size: int | None = None
    media_type: str | None = None
    media_url: str | None = None
    temporary: bool = False
    view_seconds: int | None = None
    expires_at: datetime | None = None


class OTPRequest(BaseModel):
    provider: Literal["phone", "email"]
    identifier: str = Field(min_length=3, max_length=320)
    purpose: Literal["register", "login", "link"]


class OTPVerify(BaseModel):
    provider: Literal["phone", "email"]
    identifier: str = Field(min_length=3, max_length=320)
    purpose: Literal["register", "login", "link"]
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")

