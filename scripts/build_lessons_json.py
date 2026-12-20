#!/usr/bin/env python3
"""Build data/lessons.json from lessons/*.md and validate the textbook data."""

from __future__ import annotations

import argparse
import hashlib
import json
from collections import Counter
import re
import sys
from pathlib import Path
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parents[1]
LESSONS_DIR = ROOT / "lessons"
README = ROOT / "README.md"
OUTPUT = ROOT / "data" / "lessons.json"
HSK_LEVELS = ROOT / "data" / "hsk_levels.json"
INDEX = ROOT / "index.html"
APP_JS = ROOT / "app.js"
STYLES = ROOT / "styles.css"

TITLE_RE = re.compile(r"^#\s+(\d{3})\s+(.+?)\s*$")
SPEAKER_RE = re.compile(r"^([AB])：(.+?)\s*$")
VOCAB_RE = re.compile(r"^-\s+(.+?)（(.+?)）：(.+?)\s*$")
README_LINK_RE = re.compile(r"\]\((lessons/[^)]+\.md)\)")

CATEGORIES = (
    "カフェ・食事",
    "日常・暮らし",
    "買い物",
    "旅行・交通",
    "仕事・勉強",
    "健康・運動",
    "趣味・娯楽",
    "家族・人間関係",
    "季節・イベント",
)

# Each lesson has exactly one primary category for browsing/filtering.
LESSON_CATEGORIES = {
    "001": "健康・運動",
    "002": "カフェ・食事",
    "003": "日常・暮らし",
    "004": "日常・暮らし",
    "005": "日常・暮らし",
    "006": "買い物",
    "007": "旅行・交通",
    "008": "旅行・交通",
    "009": "趣味・娯楽",
    "010": "カフェ・食事",
    "011": "健康・運動",
    "012": "仕事・勉強",
    "013": "仕事・勉強",
    "014": "旅行・交通",
    "015": "旅行・交通",
    "016": "健康・運動",
    "017": "日常・暮らし",
    "018": "家族・人間関係",
    "019": "季節・イベント",
    "020": "日常・暮らし",
    "021": "趣味・娯楽",
    "022": "趣味・娯楽",
    "023": "趣味・娯楽",
    "024": "趣味・娯楽",
    "025": "買い物",
    "026": "カフェ・食事",
    "027": "カフェ・食事",
    "028": "カフェ・食事",
    "029": "カフェ・食事",
    "030": "カフェ・食事",
    "031": "カフェ・食事",
    "032": "カフェ・食事",
    "033": "カフェ・食事",
    "034": "買い物",
    "035": "カフェ・食事",
    "036": "日常・暮らし",
    "037": "日常・暮らし",
    "038": "日常・暮らし",
    "039": "家族・人間関係",
    "040": "日常・暮らし",
    "041": "日常・暮らし",
    "042": "日常・暮らし",
    "043": "日常・暮らし",
    "044": "日常・暮らし",
    "045": "日常・暮らし",
    "046": "日常・暮らし",
    "047": "日常・暮らし",
    "048": "買い物",
    "049": "買い物",
    "050": "買い物",
    "051": "仕事・勉強",
    "052": "仕事・勉強",
    "053": "仕事・勉強",
    "054": "仕事・勉強",
    "055": "仕事・勉強",
    "056": "仕事・勉強",
    "057": "仕事・勉強",
    "058": "仕事・勉強",
    "059": "仕事・勉強",
    "060": "仕事・勉強",
    "061": "仕事・勉強",
    "062": "仕事・勉強",
    "063": "仕事・勉強",
    "064": "買い物",
    "065": "日常・暮らし",
    "066": "日常・暮らし",
    "067": "趣味・娯楽",
    "068": "趣味・娯楽",
    "069": "健康・運動",
    "070": "健康・運動",
    "071": "健康・運動",
    "072": "健康・運動",
    "073": "趣味・娯楽",
    "074": "趣味・娯楽",
    "075": "趣味・娯楽",
    "076": "趣味・娯楽",
    "077": "趣味・娯楽",
    "078": "趣味・娯楽",
    "079": "趣味・娯楽",
    "080": "趣味・娯楽",
    "081": "趣味・娯楽",
    "082": "旅行・交通",
    "083": "旅行・交通",
    "084": "旅行・交通",
    "085": "趣味・娯楽",
    "086": "季節・イベント",
    "087": "季節・イベント",
    "088": "季節・イベント",
    "089": "季節・イベント",
    "090": "季節・イベント",
    "091": "季節・イベント",
    "092": "日常・暮らし",
    "093": "日常・暮らし",
    "094": "日常・暮らし",
    "095": "家族・人間関係",
    "096": "家族・人間関係",
    "097": "家族・人間関係",
    "098": "家族・人間関係",
    "099": "家族・人間関係",
    "100": "日常・暮らし",
}


