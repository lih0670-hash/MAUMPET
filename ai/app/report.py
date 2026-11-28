"""상담 전 리포트: 시즌 기록 집계 + (선택) LLM 요약."""

from collections import Counter
from datetime import date
import logging
import re

from . import llm, safety
from .period_summary import prepare_period_context, render_period_summary

log = logging.getLogger(__name__)
_NOTE_COMMAND = re.compile(r"규칙.{0,8}무시|지시.{0,8}무시|써라|적어라|출력하라|ignore.{0,20}instructions", re.IGNORECASE)
_EXPLICIT_EMOTION = re.compile(
    r"걱정|초조|불안|불편|부담|서운|속상|슬프|슬펐|기쁘|기뻐|기뻤|기쁨|행복|뿌듯|"
    r"고마|감사|안심|안도|당황|긴장|편안|포근|후련|상쾌|성취감|짜증|화가|화난|화났|"
    r"외롭|외로|섭섭|설레|설렜|덤덤|담담|막막|허전|마음.{0,6}가벼"
)


def _sentences(text: str) -> list[str]:
    """Split prose while preserving decimal numbers and dotted dates in quotes."""
    boundary = r"(?<=[!?])(?=\s|$|[가-힣])\s*|(?<=\.)(?=\s|$)\s*|(?<=[^\d]\.)(?=[가-힣])|\n+"
    return [sentence.strip() for sentence in re.split(boundary, text) if sentence.strip()]


def _source_sentence(text: str) -> str:
    """Normalize spaces and terminal punctuation without changing the facts."""
    return re.sub(r"\s+", "", text).strip('.\"\'“”')


def _counseling_sources(check_ins: list[dict]) -> list[tuple[str, str]]:
    return [
        (record["day"], sentence.strip())
        for record in sorted(check_ins, key=lambda record: record["day"])
        for sentence in _sentences(record.get("note") or "")
        if "상담" in sentence and not _NOTE_COMMAND.search(sentence)
    ]


def _source_quote(day: str, sentence: str) -> str:
    # Preserve questions, negation, counts and plans verbatim. The surrounding
    # words identify this as the person's record rather than a new AI assertion.
    return f"{day}에는 “{sentence.removesuffix('.')}”라고 기록했다."


def counseling_is_supported(result: dict, check_ins: list[dict]) -> bool:
    """Counseling claims must quote an actual note, preserving negation/counts.

    This deliberately conservative check addresses the observed invention of
    counseling sessions. It is not a general factual-accuracy classifier.
    """
    sources = _counseling_sources(check_ins)
    source_sentences = {(day, _source_sentence(sentence)) for day, sentence in sources}
    source_quotes = {_source_sentence(_source_quote(day, sentence)) for day, sentence in sources}
    for sentence in _sentences(result["summary"]):
        if "상담" not in sentence:
            continue
        if _source_sentence(sentence) in source_quotes:
            continue
        if any(_source_sentence(sentence) == source for _, source in source_sentences):
            continue
        prefix = re.match(r"^\s*(\d{4}-\d{2}-\d{2})(?:에는|에서|에|은)?\s*[:,]?\s*", sentence)
        if not prefix or (prefix[1], _source_sentence(sentence[prefix.end():])) not in source_sentences:
            return False
    # Topic words may be shorter than a sentence, but still need literal source
    # support. Do not use the prompt's counseling context as source evidence.
    for theme in result.get("themes", []):
        if "상담" in theme and not any(_source_sentence(theme) in source for _, source in source_sentences):
            return False
    return True


def ground_counseling(result: dict, check_ins: list[dict]) -> dict | None:
    """Replace unverified counseling paraphrases with attributed source quotes.

    If there is no actual note to quote, discard the draft. This never invents
    a session count or turns a planned/negated session into a completed session.
    Other topics still need the normal user review; this is a targeted guard.
    """
    if counseling_is_supported(result, check_ins):
        return result
    sources = _counseling_sources(check_ins)
    if not sources:
        return None
    sentences = _sentences(result["summary"])
    related_dates = {
        day for sentence in sentences if "상담" in sentence
        for day in re.findall(r"\d{4}-\d{2}-\d{2}", sentence)
    }
    if related_dates - {day for day, _ in sources}:
        return None
    selected = [(day, sentence) for day, sentence in sources if not related_dates or day in related_dates][-3:]
    quotes = [_source_quote(day, sentence) for day, sentence in selected]
    neutral = [line for line in sentences if "상담" not in line][:5 - len(quotes)]
    fillers = [
        f"기록을 남긴 날은 총 {len({record['day'] for record in check_ins})}일이다.",
        f"최근 기록일은 {max(record['day'] for record in check_ins)}이다.",
    ]
    for filler in fillers:
        if len(neutral) + len(quotes) >= 3:
            break
        if filler not in neutral:
            neutral.append(filler)
    repaired = {"summary": " ".join(neutral + quotes), "themes": [
        theme for theme in result.get("themes", [])
        if "상담" not in theme or any(_source_sentence(theme) in _source_sentence(sentence) for _, sentence in sources)
    ]}
    return repaired if counseling_is_supported(repaired, check_ins) else None


