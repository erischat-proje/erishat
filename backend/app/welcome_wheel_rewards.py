"""Independent free-wheel cosmetic catalog."""
from .welcome_wheel_rotation import WHEELS

COLLECTIONS = {
    "male_bronze": ("Bronz Savaşçı", "#A16D43", "sword"),
    "female_bronze": ("Bronz Zarafet", "#C48288", "rose"),
    "male_silver": ("Gümüş Hükümdar", "#9AAFC2", "shield"),
    "female_silver": ("Gümüş Prenses", "#B9A6BD", "pearl"),
    "male_gold": ("Altın İmparator", "#CE9A31", "lion"),
    "female_gold": ("Altın Kraliçe", "#D8AC45", "crown"),
    "male_dragon": ("Ejderha Efsanesi", "#BA3932", "dragon"),
    "female_phoenix": ("Anka Tanrıçası", "#E07936", "phoenix"),
    "male_conqueror": ("Lidya Fatihi", "#997A39", "eagle"),
    "female_empress": ("Lidya İmparatoriçesi", "#D6B97E", "diamond"),
}

TITLE_NAMES = {'male_bronze': 'Savaşçı', 'female_bronze': 'İmparatoriçe', 'male_silver': 'Kraliyet Muhafızı', 'female_silver': 'Ay Işığı', 'male_gold': 'Altın Lejyon', 'female_gold': 'Kraliyet Üyesi', 'male_dragon': 'Ejderha Ruhu', 'female_phoenix': 'Anka Efsanesi', 'male_conqueror': 'Olimpos Soylusu', 'female_empress': 'Efsanevi Lider'}

KINDS = {
    "frame": "Avatar Çerçevesi",
    "bubble": "Sohbet Balonu",
    "profile": "Profil Kartı",
    "entrance": "Oda Giriş Efekti",
    "title": "Özel Unvan",
}


def rewards_for_wheel(wheel):
    if wheel not in WHEELS:
        return []

    name, color, motif = COLLECTIONS[wheel]
    result = []

    for kind, label in KINDS.items():
        key = f"welcome_wheel_{wheel}_{kind}_v1"

        result.append({
            "wheel": wheel,
            "gender": WHEELS[wheel],
            "tier": wheel.split("_", 1)[1],
            "type": kind,
            "name": TITLE_NAMES[wheel] if kind == "title" else f"{name} · {label}",
            "asset_key": key,
            "preview_asset": f"welcome-wheel-v3/{key}.svg",
            "color": color,
            "motif": motif,
            "source": "welcome_wheel",
            "exclusive": True,
            "shop_available": False,
            "permanent": False,
            "artwork_ready": False,
            "preview_ready": False,
        })

    return result


def catalog():
    return [
        item
        for wheel in WHEELS
        for item in rewards_for_wheel(wheel)
    ]


def find_reward(asset_key, kind):
    return next(
        (
            item for item in catalog()
            if item["asset_key"] == asset_key
            and item["type"] == kind
        ),
        None,
    )