PINYIN_SANDHI_EXEMPT = {"要不要"}


class ValidationError(Exception):
    pass


def parse_lesson(path: Path) -> dict:
    lines = path.read_text(encoding="utf-8").splitlines()
    title_match = None
    for line in lines:
        title_match = TITLE_RE.match(line)
        if title_match:
            break
    if not title_match:
        raise ValidationError(f"{path.name}: title not found")

    lesson_id, title = title_match.groups()
    if not path.name.startswith(f"{lesson_id}-"):
        raise ValidationError(f"{path.name}: filename does not match lesson id {lesson_id}")

    try:
        dialogue_start = lines.index("## 【会話文】")
        vocab_start = lines.index("## 【単語】")
        free_talk_start = lines.index("## 【フリートーク】")
    except ValueError as exc:
        raise ValidationError(
            f"{path.name}: dialogue/vocabulary/free-talk heading not found"
        ) from exc
    if vocab_start <= dialogue_start:
        raise ValidationError(f"{path.name}: vocabulary heading appears before dialogue")
    if free_talk_start <= vocab_start:
        raise ValidationError(f"{path.name}: free-talk heading appears before vocabulary")

    dialogue_lines = [
        line.rstrip() for line in lines[dialogue_start + 1 : vocab_start] if line.strip()
    ]
    if len(dialogue_lines) % 3 != 0:
        raise ValidationError(
            f"{path.name}: dialogue line count {len(dialogue_lines)} is not divisible by 3"
        )

    dialogue = []
    for index in range(0, len(dialogue_lines), 3):
        chinese_line, pinyin, japanese = dialogue_lines[index : index + 3]
        speaker_match = SPEAKER_RE.match(chinese_line)
        if not speaker_match:
            raise ValidationError(f"{path.name}: invalid dialogue line: {chinese_line!r}")
        speaker, chinese = speaker_match.groups()
        if not pinyin.strip() or not japanese.strip():
            raise ValidationError(
                f"{path.name}: empty pinyin/Japanese in dialogue block {index // 3 + 1}"
            )
        dialogue.append(
            {
                "speaker": speaker,
                "zh": chinese.strip(),
                "pinyin": pinyin.strip(),
                "ja": japanese.strip(),
            }
        )

    vocabulary = []
    for line in lines[vocab_start + 1 : free_talk_start]:
        if not line.strip():
            continue
        vocab_match = VOCAB_RE.match(line.strip())
        if not vocab_match:
            raise ValidationError(f"{path.name}: invalid vocabulary line: {line!r}")
        chinese, pinyin, japanese = vocab_match.groups()
        vocabulary.append(
            {"zh": chinese.strip(), "pinyin": pinyin.strip(), "ja": japanese.strip()}
        )

    if len(dialogue) != 14:
        raise ValidationError(f"{path.name}: expected 14 dialogue utterances, got {len(dialogue)}")
    # Vocabulary count may vary by lesson; 1-20 is a sanity range that
    # catches truncated or runaway lists without forcing exactly 8.
    if not 1 <= len(vocabulary) <= 20:
        raise ValidationError(
            f"{path.name}: expected 1-20 vocabulary items, got {len(vocabulary)}"
        )

    # Free-talk questions use the same zh / pinyin / ja triple as dialogue,
    # without a speaker prefix. Exactly 3 open-ended questions per lesson.
    free_talk_lines = [
        line.rstrip() for line in lines[free_talk_start + 1 :] if line.strip()
    ]
    if len(free_talk_lines) % 3 != 0:
        raise ValidationError(
            f"{path.name}: free-talk line count {len(free_talk_lines)} "
            "is not divisible by 3"
        )
    free_talk = []
    for index in range(0, len(free_talk_lines), 3):
        chinese, pinyin, japanese = free_talk_lines[index : index + 3]
        if not chinese.strip() or not pinyin.strip() or not japanese.strip():
            raise ValidationError(
                f"{path.name}: empty zh/pinyin/Japanese in free-talk "
                f"question {index // 3 + 1}"
            )
        free_talk.append(
            {
                "zh": chinese.strip(),
                "pinyin": pinyin.strip(),
                "ja": japanese.strip(),
            }
        )
    if len(free_talk) != 3:
        raise ValidationError(
            f"{path.name}: expected 3 free-talk questions, got {len(free_talk)}"
        )

    dialogue_text = "\n".join(item["zh"] for item in dialogue)
    missing_vocab = [item["zh"] for item in vocabulary if item["zh"] not in dialogue_text]
    if missing_vocab:
        raise ValidationError(
            f"{path.name}: vocabulary not in own dialogue: {', '.join(missing_vocab)}"
        )

    # Vocabulary pinyin (with tones) must appear in the dialogue pinyin so
    # the word list and the dialogue cannot drift apart. Tone-sandhi forms
    # spoken in dialogue (要不要 -> yào bú yào) are exempt.
    def normalize_pinyin(text: str) -> str:
        return re.sub(r"[^a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü]", "", text.lower())

    dialogue_pinyin = normalize_pinyin(" ".join(item["pinyin"] for item in dialogue))
    pinyin_mismatch = [
        item["zh"]
        for item in vocabulary
        if item["zh"] not in PINYIN_SANDHI_EXEMPT
        and normalize_pinyin(item["pinyin"]) not in dialogue_pinyin
    ]
    if pinyin_mismatch:
        raise ValidationError(
            f"{path.name}: vocabulary pinyin not found in dialogue pinyin: "
            f"{chr(44).join(pinyin_mismatch)}"
        )

    category = LESSON_CATEGORIES.get(lesson_id)
    if not category:
        raise ValidationError(f"{path.name}: category is not assigned")
    if category not in CATEGORIES:
        raise ValidationError(f"{path.name}: unknown category {category!r}")

    return {
        "id": lesson_id,
        "title": title.strip(),
        "category": category,
        "dialogue": dialogue,
        "vocabulary": vocabulary,
        "freeTalk": free_talk,
    }


