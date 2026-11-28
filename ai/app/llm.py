"""LLM 호출. 공급사는 .env 의 LLM_PROVIDER 로 고른다.

- 모든 LLM 호출은 이 파일에서만 한다. 공급사를 바꿀 때 여기만 고친다.
- 기록에는 닉네임·이메일을 넣지 않는다 (report.py 에서 걸러서 넘긴다).
- 실패하면 None 을 돌려주고, 리포트는 통계만으로 만든다.
"""

import json
import logging
import re
from pathlib import Path

import httpx

from .config import get_settings

log = logging.getLogger(__name__)
PROMPT = (Path(__file__).parent / "prompts" / "summary.txt").read_text(encoding="utf-8")
EVIDENCE_PROMPT = (Path(__file__).parent / "prompts" / "diary_evidence.txt").read_text(encoding="utf-8")
PERIOD_PROMPT = (Path(__file__).parent / "prompts" / "period_changes.txt").read_text(encoding="utf-8")
TIMEOUT = httpx.Timeout(30.0)
EVIDENCE_TIMEOUT = httpx.Timeout(90.0)
STRUCTURED_LOCAL_MODELS = {"kakaocorp/kanana-2-3b-instruct", "Qwen/Qwen3-8B"}


def build_prompt(period: str, records: str) -> str:
    # JSON 예시의 중괄호와 충돌하지 않게 format 대신 replace 사용
    return PROMPT.replace("{period}", period).replace("{records}", records)


def _call_gemini(key: str, model: str, prompt: str) -> str:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    r = httpx.post(
        url,
        headers={"x-goog-api-key": key},
        json={
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {"responseMimeType": "application/json", "temperature": 0.2},
        },
        timeout=TIMEOUT,
    )
    r.raise_for_status()
    return r.json()["candidates"][0]["content"]["parts"][0]["text"]


def _call_openai(
    key: str, model: str, prompt: str, *,
    base_url: str = "https://api.openai.com/v1",
    trust_env: bool = True,
    qwen_non_thinking: bool = False,
    structured_report: bool = False,
    evidence_report: bool = False,
    period_days: list[str] | None = None,
    period_sentence_counts: dict[str, int] | None = None,
) -> str:
    payload = {
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "response_format": {"type": "json_object"},
    }
    if structured_report or qwen_non_thinking:
        # Use the same report constraints for both local models. Qwen's
        # thinking flag is independent of these model-neutral constraints.
        payload.update({
            "response_format": {"type": "json_schema", "json_schema": {
                "name": "maumpet_report", "strict": True, "schema": {
                    "type": "object", "additionalProperties": False,
                    "properties": {
                        "summary": {"type": "array", "items": {"type": "string", "pattern": r"^[^.!?\n|]+다\.$"}, "minItems": 3, "maxItems": 5},
                        "themes": {"type": "array", "items": {"type": "string"}, "maxItems": 3},
                    }, "required": ["summary", "themes"],
                },
            }},
            "temperature": 0.2,
            "top_p": 0.95,
            "top_k": 20,
            "max_tokens": 650,
        })
    if qwen_non_thinking:
        payload["chat_template_kwargs"] = {"enable_thinking": False}
    if evidence_report:
        payload.update({
            "response_format": {"type": "json_schema", "json_schema": {
                "name": "maumpet_diary_evidence", "strict": True, "schema": {
                    "type": "object", "additionalProperties": False,
                    "properties": {"entries": {
                        "type": "array", "minItems": 0, "maxItems": 5,
                        "items": {
                            "type": "object", "additionalProperties": False,
                            "properties": {
                                "day": {"type": "string", "pattern": r"^\d{4}-\d{2}-\d{2}$"},
                                "event_quote": {"type": "string", "minLength": 1, "maxLength": 1200},
                                "emotion_quote": {"type": ["string", "null"], "maxLength": 1200},
                            }, "required": ["day", "event_quote", "emotion_quote"],
                        },
                    }}, "required": ["entries"],
                },
            }},
            "temperature": 0.2, "top_p": 0.95, "top_k": 20, "max_tokens": 1600,
        })
    if period_days is not None:
        counts = period_sentence_counts or {day: 3 for day in period_days}
        payload.update({
            "response_format": {"type": "json_schema", "json_schema": {
                "name": "maumpet_period_changes", "strict": True, "schema": {
                    "type": "object", "additionalProperties": False,
                    "properties": {"events": {"type": "object", "additionalProperties": False,
                        "properties": {day: {"type": "array", "minItems": 1, "maxItems": min(3, counts[day]),
                            "items": {"type": "integer", "enum": list(range(counts[day]))}} for day in period_days},
                        "required": period_days}},
                    "required": ["events"],
                }}},
            "temperature": 0.2, "top_p": 0.95, "top_k": 20, "max_tokens": 600,
        })
    r = httpx.post(
        f"{base_url.rstrip('/')}/chat/completions",
        headers={"Authorization": f"Bearer {key}"} if key else {},
        json=payload,
        timeout=EVIDENCE_TIMEOUT if evidence_report or period_days is not None else TIMEOUT,
        trust_env=trust_env,
    )
    r.raise_for_status()
    choice = r.json()["choices"][0]
    if choice.get("finish_reason") == "length":
        raise ValueError("Summary exceeded the generation budget")
    return choice["message"]["content"]


