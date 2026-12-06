import json
import math
from pathlib import Path


def write_measurement(filename, result):

    if not filename:
        return

    path = Path(filename)

    temporary = path.with_suffix(".tmp")

    temporary.write_text(
        json.dumps(
            result,
            allow_nan=False,
            separators=(",", ":")
        )
    )

    temporary.replace(path)


def read_measurement(path, job, windows):

    try:

        if path.stat().st_size > 65536:
            return None

        result = json.loads(path.read_text())

        if not isinstance(result, dict):
            return None

        count = result["windows"]

        if (
            type(count) is not int
            or not 1 <= count <= windows
            or type(result["pass"]) is not bool
            or result["members"] != job.get("members")
            or result["rooms"] != job["rooms"]
            or result["users_per_room"]
                != job["users_per_room"]
            or result["speakers_per_room"]
                != job["speakers_per_room"]
            or result["expected_streams"]
                != job["streams"]
        ):
            return None

        for key in (
            "loss_pct", "max_jitter_ms"
        ):
            value = result[key]

            if (
                type(value) not in (int, float)
                or not math.isfinite(value)
                or value < 0
            ):
                return None

        if result["pass"]:

            if (
                count != windows
                or result["connected"] != job["users"]
                or result["published"] != job["speakers"]
                or result["observed_streams"] != job["streams"]
                or result["reconnects"] != 0
                or result["disconnects"] != 0
                or result["loss_pct"] > 1
                or result["max_jitter_ms"] > 100
            ):
                return None

        return result

    except (
        OSError, ValueError, TypeError, KeyError
    ):
        return None
