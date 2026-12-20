#!/usr/bin/env python3
"""Generate pre-recorded TTS audio for chinese-cafe-textbook lessons.

Files are named by a hash of (voice, speed, text) so editing lesson text
changes the filename and stale audio is never served. Existing files are
skipped, so the script is resumable and lesson additions only generate
the new lines.

Synthesis runs through the Muse `tts` CLI (/opt/hatch/bin/tts) with
mainland Mandarin voices, so this script runs in the Muse environment,
not in GitHub Actions. The generated MP3s and data/audio-manifest.json
are committed to the repository and served as static files.
"""
import argparse
import hashlib
import json
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

VOICES = {
    "A": "avocado_v2:MAI_01_zh_cn_2dcea7d1",  # feminine, Chinese (China)
    "B": "avocado_v2:MAI_03_zh_cn_033d776d",  # masculine, Chinese (China)
    "vocab": "avocado_v2:MAI_01_zh_cn_2dcea7d1",
}
SPEEDS = {"dialogue": 92, "vocab": 85}


def audio_name(voice: str, speed: int, text: str) -> str:
    digest = hashlib.sha256(f"{voice}|{speed}|{text}".encode()).hexdigest()
    return f"{digest[:16]}.mp3"


def collect_items(lessons, lesson_ids=None):
    items = {}  # filename -> (voice, speed, text)
    manifest = {}
    for lesson in lessons:
        if lesson_ids and lesson["id"] not in lesson_ids:
            continue
        entry = {"dialogue": [], "vocabulary": []}
        for utterance in lesson["dialogue"]:
            voice = VOICES[utterance["speaker"]]
            name = audio_name(voice, SPEEDS["dialogue"], utterance["zh"])
            items[name] = (voice, SPEEDS["dialogue"], utterance["zh"])
            entry["dialogue"].append(name)
        for word in lesson["vocabulary"]:
            voice = VOICES["vocab"]
            name = audio_name(voice, SPEEDS["vocab"], word["zh"])
            items[name] = (voice, SPEEDS["vocab"], word["zh"])
            entry["vocabulary"].append(name)
        manifest[lesson["id"]] = entry
    return items, manifest


def generate_one(out_dir: Path, name: str, voice: str, speed: int, text: str):
    target = out_dir / name
    if target.exists() and target.stat().st_size > 0:
        return name, "skip"
    raw = out_dir / f".raw-{name}"

    def synthesize(spoken_text: str):
        return subprocess.run(
            [
                "/opt/hatch/bin/tts", "speak",
                "--voice", voice,
                "--language", "zh_CN",
                "--speed", str(speed),
                "--output", str(raw),
                "--text-stdin",
            ],
            input=spoken_text.encode(),
            capture_output=True,
            timeout=180,
        )

    result = synthesize(text)
    if result.returncode != 0 and not text.endswith(("。", "？", "！")):
        # Very short words can be misdetected as another language and
        # refused; a trailing full stop makes the language unambiguous
        # without changing the pronunciation.
        result = synthesize(text + "。")
    if result.returncode != 0 or not raw.exists():
        raw.unlink(missing_ok=True)
        raise RuntimeError(f"{name} ({text}): {result.stderr.decode()[-300:]}")
    # Re-encode to 32 kbps mono; speech stays clear and the whole set
    # stays around 25 MB instead of over 100 MB at the raw bitrate.
    compressed = subprocess.run(
        [
            "ffmpeg", "-y", "-v", "error", "-i", str(raw),
            "-ac", "1", "-ar", "24000", "-b:a", "32k", str(target),
        ],
        capture_output=True,
        timeout=60,
    )
    raw.unlink(missing_ok=True)
    if compressed.returncode != 0:
        target.unlink(missing_ok=True)
        raise RuntimeError(f"{name}: ffmpeg failed: {compressed.stderr.decode()[-300:]}")
    return name, "done"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--repo", default=str(Path(__file__).resolve().parents[1]))
    parser.add_argument("--lessons", help="comma-separated lesson ids; default all")
    parser.add_argument("--concurrency", type=int, default=6)
    args = parser.parse_args()

    repo = Path(args.repo)
    lessons = json.loads((repo / "data/lessons.json").read_text())["lessons"]
    lesson_ids = set(args.lessons.split(",")) if args.lessons else None
    items, manifest = collect_items(lessons, lesson_ids)
    out_dir = repo / "audio"
    out_dir.mkdir(exist_ok=True)

    started = time.time()
    done = skipped = 0
    failures = []
    with ThreadPoolExecutor(max_workers=args.concurrency) as pool:
        futures = {
            pool.submit(generate_one, out_dir, name, voice, speed, text): name
            for name, (voice, speed, text) in items.items()
        }
        for future in as_completed(futures):
            try:
                _, status = future.result()
                if status == "done":
                    done += 1
                else:
                    skipped += 1
            except Exception as exc:  # keep going; rerun resumes the rest
                failures.append(str(exc))
    elapsed = time.time() - started
    total_bytes = sum((out_dir / name).stat().st_size for name in items if (out_dir / name).exists())
    print(f"items={len(items)} done={done} skipped={skipped} failed={len(failures)}")
    print(f"elapsed={elapsed:.1f}s total_bytes={total_bytes} avg_bytes={total_bytes // max(len(items),1)}")
    for failure in failures[:10]:
        print("FAIL", failure, file=sys.stderr)
    if lesson_ids is None and not failures:
        (repo / "data/audio-manifest.json").write_text(
            json.dumps(manifest, ensure_ascii=False, indent=1) + "\n"
        )
        print("manifest written")
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
