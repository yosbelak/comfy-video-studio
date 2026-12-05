"""Local Qwen 3.8-27B-Ref2VA prompt enhancer for Comfy Video Studio.

Talks to LM Studio (or any OpenAI-compatible local server) using the official
MiniMax H3 Ref2VA / Base writing guides bundled in package/guides/.
Zero extra Python dependencies (uses stdlib + optional Pillow when present).
"""
import base64
import io
import json
import mimetypes
import os
import re
import shutil
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path

try:
    from PIL import Image, ImageOps
except ImportError:  # pragma: no cover - ComfyUI always has Pillow
    Image = None
    ImageOps = None

HERE = Path(__file__).resolve().parent
GUIDES_DIR = HERE / "guides"
DEFAULT_ENDPOINT = "http://127.0.0.1:1234"
DEFAULT_MODEL = "minimax-h3-prompt-rewriter-qwen3.8-27b-ref2va-heretic"
LMS_CANDIDATES = [
    shutil.which("lms"),
    str(Path.home() / ".lmstudio" / "bin" / "lms.exe"),
    str(Path.home() / ".lmstudio" / "bin" / "lms"),
]

_PROGRESS = {
    "active": False,
    "stage": "idle",
    "detail": "",
    "percent": 0,
    "startedAt": 0,
    "elapsedMs": 0,
    "model": DEFAULT_MODEL,
    "endpoint": DEFAULT_ENDPOINT,
    "error": "",
}


def _set_progress(stage: str, detail: str, percent: int, *, active: bool = True, endpoint: str | None = None, model: str | None = None, error: str = ""):
    now_ms = int(time.time() * 1000)
    if active and not _PROGRESS["active"]:
        _PROGRESS["startedAt"] = now_ms
    _PROGRESS["active"] = active
    _PROGRESS["stage"] = stage
    _PROGRESS["detail"] = detail
    _PROGRESS["percent"] = max(0, min(100, int(percent)))
    _PROGRESS["elapsedMs"] = (now_ms - _PROGRESS["startedAt"]) if _PROGRESS["startedAt"] else 0
    if endpoint is not None:
        _PROGRESS["endpoint"] = endpoint
    if model is not None:
        _PROGRESS["model"] = model
    _PROGRESS["error"] = error


def get_progress() -> dict:
    snap = dict(_PROGRESS)
    if snap["active"] and snap["startedAt"]:
        snap["elapsedMs"] = int(time.time() * 1000) - snap["startedAt"]
    return snap


def _find_lms():
    for c in LMS_CANDIDATES:
        if c and os.path.isfile(c):
            return c
    return None


def _load_guide(is_ref: bool) -> str:
    name = "ref-en.txt" if is_ref else "base-en.txt"
    for candidate in (
        GUIDES_DIR / name,
        Path.home() / ".gemini" / "config" / "skills" / "h3-prompt-writing" / "references" / name,
    ):
        if candidate.is_file():
            return candidate.read_text(encoding="utf-8").strip()
    raise FileNotFoundError(f"MiniMax H3 prompt guide not found: {name}")


def _resolve_input_file(input_dir: str, rel_name: str) -> Path | None:
    if not rel_name or not isinstance(rel_name, str):
        return None
    root = Path(os.path.realpath(input_dir))
    clean = rel_name.replace("\\", "/").lstrip("/")
    target = Path(os.path.realpath(root / clean))
    try:
        target.relative_to(root)
    except ValueError:
        return None
    return target if target.is_file() else None


def _encode_image_path(path: Path, max_side: int = 1280) -> str:
    if Image is not None:
        with Image.open(path) as original:
            frame = ImageOps.exif_transpose(original) if ImageOps is not None else original
            frame.thumbnail((max_side, max_side))
            if "A" in frame.getbands() or "transparency" in frame.info:
                rgba = frame.convert("RGBA")
                bg = Image.new("RGB", rgba.size, "white")
                bg.paste(rgba, mask=rgba.getchannel("A"))
                frame = bg
            else:
                frame = frame.convert("RGB")
            buf = io.BytesIO()
            frame.save(buf, format="JPEG", quality=90)
            return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode("ascii")
    mime = mimetypes.guess_type(str(path))[0] or "image/png"
    return f"data:{mime};base64," + base64.b64encode(path.read_bytes()).decode("ascii")


