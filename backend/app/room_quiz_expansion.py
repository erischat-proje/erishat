"""Deterministic bilingual question packs."""

from collections import Counter

CATEGORY_TARGETS = {
    "culture": 1500,
    "geography": 1000,
    "history": 1000,
    "science": 1000,
    "sports": 750,
    "cinema": 750,
    "music": 500,
    "literature": 750,
    "nature": 750,
    "math": 1000,
    "turkey": 500,
    "azerbaijan": 500,
}

DIFFICULTIES = frozenset((
    "easy", "medium", "hard",
))

COUNTRIES = """
Almanya|Berlin|Almaniya|Berlin
Avusturya|Viyana|Avstriya|Vyana
İsviçre|Bern|İsveçrə|Bern
İspanya|Madrid|İspaniya|Madrid
Portekiz|Lizbon|Portuqaliya|Lissabon
Yunanistan|Atina|Yunanıstan|Afina
Polonya|Varşova|Polşa|Varşava
Macaristan|Budapeşte|Macarıstan|Budapeşt
Çekya|Prag|Çexiya|Praqa
Romanya|Bükreş|Rumıniya|Buxarest

Birleşik Krallık|Londra|Birləşmiş Krallıq|London
İrlanda|Dublin|İrlandiya|Dublin
Norveç|Oslo|Norveç|Oslo
İsveç|Stockholm|İsveç|Stokholm
Finlandiya|Helsinki|Finlandiya|Helsinki
Danimarka|Kopenhag|Danimarka|Kopenhagen
Hollanda|Amsterdam|Niderland|Amsterdam
Belçika|Brüksel|Belçika|Brüssel
İzlanda|Reykjavik|İslandiya|Reykyavik
Bulgaristan|Sofya|Bolqarıstan|Sofiya

Çin|Pekin|Çin|Pekin
Hindistan|Yeni Delhi|Hindistan|Yeni Dehli
Pakistan|İslamabad|Pakistan|İslamabad
Bangladeş|Dakka|Banqladeş|Dəkkə
Nepal|Katmandu|Nepal|Katmandu
Güney Kore|Seul|Cənubi Koreya|Seul
Tayland|Bangkok|Tailand|Banqkok
Vietnam|Hanoi|Vyetnam|Hanoy
Filipinler|Manila|Filippin|Manila
Moğolistan|Ulan Batur|Monqolustan|Ulan-Bator

Kazakistan|Astana|Qazaxıstan|Astana
Özbekistan|Taşkent|Özbəkistan|Daşkənd
Kırgızistan|Bişkek|Qırğızıstan|Bişkek
Tacikistan|Duşanbe|Tacikistan|Düşənbə
Türkmenistan|Aşkabat|Türkmənistan|Aşqabad
Gürcistan|Tiflis|Gürcüstan|Tbilisi
Ermenistan|Erivan|Ermənistan|İrəvan
İran|Tahran|İran|Tehran
Irak|Bağdat|İraq|Bağdad
Ürdün|Amman|İordaniya|Əmman

Fas|Rabat|Mərakeş|Rabat
Cezayir|Cezayir|Əlcəzair|Əlcəzair
Tunus|Tunus|Tunis|Tunis
Libya|Trablus|Liviya|Tripoli
Mısır|Kahire|Misir|Qahirə
Etiyopya|Addis Ababa|Efiopiya|Əddis-Əbəbə
Kenya|Nairobi|Keniya|Nayrobi
Uganda|Kampala|Uqanda|Kampala
Tanzanya|Dodoma|Tanzaniya|Dodoma
Gana|Akra|Qana|Akkra

ABD|Washington DC|ABŞ|Vaşinqton
Kanada|Ottawa|Kanada|Ottava
Meksika|Meksiko|Meksika|Mexiko
Brezilya|Brasilia|Braziliya|Brazilia
Arjantin|Buenos Aires|Argentina|Buenos-Ayres
Şili|Santiago|Çili|Santyaqo
Peru|Lima|Peru|Lima
Kolombiya|Bogota|Kolumbiya|Boqota
Ekvador|Quito|Ekvador|Kito
Uruguay|Montevideo|Uruqvay|Montevideo
"""


def row(qid, category, tr, tr_options,
        az, az_options, difficulty):

    return "|".join([
        qid,
        category,
        tr,
        *map(str, tr_options),
        az,
        *map(str, az_options),
        difficulty,
    ])


