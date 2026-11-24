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
TIMEOUT = httpx.Timeout(30.0)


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
) -> str:
    payload = {
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "response_format": {"type": "json_object"},
    }
    if qwen_non_thinking:
        # Match the local Qwen3-8B benchmark and avoid reasoning consuming
        # the response budget before the report JSON is produced.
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
            "chat_template_kwargs": {"enable_thinking": False},
            "temperature": 0.2,
            "top_p": 0.95,
            "top_k": 20,
            "max_tokens": 650,
        })
    r = httpx.post(
        f"{base_url.rstrip('/')}/chat/completions",
        headers={"Authorization": f"Bearer {key}"} if key else {},
        json=payload,
        timeout=TIMEOUT,
        trust_env=trust_env,
    )
    r.raise_for_status()
    choice = r.json()["choices"][0]
    if choice.get("finish_reason") == "length":
        raise ValueError("Summary exceeded the generation budget")
    return choice["message"]["content"]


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
            )
        elif fn and s.llm_api_key:
            raw = fn(s.llm_api_key, s.llm_model, build_prompt(period, records))
        else:
            return None
        start, end = raw.find("{"), raw.rfind("}")
        data = json.loads(raw[start : end + 1])
        summary = data.get("summary")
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