def _sample_video_frames(path: Path, count: int = 4, max_side: int = 768):
    ffmpeg = shutil.which("ffmpeg")
    ffprobe = shutil.which("ffprobe")
    if not ffmpeg or not ffprobe:
        return 0.0, [], []
    try:
        probe = subprocess.run(
            [
                ffprobe, "-v", "error", "-select_streams", "v:0",
                "-show_entries", "stream=duration,avg_frame_rate:format=duration",
                "-of", "json", str(path),
            ],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30, check=True,
        )
        data = json.loads(probe.stdout)
        stream = data["streams"][0]
        dur = stream.get("duration")
        if dur in (None, "N/A"):
            dur = data.get("format", {}).get("duration", 0)
        duration = max(0.0, float(dur or 0))
        num, den = (stream.get("avg_frame_rate") or "0/1").split("/")
        fps = float(num) / float(den) if float(den) else 0.0
    except Exception:
        return 0.0, [], []

    last_time = max(0.0, duration - max(0.1, 1.0 / fps if fps > 0 else 0.1))
    if fps > 0:
        count = max(1, min(count, round(duration * fps)))
    timestamps = [round(last_time * i / (count - 1), 6) for i in range(count)] if count > 1 else [0.0]
    frames = []
    for ts in timestamps:
        try:
            res = subprocess.run(
                [
                    ffmpeg, "-nostdin", "-v", "error", "-threads", "1", "-ss", str(ts),
                    "-i", str(path), "-map", "0:v:0", "-frames:v", "1", "-an", "-sn", "-dn",
                    "-vf", f"scale={max_side}:{max_side}:force_original_aspect_ratio=decrease",
                    "-threads", "1", "-f", "image2pipe", "-vcodec", "mjpeg", "pipe:1",
                ],
                capture_output=True, timeout=30, check=True,
            )
            if res.stdout:
                frames.append("data:image/jpeg;base64," + base64.b64encode(res.stdout).decode("ascii"))
        except Exception:
            continue
    return duration, timestamps[: len(frames)], frames


def _speech_music_notes(speech: str, music: str) -> str:
    lines = []
    if speech == "no speech":
        lines.append(
            "Speech constraint: STRICTLY NO speech, dialogue, talking, whispering, or human voices. "
            "Explicitly state 'No speech, no dialogue' in overall_soundscape."
        )
    elif speech == "invent a line":
        lines.append("Speech constraint: Include a natural, fitting spoken line in quotes with clear vocal delivery.")
    else:
        lines.append("Speech constraint: Only include spoken dialogue if explicitly requested in the original prompt.")

    if music == "N/A":
        lines.append("Music constraint: Set non_diegetic_music to exactly 'N/A'.")
    return "\n".join(lines)