def geography_rows():
    result = []

    groups = COUNTRIES.strip().split("\n\n")

    for group in groups:
        items = [
            line.split("|")
            for line in group.splitlines()
        ]

        for i, item in enumerate(items):
            country, capital, az_country, az_capital = item

            others = [
                items[(i + offset) % len(items)]
                for offset in (2, 4, 7)
            ]

            result.append(row(
                f"geo_v1_{len(result)+1:04}",
                "geography",
                f"{country} ülkesinin başkenti hangisidir?",
                [capital] + [x[1] for x in others],
                f"{az_country} ölkəsinin paytaxtı hansıdır?",
                [az_capital] + [x[3] for x in others],
                "medium",
            ))

    return result


def math_rows():
    result = []

    def add(family, i, tr, az, correct,
            wrong, difficulty):

        options = [correct]

        for value in wrong:
            if value not in options:
                options.append(value)

        offset = 1

        while len(options) < 4:
            value = correct + offset

            if value not in options:
                options.append(value)

            offset += 1

        options = options[:4]

        result.append(row(
            f"math_{family}_{i:04}",
            "math",
            tr, options,
            az, options,
            difficulty,
        ))

    for i in range(110):

        a, b = 12+i, 3+i%17
        c = a*b

        add(
            "multiply", i,
            f"{a} × {b} kaçtır?",
            f"{a} × {b} neçədir?",
            c, [c+b, c-b, c+a],
            "medium",
        )

        d, q = 3+i%17, 21+i

        add(
            "divide", i,
            f"{d*q} ÷ {d} kaçtır?",
            f"{d*q} ÷ {d} neçədir?",
            q, [q-1, q+1, q+2],
            "medium",
        )

        amount = 200+20*i
        percent = 5+5*(i%8)
        c = amount*percent//100

        add(
            "percent", i,
            f"{amount} sayısının yüzde {percent}'i kaçtır?",
            f"{amount} ədədinin {percent} faizi neçədir?",
            c, [c+5, c+10, c+20],
            "hard",
        )

        a, b = 5+i, 3+i%11
        c = a*b

        add(
            "area", i,
            f"Kenarları {a} ve {b} cm olan dikdörtgenin alanı kaç cm²?",
            f"Tərəfləri {a} və {b} sm olan düzbucaqlının sahəsi neçə sm²-dir?",
            c, [c+a, c-b, 2*(a+b)],
            "medium",
        )

        a, b = 8+i, 3+i%13
        c = 2*(a+b)

        add(
            "perimeter", i,
            f"Kenarları {a} ve {b} cm olan dikdörtgenin çevresi kaç cm?",
            f"Tərəfləri {a} və {b} sm olan düzbucaqlının perimetri neçə sm-dir?",
            c, [a+b, c-2, c+2],
            "easy",
        )

        start, step = 3+i, 2+i%13

        seq = ", ".join(
            str(start+j*step)
            for j in range(4)
        )

        c = start+4*step

        add(
            "sequence", i,
            f"Sabit artışlı dizide sıradaki sayı nedir: {seq}, ?",
            f"Sabit artımlı ardıcıllıqda növbəti ədəd hansıdır: {seq}, ?",
            c, [c-1, c+1, c+step],
            "medium",
        )

        mid = 20+i
        delta = 2+i%8

        add(
            "average", i,
            f"{mid-delta}, {mid} ve {mid+delta} sayılarının ortalaması kaçtır?",
            f"{mid-delta}, {mid} və {mid+delta} ədədlərinin ədədi ortası neçədir?",
            mid, [mid-1, mid+1, mid+2],
            "medium",
        )

        a, x, b = 2+i%8, 5+i, 7+i%17

        add(
            "equation", i,
            f"{a}x + {b} = {a*x+b} ise x kaçtır?",
            f"{a}x + {b} = {a*x+b} olarsa x neçədir?",
            x, [x-1, x+1, x+2],
            "hard",
        )

        h = 2+i%12
        m = 5+5*(i//12)
        c = h*60+m

        add(
            "minutes", i,
            f"{h} saat {m} dakika toplam kaç dakikadır?",
            f"{h} saat {m} dəqiqə cəmi neçə dəqiqədir?",
            c, [c-5, c+5, c+60],
            "easy",
        )

    return result


def expansion_data():
    return "\n".join(
        geography_rows() + math_rows()
    )


def release_gaps(bank):
    counts = Counter(
        question.category for question in bank
    )

    return {
        category: max(0, target-counts[category])
        for category, target in CATEGORY_TARGETS.items()
        if counts[category] < target
    }
