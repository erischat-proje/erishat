"""Offline staging fixture manifest."""

from secure_cohort import build_cohort

def build_fixtures(run_id):

    result = {
        "users": [],
        "rooms": [],
        "members": [],
        "seats": [],
        "room_levels": []
    }

    for room in build_cohort(run_id):

        rid = room["id"]
        owner = room["members"][0]["id"]

        result["rooms"].append({
            "id": rid,
            "owner_id": owner,
            "name": f"Voice Test {room['index'] + 1}",
            "level": 5,
            "seat_count": 16,
            "seat_layout_version": 3
        })

        result["room_levels"].append({
            "room_id": rid,
            "required_level": 5,
            "required_spend": 840000
        })

        for member in room["members"]:

            uid = member["id"]

            result["users"].append({
                "id": uid,
                "nickname": "VT-" + uid[:20],
                "is_active": True,
                "lidya": 0,
                "lidya_gem": 0
            })

            result["members"].append({
                "room_id": rid,
                "user_id": uid,
                "ghost": False
            })

            if member["seat"] is not None:

                result["seats"].append({
                    "room_id": rid,
                    "user_id": uid,
                    "seat_number": member["seat"],
                    "locked": False,
                    "muted": False
                })

    return result
