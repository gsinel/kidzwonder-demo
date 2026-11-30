import hashlib
import json
import os
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
import UnityPy

PARSER_VERSION = "v2"


def compute_bundle_id(bundle_path: str) -> str:
    p = Path(bundle_path)
    st = p.stat()
    h = hashlib.sha256()
    h.update(PARSER_VERSION.encode())
    h.update(str(st.st_size).encode())
    h.update(str(st.st_mtime_ns).encode())
    with open(p, "rb") as f:
        h.update(f.read(8192))
        if st.st_size > 8192:
            f.seek(max(0, st.st_size - 8192))
            h.update(f.read(8192))
    return h.hexdigest()[:16]


def _pid(pptr: Any) -> Optional[str]:
    if isinstance(pptr, dict):
        v = pptr.get("m_PathID", 0)
        if v:
            return str(v)
    return None


def _color(c: Any, default: Optional[List[float]] = None) -> List[float]:
    if isinstance(c, dict):
        return [
            float(c.get("r", 1.0)),
            float(c.get("g", 1.0)),
            float(c.get("b", 1.0)),
            float(c.get("a", 1.0)),
        ]
    return default if default is not None else [1.0, 1.0, 1.0, 1.0]


def _vec2(v: Any, default: Tuple[float, float] = (0.0, 0.0)) -> List[float]:
    if isinstance(v, dict):
        return [float(v.get("x", default[0])), float(v.get("y", default[1]))]
    return [default[0], default[1]]


def _vec3(v: Any, default: Tuple[float, float, float] = (0.0, 0.0, 0.0)) -> List[float]:
    if isinstance(v, dict):
        return [
            float(v.get("x", default[0])),
            float(v.get("y", default[1])),
            float(v.get("z", default[2])),
        ]
    return [default[0], default[1], default[2]]


def _quat(q: Any) -> List[float]:
    if isinstance(q, dict):
        return [
            float(q.get("x", 0.0)),
            float(q.get("y", 0.0)),
            float(q.get("z", 0.0)),
            float(q.get("w", 1.0)),
        ]
    return [0.0, 0.0, 0.0, 1.0]


def _parse_persistent_calls(ev: Any) -> List[Dict[str, Any]]:
    result = []
    if not isinstance(ev, dict):
        return result
    calls = ev.get("m_PersistentCalls", {}).get("m_Calls", [])
    for c in calls:
        target_pid = _pid(c.get("m_Target"))
        args = c.get("m_Arguments", {})
        result.append(
            {
                "targetPid": target_pid,
                "targetType": (c.get("m_TargetAssemblyTypeName") or "").split(",")[0].strip(),
                "methodName": c.get("m_MethodName", ""),
                "mode": int(c.get("m_Mode", 0)),
                "boolArg": bool(args.get("m_BoolArgument", False)),
                "intArg": int(args.get("m_IntArgument", 0)),
                "floatArg": float(args.get("m_FloatArgument", 0.0)),
                "stringArg": str(args.get("m_StringArgument", "")),
                "objectArgPid": _pid(args.get("m_ObjectArgument")),
            }
        )
    return result