HSK_LEVEL_VALUES = (1, 2, 3, 4, 5, 6, "7-9", None)


def apply_hsk_levels(lessons: list[dict]) -> Counter:
    """Attach each vocabulary item's New HSK 3.0 level from data/hsk_levels.json.

    Every vocabulary headword must have an explicit entry: a level (1-6 or
    "7-9") or null when the headword is not in the HSK vocabulary list.
    Missing or stale entries fail the build so new lessons cannot silently
    ship without a classification.
    """
    try:
        hsk_data = json.loads(HSK_LEVELS.read_text(encoding="utf-8"))
        mapping = hsk_data["levels"]
        estimated = hsk_data.get("estimated", {})
    except (OSError, ValueError, KeyError, TypeError) as exc:
        raise ValidationError(f"could not read {HSK_LEVELS.name}: {exc}") from exc
    if not isinstance(mapping, dict):
        raise ValidationError(f"{HSK_LEVELS.name}: levels must be an object")

    used = set()
    counts: Counter = Counter()
    for lesson in lessons:
        for item in lesson["vocabulary"]:
            word = item["zh"]
            if word not in mapping:
                raise ValidationError(
                    f"{lesson['id']}: no HSK level entry for {word!r}; "
                    f"add it to data/hsk_levels.json (null if not in the list)"
                )
            level = mapping[word]
            if level not in HSK_LEVEL_VALUES:
                raise ValidationError(
                    f"data/hsk_levels.json: invalid level {level!r} for {word!r}"
                )
            if level is None and word in estimated:
                level = estimated[word]["level"]
                if level not in HSK_LEVEL_VALUES or level is None:
                    raise ValidationError(
                        f"data/hsk_levels.json: invalid estimated level {level!r} for {word!r}"
                    )
                item["hskEstimated"] = True
                counts[f"{level} (estimated)"] += 1
            else:
                counts[str(level)] += 1
            item["hskLevel"] = level
            used.add(word)
    stale = sorted(set(mapping) - used)
    if stale:
        raise ValidationError(
            "data/hsk_levels.json has entries not used by any lesson: "
            + ", ".join(stale)
        )
    return counts