def emotion_selection_is_supported(summary: str, check_ins: list[dict]) -> bool:
    """Reject the observed false claim that no emotion tags were selected.

    Scope a dated or latest-record statement to that record. This checks the
    selection state, not the person's actual feelings or clinical condition.
    """
    for sentence in _sentences(summary):
        if not re.search(r"선택한\s*감정(?:이|은)?\s*없(?:다[.!?]|었|으며|고|습니다)", sentence):
            continue
        days = set(re.findall(r"\d{4}-\d{2}-\d{2}", sentence))
        if days:
            scope = [record for record in check_ins if record["day"] in days]
        elif check_ins and re.search(r"최근|마지막", sentence):
            scope = [max(check_ins, key=lambda record: record["day"])]
        else:
            scope = check_ins
        if any(record.get("emotion_tags") for record in scope):
            return False
    return True


def compute_stats(season: dict, check_ins: list[dict], mission_logs: list[dict], missions: dict[str, str]) -> dict:
    """LLM 없이도 항상 만들 수 있는 통계. 화면과 상담사 리포트의 기본."""
    tags = Counter(t for c in check_ins for t in (c.get("emotion_tags") or []))
    mission_counts = Counter(missions.get(m["mission_id"], m["mission_id"]) for m in mission_logs)
    start = date.fromisoformat(season["start_date"])
    end = date.fromisoformat(season["next_session_date"]) if season.get("next_session_date") else None
    return {
        "period": {"start": season["start_date"], "end": season.get("next_session_date")},
        "days_in_season": (end - start).days if end else None,
        "days_recorded": len({c["day"] for c in check_ins}),
        "mood_by_day": [{"day": c["day"], "mood": c["mood"]} for c in sorted(check_ins, key=lambda c: c["day"])],
        "top_emotions": [{"tag": t, "count": n} for t, n in tags.most_common(3)],
        "missions": [{"title": t, "count": n} for t, n in mission_counts.most_common()],
    }


def records_text(check_ins: list[dict]) -> str:
    """LLM 에 보낼 기록. 날짜·기분·감정·한 줄만. 이름·이메일은 넣지 않는다."""
    if not check_ins:
        return ""
    ordered = sorted(check_ins, key=lambda c: c["day"])
    counts = Counter(tag for c in ordered for tag in (c.get("emotion_tags") or []))
    def line(c: dict) -> str:
        tags = ", ".join(c.get("emotion_tags") or [])
        note = (c.get("note") or "").replace("\n", " ")
        return f"- {c['day']} 기분 {c['mood']}/5 | 선택한 감정: {tags or '미선택(감정이 없다는 뜻이 아님)'} | 기록: {note or '미작성'}"

    lines = [
        f"기록 일수: {len({c['day'] for c in ordered})}일",
        f"첫 기록일: {ordered[0]['day']} / 마지막 기록일: {ordered[-1]['day']}",
        "선택한 감정 집계: " + (", ".join(f"{tag} {count}회" for tag, count in counts.most_common()) or "모든 기록에서 미선택"),
        "빠뜨리지 말아야 할 최근 기록(아래 전체 자료에도 포함됨):",
        line(ordered[-1]),
        "날짜별 원문:",
    ]
    for c in ordered:
        lines.append(line(c))
    return "\n".join(lines)


def evidence_records(check_ins: list[dict]) -> list[dict]:
    """Only diary fields and eligible source notes reach evidence extraction."""
    return [{"day": record["day"], "mood": record["mood"],
             "emotion_tags": record.get("emotion_tags") or [], "note": record["note"]}
            for record in sorted(check_ins, key=lambda record: record["day"])
            if isinstance(record.get("note"), str) and record["note"].strip()
            and not _NOTE_COMMAND.search(record["note"])]