def build_ref2va_messages(
    prompt: str,
    seconds: float,
    *,
    input_dir: str,
    speech: str = "only if in direction",
    music: str = "auto",
    first_frame: str | None = None,
    last_frame: str | None = None,
    ref_images: list[str] | None = None,
    ref_videos: list[str] | None = None,
) -> list[dict]:
    """Build OpenAI-format multimodal messages matching LightX2V Qwen3.8-27B-Ref2VA training."""
    raw = (prompt or "").strip()
    if not raw:
        raise ValueError("Prompt direction cannot be empty")

    ref_img_paths = [p for name in (ref_images or []) if (p := _resolve_input_file(input_dir, name))]
    ref_vid_paths = [p for name in (ref_videos or []) if (p := _resolve_input_file(input_dir, name))]
    is_ref = bool(ref_img_paths or ref_vid_paths)
    guide = _load_guide(is_ref)
    constraints = _speech_music_notes(speech, music)

    if is_ref:
        system = (
            "You enhance prompts for reference-conditioned video and audio generation (Ref2VA). "
            "Infer reference roles from the user's prompt and supplied media. "
            "Preserve intent and explicit constraints while adding relevant visual and sound details. "
            "Follow the guide below and return only its six sections in order, "
            "with plain-text headers on separate lines and no Markdown fences.\n\n" + guide
        )
        # Match upstream post_vllm.py label normalization
        normalized = re.sub(r"<Figure\s+(\d+)>", r"<Picture \1>", raw)
        has_zh = bool(re.search(r"[\u3400-\u9fff]", normalized))
        names = (
            {"Subject": "主体", "Picture": "图片", "Video": "视频", "Audio": "音频"}
            if has_zh
            else {"Subject": "subject ", "Picture": "image ", "Video": "video ", "Audio": "audio "}
        )
        normalized = re.sub(
            r"<(Subject|Picture|Video|Audio)\s+(\d+)>",
            lambda m: names[m.group(1)] + m.group(2),
            normalized,
        )
        header = f"Target video duration: {float(seconds):.6f} seconds.\n"
        if ref_img_paths:
            header += "Inspect the reference images labeled <Picture N> and use them according to the user's instructions.\n"
        if ref_vid_paths:
            header += "Video frames are sparse samples of their labeled <Video N>; timestamps refer to source time, not target cuts.\n"
        header += (
            "Choose shots that best express the original intent. "
            "Allocate shot durations and cut timing within the target duration according to content and pacing. "
            "Respect explicit shot requests, reference constraints and the guide's transition rules.\n"
            f"{constraints}\n"
            f"Original prompt:\n{normalized}\n"
        )
        content: list[dict] = [{"type": "text", "text": header}]
        for idx, path in enumerate(ref_img_paths, 1):
            label = f"<Picture {idx}>"
            content.append({"type": "text", "text": f"图片{idx} / reference image {idx}: {label}."})
            content.append({"type": "image_url", "image_url": {"url": _encode_image_path(path, 1280)}})
        for idx, path in enumerate(ref_vid_paths, 1):
            label = f"<Video {idx}>"
            content.append({"type": "text", "text": f"视频{idx} / reference video {idx}: {label}."})
            dur, timestamps, frames = _sample_video_frames(path, count=4, max_side=768)
            if frames:
                content.append({"type": "text", "text": f"{label} duration: {dur:.6f}s. Frames follow in source order."})
                for ts, url in zip(timestamps, frames):
                    content.append({"type": "text", "text": f"{label} frame near source time {ts:.6f}s."})
                    content.append({"type": "image_url", "image_url": {"url": url}})
    else:
        first_p = _resolve_input_file(input_dir, first_frame) if first_frame else None
        last_p = _resolve_input_file(input_dir, last_frame) if last_frame else None
        mode = "FL2VA" if (first_p and last_p) else ("I2VA" if first_p else ("L2VA" if last_p else "T2VA"))
        system = (
            f"You enhance prompts for MiniMax H3 video and audio generation ({mode}). "
            "Follow the guide below and return only its three sections in order "
            "(integrated_multimodal_description, overall_soundscape, non_diegetic_music) "
            "with plain-text headers on separate lines and no Markdown fences.\n\n" + guide
        )
        header = (
            f"Mode: {mode}\n"
            f"Target video duration: {float(seconds):.6f} seconds.\n"
            f"{constraints}\n"
            f"Original prompt:\n{raw}\n"
        )
        content = [{"type": "text", "text": header}]
        if first_p:
            content.append({"type": "text", "text": "First frame (start of video):"})
            content.append({"type": "image_url", "image_url": {"url": _encode_image_path(first_p, 1280)}})
        if last_p:
            content.append({"type": "text", "text": "Last frame (end of video):"})
            content.append({"type": "image_url", "image_url": {"url": _encode_image_path(last_p, 1280)}})

    return [
        {"role": "system", "content": system},
        {"role": "user", "content": content},
    ]


def _http_json(url: str, payload: dict | None = None, timeout: int = 10):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Content-Type": "application/json"} if data is not None else {}
    req = urllib.request.Request(url, data=data, headers=headers, method="POST" if data is not None else "GET")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _list_loaded_models(endpoint: str) -> list[str] | None:
    # LM Studio's /v1/models lists every DOWNLOADED model (JIT), so a "match" there skipped our
    # `lms load --context-length` and the request JIT-loaded at 8k. /api/v0 has the real state.
    try:
        data = _http_json(endpoint.rstrip("/") + "/api/v0/models", timeout=3)
        return [m.get("id", "") for m in data.get("data", []) if isinstance(m, dict) and m.get("state") == "loaded"]
    except Exception:
        pass
    try:
        data = _http_json(endpoint.rstrip("/") + "/v1/models", timeout=3)
        return [m.get("id", "") for m in data.get("data", []) if isinstance(m, dict)]
    except Exception:
        return None


def _is_loopback(endpoint: str) -> bool:
    return bool(re.match(r"^https?://(127\.0\.0\.1|localhost)(:\d+)?(/|$)", endpoint.strip(), re.I))


