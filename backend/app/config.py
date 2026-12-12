from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "LidyaChat API"
    environment: str = "production"
    database_url: str = "postgresql+psycopg://erischat:erischat@localhost:5432/erischat"
    cors_origins: str = "*"
    db_pool_size: int = 5
    db_max_overflow: int = 10
    db_pool_timeout: int = 5
    db_pool_recycle: int = 1800
    db_connect_timeout: int = 5
    db_statement_timeout_ms: int = 15000
    db_lock_timeout_ms: int = 5000
    initial_da_ids: str = ""
    initial_da_public_ids: str = ""
    google_client_id: str = ""
    google_play_package_name: str = "com.erischat.app"
    telegram_linking_enabled: bool = False
    telegram_link_service_secret: str = ""
    telegram_link_bot_id: int = 0
    woocommerce_linking_enabled: bool = False
    woocommerce_service_secret: str = ""
    # V5 is always disabled until a reviewed payment adapter is deployed.
    woocommerce_web_checkout_enabled: bool = False
    # V6: pending WooCommerce orders only; no payment or wallet mutation.
    woocommerce_order_creation_enabled: bool = False
    woocommerce_rest_base_url: str = Field(default="", validation_alias=AliasChoices("WOOCOMMERCE_REST_BASE_URL", "WOOCOMMERCE_BASE_URL"))
    woocommerce_rest_consumer_key: str = Field(default="", validation_alias=AliasChoices("WOOCOMMERCE_REST_CONSUMER_KEY", "WOOCOMMERCE_CONSUMER_KEY"))
    woocommerce_rest_consumer_secret: str = Field(default="", validation_alias=AliasChoices("WOOCOMMERCE_REST_CONSUMER_SECRET", "WOOCOMMERCE_CONSUMER_SECRET"))
    google_play_billing_enabled: bool = False
    google_play_fulfillment_enabled: bool = False
    google_play_policy_approved: bool = False
    google_play_service_account_json: str = ""
    # License-testing-only guard. When true, all checkouts are restricted to
    # explicitly allowlisted LidyaChat accounts and Google test receipts.
    google_play_test_mode: bool = False
    google_play_test_user_emails: str = ""
    google_play_test_user_public_ids: str = ""
    play_reviewer_enabled: bool = False
    play_reviewer_username: str = ""
    play_reviewer_password: str = ""
    youtube_reviewer_enabled: bool = False
    youtube_reviewer_username: str = ""
    youtube_reviewer_password: str = ""
    payment_iban: str = ""
    payment_account_name: str = ""
    payment_bank_name: str = ""
    github_read_token: str = ""
    lidya_exempt_ref: str = "main"

    initial_da_google_emails: str = ""
    otp_expiry_seconds: int = 300
    otp_resend_cooldown_seconds: int = 60
    otp_max_attempts: int = 5
    otp_length: int = 6
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_from_email: str = "erischat@erischat.com"
    smtp_use_tls: bool = True
    gmail_client_id: str = ""
    gmail_client_secret: str = ""
    gmail_refresh_token: str = ""
    gmail_from_email: str = "erischat@erischat.com"
    # Security-center OAuth is isolated from the existing login OTP Gmail sender.
    security_google_client_id: str = ""
    security_google_client_secret: str = ""
    security_google_redirect_uri: str = "https://erischat-api-production.up.railway.app/v1/security/google/callback"
    security_gmail_fernet_key: str = ""
    security_owner_public_id: str = ""
    rtc_turn_url: str = ""
    rtc_turn_username: str = ""
    rtc_turn_credential: str = ""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
