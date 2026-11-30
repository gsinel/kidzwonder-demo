import hashlib
import os
from pathlib import Path
from typing import Any, Dict, List
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .bundle_parser import compute_bundle_id, parse_bundle

BASE_DIR = Path(__file__).resolve().parent.parent
CACHE_DIR = BASE_DIR / ".cache"
UPLOADS_DIR = BASE_DIR / ".uploads"
DEFAULT_BUNDLES_ROOT = Path(
    os.environ.get("KIDZWONDER_BUNDLES_DIR", r"C:\Unity Projects\UES_KidzWonder_3\AssetBundles")
)
PROJECT_ASSETS_ROOT = DEFAULT_BUNDLES_ROOT.parent / "Assets"

_PROJECT_FONTS_CACHE: Dict[str, Path] = {}


def _index_project_fonts() -> Dict[str, Path]:
    if _PROJECT_FONTS_CACHE:
        return _PROJECT_FONTS_CACHE
    if not PROJECT_ASSETS_ROOT.exists():
        return _PROJECT_FONTS_CACHE
    for sub in (
        PROJECT_ASSETS_ROOT / "Fonts",
        PROJECT_ASSETS_ROOT / "TextMesh Pro" / "Fonts",
        PROJECT_ASSETS_ROOT / "IBRAHIM" / "Fonts",
        PROJECT_ASSETS_ROOT / "3thParty" / "TextMesh Pro" / "Fonts",
    ):
        if not sub.exists():
            continue
        for root, _, files in os.walk(sub):
            for fn in files:
                low = fn.lower()
                if low.endswith(".ttf") or low.endswith(".otf"):
                    _PROJECT_FONTS_CACHE[fn] = Path(root) / fn
    return _PROJECT_FONTS_CACHE


def _norm_font_key(s: str) -> str:
    return "".join(ch for ch in s.lower() if ch.isalnum())


def _resolve_project_font_url(asset_name: str, family_name: str, style_name: str) -> str | None:
    fonts = _index_project_fonts()
    if not fonts:
        return None
    candidates = [
        _norm_font_key(asset_name.replace("SDF", "").replace("ActivityOutline", "").replace("UIOutline", "")),
        _norm_font_key(f"{family_name}{style_name}"),
        _norm_font_key(family_name),
    ]
    by_norm = {_norm_font_key(Path(fn).stem): fn for fn in fonts.keys()}
    for cand in candidates:
        if not cand:
            continue
        if cand in by_norm:
            return f"/api/project-fonts/{by_norm[cand]}"
    # Partial prefix match
    for cand in candidates:
        if len(cand) < 4:
            continue
        for k, fn in by_norm.items():
            if cand in k or k in cand:
                return f"/api/project-fonts/{fn}"
    return None


def _enrich_scene_fonts(scene: Dict[str, Any]) -> Dict[str, Any]:
    for fa in scene.get("fontAssets", {}).values():
        if not fa.get("url"):
            url = _resolve_project_font_url(
                fa.get("assetName", ""),
                fa.get("familyName", ""),
                fa.get("styleName", ""),
            )
            if url:
                fa["url"] = url
    return scene

CACHE_DIR.mkdir(parents=True, exist_ok=True)
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)