def _free_comfy_vram():
    try:
        import comfy.model_management as mm
        mm.unload_all_models()
        mm.soft_empty_cache()
    except Exception:
        pass


def _detect_lms_endpoint(lms: str | None) -> str | None:
    """Read the active LM Studio server port from `lms status` (e.g. 1234 or 1235)."""
    if not lms:
        return None
    try:
        res = subprocess.run([lms, "status"], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=10)
        text = (res.stdout or "") + "\n" + (res.stderr or "")
        m = re.search(r"Server:\s*ON\s*\(port:\s*(\d+)\)", text, re.I)
        if m:
            return f"http://127.0.0.1:{m.group(1)}"
    except Exception:
        pass
    return None


def get_status(endpoint: str = DEFAULT_ENDPOINT, model: str = DEFAULT_MODEL) -> dict:
    lms = _find_lms()
    loaded = _list_loaded_models(endpoint)
    if loaded is None and _is_loopback(endpoint):
        detected = _detect_lms_endpoint(lms)
        if detected and detected != endpoint:
            endpoint = detected
            loaded = _list_loaded_models(endpoint)
    return {
        "endpoint": endpoint,
        "model": model,
        "serverReachable": loaded is not None,
        "modelLoaded": bool(loaded and any(model.lower() in m.lower() for m in loaded)),
        "lmsInstalled": bool(lms),
        "guidesReady": (GUIDES_DIR / "ref-en.txt").is_file() and (GUIDES_DIR / "base-en.txt").is_file(),
    }


def _strip_thinking(text: str) -> tuple[str, str]:
    reasoning_parts = re.findall(r"<think>(.*?)</think>", text, flags=re.S)
    cleaned = re.sub(r"<think>.*?</think>", "", text, flags=re.S).strip()
    # Strip accidental markdown code fences
    cleaned = re.sub(r"^```[a-zA-Z0-9_-]*\n?", "", cleaned)
    cleaned = re.sub(r"\n?```$", "", cleaned).strip()
    return cleaned, "\n".join(p.strip() for p in reasoning_parts if p.strip())


