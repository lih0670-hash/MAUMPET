"""Period-wide facts and diary context for notable changes, without causal inference."""
from datetime import date
from collections.abc import Callable


def prepare_period_context(check_ins: list[dict], stats: dict, sentence_splitter: Callable[[str], list[str]]) -> dict:
    ordered = sorted(check_ins, key=lambda row: row['day'])
    if not ordered:
        return {'records': [], 'highlights': [], 'required_days': []}
    changes: dict[str, dict] = {}
    for previous, current in zip(ordered, ordered[1:]):
        if (date.fromisoformat(current['day']) - date.fromisoformat(previous['day'])).days == 1:
            changes[current['day']] = {'previous_day': previous['day'], 'previous_mood': previous['mood'],
                                       'delta': current['mood'] - previous['mood']}
    chosen: set[str] = set()
    drops = [row for row in ordered if changes.get(row['day'], {}).get('delta', 0) <= -2]
    rises = [row for row in ordered if changes.get(row['day'], {}).get('delta', 0) >= 2]
    if drops:
        chosen.add(min(drops, key=lambda row: (changes[row['day']]['delta'], row['day']))['day'])
    if rises:
        chosen.add(max(rises, key=lambda row: (changes[row['day']]['delta'], row['day']))['day'])
    chosen.add(ordered[-1]['day'])
    # Include the beginning/middle/recent portion even when all scores are stable.
    if len(ordered) >= 2:
        sections = min(3, len(ordered))
        for part in range(sections):
            section = ordered[len(ordered) * part // sections:len(ordered) * (part + 1) // sections]
            if len(chosen) < 5 and not any(row['day'] in chosen for row in section):
                chosen.add(max(section, key=lambda row: (abs(changes.get(row['day'], {}).get('delta', 0)), row['day']))['day'])
    if min(row['mood'] for row in ordered) != max(row['mood'] for row in ordered):
        for row in [min(ordered, key=lambda row: (row['mood'], row['day'])),
                    min(ordered, key=lambda row: (-row['mood'], row['day']))]:
            if len(chosen) < 5:
                chosen.add(row['day'])
    highlights = []
    for row in ordered:
        if row['day'] in chosen:
            highlights.append({'day': row['day'], 'mood': row['mood'],
                               'change': changes.get(row['day']), 'latest': row is ordered[-1]})
    records = [{'day': row['day'], 'mood': row['mood'], 'emotion_tags': row.get('emotion_tags') or [],
                'sentences': sentence_splitter(row.get('note') or '')} for row in ordered]
    return {'start': ordered[0]['day'], 'end': ordered[-1]['day'], 'days_recorded': len(ordered),
            'mood_min': min(row['mood'] for row in ordered), 'mood_max': max(row['mood'] for row in ordered),
            'top_emotions': stats['top_emotions'], 'missions': stats['missions'],
            'records': records, 'highlights': highlights,
            'required_days': [row['day'] for row in records if row['day'] in chosen and row['sentences']]}


def render_period_summary(proposal: dict | None, context: dict) -> dict | None:
    """The model selects sentence indexes; all dates, scores and displayed text come from sources."""
    if not proposal or not isinstance(proposal.get('entries'), list) or not context.get('records'):
        return None
    sources = {row['day']: row for row in context['records']}
    selected: dict[str, list[int]] = {}
    for entry in proposal['entries']:
        if not isinstance(entry, dict) or set(entry) != {'day', 'sentence_indices'}:
            return None
        day, indexes = entry['day'], entry['sentence_indices']
        if not isinstance(day, str) or day not in context['required_days'] or day in selected:
            return None
        if not isinstance(indexes, list) or not 1 <= len(indexes) <= 3 or any(
            type(index) is not int or not 0 <= index < len(sources[day]['sentences']) for index in indexes
        ):
            return None
        selected[day] = sorted(set(indexes))
    # Never publish a latest-day-only result as a whole-period summary.
    if set(selected) != set(context['required_days']) or not selected:
        return None
    lines = [f"{context['start']}~{context['end']}에 총 {context['days_recorded']}일 마음을 기록했으며, "
             f"선택한 기분은 {context['mood_min']}~{context['mood_max']}점이었다."]
    for highlight in context['highlights']:
        day, mood, change = highlight['day'], highlight['mood'], highlight['change']
        if change and abs(change['delta']) >= 2:
            direction = '높아졌다' if change['delta'] > 0 else '낮아졌다'
            lead = (f"{day}에는 전날({change['previous_day']}) {change['previous_mood']}점에서 "
                    f"{mood}점으로 {abs(change['delta'])}점 {direction}.")
        elif highlight['latest']:
            lead = f"최근 기록인 {day}의 기분은 {mood}점이었다."
        elif context['mood_min'] != context['mood_max'] and mood == context['mood_min']:
            lead = f"{day}에는 기간 중 가장 낮은 {mood}점을 기록했다."
        elif context['mood_min'] != context['mood_max'] and mood == context['mood_max']:
            lead = f"{day}에는 기간 중 가장 높은 {mood}점을 기록했다."
        else:
            lead = f"{day}의 기분은 {mood}점이었다."
        if day in selected:
            quote = ' '.join(sources[day]['sentences'][index] for index in selected[day])
            lead += f' 그날의 기록에는 “{quote}”라고 적었다.'
        else:
            lead += ' 그날 작성한 글이 없어 어떤 일이 있었는지는 기록에서 확인할 수 없다.'
        lines.append(lead)
    if context['top_emotions']:
        emotions = ', '.join(f"{row['tag']} {row['count']}회" for row in context['top_emotions'])
        lines.append(f'기간 전체에서 자주 선택한 감정은 {emotions}였다.')
    if context['missions']:
        missions = ', '.join(f"{row['title']} {row['count']}회" for row in context['missions'])
        lines.append(f'같은 기간 미션 수행 기록은 {missions}였다.')
    lines.append('점수 변화와 같은 날 적힌 내용을 함께 정리했으며, 해당 사건이 변화의 원인이라고 판단한 것은 아니다.')
    return {'summary': '\n\n'.join(lines), 'themes': []}
