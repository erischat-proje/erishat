"""Viewer-specific public identity for room entrance overlays."""
import re
from .profile_age import visible_age

WHEEL_ENTRY = re.compile(r"welcome_wheel_(?:male_(?:bronze|silver|gold|dragon|conqueror)|female_(?:bronze|silver|gold|phoenix|empress))_entrance_v1")
WHEEL_TITLE = re.compile(r"welcome_wheel_(?:male_(?:bronze|silver|gold|dragon|conqueror)|female_(?:bronze|silver|gold|phoenix|empress))_title_v1")


def wheel_entry(key):
    return bool(isinstance(key, str) and WHEEL_ENTRY.fullmatch(key))


def details_for_viewer(target, viewer_id, *, private, following, blocked, staff, title_key=None):
    # Fail closed for private profiles without a follow, blocked pairs and staff.
    if staff or blocked or (private and target.id != viewer_id and not following):
        return {}
    result = {}
    public_id = getattr(target, 'public_id', None)
    if isinstance(public_id, str) and re.fullmatch(r'[0-9]{10}', public_id):
        result['public_id'] = public_id
    age = visible_age(target, viewer_id, private=private, following=following, blocked=blocked, staff=staff)
    if age is not None:
        result['age'] = age
    if isinstance(title_key, str) and WHEEL_TITLE.fullmatch(title_key):
        result['title_asset'] = title_key
    return result