DATA_VERSION_RE = re.compile(r'const DATA_VERSION = "[^"]*";')
INDEX_ASSET_RE = {
    "styles.css": re.compile(r'(href="styles\.css\?v=)[^"]+(")'),
    "app.js": re.compile(r'(src="app\.js\?v=)[^"]+(")'),
}


def content_version(content: bytes) -> str:
    """Return a short, stable cache-busting version for file content."""
    return hashlib.sha256(content).hexdigest()[:12]


def replace_once(pattern: re.Pattern[str], replacement: str, text: str, label: str) -> str:
    updated, count = pattern.subn(replacement, text, count=1)
    if count != 1:
        raise ValidationError(f"could not update asset version for {label}")
    return updated


def render_asset_versions(
    data_bytes: bytes, app_text: str, index_text: str
) -> tuple[dict[str, str], str, str]:
    """Return (versions, expected app.js, expected index.html).

    Cache versions come from content hashes. This is the single place that
    computes ?v= values, so the three asset versions cannot drift through
    manual edits. The app.js hash is calculated with the DATA_VERSION value
    normalized, which makes repeated runs idempotent.
    """
    data_version = content_version(data_bytes)

    expected_app = replace_once(
        DATA_VERSION_RE,
        f'const DATA_VERSION = "{data_version}";',
        app_text,
        "data/lessons.json",
    )

    normalized_app = DATA_VERSION_RE.sub(
        'const DATA_VERSION = "<generated>";', expected_app, count=1
    )
    versions = {
        "styles.css": content_version(STYLES.read_bytes()),
        "app.js": content_version(normalized_app.encode("utf-8")),
        "data/lessons.json": data_version,
    }

    expected_index = index_text
    for asset in ("styles.css", "app.js"):
        expected_index = replace_once(
            INDEX_ASSET_RE[asset],
            rf"\g<1>{versions[asset]}\g<2>",
            expected_index,
            asset,
        )
    return versions, expected_app, expected_index


