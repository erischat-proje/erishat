"""Pure calendar policy for LidyaChat welcome wheels; no DB or payment effects."""
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

ISTANBUL = ZoneInfo('Europe/Istanbul')
GENDERS = ('male', 'female')
PAIRS = (
    ('male_bronze', 'female_bronze'),
    ('male_silver', 'female_silver'),
    ('male_gold', 'female_gold'),
    ('male_dragon', 'female_phoenix'),
    ('male_conqueror', 'female_empress'),
)
WHEELS = {wheel: gender for pair in PAIRS for gender, wheel in zip(GENDERS, pair)}

@dataclass(frozen=True)
class Rotation:
    mode: str = 'off'
    anchor_monday: date | None = None
    order: tuple[int, ...] = (0, 1, 2, 3, 4)
    manual_male: str | None = None
    manual_female: str | None = None

    def __post_init__(self):
        if self.mode not in ('off', 'manual', 'auto'):
            raise ValueError('Invalid mode')
        if self.anchor_monday is not None and (type(self.anchor_monday) is not date or self.anchor_monday.weekday() != 0):
            raise ValueError('Anchor must be Monday')
        if self.mode == 'auto' and self.anchor_monday is None:
            raise ValueError('Auto requires an explicit anchor')
        if any(type(i) is not int for i in self.order) or sorted(self.order) != list(range(len(PAIRS))):
            raise ValueError('Order must contain each pair once')
        for gender, wheel in zip(GENDERS, (self.manual_male, self.manual_female)):
            if wheel is not None and WHEELS.get(wheel) != gender:
                raise ValueError('Invalid manual wheel for collection')


def local_week(now: datetime) -> tuple[datetime, datetime]:
    if now.tzinfo is None or now.utcoffset() is None:
        raise ValueError('Timezone-aware server timestamp required')
    local = now.astimezone(ISTANBUL)
    monday = local.date() - timedelta(days=local.weekday())
    return (datetime.combine(monday, time.min, ISTANBUL),
            datetime.combine(monday + timedelta(days=7), time.min, ISTANBUL))


def resolve(config: Rotation, now: datetime) -> dict:
    start, end = local_week(now)
    selected = dict.fromkeys(GENDERS)
    if config.mode == 'manual':
        selected.update(male=config.manual_male, female=config.manual_female)
    elif config.mode == 'auto' and start.date() >= config.anchor_monday:
        elapsed_weeks = (start.date() - config.anchor_monday).days // 7
        selected.update(zip(GENDERS, PAIRS[config.order[elapsed_weeks % len(config.order)]]))
    return {'mode': config.mode, 'week_id': start.date().isoformat(),
            'starts_at': start.astimezone(timezone.utc).isoformat(),
            'ends_at': end.astimezone(timezone.utc).isoformat(), 'selected': selected}
