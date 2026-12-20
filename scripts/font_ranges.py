"""subset-ui-font 与 write-ui-font-css 共用的 Unicode 区段单一来源。"""

from __future__ import annotations

import re


NAMED_RANGES: list[tuple[str, str]] = [
    ("punct", "U+3000-303F"),
    ("kana", "U+3040-30FF"),
    ("fullwidth", "U+FF00-FFEF"),
    ("genpunct", "U+2010-2044"),
    ("greek", "U+0370-03FF"),
    ("cyrillic", "U+0400-04FF"),
    ("letterlike", "U+2100-21FF"),
    ("math", "U+2200-22FF"),
    ("circled", "U+2460-24FF"),
    ("shapes", "U+25A0-25FF"),
    ("symbols", "U+2600-27BF"),
    ("arrows-c", "U+2900-297F"),
    ("compat", "U+3200-32FF"),
]

_U_RANGE_RE = re.compile(r"^u[0-9a-fA-F]{4}$")


def all_ranges() -> list[tuple[str, str]]:
    """返回命名区段和 CJK 基本区的 0x100 字符分片。"""

    ranges = list(NAMED_RANGES)
    start = 0x4E00
    while start <= 0x9FFF:
        end = min(start + 0xFF, 0x9FFF)
        ranges.append((f"u{start:04x}", f"U+{start:04X}-{end:04X}"))
        start = end + 1
    return ranges


def range_for_name(name: str) -> str | None:
    """根据区段名返回 Unicode range，未知名称返回 None。"""

    for range_name, unicode_range in NAMED_RANGES:
        if name == range_name:
            return unicode_range

    if not _U_RANGE_RE.fullmatch(name):
        return None

    start = int(name[1:], 16)
    if not 0x4E00 <= start <= 0x9FFF:
        return None
    return f"U+{start:04X}-{min(start + 0xFF, 0x9FFF):04X}"


def chars_in_range(text: str, unicode_range: str) -> str:
    """返回 text 中落在 Unicode range 内的字符。"""

    start_text, end_text = unicode_range.removeprefix("U+").split("-")
    start, end = int(start_text, 16), int(end_text, 16)
    return "".join(char for char in text if start <= ord(char) <= end)
