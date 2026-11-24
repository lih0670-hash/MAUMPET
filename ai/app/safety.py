"""위기 표현 감지.

1차는 키워드(빠르고 놓침이 적게). 놓치는 것보다 더 자주 뜨는 쪽을 택한다.
이 목록은 토닥토닥 상담사 검수를 받은 뒤 확정한다. web/src/lib/safety.ts 와 같은 목록을 유지한다.
"""

CRISIS_KEYWORDS: list[str] = [
    "죽고 싶",
    "죽고싶",
    "자살",
    "자해",
    "사라지고 싶",
    "사라지고싶",
    "살기 싫",
    "살기싫",
    "끝내고 싶",
    "목숨",
    "없어지고 싶",
]

CRISIS_GUIDE = {
    "title": "지금 많이 힘드신가요?",
    "body": "혼자 견디지 않아도 괜찮아요. 자살예방상담전화 109는 24시간 연결돼요.",
    "phone": "109",
}


def keyword_flag(text: str | None) -> bool:
    if not text:
        return False
    compact = text.replace(" ", "")
    return any(k.replace(" ", "") in compact for k in CRISIS_KEYWORDS)