app = FastAPI(title="KidzWonder3D Web Player API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _is_unityfs(file_path: Path) -> bool:
    try:
        with open(file_path, "rb") as f:
            return f.read(7) == b"UnityFS"
    except Exception:
        return False


def _detect_platform(name: str) -> str:
    low = name.lower()
    if low.endswith("_ios"):
        return "iOS"
    if low.endswith("_mac"):
        return "macOS"
    if low.endswith("_mobile"):
        return "Android/Mobile"
    return "Windows/Default"


def _discover_local_bundles() -> List[Dict[str, Any]]:
    bundles: List[Dict[str, Any]] = []
    if not DEFAULT_BUNDLES_ROOT.exists():
        return bundles

    for root, _, files in os.walk(DEFAULT_BUNDLES_ROOT):
        for fname in sorted(files):
            if fname.endswith(".manifest"):
                continue
            fpath = Path(root) / fname
            # Skip tiny root manifest bundles (< 50 KB)
            try:
                sz = fpath.stat().st_size
            except OSError:
                continue
            if sz < 50_000:
                continue
            if not _is_unityfs(fpath):
                continue

            rel = fpath.relative_to(DEFAULT_BUNDLES_ROOT)
            category = rel.parent.as_posix() if rel.parent != Path(".") else "Root"
            bid = compute_bundle_id(str(fpath))
            bundles.append(
                {
                    "id": bid,
                    "name": fname,
                    "category": category,
                    "platform": _detect_platform(fname),
                    "sizeBytes": sz,
                    "source": "local",
                    "path": str(fpath),
                }
            )
    return bundles


def _discover_uploaded_bundles() -> List[Dict[str, Any]]:
    bundles: List[Dict[str, Any]] = []
    for fpath in sorted(UPLOADS_DIR.iterdir()):
        if not fpath.is_file():
            continue
        if not _is_unityfs(fpath):
            continue
        sz = fpath.stat().st_size
        bid = compute_bundle_id(str(fpath))
        bundles.append(
            {
                "id": bid,
                "name": fpath.name,
                "category": "Uploaded",
                "platform": _detect_platform(fpath.name),
                "sizeBytes": sz,
                "source": "uploaded",
                "path": str(fpath),
            }
        )
    return bundles


def _find_bundle_by_id(bundle_id: str) -> Dict[str, Any]:
    for b in _discover_local_bundles() + _discover_uploaded_bundles():
        if b["id"] == bundle_id:
            return b
    raise HTTPException(status_code=404, detail="Bundle not found")


@app.get("/api/bundles")
def list_bundles() -> Dict[str, Any]:
    items = _discover_local_bundles() + _discover_uploaded_bundles()
    # Hide internal filesystem path in API response? Keep relative display only
    public_items = [{k: v for k, v in item.items() if k != "path"} for item in items]
    return {
        "bundlesRoot": str(DEFAULT_BUNDLES_ROOT),
        "bundles": public_items,
    }


@app.get("/api/bundles/{bundle_id}/scene")
def get_bundle_scene(bundle_id: str) -> Dict[str, Any]:
    info = _find_bundle_by_id(bundle_id)
    try:
        scene = parse_bundle(info["path"], CACHE_DIR, bundle_id=bundle_id)
        return _enrich_scene_fonts(scene)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to parse AssetBundle: {e}")


@app.post("/api/bundles/upload")
async def upload_bundle(file: UploadFile = File(...)) -> Dict[str, Any]:
    data = await file.read()
    if len(data) < 16 or data[:7] != b"UnityFS":
        raise HTTPException(status_code=400, detail="File is not a valid UnityFS AssetBundle.")
    safe_name = Path(file.filename or "uploaded_bundle").name
    target = UPLOADS_DIR / safe_name
    with open(target, "wb") as f:
        f.write(data)
    bid = compute_bundle_id(str(target))
    scene = _enrich_scene_fonts(parse_bundle(str(target), CACHE_DIR, bundle_id=bid))
    return {
        "bundle": {
            "id": bid,
            "name": safe_name,
            "category": "Uploaded",
            "platform": _detect_platform(safe_name),
            "sizeBytes": len(data),
            "source": "uploaded",
        },
        "scene": scene,
    }


@app.get("/api/bundles/{bundle_id}/sprites/{filename}")
def get_sprite(bundle_id: str, filename: str):
    fpath = CACHE_DIR / bundle_id / "sprites" / Path(filename).name
    if not fpath.exists():
        raise HTTPException(status_code=404, detail="Sprite not found")
    return FileResponse(fpath, media_type="image/png", headers={"Cache-Control": "public, max-age=86400"})


@app.get("/api/bundles/{bundle_id}/audio/{filename}")
def get_audio(bundle_id: str, filename: str):
    fpath = CACHE_DIR / bundle_id / "audio" / Path(filename).name
    if not fpath.exists():
        raise HTTPException(status_code=404, detail="Audio not found")
    return FileResponse(fpath, media_type="audio/wav", headers={"Cache-Control": "public, max-age=86400"})


@app.get("/api/bundles/{bundle_id}/fonts/{filename}")
def get_bundle_font(bundle_id: str, filename: str):
    fpath = CACHE_DIR / bundle_id / "fonts" / Path(filename).name
    if not fpath.exists():
        raise HTTPException(status_code=404, detail="Font not found")
    media = "font/otf" if fpath.suffix.lower() == ".otf" else "font/ttf"
    return FileResponse(fpath, media_type=media, headers={"Cache-Control": "public, max-age=86400"})


@app.get("/api/project-fonts/{filename}")
def get_project_font(filename: str):
    fonts = _index_project_fonts()
    fpath = fonts.get(Path(filename).name)
    if not fpath or not fpath.exists():
        raise HTTPException(status_code=404, detail="Project font not found")
    media = "font/otf" if fpath.suffix.lower() == ".otf" else "font/ttf"
    return FileResponse(fpath, media_type=media, headers={"Cache-Control": "public, max-age=86400"})


# Serve built frontend if present
FRONTEND_DIST = BASE_DIR / "frontend" / "dist"
if FRONTEND_DIST.exists():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIST), html=True), name="frontend")
