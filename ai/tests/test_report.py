import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app import llm, report, safety
from app.config import Settings
from app.main import app

client = TestClient(app)

SEASON = {"id": "s1", "start_date": "2026-11-09", "next_session_date": "2026-11-30"}
CHECK_INS = [
    {"day": "2026-11-10", "mood": 2, "emotion_tags": ["불안", "답답함"], "note": "팀장님께 말을 못 했다"},
    {"day": "2026-11-11", "mood": 3, "emotion_tags": ["불안"], "note": None},
]
LOGS = [{"mission_id": "walk"}, {"mission_id": "walk"}, {"mission_id": "breath"}]
MISSIONS = {"walk": "10분 산책", "breath": "3분 호흡"}


def test_health():
    assert client.get("/health").json()["ok"] is True


def test_stats_without_llm():
    built = report.build_report(SEASON, CHECK_INS, LOGS, MISSIONS)
    stats = built["stats"]
    assert built["summary"] is None  # LLM_PROVIDER=none 이면 통계만
    assert stats["days_in_season"] == 21
    assert stats["days_recorded"] == 2
    assert stats["top_emotions"][0] == {"tag": "불안", "count": 2}
    assert stats["missions"][0] == {"title": "10분 산책", "count": 2}
    assert built["safety_flag"] is False


def test_records_text_has_no_identity():
    text = report.records_text(CHECK_INS)
    assert "2026-11-10" in text and "팀장님" in text


def test_safety_keywords():
    assert safety.keyword_flag("요즘 그냥 사라지고 싶다")
    assert safety.keyword_flag("죽고  싶어")
    assert not safety.keyword_flag("오늘 산책해서 좋았다")
    r = client.post("/safety/check", json={"text": "자해 생각이 났다"}).json()
    assert r["flag"] is True and r["guide"]["phone"] == "109"


def test_draft_requires_login():
    assert client.post("/reports/draft", json={"season_id": "s1"}).status_code == 401