def use_diary_evidence() -> bool:
    settings = get_settings()
    return settings.llm_provider == "openai_compatible" and settings.llm_model == "Qwen/Qwen3-8B"


def use_period_summary() -> bool:
    return use_diary_evidence()


def extract_period_events(context: dict) -> dict | None:
    """All period records are considered in bounded batches; never silently truncate a long diary."""
    settings = get_settings()
    if not use_period_summary() or not settings.llm_base_url.strip() or not context.get('required_days'):
        return None
    # Explicitly whitelist fields even if a caller accidentally supplies identities.
    records = [{'day': row['day'], 'mood': row['mood'], 'emotion_tags': row.get('emotion_tags') or [],
                'sentences': row['sentences']} for row in context['records']]
    batches: list[list[dict]] = [[]]
    size = 0
    for row in records:
        row_size = len(json.dumps(row, ensure_ascii=False))
        if batches[-1] and size + row_size > 4500:
            batches.append([])
            size = 0
        batches[-1].append(row)
        size += row_size
    entries = []
    try:
        for batch in batches:
            days = [row['day'] for row in batch if row['day'] in context['required_days']]
            # Batches without a highlighted day still contribute to server-computed period statistics.
            if not days:
                continue
            safe_context = {key: context[key] for key in ['start', 'end', 'days_recorded', 'mood_min', 'mood_max',
                                                          'top_emotions', 'missions']}
            safe_context.update(records=batch, required_days=days,
                                highlights=[row for row in context['highlights'] if row['day'] in days])
            prompt = PERIOD_PROMPT.replace('{context}', json.dumps(safe_context, ensure_ascii=False))
            raw = _call_openai(settings.llm_api_key, settings.llm_model, prompt,
                               base_url=settings.llm_base_url.strip(), trust_env=False,
                               qwen_non_thinking=True, period_days=days,
                               period_sentence_counts={row['day']: len(row['sentences']) for row in batch if row['day'] in days})
            data = json.loads(raw)
            if not isinstance(data, dict) or set(data) != {'events'} or not isinstance(data['events'], dict):
                return None
            if set(data['events']) != set(days):
                return None
            entries.extend({'day': day, 'sentence_indices': data['events'][day]} for day in days)
        return {'entries': entries}
    except Exception as exc:
        log.warning('LLM period context failed (%s)', type(exc).__name__)
        return None


