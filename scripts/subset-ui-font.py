"""Build the two UI font subsets from the characters actually used in web/src.

依赖 Python 3.10+、fontTools 和 brotli：
pip install -r scripts/requirements.txt

源 TTF 放在仓库外的 ../.cache：
NotoSansSC-regular.ttf、GoogleSansFlex-Stella.ttf。
干净克隆没有源字体时，使用已提交的 woff2 并打印警告后退出 0。

Run via `npm run fonts` after adding new characters (dev/build use the
committed woff2 files and never rewrite them). The script scans every
.js/.jsx/.json file, so newly introduced Chinese characters are added to
Noto Sans SC. Unchanged text keeps the existing woff2 files.
"""

from __future__ import annotations

import hashlib
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPT_DIR))

import font_ranges


ROOT = SCRIPT_DIR.parent
SRC = ROOT / "src"
CACHE = ROOT.parent / ".cache"
FONT_DIR = SRC / "fonts"
LATIN = FONT_DIR / "google-sans-ui.woff2"
CHINESE_DIR = FONT_DIR / "noto"
STAMP = SCRIPT_DIR / ".ui-font-stamp.json"
REGULAR = CACHE / "NotoSansSC-regular.ttf"
LATIN_SOURCE = CACHE / "GoogleSansFlex-Stella.ttf"

LATIN_TEXT = (
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
    "0123456789 .,;:!?/\\-+*()[]{}<>'\"_=%#@&|`~$^"
    "°×ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞß"
    "àáâãäåæçèéêëìíîïðñòóôõöøùúûüýþÿ"
)


# 假名（歌名）、长破折号/弯引号、希腊/西里尔（Λ Ξ Я）、
# 带圈数字/几何形状/星花音符（⑨ △ ◆ ★ ♪ ✪）都来自 version-charts.json。
CHAR_RE = re.compile(
    "[\u2010-\u2044\u2100-\u22ff\u2460-\u24ff\u25a0-\u25ff"
    "\u2600-\u27bf\u2900-\u297f\u3000-\u30ff\u3200-\u32ff"
    "\u0370-\u03ff\u0400-\u04ff\u4e00-\u9fff\uff00-\uffef]"
)


def chinese_text() -> str:
    found = set()
    for path in SRC.rglob("*"):
        if path.suffix.lower() not in {".js", ".jsx", ".json"}:
            continue
        found.update(
            CHAR_RE.findall(path.read_text(encoding="utf-8", errors="ignore"))
        )
    return "".join(sorted(found))


def source_digest() -> str:
    digest = hashlib.sha256()
    digest.update(Path(__file__).read_bytes())
    digest.update((SCRIPT_DIR / "font_ranges.py").read_bytes())

    source_files = sorted(
        (
            path
            for path in SRC.rglob("*")
            if path.is_file() and path.suffix.lower() in {".js", ".jsx", ".json"}
        ),
        key=lambda path: path.relative_to(SRC).as_posix(),
    )
    for path in source_files:
        digest.update(path.relative_to(SRC).as_posix().encode("utf-8"))
        digest.update(path.read_bytes())

    for name, path in (
        ("NotoSansSC-regular.ttf", REGULAR),
        ("GoogleSansFlex-Stella.ttf", LATIN_SOURCE),
    ):
        if path.is_file():
            fingerprint = hashlib.sha256(path.read_bytes()).hexdigest()
            digest.update(fingerprint.encode("ascii"))
        else:
            digest.update(b"<absent:" + name.encode("utf-8") + b">")

    return digest.hexdigest()


def _read_stamp() -> dict[str, object] | None:
    try:
        data = json.loads(STAMP.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError):
        return None
    return data if isinstance(data, dict) else None


def _stamp_files_exist(data: dict[str, object] | None) -> bool:
    if data is None:
        return False

    files = data.get("files")
    if not isinstance(files, list) or not files:
        return False

    font_root = FONT_DIR.resolve()
    for value in files:
        if not isinstance(value, str):
            return False
        relative = Path(value)
        if relative.is_absolute():
            return False
        path = FONT_DIR / relative
        try:
            path.resolve().relative_to(font_root)
        except ValueError:
            return False
        if not path.is_file():
            return False
    return True


def committed_outputs_complete() -> bool:
    if not LATIN.is_file():
        return False

    stamp = _read_stamp()
    if stamp is not None:
        # 已有 stamp 时以其清单为准：清单文件缺任何一个都算不完整，
        # 不能靠「还有任意一个 woff2」蒙混过关。
        return _stamp_files_exist(stamp)

    return any(CHINESE_DIR.glob("*.woff2"))


def _fallback_or_error(reason: str) -> int:
    if committed_outputs_complete():
        print(
            "WARNING: UI 字体源不可用，将使用已提交的 woff2。"
            f"\n原因：{reason}"
            "\n新字符不会进入现有子集。请将源 TTF 补到 ../.cache 后，"
            "重新运行 python scripts/subset-ui-font.py 重建。",
            file=sys.stderr,
        )
        return 0

    print(f"UI 字体构建失败：{reason}", file=sys.stderr)
    return 1


