"""
Export AssetBundles into a static demo for GitHub Pages.

Output (inside frontend/public/demo, which Vite copies into the build):
  demo/bundles.json                 list of bundles (no local paths)
  demo/<bundleId>/scene.json        parsed scene graph, asset URLs rewritten to demo/...
  demo/<bundleId>/sprites/*.png
  demo/<bundleId>/audio/*.mp3       (or .wav if ffmpeg is not available)
  demo/<bundleId>/fonts/*
  demo/project-fonts/*.ttf|otf      project fonts referenced by TMP_FontAsset

Usage (from the project root, with the .venv active):
  python scripts/export_static.py                 # Windows/Default bundles only
  python scripts/export_static.py --all-platforms # include iOS/mac/mobile variants
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, List

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from backend import server  # noqa: E402  (reuses discovery + font helpers)
from backend.bundle_parser import parse_bundle  # noqa: E402

DEMO_DIR = ROOT / "frontend" / "public" / "demo"
API_BUNDLES_PREFIX = "/api/bundles/"
API_PROJECT_FONTS_PREFIX = "/api/project-fonts/"


def has_ffmpeg() -> bool:
    try:
        subprocess.run(["ffmpeg", "-version"], check=True, capture_output=True)
        return True
    except (OSError, subprocess.CalledProcessError):
        return False


def convert_wav_to_mp3(src: Path, dst: Path) -> bool:
    cmd = [
        "ffmpeg", "-y", "-loglevel", "error",
        "-i", str(src),
        "-codec:a", "libmp3lame", "-b:a", "96k",
        str(dst),
    ]
    try:
        subprocess.run(cmd, check=True, capture_output=True)
        return dst.exists() and dst.stat().st_size > 0
    except (OSError, subprocess.CalledProcessError):
        return False


def rewrite_urls(value: Any, bundle_id: str, audio_map: Dict[str, str]) -> Any:
    """Recursively turn /api/... URLs into demo/... relative paths."""
    if isinstance(value, dict):
        return {k: rewrite_urls(v, bundle_id, audio_map) for k, v in value.items()}
    if isinstance(value, list):
        return [rewrite_urls(v, bundle_id, audio_map) for v in value]
    if isinstance(value, str):
        if value.startswith(API_BUNDLES_PREFIX):
            rest = value[len(API_BUNDLES_PREFIX):]  # <id>/<kind>/<file>
            rest = audio_map.get(rest, rest)
            return f"demo/{rest}"
        if value.startswith(API_PROJECT_FONTS_PREFIX):
            return "demo/project-fonts/" + value[len(API_PROJECT_FONTS_PREFIX):]
    return value


def export_bundle(bundle: Dict[str, Any], use_ffmpeg: bool, project_font_files: set) -> Dict[str, Any]:
    bid = bundle["id"]
    cache_dir = server.CACHE_DIR / bid
    out_dir = DEMO_DIR / bid
    out_dir.mkdir(parents=True, exist_ok=True)

    print(f"  parsing {bundle['name']} ...")
    scene = server._enrich_scene_fonts(parse_bundle(bundle["path"], server.CACHE_DIR, bundle_id=bid))

    # Sprites and fonts: copy as-is
    for sub in ("sprites", "fonts"):
        src = cache_dir / sub
        if src.exists():
            dst = out_dir / sub
            dst.mkdir(exist_ok=True)
            for f in src.iterdir():
                if f.is_file():
                    shutil.copy2(f, dst / f.name)

    # Audio: convert to mp3 to keep the demo small
    audio_map: Dict[str, str] = {}
    src_audio = cache_dir / "audio"
    if src_audio.exists():
        dst_audio = out_dir / "audio"
        dst_audio.mkdir(exist_ok=True)
        for f in src_audio.iterdir():
            if not f.is_file():
                continue
            rel_key = f"{bid}/audio/{f.name}"
            if use_ffmpeg and f.suffix.lower() == ".wav":
                mp3_name = f.stem + ".mp3"
                if convert_wav_to_mp3(f, dst_audio / mp3_name):
                    audio_map[rel_key] = f"{bid}/audio/{mp3_name}"
                    continue
            shutil.copy2(f, dst_audio / f.name)

    # Project fonts referenced by this scene
    for fa in scene.get("fontAssets", {}).values():
        url = fa.get("url") or ""
        if url.startswith(API_PROJECT_FONTS_PREFIX):
            fn = url[len(API_PROJECT_FONTS_PREFIX):]
            project_font_files.add(fn)

    scene = rewrite_urls(scene, bid, audio_map)
    (out_dir / "scene.json").write_text(json.dumps(scene, ensure_ascii=False), encoding="utf-8")
    return scene


def copy_project_fonts(font_files: set) -> None:
    if not font_files:
        return
    fonts_index = server._index_project_fonts()
    dst_dir = DEMO_DIR / "project-fonts"
    dst_dir.mkdir(parents=True, exist_ok=True)
    for fn in sorted(font_files):
        src = fonts_index.get(fn)
        if src and src.exists():
            shutil.copy2(src, dst_dir / fn)
            print(f"  project font: {fn}")
        else:
            print(f"  WARNING: project font not found: {fn}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--all-platforms", action="store_true", help="Include iOS/mac/mobile variants")
    args = parser.parse_args()

    bundles = server._discover_local_bundles()
    if not args.all_platforms:
        bundles = [b for b in bundles if b["platform"] == "Windows/Default"]
    if not bundles:
        raise SystemExit(f"No bundles found under {server.DEFAULT_BUNDLES_ROOT}")

    if DEMO_DIR.exists():
        shutil.rmtree(DEMO_DIR)
    DEMO_DIR.mkdir(parents=True, exist_ok=True)

    use_ffmpeg = has_ffmpeg()
    print(f"ffmpeg available: {use_ffmpeg} (audio -> {'mp3' if use_ffmpeg else 'wav'})")

    project_font_files: set = set()
    public_list: List[Dict[str, Any]] = []
    for b in bundles:
        export_bundle(b, use_ffmpeg, project_font_files)
        public_list.append({k: v for k, v in b.items() if k != "path"})

    copy_project_fonts(project_font_files)

    (DEMO_DIR / "bundles.json").write_text(
        json.dumps({"bundles": public_list}, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    total_mb = sum(f.stat().st_size for f in DEMO_DIR.rglob("*") if f.is_file()) / (1024 * 1024)
    print(f"Done. {len(public_list)} bundles exported to {DEMO_DIR} ({total_mb:.1f} MB)")


if __name__ == "__main__":
    main()