def extract_diary_evidence(period: str, records: list[dict]) -> dict | None:
    """Return proposed source quotes; report.py validates and renders them."""
    settings = get_settings()
    if not use_diary_evidence() or not settings.llm_base_url.strip() or not records:
        return None
    safe_records = [{
        "day": record["day"], "mood": record["mood"],
        "emotion_tags": record.get("emotion_tags") or [], "note": record["note"],
    } for record in records]
    prompt = EVIDENCE_PROMPT.replace("{period}", period).replace(
        "{records}", json.dumps(safe_records, ensure_ascii=False),
    )
    try:
        raw = _call_openai(
            settings.llm_api_key, settings.llm_model, prompt,
            base_url=settings.llm_base_url.strip(), trust_env=False,
            qwen_non_thinking=True, evidence_report=True,
        )
        data = json.loads(raw)
        if not isinstance(data, dict) or set(data) != {"entries"} or not isinstance(data["entries"], list) or len(data["entries"]) > 5:
            return None
        for entry in data["entries"]:
            if not isinstance(entry, dict) or set(entry) != {"day", "event_quote", "emotion_quote"}:
                return None
            if not isinstance(entry["day"], str) or not isinstance(entry["event_quote"], str):
                return None
            if entry["emotion_quote"] is not None and not isinstance(entry["emotion_quote"], str):
                return None
        return data
    except Exception as exc:
        log.warning("LLM evidence extraction failed (%s)", type(exc).__name__)
        return None


def _call_anthropic(key: str, model: str, prompt: str) -> str:
    r = httpx.post(
        "https://api.anthropic.com/v1/messages",
        headers={"x-api-key": key, "anthropic-version": "2023-06-01"},
        json={"model": model, "max_tokens": 800, "messages": [{"role": "user", "content": prompt}]},
        timeout=TIMEOUT,
    )
    r.raise_for_status()
    return r.json()["content"][0]["text"]


_PROVIDERS = {"gemini": _call_gemini, "openai": _call_openai, "anthropic": _call_anthropic}


def summarize(period: str, records: str) -> dict | None:
    """{"summary": str, "themes": [str]} 또는 None."""
    s = get_settings()
    fn = _PROVIDERS.get(s.llm_provider)
    if not s.llm_model or not records.strip():
        return None
    try:
        if s.llm_provider == "openai_compatible" and s.llm_base_url.strip():
            raw = _call_openai(
                s.llm_api_key, s.llm_model, build_prompt(period, records),
                base_url=s.llm_base_url.strip(), trust_env=False,
                qwen_non_thinking=s.llm_model == "Qwen/Qwen3-8B",
                structured_report=s.llm_model in STRUCTURED_LOCAL_MODELS,
            )
        elif fn and s.llm_api_key:
            raw = fn(s.llm_api_key, s.llm_model, build_prompt(period, records))
        else:
            return None
        start, end = raw.find("{"), raw.rfind("}")
        data = json.loads(raw[start : end + 1])
        summary = data.get("summary")
        local_structured = s.llm_provider == "openai_compatible" and s.llm_model in STRUCTURED_LOCAL_MODELS
        if local_structured and (
            not isinstance(summary, list)
            or set(data) != {"summary", "themes"}
            or not isinstance(data["themes"], list)
            or len(data["themes"]) > 3
            or not all(isinstance(theme, str) for theme in data["themes"])
        ):
            return None
        if isinstance(summary, list):
            if not 3 <= len(summary) <= 5 or not all(isinstance(line, str) and re.fullmatch(r"[^.!?\n|]+다\.", line.strip()) for line in summary):
                return None
            summary = " ".join(line.strip() for line in summary)
        if not isinstance(summary, str) or not summary.strip():
            return None
        themes = data.get("themes")
        return {
            "summary": summary.strip(),
            "themes": [theme for theme in themes if isinstance(theme, str)][:3] if isinstance(themes, list) else [],
        }
    except Exception as exc:  # noqa: BLE001 - 요약 실패는 리포트 생성을 막지 않는다
        log.warning("LLM summarize failed (%s)", type(exc).__name__)
        return None
