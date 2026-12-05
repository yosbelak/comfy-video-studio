"""Comfy Video Studio: an H3 audio+video studio served by ComfyUI at /video/.

Routes (same origin as ComfyUI, so phones on the LAN / Tailscale work without CORS):
  GET    /video/                 the web app (dist/)
  GET    /video/api/info         version
  GET    /video/api/library      every clip record
  PUT    /video/api/clip/{id}    create or replace one record
  DELETE /video/api/clip/{id}    remove a record; its file moves to output/video_studio/.trash
  POST   /video/api/interrogate  any video -> evenly sampled frames -> JoyCaption/Qwen -> H3 prompt
"""
import asyncio
import json
import os
import re
import shutil
import subprocess
import tempfile
import time

from aiohttp import web
from server import PromptServer
import folder_paths

try:
    from . import ref2va_enhancer
except ImportError:
    import importlib.util as _ilu
    _spec = _ilu.spec_from_file_location("ref2va_enhancer", os.path.join(os.path.dirname(os.path.realpath(__file__)), "ref2va_enhancer.py"))
    ref2va_enhancer = _ilu.module_from_spec(_spec)
    _spec.loader.exec_module(ref2va_enhancer)

try:
    from . import video_interrogator
except ImportError:
    import sys as _sys
    import importlib.util as _ilu
    _sys.modules.setdefault("ref2va_enhancer", ref2va_enhancer)
    _spec = _ilu.spec_from_file_location("video_interrogator", os.path.join(os.path.dirname(os.path.realpath(__file__)), "video_interrogator.py"))
    video_interrogator = _ilu.module_from_spec(_spec)
    _spec.loader.exec_module(video_interrogator)

VERSION = "1.1.0"
HERE = os.path.dirname(os.path.realpath(__file__))
DIST = os.path.join(HERE, "dist")
INDEX = os.path.join(DIST, "index.html")

DATA_DIR = os.path.join(folder_paths.get_user_directory(), "video_studio")
LIBRARY = os.path.join(DATA_DIR, "library.json")
OUT_ROOT = "video_studio"  # subfolder of the output directory that the studio owns
_lock = asyncio.Lock()

routes = PromptServer.instance.routes


def _read_library():
    try:
        with open(LIBRARY, encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) and isinstance(data.get("clips"), list) else {"clips": []}
    except FileNotFoundError:
        return {"clips": []}


def _write_library(data):
    os.makedirs(DATA_DIR, exist_ok=True)
    tmp = LIBRARY + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)
    # keep one backup of the previous state: the library is the only index of the user's clips
    if os.path.isfile(LIBRARY):
        shutil.copyfile(LIBRARY, LIBRARY + ".bak")
    os.replace(tmp, LIBRARY)


def _owned_path(ref):
    """Absolute path of an output-folder file the studio owns, or None (never touches files elsewhere)."""
    if not isinstance(ref, dict) or ref.get("type") != "output":
        return None
    sub = (ref.get("subfolder") or "").replace("\\", "/").strip("/")
    if not (sub == OUT_ROOT or sub.startswith(OUT_ROOT + "/")):
        return None
    root = os.path.realpath(folder_paths.get_output_directory())
    path = os.path.realpath(os.path.join(root, sub, ref.get("filename") or ""))
    if not path.startswith(os.path.join(root, OUT_ROOT) + os.sep) or not os.path.isfile(path):
        return None
    return path


def _clip_files(clip):
    return [p for p in (_owned_path(r) for r in [clip.get("video")]) if p]


@routes.get("/video")
async def video_redirect(request):
    raise web.HTTPFound("/video/")


@routes.get("/video/")
async def video_index(request):
    if not os.path.isfile(INDEX):
        return web.Response(status=500, text="Comfy Video Studio: dist/ is missing. Reinstall the release zip.")
    return web.FileResponse(INDEX, headers={"Cache-Control": "no-cache"})


@routes.get("/video/api/info")
async def video_info(request):
    return web.json_response({"version": VERSION, "outputRoot": OUT_ROOT})


@routes.get("/video/api/library")
async def library_get(request):
    async with _lock:
        return web.json_response(_read_library(), headers={"Cache-Control": "no-store"})


@routes.put("/video/api/clip/{id}")
async def clip_put(request):
    sid = request.match_info["id"]
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", sid):
        raise web.HTTPBadRequest(text="bad id")
    clip = await request.json()
    if not isinstance(clip, dict):
        raise web.HTTPBadRequest(text="clip must be an object")
    clip["id"] = sid
    clip["updatedAt"] = int(time.time() * 1000)
    async with _lock:
        data = _read_library()
        clips = [s for s in data["clips"] if s.get("id") != sid]
        old = next((s for s in data["clips"] if s.get("id") == sid), None)
        clip.setdefault("createdAt", (old or {}).get("createdAt", clip["updatedAt"]))
        # newest first; an update keeps the clip's place
        if old is not None:
            idx = data["clips"].index(old)
            clips.insert(idx, clip)
        else:
            clips.insert(0, clip)
        data["clips"] = clips
        _write_library(data)
    return web.json_response(clip)