def subset(source: Path, output: Path, text: str) -> None:
    output.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            sys.executable,
            "-m",
            "fontTools.subset",
            str(source),
            f"--text={text}",
            f"--output-file={output}",
            "--flavor=woff2",
            "--layout-features=",
            "--desubroutinize",
            "--no-hinting",
            "--name-IDs=*",
            "--no-notdef-outline",
            "--notdef-outline",
        ],
        check=True,
    )


def _write_stamp(digest: str, files: list[str]) -> Path:
    fd, name = tempfile.mkstemp(
        prefix=".ui-font-stamp-",
        dir=STAMP.parent,
        text=True,
    )
    temporary = Path(name)
    with os.fdopen(fd, "w", encoding="utf-8") as stream:
        json.dump(
            {"digest": digest, "files": files},
            stream,
            ensure_ascii=False,
            indent=2,
        )
        stream.write("\n")
    return temporary


def _commit(
    temporary_dir: Path,
    digest: str,
    chunk_names: list[str],
) -> None:
    staged_latin = temporary_dir / "google-sans-ui.woff2"
    staged_chunks = [
        temporary_dir / "noto" / f"{name}.woff2" for name in chunk_names
    ]

    old_chunks = sorted(CHINESE_DIR.glob("*.woff2"))
    old_paths = ([LATIN] if LATIN.is_file() else []) + old_chunks
    backup_dir = temporary_dir / ".backup"
    backed_up: list[tuple[Path, Path]] = []
    replaced: list[Path] = []
    temporary_stamp: Path | None = None

    try:
        # 先保存已有文件，提交中途出错时可以恢复原资产。
        for old_path in old_paths:
            backup_path = backup_dir / old_path.relative_to(FONT_DIR)
            backup_path.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(old_path, backup_path)
            backed_up.append((old_path, backup_path))

        CHINESE_DIR.mkdir(parents=True, exist_ok=True)
        os.replace(staged_latin, LATIN)
        replaced.append(LATIN)

        for name, staged_path in zip(chunk_names, staged_chunks):
            final_path = CHINESE_DIR / f"{name}.woff2"
            os.replace(staged_path, final_path)
            replaced.append(final_path)

        new_chunk_names = {f"{name}.woff2" for name in chunk_names}
        for old_path in old_chunks:
            if old_path.name not in new_chunk_names:
                old_path.unlink()

        temporary_stamp = _write_stamp(
            digest,
            ["google-sans-ui.woff2"]
            + [f"noto/{name}.woff2" for name in chunk_names],
        )
        os.replace(temporary_stamp, STAMP)
        temporary_stamp = None
    except Exception:
        if temporary_stamp is not None:
            temporary_stamp.unlink(missing_ok=True)

        # 恢复被替换的正式文件，并清理没有旧文件对应的新文件。
        for path in reversed(replaced):
            if path.exists():
                path.unlink()

        for old_path, backup_path in backed_up:
            if backup_path.is_file():
                old_path.parent.mkdir(parents=True, exist_ok=True)
                os.replace(backup_path, old_path)
        raise
    finally:
        if temporary_stamp is not None:
            temporary_stamp.unlink(missing_ok=True)
        shutil.rmtree(backup_dir, ignore_errors=True)


def main() -> int:
    try:
        digest = source_digest()
    except Exception as exc:
        print(f"UI 字体摘要计算失败：{exc}", file=sys.stderr)
        return 1

    stamp = _read_stamp()
    if (
        stamp is not None
        and stamp.get("digest") == digest
        and _stamp_files_exist(stamp)
    ):
        print("UI fonts unchanged")
        return 0

    missing = [
        path.name
        for path in (REGULAR, LATIN_SOURCE)
        if not path.is_file()
    ]
    if missing:
        return _fallback_or_error(
            "缺少源字体：" + "、".join(missing)
        )

    if importlib.util.find_spec("fontTools") is None:
        return _fallback_or_error(
            "找不到 fontTools；请运行 pip install -r scripts/requirements.txt"
        )

    temporary_dir: Path | None = None
    try:
        FONT_DIR.mkdir(parents=True, exist_ok=True)
        temporary_dir = Path(
            tempfile.mkdtemp(prefix=".noto-tmp-", dir=FONT_DIR)
        )
        (temporary_dir / "noto").mkdir()

        subset(LATIN_SOURCE, temporary_dir / "google-sans-ui.woff2", LATIN_TEXT)

        text = chinese_text()
        chunk_names: list[str] = []
        for name, unicode_range in font_ranges.all_ranges():
            chunk_text = font_ranges.chars_in_range(text, unicode_range)
            if not chunk_text:
                continue

            output = temporary_dir / "noto" / f"{name}.woff2"
            subset(REGULAR, output, chunk_text)
            if output.stat().st_size <= 512:
                output.unlink()
            else:
                chunk_names.append(name)

        # 所有子集都在临时目录生成成功后才替换正式文件。
        _commit(temporary_dir, digest, chunk_names)
        print(
            f"UI fonts rebuilt: {len(text)} Chinese characters, "
            f"{len(chunk_names)} chunks"
        )
        return 0
    except Exception as exc:
        print(f"UI 字体重建失败：{exc}", file=sys.stderr)
        return 1
    finally:
        if temporary_dir is not None:
            shutil.rmtree(temporary_dir, ignore_errors=True)


if __name__ == "__main__":
    raise SystemExit(main())
