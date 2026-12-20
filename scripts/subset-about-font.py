"""Regenerate the About-page WenKai subset from the characters actually used.

依赖 Python 3.10+、fontTools 和 brotli：
pip install -r scripts/requirements.txt

源 TTF 位于仓库外的 ../.cache/LXGWWenKai-Regular.ttf。
源缺失或 fontTools 不可用时保留现有子集，并提示补源后重跑。
"""

from __future__ import annotations

import importlib.util
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
CACHE = ROOT.parent / ".cache"
SOURCE = CACHE / "LXGWWenKai-Regular.ttf"
ABOUT_OUTPUT = SRC / "fonts" / "lxgw-wenkai-about.woff2"
BANNER_OUTPUT = SRC / "fonts" / "lxgw-wenkai-banner.woff2"
ABOUT_PAGE = SRC / "AboutPage.jsx"

# 与 about-font.css 的 unicode-range 保持一致（含横幅用到的 – — 连接号）。
KEEP = re.compile(
    "[\u0020-\u007e\u2010-\u2015\u3000-\u30ff\u4e00-\u9fff\uff00-\uffef]"
)

BANNER_TEXT = (
    "ステラ 舞萌 DX 的 Web 控制台 Astral 背后的协议库"
    "夜空一直在等待着被点亮的那一天。— じん《ステラ》Stella"
)


def used_chars() -> str:
    text = ABOUT_PAGE.read_text(encoding="utf-8")
    return "".join(sorted(set(KEEP.findall(text))))


def subset(text: str, output: Path) -> None:
    output.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            sys.executable,
            "-m",
            "fontTools.subset",
            str(SOURCE),
            f"--text={text}",
            f"--output-file={output}",
            "--flavor=woff2",
            "--layout-features=",
            "--desubroutinize",
            "--no-hinting",
            "--name-IDs=*",
        ],
        check=True,
    )


def main() -> int:
    missing = []
    if not SOURCE.is_file():
        missing.append(str(SOURCE))
    if importlib.util.find_spec("fontTools") is None:
        missing.append("fontTools")

    if missing:
        print(
            "WARNING: About 字体源不可用，保留现有子集。"
            f"\n缺少：{'、'.join(missing)}"
            "\nAbout 新字可能回退系统字体。请补齐源 TTF 并安装依赖，"
            "然后重新运行 python scripts/subset-about-font.py。",
            file=sys.stderr,
        )
        return 1

    temporary_dir: Path | None = None
    try:
        ABOUT_OUTPUT.parent.mkdir(parents=True, exist_ok=True)
        temporary_dir = Path(
            tempfile.mkdtemp(
                prefix=".about-font-tmp-",
                dir=ABOUT_OUTPUT.parent,
            )
        )
        temporary_about = temporary_dir / ABOUT_OUTPUT.name
        temporary_banner = temporary_dir / BANNER_OUTPUT.name

        about_text = used_chars()
        subset(about_text, temporary_about)

        banner_text = "".join(sorted(set(KEEP.findall(BANNER_TEXT))))
        subset(banner_text, temporary_banner)

        # 两个临时文件都生成成功后才替换正式文件；两次 replace 仍按顺序执行。
        os.replace(temporary_about, ABOUT_OUTPUT)
        os.replace(temporary_banner, BANNER_OUTPUT)
    except Exception as exc:
        print(f"about fonts: 生成失败：{exc}", file=sys.stderr)
        return 1
    finally:
        if temporary_dir is not None:
            shutil.rmtree(temporary_dir, ignore_errors=True)

    print(
        f"about fonts: lxgw-wenkai-about.woff2 {len(about_text)} 字 "
        f"{ABOUT_OUTPUT.stat().st_size // 1024} KB"
    )
    print(
        f"about fonts: lxgw-wenkai-banner.woff2 {len(banner_text)} 字 "
        f"{BANNER_OUTPUT.stat().st_size // 1024} KB"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