@routes.delete("/video/api/clip/{id}")
async def clip_delete(request):
    sid = request.match_info["id"]
    async with _lock:
        data = _read_library()
        clip = next((s for s in data["clips"] if s.get("id") == sid), None)
        if clip is None:
            raise web.HTTPNotFound()
        # a file shared with another record stays put
        others = {p for s in data["clips"] if s is not clip for p in _clip_files(s)}
        trash = os.path.join(folder_paths.get_output_directory(), OUT_ROOT, ".trash")
        moved = 0
        for path in _clip_files(clip):
            if path in others:
                continue
            os.makedirs(trash, exist_ok=True)
            dest = os.path.join(trash, f"{int(time.time())}_{os.path.basename(path)}")
            shutil.move(path, dest)
            moved += 1
        data["clips"] = [s for s in data["clips"] if s is not clip]
        _write_library(data)
    return web.json_response({"deleted": sid, "filesMovedToTrash": moved})


@routes.post("/video/api/concat")
async def movie_concat(request):
    body = await request.json()
    clip_ids = body.get("clipIds") if isinstance(body, dict) else None
    title = str((body or {}).get("title") or "Movie").strip()[:80] or "Movie"
    if not isinstance(clip_ids, list) or len(clip_ids) < 2:
        raise web.HTTPBadRequest(text="clipIds must contain at least 2 clip IDs")

    async with _lock:
        data = _read_library()
        by_id = {c.get("id"): c for c in data["clips"]}
        paths = []
        clips_used = []
        for cid in clip_ids:
            c = by_id.get(cid)
            if not c:
                raise web.HTTPNotFound(text=f"clip not found: {cid}")
            p = _owned_path(c.get("video"))
            if not p:
                raise web.HTTPNotFound(text=f"video file missing for clip: {cid}")
            paths.append(p)
            clips_used.append(c)

    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise web.HTTPInternalServerError(text="ffmpeg not found in PATH")

    slug = re.sub(r"[^A-Za-z0-9_-]+", "_", title).strip("_")[:40] or "movie"
    out_dir = os.path.join(folder_paths.get_output_directory(), OUT_ROOT)
    os.makedirs(out_dir, exist_ok=True)
    out_name = f"movie_{slug}_{int(time.time())}.mp4"
    out_path = os.path.join(out_dir, out_name)

    def _run_ffmpeg():
        with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False, encoding="utf-8") as tf:
            for p in paths:
                safe = p.replace("\\", "/").replace("'", "'\\''")
                tf.write(f"file '{safe}'\n")
            list_path = tf.name
        try:
            # Fast stream-copy concat first
            res = subprocess.run(
                [ffmpeg, "-y", "-f", "concat", "-safe", "0", "-i", list_path, "-c", "copy", out_path],
                capture_output=True, text=True, timeout=180,
            )
            if res.returncode != 0 or not os.path.isfile(out_path) or os.path.getsize(out_path) == 0:
                # Re-encode fallback if clip codecs/fps differ
                res2 = subprocess.run(
                    [ffmpeg, "-y", "-f", "concat", "-safe", "0", "-i", list_path, "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", out_path],
                    capture_output=True, text=True, timeout=600,
                )
                if res2.returncode != 0:
                    raise RuntimeError(res2.stderr[-400:] or res.stderr[-400:] or "ffmpeg concat failed")
        finally:
            try:
                os.remove(list_path)
            except OSError:
                pass

    await asyncio.to_thread(_run_ffmpeg)

    first_params = dict(clips_used[0].get("params") or {})
    total_sec = sum(float((c.get("params") or {}).get("seconds") or 5) for c in clips_used)
    first_params["seconds"] = round(total_sec, 1)
    now_ms = int(time.time() * 1000)
    new_clip = {
        "id": f"mov_{int(time.time())}_{os.urandom(3).hex()}",
        "title": title,
        "video": {"filename": out_name, "subfolder": OUT_ROOT, "type": "output"},
        "createdAt": now_ms,
        "updatedAt": now_ms,
        "mode": clips_used[0].get("mode") or "t2v",
        "params": first_params,
    }
    async with _lock:
        data = _read_library()
        data["clips"].insert(0, new_clip)
        _write_library(data)
    return web.json_response(new_clip)


def _input_dir():
    fn = getattr(folder_paths, "get_input_directory", None)
    return fn() if callable(fn) else os.path.join(os.path.dirname(folder_paths.get_output_directory()), "input")