def parse_bundle(bundle_path: str, cache_root: Path, bundle_id: Optional[str] = None) -> Dict[str, Any]:
    if not bundle_id:
        bundle_id = compute_bundle_id(bundle_path)

    out_dir = cache_root / bundle_id
    scene_json_path = out_dir / "scene.json"
    if scene_json_path.exists():
        with open(scene_json_path, "r", encoding="utf-8") as f:
            return json.load(f)

    sprites_dir = out_dir / "sprites"
    audio_dir = out_dir / "audio"
    fonts_dir = out_dir / "fonts"
    sprites_dir.mkdir(parents=True, exist_ok=True)
    audio_dir.mkdir(parents=True, exist_ok=True)
    fonts_dir.mkdir(parents=True, exist_ok=True)

    env = UnityPy.load(bundle_path)
    objs = {str(o.path_id): o for o in env.objects}

    # Pre-cache MonoScript class names
    script_names: Dict[str, str] = {}
    for pid, o in objs.items():
        if o.type.name == "MonoScript":
            try:
                script_names[pid] = o.read().m_ClassName
            except Exception:
                script_names[pid] = "UnknownScript"

    # Extract Sprites
    sprites: Dict[str, Dict[str, Any]] = {}
    for pid, o in objs.items():
        if o.type.name == "Sprite":
            try:
                sp = o.read()
                img = sp.image
                filename = f"{pid}.png"
                img.save(sprites_dir / filename)
                tt = o.read_typetree()
                border = tt.get("m_Border", {})
                sprites[pid] = {
                    "id": pid,
                    "name": getattr(sp, "m_Name", "") or tt.get("m_Name", ""),
                    "url": f"/api/bundles/{bundle_id}/sprites/{filename}",
                    "width": img.width,
                    "height": img.height,
                    "border": [
                        float(border.get("x", 0.0)),
                        float(border.get("y", 0.0)),
                        float(border.get("z", 0.0)),
                        float(border.get("w", 0.0)),
                    ],
                    "ppu": float(tt.get("m_PixelsToUnits", 100.0)),
                }
            except Exception as e:
                sprites[pid] = {"id": pid, "error": str(e)}

    # Extract AudioClips
    audio_clips: Dict[str, Dict[str, Any]] = {}
    for pid, o in objs.items():
        if o.type.name == "AudioClip":
            try:
                ac = o.read()
                clip_name = getattr(ac, "m_Name", f"clip_{pid}")
                samples = ac.samples
                if samples:
                    _, wav_bytes = next(iter(samples.items()))
                    filename = f"{pid}.wav"
                    with open(audio_dir / filename, "wb") as af:
                        af.write(wav_bytes)
                    audio_clips[pid] = {
                        "id": pid,
                        "name": clip_name,
                        "url": f"/api/bundles/{bundle_id}/audio/{filename}",
                    }
            except Exception as e:
                audio_clips[pid] = {"id": pid, "name": f"clip_{pid}", "error": str(e)}

    # Extract embedded Font binaries (.ttf/.otf)
    embedded_fonts: Dict[str, Dict[str, Any]] = {}
    for pid, o in objs.items():
        if o.type.name == "Font":
            try:
                fobj = o.read()
                fname = getattr(fobj, "m_Name", f"font_{pid}")
                fdata = getattr(fobj, "m_FontData", None)
                if fdata and len(fdata) > 0:
                    ext = ".otf" if bytes(fdata[:4]) == b"OTTO" else ".ttf"
                    filename = f"{pid}{ext}"
                    with open(fonts_dir / filename, "wb") as ff:
                        ff.write(bytes(fdata))
                    embedded_fonts[pid] = {
                        "id": pid,
                        "name": fname,
                        "url": f"/api/bundles/{bundle_id}/fonts/{filename}",
                    }
            except Exception:
                pass

    # Extract TMP_FontAsset metadata
    font_assets: Dict[str, Dict[str, Any]] = {}
    for pid, o in objs.items():
        if o.type.name == "MonoBehaviour":
            try:
                tt = o.read_typetree()
                spid = _pid(tt.get("m_Script"))
                if script_names.get(spid or "") == "TMP_FontAsset":
                    fi = tt.get("m_FaceInfo", {})
                    src_pid = _pid(tt.get("m_SourceFontFile"))
                    emb = embedded_fonts.get(src_pid) if src_pid else None
                    font_assets[pid] = {
                        "id": pid,
                        "assetName": str(tt.get("m_Name", "")),
                        "familyName": str(fi.get("m_FamilyName", "")),
                        "styleName": str(fi.get("m_StyleName", "")),
                        "url": emb["url"] if emb else None,
                    }
            except Exception:
                pass

    # Map every component path_id -> owning GameObject path_id
    comp_to_go: Dict[str, str] = {}
    transform_to_go: Dict[str, str] = {}
    nodes: Dict[str, Dict[str, Any]] = {}
    component_types: Dict[str, str] = {}

    # First pass: read all GameObjects and Transforms/RectTransforms
    transforms_raw: Dict[str, Tuple[str, Dict[str, Any]]] = {}
    for pid, o in objs.items():
        if o.type.name in ("Transform", "RectTransform"):
            tt = o.read_typetree()
            go_pid = _pid(tt.get("m_GameObject"))
            if go_pid:
                transform_to_go[pid] = go_pid
                comp_to_go[pid] = go_pid
            transforms_raw[pid] = (o.type.name, tt)

    for pid, o in objs.items():
        if o.type.name == "GameObject":
            tt = o.read_typetree()
            comp_pids = []
            for c in tt.get("m_Component", []):
                cpid = _pid(c.get("component"))
                if cpid:
                    comp_pids.append(cpid)
                    comp_to_go[cpid] = pid
            nodes[pid] = {
                "id": pid,
                "name": tt.get("m_Name", ""),
                "active": bool(tt.get("m_IsActive", True)),
                "tag": int(tt.get("m_Tag", 0)),
                "layer": int(tt.get("m_Layer", 0)),
                "parentId": None,
                "children": [],
                "transformId": None,
                "rectTransform": None,
                "components": {},
                "componentPids": comp_pids,
            }

    # Wire Transform hierarchy and RectTransform data
    for tpid, (ttype, tt) in transforms_raw.items():
        go_pid = transform_to_go.get(tpid)
        if not go_pid or go_pid not in nodes:
            continue
        node = nodes[go_pid]
        node["transformId"] = tpid
        father_pid = _pid(tt.get("m_Father"))
        if father_pid and father_pid in transform_to_go:
            node["parentId"] = transform_to_go[father_pid]
        child_go_ids = []
        for ch in tt.get("m_Children", []):
            ch_tpid = _pid(ch)
            if ch_tpid and ch_tpid in transform_to_go:
                child_go_ids.append(transform_to_go[ch_tpid])
        node["children"] = child_go_ids

        if ttype == "RectTransform":
            node["rectTransform"] = {
                "anchorMin": _vec2(tt.get("m_AnchorMin"), (0.5, 0.5)),
                "anchorMax": _vec2(tt.get("m_AnchorMax"), (0.5, 0.5)),
                "anchoredPosition": _vec2(tt.get("m_AnchoredPosition"), (0.0, 0.0)),
                "sizeDelta": _vec2(tt.get("m_SizeDelta"), (100.0, 100.0)),
                "pivot": _vec2(tt.get("m_Pivot"), (0.5, 0.5)),
                "localScale": _vec3(tt.get("m_LocalScale"), (1.0, 1.0, 1.0)),
                "localRotation": _quat(tt.get("m_LocalRotation")),
                "localPosition": _vec3(tt.get("m_LocalPosition"), (0.0, 0.0, 0.0)),
            }
        else:
            node["rectTransform"] = {
                "is3DTransform": True,
                "anchorMin": [0.5, 0.5],
                "anchorMax": [0.5, 0.5],
                "anchoredPosition": [0.0, 0.0],
                "sizeDelta": [0.0, 0.0],
                "pivot": [0.5, 0.5],
                "localScale": _vec3(tt.get("m_LocalScale"), (1.0, 1.0, 1.0)),
                "localRotation": _quat(tt.get("m_LocalRotation")),
                "localPosition": _vec3(tt.get("m_LocalPosition"), (0.0, 0.0, 0.0)),
            }

    # Parse all other components
    canvases: List[Dict[str, Any]] = []
    canvas_checker: Optional[Dict[str, Any]] = None
    q_controllers: Dict[str, Dict[str, Any]] = {}

    for pid, o in objs.items():
        otype = o.type.name
        if otype in ("GameObject", "Transform", "RectTransform", "Sprite", "Texture2D", "AudioClip", "MonoScript", "AssetBundle", "Shader", "Material", "Mesh", "Font"):
            continue

        go_pid = comp_to_go.get(pid)
        if not go_pid or go_pid not in nodes:
            continue
        node = nodes[go_pid]

        try:
            tt = o.read_typetree()
        except Exception:
            continue

        if otype == "Canvas":
            component_types[pid] = "Canvas"
            c_data = {
                "pid": pid,
                "enabled": bool(tt.get("m_Enabled", 1)),
                "renderMode": int(tt.get("m_RenderMode", 0)),
                "sortingOrder": int(tt.get("m_SortingOrder", 0)),
            }
            node["components"]["Canvas"] = c_data
            canvases.append({"goId": go_pid, "name": node["name"], "renderMode": c_data["renderMode"]})

        elif otype == "CanvasGroup":
            component_types[pid] = "CanvasGroup"
            node["components"]["CanvasGroup"] = {
                "pid": pid,
                "enabled": bool(tt.get("m_Enabled", 1)),
                "alpha": float(tt.get("m_Alpha", 1.0)),
                "interactable": bool(tt.get("m_Interactable", True)),
                "blocksRaycasts": bool(tt.get("m_BlocksRaycasts", True)),
                "ignoreParentGroups": bool(tt.get("m_IgnoreParentGroups", False)),
            }

        elif otype == "AudioSource":
            component_types[pid] = "AudioSource"
            clip_pid = _pid(tt.get("m_audioClip")) or _pid(tt.get("m_Resource"))
            node["components"]["AudioSource"] = {
                "pid": pid,
                "enabled": bool(tt.get("m_Enabled", 1)),
                "clipId": clip_pid,
                "playOnAwake": bool(tt.get("m_PlayOnAwake", False)),
                "volume": float(tt.get("m_Volume", 1.0)),
                "loop": bool(tt.get("Loop", False)),
                "mute": bool(tt.get("Mute", False)),
            }

        elif otype == "MonoBehaviour":
            spid = _pid(tt.get("m_Script"))
            sname = script_names.get(spid or "", "UnknownMonoBehaviour")
            component_types[pid] = sname

            if sname == "CanvasScaler":
                node["components"]["CanvasScaler"] = {
                    "pid": pid,
                    "uiScaleMode": int(tt.get("m_UiScaleMode", 0)),
                    "referenceResolution": _vec2(tt.get("m_ReferenceResolution"), (1920.0, 1080.0)),
                    "matchWidthOrHeight": float(tt.get("m_MatchWidthOrHeight", 0.5)),
                    "referencePixelsPerUnit": float(tt.get("m_ReferencePixelsPerUnit", 100.0)),
                }

            elif sname == "Image":
                node["components"]["Image"] = {
                    "pid": pid,
                    "enabled": bool(tt.get("m_Enabled", 1)),
                    "spriteId": _pid(tt.get("m_Sprite")),
                    "color": _color(tt.get("m_Color")),
                    "imageType": int(tt.get("m_Type", 0)),
                    "preserveAspect": bool(tt.get("m_PreserveAspect", 0)),
                    "fillCenter": bool(tt.get("m_FillCenter", 1)),
                    "fillMethod": int(tt.get("m_FillMethod", 4)),
                    "fillAmount": float(tt.get("m_FillAmount", 1.0)),
                    "raycastTarget": bool(tt.get("m_RaycastTarget", 1)),
                    "ppuMultiplier": float(tt.get("m_PixelsPerUnitMultiplier", 1.0)),
                }

            elif sname == "RawImage":
                node["components"]["RawImage"] = {
                    "pid": pid,
                    "enabled": bool(tt.get("m_Enabled", 1)),
                    "color": _color(tt.get("m_Color")),
                    "raycastTarget": bool(tt.get("m_RaycastTarget", 1)),
                }

            elif sname == "TextMeshProUGUI":
                node["components"]["TMP_Text"] = {
                    "pid": pid,
                    "enabled": bool(tt.get("m_Enabled", 1)),
                    "text": str(tt.get("m_text", "")),
                    "color": _color(tt.get("m_fontColor")),
                    "fontAssetId": _pid(tt.get("m_fontAsset")),
                    "fontSize": float(tt.get("m_fontSize", 36.0)),
                    "fontSizeMin": float(tt.get("m_fontSizeMin", 12.0)),
                    "fontSizeMax": float(tt.get("m_fontSizeMax", 72.0)),
                    "enableAutoSizing": bool(tt.get("m_enableAutoSizing", 0)),
                    "fontStyle": int(tt.get("m_fontStyle", 0)),
                    "fontWeight": int(tt.get("m_fontWeight", 400)),
                    "horizontalAlignment": int(tt.get("m_HorizontalAlignment", 1)),
                    "verticalAlignment": int(tt.get("m_VerticalAlignment", 256)),
                    "isRichText": bool(tt.get("m_isRichText", 1)),
                    "wrapping": int(tt.get("m_TextWrappingMode", 1)),
                    "raycastTarget": bool(tt.get("m_RaycastTarget", 1)),
                    "margin": [
                        float(tt.get("m_margin", {}).get("x", 0.0)),
                        float(tt.get("m_margin", {}).get("y", 0.0)),
                        float(tt.get("m_margin", {}).get("z", 0.0)),
                        float(tt.get("m_margin", {}).get("w", 0.0)),
                    ],
                }

            elif sname == "Text":
                fd = tt.get("m_FontData", {})
                node["components"]["Text"] = {
                    "pid": pid,
                    "enabled": bool(tt.get("m_Enabled", 1)),
                    "text": str(tt.get("m_Text", "")),
                    "color": _color(tt.get("m_Color")),
                    "fontSize": float(fd.get("m_FontSize", 24.0)),
                    "fontStyle": int(fd.get("m_FontStyle", 0)),
                    "alignment": int(fd.get("m_Alignment", 4)),
                    "bestFit": bool(fd.get("m_BestFit", 0)),
                    "raycastTarget": bool(tt.get("m_RaycastTarget", 1)),
                }

            elif sname == "Button":
                node["components"]["Button"] = {
                    "pid": pid,
                    "enabled": bool(tt.get("m_Enabled", 1)),
                    "interactable": bool(tt.get("m_Interactable", 1)),
                    "targetGraphicPid": _pid(tt.get("m_TargetGraphic")),
                    "onClick": _parse_persistent_calls(tt.get("m_OnClick")),
                }

            elif sname == "Toggle":
                node["components"]["Toggle"] = {
                    "pid": pid,
                    "enabled": bool(tt.get("m_Enabled", 1)),
                    "interactable": bool(tt.get("m_Interactable", 1)),
                    "isOn": bool(tt.get("m_IsOn", 0)),
                    "graphicPid": _pid(tt.get("graphic")),
                    "groupPid": _pid(tt.get("m_Group")),
                    "onValueChanged": _parse_persistent_calls(tt.get("onValueChanged")),
                }

            elif sname == "ToggleGroup":
                node["components"]["ToggleGroup"] = {
                    "pid": pid,
                    "enabled": bool(tt.get("m_Enabled", 1)),
                    "allowSwitchOff": bool(tt.get("m_AllowSwitchOff", 0)),
                }

            elif sname == "Slider":
                node["components"]["Slider"] = {
                    "pid": pid,
                    "enabled": bool(tt.get("m_Enabled", 1)),
                    "interactable": bool(tt.get("m_Interactable", 1)),
                    "minValue": float(tt.get("m_MinValue", 0.0)),
                    "maxValue": float(tt.get("m_MaxValue", 1.0)),
                    "value": float(tt.get("m_Value", 0.0)),
                    "wholeNumbers": bool(tt.get("m_WholeNumbers", 0)),
                    "direction": int(tt.get("m_Direction", 0)),
                    "fillRectPid": _pid(tt.get("m_FillRect")),
                    "handleRectPid": _pid(tt.get("m_HandleRect")),
                }

            elif sname in ("Dropdown", "TMP_Dropdown"):
                opts = []
                for opt in tt.get("m_Options", {}).get("m_Options", []):
                    opts.append(str(opt.get("m_Text", "")))
                node["components"]["Dropdown"] = {
                    "pid": pid,
                    "enabled": bool(tt.get("m_Enabled", 1)),
                    "interactable": bool(tt.get("m_Interactable", 1)),
                    "value": int(tt.get("m_Value", 0)),
                    "options": opts,
                }

            elif sname in ("TMP_InputField", "InputField"):
                node["components"]["InputField"] = {
                    "pid": pid,
                    "enabled": bool(tt.get("m_Enabled", 1)),
                    "interactable": bool(tt.get("m_Interactable", 1)),
                    "text": str(tt.get("m_Text", "")),
                    "characterLimit": int(tt.get("m_CharacterLimit", 0)),
                    "placeholderPid": _pid(tt.get("m_Placeholder")),
                }

            elif sname in ("HorizontalLayoutGroup", "VerticalLayoutGroup"):
                pad = tt.get("m_Padding", {})
                node["components"][sname] = {
                    "pid": pid,
                    "enabled": bool(tt.get("m_Enabled", 1)),
                    "padding": [
                        int(pad.get("m_Left", 0)),
                        int(pad.get("m_Right", 0)),
                        int(pad.get("m_Top", 0)),
                        int(pad.get("m_Bottom", 0)),
                    ],
                    "childAlignment": int(tt.get("m_ChildAlignment", 0)),
                    "spacing": float(tt.get("m_Spacing", 0.0)),
                    "childForceExpandWidth": bool(tt.get("m_ChildForceExpandWidth", 1)),
                    "childForceExpandHeight": bool(tt.get("m_ChildForceExpandHeight", 1)),
                    "childControlWidth": bool(tt.get("m_ChildControlWidth", 0)),
                    "childControlHeight": bool(tt.get("m_ChildControlHeight", 0)),
                    "reverseArrangement": bool(tt.get("m_ReverseArrangement", 0)),
                }

            elif sname == "GridLayoutGroup":
                pad = tt.get("m_Padding", {})
                node["components"]["GridLayoutGroup"] = {
                    "pid": pid,
                    "enabled": bool(tt.get("m_Enabled", 1)),
                    "padding": [
                        int(pad.get("m_Left", 0)),
                        int(pad.get("m_Right", 0)),
                        int(pad.get("m_Top", 0)),
                        int(pad.get("m_Bottom", 0)),
                    ],
                    "childAlignment": int(tt.get("m_ChildAlignment", 0)),
                    "cellSize": _vec2(tt.get("m_CellSize"), (100.0, 100.0)),
                    "spacing": _vec2(tt.get("m_Spacing"), (0.0, 0.0)),
                    "startCorner": int(tt.get("m_StartCorner", 0)),
                    "startAxis": int(tt.get("m_StartAxis", 0)),
                    "constraint": int(tt.get("m_Constraint", 0)),
                    "constraintCount": int(tt.get("m_ConstraintCount", 2)),
                }

            elif sname == "Outline":
                node["components"]["Outline"] = {
                    "pid": pid,
                    "enabled": bool(tt.get("m_Enabled", 1)),
                    "color": _color(tt.get("m_EffectColor"), [0.0, 0.0, 0.0, 0.5]),
                    "distance": _vec2(tt.get("m_EffectDistance"), (1.0, -1.0)),
                }

            elif sname in ("Mask", "RectMask2D"):
                node["components"][sname] = {
                    "pid": pid,
                    "enabled": bool(tt.get("m_Enabled", 1)),
                    "showMaskGraphic": bool(tt.get("m_ShowMaskGraphic", 1)),
                }

            elif sname == "CanvasChecker":
                canvas_checker = {
                    "pid": pid,
                    "goId": go_pid,
                    "canvasList": [_pid(x) for x in tt.get("canvasList", []) if _pid(x)],
                    "startBtnPid": _pid(tt.get("startBtn")),
                    "qCont1Pid": _pid(tt.get("qCont1")),
                    "qCont2Pid": _pid(tt.get("qCont2")),
                }
                node["components"]["CanvasChecker"] = canvas_checker

            elif sname == "qController":
                qc = {
                    "pid": pid,
                    "goId": go_pid,
                    "questions": [_pid(x) for x in tt.get("questions", []) if _pid(x)],
                    "blocker": _pid(tt.get("blocker")),
                    "correctAudioPid": _pid(tt.get("correct")),
                    "wrongAudioPid": _pid(tt.get("wrong")),
                    "completedAudioPid": _pid(tt.get("completed")),
                    "finishScreen": _pid(tt.get("finishScreen")),
                    "tryAgainScreen": _pid(tt.get("tryAgainScreen")),
                    "tryLaterScreen": _pid(tt.get("tryLaterScreen")),
                    "soundEnabled": bool(tt.get("soundEnabled", 1)),
                    "doublePic": bool(tt.get("doublePic", 0)),
                    "navDots": _pid(tt.get("navDots")),
                    "minusLifeOnWrong": bool(tt.get("minusLifeOnWrong", 0)),
                    "heartsContainer": _pid(tt.get("heartsContainer")),
                    "correctImage": _pid(tt.get("correctImage")),
                    "wrongImage": _pid(tt.get("wrongImage")),
                    "attemptLimit": int(tt.get("attemptLimit", 3)),
                    "scoreText": _pid(tt.get("scoreText")),
                    "nextOnChange": bool(tt.get("nextOnChange", 0)),
                    "nextBtn": _pid(tt.get("nextBtn")),
                    "backBtn": _pid(tt.get("backBtn")),
                    "freeNavigation": bool(tt.get("freeNavigation", 0)),
                    "isAssessment": bool(tt.get("isAssessment", 0)),
                    "isAssignment": bool(tt.get("isAssignment", 0)),
                    "canvas": _pid(tt.get("canvas")),
                }
                node["components"]["qController"] = qc
                q_controllers[pid] = qc

            elif sname == "myPages":
                node["components"]["myPages"] = {"pid": pid}

            elif sname == "myPage":
                node["components"]["myPage"] = {
                    "pid": pid,
                    "disableScore": bool(tt.get("disableScore", 0)),
                }

            elif sname == "myChoiceSingle_correct":
                node["components"]["myChoiceSingle_correct"] = {
                    "pid": pid,
                    "slideQ_sb": bool(tt.get("slideQ_sb", 0)),
                    "slideQ_pb": bool(tt.get("slideQ_pb", 0)),
                }

            elif sname == "myChoiceSingle_wrong":
                node["components"]["myChoiceSingle_wrong"] = {
                    "pid": pid,
                    "slideQ_sb": bool(tt.get("slideQ_sb", 0)),
                    "slideQ_pb": bool(tt.get("slideQ_pb", 0)),
                }

            elif sname == "myChoiceMultiple":
                node["components"]["myChoiceMultiple"] = {"pid": pid}

            elif sname == "myChoiceMultiple_correct":
                node["components"]["myChoiceMultiple_correct"] = {"pid": pid}

            elif sname == "myChoiceMultiple_wrong":
                node["components"]["myChoiceMultiple_wrong"] = {"pid": pid}

            elif sname == "myDragDrop_item":
                slot_tpid = _pid(tt.get("slot"))
                slot_goid = transform_to_go.get(slot_tpid) if slot_tpid else None
                node["components"]["myDragDrop_item"] = {
                    "pid": pid,
                    "slotGoId": slot_goid or (comp_to_go.get(slot_tpid) if slot_tpid else None),
                    "isEmpty": bool(tt.get("isEmpty", 0)),
                }

            elif sname == "myConnection_parent":
                node["components"]["myConnection_parent"] = {
                    "pid": pid,
                    "linePrefabPid": _pid(tt.get("linePrefab")),
                }

            elif sname == "myConnection_child":
                cp_tpid = _pid(tt.get("correctParent"))
                cp_goid = transform_to_go.get(cp_tpid) if cp_tpid else None
                node["components"]["myConnection_child"] = {
                    "pid": pid,
                    "correctParentGoId": cp_goid or (comp_to_go.get(cp_tpid) if cp_tpid else None),
                    "isEmpty": bool(tt.get("isEmpty", 0)),
                }

            elif sname == "myColoring":
                node["components"]["myColoring"] = {
                    "pid": pid,
                    "singleObject": bool(tt.get("singleObject", 0)),
                }

            elif sname == "myColoring_color":
                node["components"]["myColoring_color"] = {"pid": pid}

            elif sname == "myColoring_image":
                node["components"]["myColoring_image"] = {
                    "pid": pid,
                    "isEmpty": bool(tt.get("isEmpty", 0)),
                    "correctIdx": int(tt.get("correctIdx", 0)),
                    "correctText": str(tt.get("correctText", "")),
                }

            elif sname in ("myDropdown", "myDropdownTMP"):
                node["components"]["myDropdown"] = {
                    "pid": pid,
                    "correctIdx": int(tt.get("correctIdx", 0)),
                    "correctText": str(tt.get("correctText", "")),
                }

            elif sname == "myInput":
                node["components"]["myInput"] = {
                    "pid": pid,
                    "correctTexts": [str(x) for x in tt.get("correctTexts", [])],
                    "caseSensitive": bool(tt.get("caseSensitive", 0)),
                }

            elif sname == "audioBtn":
                node["components"]["audioBtn"] = {"pid": pid}

            elif sname == "questionAudioControl":
                node["components"]["questionAudioControl"] = {
                    "pid": pid,
                    "sesPid": _pid(tt.get("ses")),
                }

            elif sname == "introControl":
                node["components"]["introControl"] = {
                    "pid": pid,
                    "intros": [_pid(x) for x in tt.get("intros", []) if _pid(x)],
                    "activitySoundPid": _pid(tt.get("activitySound")),
                }

            elif sname in ("answerController", "answerController1", "SlotCount", "ItemCount", "MouseHover", "nextBlocker", "ExamManager"):
                node["components"][sname] = {"pid": pid}

    # Find root GameObject from AssetBundle container
    root_go_id: Optional[str] = None
    asset_name: str = Path(bundle_path).name
    for o in env.objects:
        if o.type.name == "AssetBundle":
            ab = o.read_typetree()
            for k, v in ab.get("m_Container", []):
                apid = _pid(v.get("asset"))
                if apid and apid in nodes:
                    root_go_id = apid
                    asset_name = k
                    break

    # Identify Slot tags from any myDragDrop_item.slotGoId
    slot_tags = set()
    slot_go_ids = set()
    for nid, n in nodes.items():
        dd = n["components"].get("myDragDrop_item")
        if dd and dd.get("slotGoId"):
            s_id = dd["slotGoId"]
            slot_go_ids.add(s_id)
            if s_id in nodes and nodes[s_id]["tag"] != 0:
                slot_tags.add(nodes[s_id]["tag"])
    for nid, n in nodes.items():
        if n["tag"] in slot_tags or "SlotCount" in n["components"] or nid in slot_go_ids:
            n["isSlot"] = True

    scene_data = {
        "bundleId": bundle_id,
        "bundleFileName": Path(bundle_path).name,
        "assetName": asset_name,
        "rootGoId": root_go_id,
        "canvases": canvases,
        "canvasChecker": canvas_checker,
        "qControllers": q_controllers,
        "compToGo": comp_to_go,
        "componentTypes": component_types,
        "sprites": sprites,
        "audioClips": audio_clips,
        "fonts": embedded_fonts,
        "fontAssets": font_assets,
        "nodes": nodes,
    }

    with open(scene_json_path, "w", encoding="utf-8") as f:
        json.dump(scene_data, f)

    return scene_data
