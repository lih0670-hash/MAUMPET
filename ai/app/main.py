"""마음펫 AI 서비스.

실행: uvicorn app.main:app --reload   (ai/ 폴더에서)
문서: http://localhost:8000/docs
"""

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from . import llm, report, safety
from . import supabase_client as sb
from .config import get_settings

app = FastAPI(title="마음펫 AI 서비스", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().origins,
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type"],
)


def current_user(authorization: str = Header(default="")) -> str:
    if not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="로그인이 필요합니다")
    return sb.verify_user(authorization.removeprefix("Bearer "))


@app.get("/health")
def health() -> dict:
    """서버 상태. Render 무료 플랜은 잠들기 때문에 시연 직전에 한 번 호출해 깨운다."""
    settings = get_settings()
    return {"ok": True, "llm": settings.llm_provider, "model": settings.llm_model,
            "summary_mode": "period_changes" if llm.use_period_summary() else "source_evidence" if llm.use_diary_evidence() else "legacy"}


class DraftRequest(BaseModel):
    season_id: str


@app.post("/reports/draft")
def draft_report(body: DraftRequest, user_id: str = Depends(current_user)) -> dict:
    """본인 시즌의 기록을 모아 리포트 초안을 만들고 저장한다. 공유는 하지 않는다."""
    seasons = sb.select("seasons", {"id": f"eq.{body.season_id}", "client_id": f"eq.{user_id}", "select": "*"})
    if not seasons:
        raise HTTPException(status_code=404, detail="시즌을 찾을 수 없습니다")
    season = seasons[0]

    check_ins = sb.select(
        "check_ins",
        {"client_id": f"eq.{user_id}", "season_id": f"eq.{season['id']}", "select": "day,mood,emotion_tags,note"},
    )
    logs = sb.select("mission_logs", {"client_id": f"eq.{user_id}", "season_id": f"eq.{season['id']}", "select": "mission_id"})
    missions = {m["id"]: m["title"] for m in sb.select("missions", {"select": "id,title"})}

    built = report.build_report(season, check_ins, logs, missions)
    saved = sb.upsert(
        "reports",
        {"season_id": season["id"], "client_id": user_id, "shared_at": None, **built},
        on_conflict="season_id",
    )
    return {"report_id": saved["id"], **built}


class SafetyRequest(BaseModel):
    text: str = Field(max_length=500)


@app.post("/safety/check")
def safety_check(body: SafetyRequest) -> dict:
    """키워드 1차 확인. 화면에서도 같은 목록으로 먼저 확인한다."""
    flagged = safety.keyword_flag(body.text)
    return {"flag": flagged, "guide": safety.CRISIS_GUIDE if flagged else None}
