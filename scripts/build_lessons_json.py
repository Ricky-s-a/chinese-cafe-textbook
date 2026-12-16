#!/usr/bin/env python3
"""Build data/lessons.json from lessons/*.md and validate the textbook data."""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parents[1]
LESSONS_DIR = ROOT / "lessons"
README = ROOT / "README.md"
OUTPUT = ROOT / "data" / "lessons.json"

TITLE_RE = re.compile(r"^#\s+(\d{3})\s+(.+?)\s*$")
SPEAKER_RE = re.compile(r"^([AB])：(.+?)\s*$")
VOCAB_RE = re.compile(r"^-\s+(.+?)（(.+?)）：(.+?)\s*$")
README_LINK_RE = re.compile(r"\]\((lessons/[^)]+\.md)\)")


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
    except ValueError as exc:
        raise ValidationError(f"{path.name}: dialogue/vocabulary heading not found") from exc
    if vocab_start <= dialogue_start:
        raise ValidationError(f"{path.name}: vocabulary heading appears before dialogue")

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
    for line in lines[vocab_start + 1 :]:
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
    if len(vocabulary) != 8:
        raise ValidationError(f"{path.name}: expected 8 vocabulary items, got {len(vocabulary)}")

    return {
        "id": lesson_id,
        "title": title.strip(),
        "dialogue": dialogue,
        "vocabulary": vocabulary,
    }


def main() -> int:
    lesson_paths = sorted(LESSONS_DIR.glob("*.md"))
    if len(lesson_paths) != 100:
        raise ValidationError(f"expected 100 lesson files, got {len(lesson_paths)}")

    lessons = [parse_lesson(path) for path in lesson_paths]
    ids = [lesson["id"] for lesson in lessons]
    expected_ids = [f"{number:03d}" for number in range(1, 101)]
    if ids != expected_ids:
        raise ValidationError(f"lesson ids are not 001-100 in order: {ids}")

    readme_text = README.read_text(encoding="utf-8")
    readme_links = [unquote(link) for link in README_LINK_RE.findall(readme_text)]
    if len(readme_links) != 100:
        raise ValidationError(f"expected 100 README lesson links, got {len(readme_links)}")
    expected_links = [f"lessons/{path.name}" for path in lesson_paths]
    if readme_links != expected_links:
        raise ValidationError("README lesson links do not match lesson files in order")

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(
        json.dumps({"lessons": lessons}, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Wrote {OUTPUT.relative_to(ROOT)}: {len(lessons)} lessons")
    print(
        "Validated: ids 001-100, 14 dialogue utterances each, "
        "8 vocabulary items each, README links 100"
    )
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except ValidationError as error:
        print(f"Validation failed: {error}", file=sys.stderr)
        raise SystemExit(1)
