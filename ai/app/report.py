"""상담 전 리포트: 시즌 기록 집계 + (선택) LLM 요약."""

from collections import Counter
from datetime import date

from . import llm, safety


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


def build_report(season: dict, check_ins: list[dict], mission_logs: list[dict], missions: dict[str, str]) -> dict:
    stats = compute_stats(season, check_ins, mission_logs, missions)
    stats["source_stale"] = False
    period = f"{season['start_date']} ~ {season.get('next_session_date') or '미정'}"
    result = llm.summarize(period, records_text(check_ins))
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