@routes.get("/video/api/ref2va/status")
async def ref2va_status(request):
    endpoint = request.query.get("endpoint") or ref2va_enhancer.DEFAULT_ENDPOINT
    model = request.query.get("model") or ref2va_enhancer.DEFAULT_MODEL
    info = await asyncio.to_thread(ref2va_enhancer.get_status, endpoint, model)
    return web.json_response(info, headers={"Cache-Control": "no-store"})


@routes.get("/video/api/ref2va/progress")
async def ref2va_progress(request):
    return web.json_response(ref2va_enhancer.get_progress(), headers={"Cache-Control": "no-store"})


@routes.post("/video/api/enhance-ref2va")
async def enhance_ref2va_route(request):
    body = await request.json()
    if not isinstance(body, dict):
        raise web.HTTPBadRequest(text="body must be a JSON object")
    prompt = str(body.get("prompt") or "").strip()
    if not prompt:
        raise web.HTTPBadRequest(text="prompt is required")
    try:
        result = await asyncio.to_thread(
            ref2va_enhancer.enhance_prompt,
            prompt=prompt,
            seconds=float(body.get("seconds") or 5),
            input_dir=_input_dir(),
            speech=str(body.get("speech") or "only if in direction"),
            music=str(body.get("music") or "auto"),
            first_frame=body.get("firstFrame") or None,
            last_frame=body.get("lastFrame") or None,
            ref_images=body.get("refImages") if isinstance(body.get("refImages"), list) else None,
            ref_videos=body.get("refVideos") if isinstance(body.get("refVideos"), list) else None,
            endpoint=str(body.get("endpoint") or ref2va_enhancer.DEFAULT_ENDPOINT),
            model=str(body.get("model") or ref2va_enhancer.DEFAULT_MODEL),
            thinking=bool(body.get("thinking", False)),
            auto_unload=bool(body.get("autoUnload", True)),
        )
        return web.json_response(result)
    except ValueError as e:
        raise web.HTTPBadRequest(text=str(e))
    except Exception as e:
        return web.json_response({"error": str(e)}, status=502)


def _resolve_video_ref(body):
    """A video from input/ (uploaded) or output/ (a library clip); never outside those roots."""
    ref = body.get("ref") if isinstance(body.get("ref"), dict) else None
    if ref is None and isinstance(body.get("video"), str):
        ref = {"filename": body["video"], "subfolder": "", "type": "input"}
    if ref is None and body.get("clipId"):
        clip = next((c for c in _read_library()["clips"] if c.get("id") == body["clipId"]), None)
        ref = (clip or {}).get("video")
    if not isinstance(ref, dict):
        return None
    root = folder_paths.get_output_directory() if ref.get("type") == "output" else _input_dir()
    root = os.path.realpath(root)
    rel = "/".join(p for p in [(ref.get("subfolder") or "").strip("/\\"), ref.get("filename") or ""] if p)
    path = os.path.realpath(os.path.join(root, rel.replace("\\", "/")))
    if not path.startswith(root + os.sep) or not os.path.isfile(path):
        return None
    return path


@routes.post("/video/api/interrogate")
async def interrogate_route(request):
    body = await request.json()
    if not isinstance(body, dict):
        raise web.HTTPBadRequest(text="body must be a JSON object")
    path = _resolve_video_ref(body)
    if not path:
        raise web.HTTPBadRequest(text="video not found (upload it first or pick a library clip)")
    from pathlib import Path as _P
    try:
        result = await asyncio.to_thread(
            video_interrogator.interrogate,
            video_path=_P(path),
            input_dir=_input_dir(),
            frames=int(body.get("frames") or 16),
            captioner=str(body.get("captioner") or "qwen"),
            seconds=float(body.get("seconds") or 5),
            direction=str(body.get("direction") or ""),
            speech=str(body.get("speech") or "only if in direction"),
            music=str(body.get("music") or "auto"),
            use_first_frame=bool(body.get("useFirstFrame", False)),
            endpoint=str(body.get("endpoint") or ref2va_enhancer.DEFAULT_ENDPOINT),
            model=str(body.get("model") or ref2va_enhancer.DEFAULT_MODEL),
            joy_model=str(body.get("joyModel") or video_interrogator.JOYCAPTION_MODEL),
            auto_unload=bool(body.get("autoUnload", True)),
        )
        return web.json_response(result)
    except ValueError as e:
        raise web.HTTPBadRequest(text=str(e))
    except Exception as e:
        return web.json_response({"error": str(e)}, status=502)


if os.path.isdir(DIST):
    routes.static("/video/", DIST)

WEB_DIRECTORY = "./web"
NODE_CLASS_MAPPINGS = {}
NODE_DISPLAY_NAME_MAPPINGS = {}
__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]