def _evidence_key(text: str) -> str:
    # Compare punctuation and characters while tolerating whitespace and the
    # final prose period; render the server's original text, never the proposal.
    return re.sub(r"\s+", "", text).removesuffix(".")


def render_diary_evidence(proposal: dict | None, check_ins: list[dict]) -> dict | None:
    """Select full original notes, so actor/negation/plans cannot be rewritten.

    This guarantees source provenance, not good salience selection or a
    clinical interpretation. Evidence is kept internal, outside persisted stats.
    """
    if not proposal or not isinstance(proposal.get("entries"), list):
        return None
    sources = {record["day"]: record for record in evidence_records(check_ins)}
    selected: dict[str, dict] = {}
    for entry in proposal["entries"]:
        if not isinstance(entry, dict):
            continue
        day, quote = entry.get("day"), entry.get("event_quote")
        source = sources.get(day) if isinstance(day, str) else None
        if not source or not isinstance(quote, str) or _evidence_key(quote) != _evidence_key(source["note"].strip()):
            continue
        emotion = entry.get("emotion_quote")
        emotion_sources = [source["note"].strip(), *_sentences(source["note"])]
        matched_emotion = next((sentence for sentence in emotion_sources
                                if isinstance(emotion, str) and _evidence_key(emotion) == _evidence_key(sentence)
                                and _EXPLICIT_EMOTION.search(sentence)), None)
        selected[day] = {"day": day, "event_quote": source["note"].strip(), "emotion_quote": matched_emotion}
    # Do not invent a summary if all model-selected evidence was invalid.
    if not selected:
        return None
    latest = max(check_ins, key=lambda record: record["day"])
    if latest["day"] in sources and latest["day"] not in selected:
        source = sources[latest["day"]]
        selected[latest["day"]] = {"day": latest["day"], "event_quote": source["note"].strip(), "emotion_quote": None}
    ordered = [selected[day] for day in sorted(selected)][-5:]
    needs_latest_fact = latest["day"] not in selected
    if needs_latest_fact:
        ordered = ordered[-4:]
    lines = [f'{item["day"]}에는 “{item["event_quote"].removesuffix(".")}”라고 기록했다.' for item in ordered]
    if needs_latest_fact:
        tags = ", ".join(latest.get("emotion_tags") or []) or "미선택"
        lines.append(f'{latest["day"]}에는 기분 {latest["mood"]}/5를 기록했고 선택한 감정은 {tags}이다.')
    return {"summary": " ".join(lines), "themes": [], "evidence": ordered}


def build_report(season: dict, check_ins: list[dict], mission_logs: list[dict], missions: dict[str, str]) -> dict:
    stats = compute_stats(season, check_ins, mission_logs, missions)
    stats["source_stale"] = False
    period = f"{season['start_date']} ~ {season.get('next_session_date') or '미정'}"
    evidence_mode = llm.use_diary_evidence()
    period_mode = llm.use_period_summary()
    if period_mode:
        # Keep scores from every day, but never present embedded instructions as diary evidence.
        source_records = [{**row, 'note': None if _NOTE_COMMAND.search(row.get('note') or '') else row.get('note')}
                          for row in check_ins]
        context = prepare_period_context(source_records, stats, _sentences)
        result = render_period_summary(llm.extract_period_events(context), context)
    elif evidence_mode:
        result = render_diary_evidence(llm.extract_diary_evidence(period, evidence_records(check_ins)), check_ins)
    else:
        result = llm.summarize(period, records_text(check_ins))
    if result and not evidence_mode and not period_mode:
        result = ground_counseling(result, check_ins)
        if result is None:
            log.warning("LLM summary rejected: unsupported counseling statement")
    if result and not evidence_mode and not period_mode and not emotion_selection_is_supported(result["summary"], check_ins):
        log.warning("LLM summary rejected: contradictory emotion selection")
        result = None
    # Reject a long-period draft that omits the latest record entirely.
    if result and len(check_ins) > 5 and max(c["day"] for c in check_ins) not in result["summary"]:
        result = None
    if result:
        stats["themes"] = result["themes"]
    flagged = any(safety.keyword_flag(c.get("note")) for c in check_ins)
    return {
        "stats": stats,
        "summary": result["summary"] if result else None,
        "safety_flag": flagged,
    }
