from app import supabase_client as sb
from app.config import Settings


def test_modern_secret_key_is_not_sent_as_user_jwt(monkeypatch):
    monkeypatch.setattr(sb, "get_settings", lambda: Settings(_env_file=None, supabase_secret_key="sb_secret_fake_test_only"))
    assert sb._headers()["apikey"] == "sb_secret_fake_test_only"
    assert "Authorization" not in sb._headers()


def test_legacy_service_role_keeps_bearer_compatibility(monkeypatch):
    monkeypatch.setattr(sb, "get_settings", lambda: Settings(_env_file=None, supabase_service_role_key="fake.legacy.jwt"))
    assert sb._headers()["Authorization"] == "Bearer fake.legacy.jwt"