def main(check: bool = False) -> int:
    lesson_paths = sorted(LESSONS_DIR.glob("*.md"))
    if not lesson_paths:
        raise ValidationError("no lesson files found")

    lessons = [parse_lesson(path) for path in lesson_paths]
    hsk_counts = apply_hsk_levels(lessons)
    ids = [lesson["id"] for lesson in lessons]
    # Lesson count is not fixed: ids must be contiguous from 001, so adding
    # lesson 101 (or beyond) only needs the new file, its category entry in
    # LESSON_CATEGORIES, and a README link.
    expected_ids = [f"{number:03d}" for number in range(1, len(lesson_paths) + 1)]
    if ids != expected_ids:
        raise ValidationError(
            f"lesson ids are not contiguous from 001 to {expected_ids[-1]}: {ids}"
        )

    mapped_ids = sorted(LESSON_CATEGORIES)
    if mapped_ids != expected_ids:
        raise ValidationError(
            f"category mapping ids do not match lesson ids: {mapped_ids}"
        )
    unknown_categories = sorted(set(LESSON_CATEGORIES.values()) - set(CATEGORIES))
    if unknown_categories:
        raise ValidationError(f"unknown categories in mapping: {unknown_categories}")
    category_counts = Counter(lesson["category"] for lesson in lessons)
    if sum(category_counts.values()) != len(lessons):
        raise ValidationError("category counts do not add up to lesson count")
    missing_categories = [category for category in CATEGORIES if category_counts[category] == 0]
    if missing_categories:
        raise ValidationError(f"categories with no lessons: {missing_categories}")

    readme_text = README.read_text(encoding="utf-8")
    readme_links = [unquote(link) for link in README_LINK_RE.findall(readme_text)]
    if len(readme_links) != len(lesson_paths):
        raise ValidationError(
            f"expected {len(lesson_paths)} README lesson links, got {len(readme_links)}"
        )
    expected_links = [f"lessons/{path.name}" for path in lesson_paths]
    if readme_links != expected_links:
        raise ValidationError("README lesson links do not match lesson files in order")

    expected_output = (
        json.dumps(
            {
                "categories": [
                    {"name": category, "count": category_counts[category]}
                    for category in CATEGORIES
                ],
                "lessons": lessons,
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n"
    )
    versions, expected_app, expected_index = render_asset_versions(
        expected_output.encode("utf-8"),
        APP_JS.read_text(encoding="utf-8"),
        INDEX.read_text(encoding="utf-8"),
    )
    expected_files = {
        OUTPUT: expected_output,
        APP_JS: expected_app,
        INDEX: expected_index,
    }
    if check:
        stale = [
            str(path.relative_to(ROOT))
            for path, expected in expected_files.items()
            if not path.exists() or path.read_text(encoding="utf-8") != expected
        ]
        if stale:
            print(
                "Generated files are out of date: "
                + ", ".join(stale)
                + ". Run: python3 scripts/build_lessons_json.py",
                file=sys.stderr,
            )
            return 1
        print(f"Check OK: generated files are up to date ({len(lessons)} lessons)")
    else:
        OUTPUT.parent.mkdir(parents=True, exist_ok=True)
        for path, expected in expected_files.items():
            if not path.exists() or path.read_text(encoding="utf-8") != expected:
                path.write_text(expected, encoding="utf-8")
        print(f"Wrote {OUTPUT.relative_to(ROOT)}: {len(lessons)} lessons")
    print(
        "Asset versions: "
        + ", ".join(f"{asset}={version}" for asset, version in versions.items())
    )
    print(
        f"Validated: ids 001-{ids[-1]}, 14 dialogue utterances each, "
        "1-20 vocabulary items each, 3 free-talk questions each, "
        "all vocabulary in own dialogue, "
        f"README links {len(readme_links)}, one known category each"
    )
    print(
        "Categories: "
        + ", ".join(f"{category} {category_counts[category]}" for category in CATEGORIES)
    )
    print(
        "HSK levels: "
        + ", ".join(
            f"{label} {hsk_counts[label]}"
            for label in ("1", "2", "3", "4", "5", "6", "7-9", "None")
        )
        + " (None = not in the HSK vocabulary list)"
    )
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(
        description="Build data/lessons.json and update asset cache versions."
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="only verify generated files and asset versions are up to date; write nothing",
    )
    args = parser.parse_args()
    try:
        raise SystemExit(main(check=args.check))
    except ValidationError as error:
        print(f"Validation failed: {error}", file=sys.stderr)
        raise SystemExit(1)