def enhance_prompt(
    *,
    prompt: str,
    seconds: float,
    input_dir: str,
    speech: str = "only if in direction",
    music: str = "auto",
    first_frame: str | None = None,
    last_frame: str | None = None,
    ref_images: list[str] | None = None,
    ref_videos: list[str] | None = None,
    endpoint: str = DEFAULT_ENDPOINT,
    model: str = DEFAULT_MODEL,
    thinking: bool = False,
    auto_unload: bool = True,
    progress_range: tuple[int, int] = (0, 100),
    extra_user_text: str = "",
) -> dict:
    """Run Qwen 3.8-27B-Ref2VA via LM Studio / OpenAI-compatible server and return enhanced prompt.

    progress_range maps this function's 0-100 progress into a slice of a larger job (video interrogation).
    """
    started = time.perf_counter()
    endpoint = (endpoint or DEFAULT_ENDPOINT).strip().rstrip("/")
    model = (model or DEFAULT_MODEL).strip()
    lo, hi = progress_range
    nested = lo > 0

    def _set_progress(stage, detail, percent, **kw):  # noqa: shadow module helper with range mapping
        if nested and kw.get("active") is False and stage == "Done":
            percent, kw["active"] = hi, True  # caller finishes the overall job
        else:
            percent = lo + percent * (hi - lo) / 100 if percent else (0 if stage == "Failed" else lo)
        globals()["_set_progress"](stage, detail, percent, **kw)

    if not nested:
        _PROGRESS["startedAt"] = int(time.time() * 1000)
    _set_progress("Preparing media", "Encoding references and MiniMax H3 guide…", 8, active=True, endpoint=endpoint, model=model)

    try:
        messages = build_ref2va_messages(
            prompt,
            seconds,
            input_dir=input_dir,
            speech=speech,
            music=music,
            first_frame=first_frame,
            last_frame=last_frame,
            ref_images=ref_images,
            ref_videos=ref_videos,
        )
        if extra_user_text:
            messages[1]["content"].append({"type": "text", "text": extra_user_text})

        lms = _find_lms()
        loaded_by_us = False
        _set_progress("Checking LM Studio", f"Probing {endpoint}…", 18, active=True, endpoint=endpoint, model=model)
        loaded = _list_loaded_models(endpoint)

        # Auto-detect active LM Studio port (e.g. 1235) if configured loopback port isn't listening
        if loaded is None and lms and _is_loopback(endpoint):
            detected = _detect_lms_endpoint(lms)
            if detected:
                endpoint = detected
                loaded = _list_loaded_models(endpoint)

        # Free ComfyUI GPU memory before loading a 27B model on 24 GB VRAM
        if _is_loopback(endpoint):
            _set_progress("Freeing GPU VRAM", "Unloading ComfyUI models for 24 GB headroom…", 26, active=True, endpoint=endpoint, model=model)
            _free_comfy_vram()

        if loaded is None and lms and _is_loopback(endpoint):
            _set_progress("Starting LM Studio", "Launching local LM Studio server…", 34, active=True, endpoint=endpoint, model=model)
            subprocess.run([lms, "server", "start"], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30)
            for _ in range(10):
                time.sleep(0.5)
                detected = _detect_lms_endpoint(lms)
                if detected:
                    endpoint = detected
                loaded = _list_loaded_models(endpoint)
                if loaded is not None:
                    break

        if loaded is None:
            raise RuntimeError(
                f"Cannot reach local LLM server at {endpoint}. Start LM Studio server or check the Ref2VA Endpoint setting."
            )

        matched_model = next((m for m in loaded if model.lower() in m.lower()), None)
        if not matched_model and lms and _is_loopback(endpoint):
            _set_progress("Loading 27B model", f"Loading {model} onto GPU…", 45, active=True, endpoint=endpoint, model=model)
            res = subprocess.run(
                [lms, "load", model, "--gpu", "max", "--context-length", "16384", "--yes"],
                capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=180,
            )
            if res.returncode != 0:
                raise RuntimeError(f"lms load failed: {(res.stderr or res.stdout).strip()[-300:]}")
            loaded_by_us = True
            loaded = _list_loaded_models(endpoint) or []
            matched_model = next((m for m in loaded if model.lower() in m.lower()), model)

        target_model = matched_model or model
        payload = {
            "model": target_model,
            "messages": messages,
            "temperature": 0.7,
            "top_p": 0.8,
            "top_k": 20,
            "max_tokens": 8192,  # the Heretic rewriter reasons even with enable_thinking off (seen 4k reasoning tokens)
            "chat_template_kwargs": {"enable_thinking": bool(thinking)},
        }

        _set_progress("Generating H3 prompt", f"Running {target_model} inference…", 65, active=True, endpoint=endpoint, model=target_model)
        try:
            data = _http_json(endpoint + "/v1/chat/completions", payload=payload, timeout=600)
        except urllib.error.HTTPError as e:
            body = e.read().decode("utf-8", errors="replace")[:400]
            raise RuntimeError(f"LLM server HTTP {e.code}: {body}") from e
        except Exception as e:
            raise RuntimeError(f"LLM request failed: {e}") from e
        finally:
            if auto_unload and lms and _is_loopback(endpoint) and (loaded_by_us or auto_unload):
                _set_progress("Unloading 27B model", "Freeing GPU VRAM for MiniMax H3 render…", 92, active=True, endpoint=endpoint, model=target_model)
                try:
                    subprocess.run([lms, "unload", target_model], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30)
                except Exception:
                    pass

        choice = (data.get("choices") or [{}])[0]
        msg = choice.get("message") or {}
        raw_content = (msg.get("content") or "").strip()
        cleaned, inline_reasoning = _strip_thinking(raw_content)
        if not cleaned and "<think>" in raw_content and "</think>" not in raw_content:
            inline_reasoning = raw_content.replace("<think>", "").strip()
        reasoning = (msg.get("reasoning") or msg.get("reasoning_content") or inline_reasoning or "").strip()
        if not cleaned:
            raise RuntimeError(
                f"Qwen 3.8-27B-Ref2VA returned an empty prompt (finish_reason={choice.get('finish_reason')}, "
                f"reasoning {len(reasoning)} chars, usage={data.get('usage')})"
            )

        ms = int((time.perf_counter() - started) * 1000)
        _set_progress("Done", f"Enhanced in {round(ms / 1000)} s", 100, active=False, endpoint=endpoint, model=target_model)
        return {
            "prompt": cleaned,
            "reasoning": reasoning,
            "model": target_model,
            "ms": ms,
        }
    except Exception as e:
        _set_progress("Failed", str(e)[:180], 0, active=False, endpoint=endpoint, model=model, error=str(e)[:180])
        raise
