"""Regenerate the Noto chunk declarations from the files produced by subsetting."""

from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPT_DIR))

import font_ranges


ROOT = SCRIPT_DIR.parent
CHUNK_DIR = ROOT / "src" / "fonts" / "noto"
OUTPUT = ROOT / "src" / "ui-font.css"


def main() -> int:
    if not CHUNK_DIR.is_dir():
        print(f"ui-font.css: {CHUNK_DIR} 不存在", file=sys.stderr)
        return 1

    chunks = sorted(CHUNK_DIR.glob("*.woff2"))
    rules = [
        """/* 主站字体。Google Sans Flex 负责拉丁字符，Noto Sans SC 按 Unicode 区段分片。
   浏览器只下载页面实际用到的片段。两套字体都使用 SIL OFL 1.1。 */
@font-face {
  font-family: "Stella UI";
  src: url("./fonts/google-sans-ui.woff2") format("woff2");
  font-weight: 400 560;
  font-style: normal;
  font-display: swap;
  unicode-range: U+0020-007E, U+00A0-00FF;
}
"""
    ]

    skipped = 0
    for path in chunks:
        unicode_range = font_ranges.range_for_name(path.stem)
        if unicode_range is None:
            print(
                f"ui-font.css: {path.name} 的区段名称未知，跳过",
                file=sys.stderr,
            )
            skipped += 1
            continue

        rules.append(
            f"""@font-face {{
  font-family: "Stella UI";
  src: url("./fonts/noto/{path.name}") format("woff2");
  font-weight: 400;
  font-style: normal;
  font-display: swap;
  unicode-range: {unicode_range};
}}
"""
        )

    content = "".join(rules)
    try:
        if OUTPUT.is_file() and OUTPUT.read_text(encoding="utf-8") == content:
            print("ui-font.css unchanged")
            return 0

        fd, temporary_name = tempfile.mkstemp(
            prefix=f".{OUTPUT.name}.",
            dir=OUTPUT.parent,
            text=True,
        )
        temporary = Path(temporary_name)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as stream:
                stream.write(content)
            os.replace(temporary, OUTPUT)
        finally:
            temporary.unlink(missing_ok=True)
    except Exception as exc:
        print(f"ui-font.css 写入失败：{exc}", file=sys.stderr)
        return 1

    print(
        f"ui-font.css: {len(chunks) - skipped} Chinese chunks, "
        f"{skipped} skipped"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
