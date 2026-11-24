"""Supabase REST(PostgREST) 호출 도우미.

service_role 키로 접근하므로 RLS 가 적용되지 않는다.
그래서 모든 조회에 반드시 client_id 조건을 직접 건다.
"""

import httpx
from fastapi import HTTPException

from .config import get_settings


def _headers() -> dict[str, str]:
    s = get_settings()
    key = s.supabase_secret_key or s.supabase_service_role_key
    headers = {
        "apikey": key,
        "Content-Type": "application/json",
    }
    # Modern sb_secret keys are API keys, not user JWTs.
    if key and not key.startswith("sb_secret_"):
        headers["Authorization"] = f"Bearer {key}"
    return headers


def verify_user(access_token: str) -> str:
    """사용자 로그인 토큰을 Supabase 에 확인하고 user id 를 돌려준다."""
    s = get_settings()
    r = httpx.get(
        f"{s.supabase_url}/auth/v1/user",
        headers={"apikey": s.supabase_anon_key, "Authorization": f"Bearer {access_token}"},
        timeout=10,
    )
    if r.status_code != 200:
        raise HTTPException(status_code=401, detail="로그인이 필요합니다")
    return r.json()["id"]


def select(table: str, params: dict[str, str]) -> list[dict]:
    s = get_settings()
    r = httpx.get(f"{s.supabase_url}/rest/v1/{table}", headers=_headers(), params=params, timeout=10)
    r.raise_for_status()
    return r.json()


def upsert(table: str, row: dict, on_conflict: str) -> dict:
    s = get_settings()
    r = httpx.post(
        f"{s.supabase_url}/rest/v1/{table}",
        headers={**_headers(), "Prefer": "resolution=merge-duplicates,return=representation"},
        params={"on_conflict": on_conflict},
        json=row,
        timeout=10,
    )
    r.raise_for_status()
    return r.json()[0]