@pytest.mark.parametrize(
    ("model", "port"),
    [("kakaocorp/kanana-2-3b-instruct", 18001), ("Qwen/Qwen3-8B", 18002)],
)
@pytest.mark.parametrize(
    ("model_content", "expected_summary"),
    [
        ('{"summary": "가상 기록 요약", "themes": ["산책"]}', "가상 기록 요약"),
        ('{"summary": null}', None),
        (None, None),
    ],
)
def test_compatible_model_summary_keeps_report_stats(monkeypatch, model, port, model_content, expected_summary):
    settings = Settings(
        _env_file=None,
        llm_provider="openai_compatible",
        llm_model=model,
        llm_base_url=f"http://127.0.0.1:{port}/v1/",
        llm_api_key="",
    )
    monkeypatch.setattr(llm, "get_settings", lambda: settings)
    requests = []

    def handle(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        if model_content is None:
            return httpx.Response(503)
        return httpx.Response(200, json={"choices": [{"message": {"content": model_content}}]})

    def post(url: str, *, trust_env: bool, **kwargs) -> httpx.Response:
        assert not trust_env
        with httpx.Client(transport=httpx.MockTransport(handle), trust_env=trust_env) as http:
            return http.post(url, **kwargs)

    monkeypatch.setattr(llm.httpx, "post", post)
    built = report.build_report(SEASON, CHECK_INS, LOGS, MISSIONS)

    assert len(requests) == 1
    assert str(requests[0].url) == f"http://127.0.0.1:{port}/v1/chat/completions"
    assert "Authorization" not in requests[0].headers
    payload = json.loads(requests[0].content)
    assert payload["model"] == settings.llm_model
    if model == "Qwen/Qwen3-8B":
        assert payload["response_format"]["type"] == "json_schema"
        schema = payload["response_format"]["json_schema"]["schema"]
        assert schema["properties"]["summary"]["minItems"] == 3
        assert schema["properties"]["summary"]["maxItems"] == 5
        assert payload["chat_template_kwargs"] == {"enable_thinking": False}
        assert payload["max_tokens"] == 650
        assert payload["temperature"] == 0.2
        assert payload["top_p"] == 0.95
        assert payload["top_k"] == 20
    else:
        assert payload["response_format"] == {"type": "json_object"}
        assert "chat_template_kwargs" not in payload
    assert "2026-11-10" in payload["messages"][0]["content"]
    assert built["summary"] == expected_summary
    assert built["stats"]["days_recorded"] == 2
    if expected_summary:
        assert built["stats"]["themes"] == ["산책"]


def test_missing_emotion_is_not_encoded_as_absence():
    source = report.records_text([{"day": "2026-11-24", "mood": 3, "emotion_tags": [], "note": None,
                                   "nickname": "PRIVATE_NAME", "email": "private@example.com"}])
    assert "미선택(감정이 없다는 뜻이 아님)" in source
    assert "감정: 없음" not in source
    assert "PRIVATE_NAME" not in source and "private@example.com" not in source


@pytest.mark.parametrize("summary,expected", [
    (["첫 기록이다.", "두 번째 기록이다.", "마지막 기록이다."], "첫 기록이다. 두 번째 기록이다. 마지막 기록이다."),
    (["한 문장이다."], None), (["첫 문장.", "", "마지막."], None),
    (["기분 3/5", "선택한 감정: 불안", "일수: 1일"], None),
])
def test_structured_sentence_array(monkeypatch, summary, expected):
    settings = Settings(_env_file=None, llm_provider="openai_compatible", llm_model="Qwen/Qwen3-8B", llm_base_url="http://localhost/v1")
    monkeypatch.setattr(llm, "get_settings", lambda: settings)
    monkeypatch.setattr(llm, "_call_openai", lambda *args, **kwargs: json.dumps({"summary": summary, "themes": []}))
    built = report.build_report(SEASON, CHECK_INS, LOGS, MISSIONS)
    assert built["summary"] == expected
    assert built["stats"]["days_recorded"] == 2
    assert built["stats"]["source_stale"] is False


def test_timeout_preserves_stats(monkeypatch):
    settings = Settings(_env_file=None, llm_provider="openai_compatible", llm_model="Qwen/Qwen3-8B", llm_base_url="http://localhost/v1")
    monkeypatch.setattr(llm, "get_settings", lambda: settings)
    def timeout(*args, **kwargs):
        raise httpx.ReadTimeout("synthetic timeout")
    monkeypatch.setattr(llm, "_call_openai", timeout)
    built = report.build_report(SEASON, CHECK_INS, LOGS, MISSIONS)
    assert built["summary"] is None
    assert built["stats"]["days_recorded"] == 2 and built["stats"]["missions"]


def test_truncated_answer_is_rejected(monkeypatch):
    def post(*args, **kwargs):
        return httpx.Response(200, request=httpx.Request("POST", "http://localhost"),
                              json={"choices": [{"finish_reason": "length", "message": {"content": '{"summary":"partial"}'}}]})
    monkeypatch.setattr(llm.httpx, "post", post)
    with pytest.raises(ValueError):
        llm._call_openai("", "Qwen/Qwen3-8B", "synthetic", qwen_non_thinking=True)


def test_draft_does_not_read_foreign_season(monkeypatch):
    from app import main
    monkeypatch.setattr(main.sb, "verify_user", lambda token: "client-a")
    calls = []
    def select(table, params):
        calls.append((table, params))
        assert params["client_id"] == "eq.client-a"
        return []
    monkeypatch.setattr(main.sb, "select", select)
    response = client.post("/reports/draft", headers={"Authorization": "Bearer synthetic"}, json={"season_id": "client-b-season"})
    assert response.status_code == 404
    assert len(calls) == 1 and calls[0][0] == "seasons"


def test_rebuild_revokes_previous_sharing(monkeypatch):
    from app import main
    monkeypatch.setattr(main.sb, "verify_user", lambda token: "client-a")
    def select(table, params):
        if table == "seasons": return [{**SEASON, "client_id": "client-a"}]
        if table in {"check_ins", "mission_logs"}:
            assert params["client_id"] == "eq.client-a"
            return []
        return []
    monkeypatch.setattr(main.sb, "select", select)
    saved = []
    def upsert(table, row, on_conflict):
        saved.append(row)
        return {"id": "report-a", **row}
    monkeypatch.setattr(main.sb, "upsert", upsert)
    response = client.post("/reports/draft", headers={"Authorization": "Bearer synthetic"}, json={"season_id": "s1"})
    assert response.status_code == 200
    assert saved[0]["shared_at"] is None
    assert saved[0]["stats"]["source_stale"] is False


@pytest.mark.parametrize("summary,accepted", [("초반 기록만 나열했다.", False), ("2026-11-24의 최근 기록도 정리했다.", True)])
def test_long_period_summary_must_include_latest_day(monkeypatch, summary, accepted):
    records = [{"day": f"2026-11-{day}", "mood": 3, "emotion_tags": [], "note": "가상 기록"} for day in range(19, 25)]
    monkeypatch.setattr(llm, "summarize", lambda *args: {"summary": summary, "themes": []})
    built = report.build_report(SEASON, records, [], {})
    assert (built["summary"] is not None) is accepted
    assert built["stats"]["days_recorded"] == 6
