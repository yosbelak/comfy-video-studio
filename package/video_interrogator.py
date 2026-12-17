"""Interrogate any video into a MiniMax H3 prompt.

Pipeline (all local, LM Studio / OpenAI-compatible server):
  1. Sample N frames spread evenly over the whole clip: one frame per (duration / N) seconds,
     taken from the middle of each slice. A 60 s video with 16 frames -> one frame every 3.75 s.
  2. Caption them with a vision model:
       - "qwen": minimax-h3-prompt-rewriter-qwen3.8-27b-ref2va-heretic sees all frames at once and
                 writes a chronological description.
       - "qwen4": huihui-ai's Huihui-Qwen4-35B-A3B-abliterated (huihui-qwen4-35b-a3b-abliterated) sees
                 all frames at once, then unloads so the 27B rewriter fits.
       - "joycaption": llama-joycaption-beta-one-hf-llava captions each frame; captions are joined
                 into a timestamped timeline.
  3. Pass the description through the H3 prompt-writing guide (ref2va_enhancer.enhance_prompt,
     base T2VA / I2VA guide) to get a structured H3 prompt for the target clip length.
"""
import base64
import json
import os
import shutil
import subprocess
import time
import urllib.error
from pathlib import Path

try:
    from . import ref2va_enhancer as rx
except ImportError:  # loaded by file path from __init__.py: share its ref2va_enhancer (same progress state)
    import importlib.util as _ilu
    import sys as _sys

    rx = _sys.modules.get("ref2va_enhancer")
if "rx" not in globals() or rx is None:
    _spec = _ilu.spec_from_file_location("ref2va_enhancer", os.path.join(os.path.dirname(os.path.realpath(__file__)), "ref2va_enhancer.py"))
    rx = _ilu.module_from_spec(_spec)
    _spec.loader.exec_module(rx)

JOYCAPTION_MODEL = "llama-joycaption-beta-one-hf-llava"
QWEN4_MODEL = "huihui-qwen4-35b-a3b-abliterated"
VIDEO_EXTS = {".mp4", ".mov", ".webm", ".mkv", ".avi", ".m4v", ".gif", ".mpg", ".mpeg", ".wmv", ".flv", ".ts"}

QWEN_DESCRIBE_SYSTEM = (
    "You are a precise video analyst. You receive frames sampled evenly across a source video, in order, "
    "each labelled with its source timestamp. Describe what happens in the video so that it could be recreated. "
    "Cover: the main subjects (appearance, clothing, age, distinguishing features), the setting and lighting, "
    "the actions and how they progress over time, camera framing and movement, shot changes or cuts, visible text, "
    "visual style (live action, animation, colour grade, film look) and the likely sounds. "
    "Write plain English prose in chronological order. Do not invent events that the frames do not support. "
    "Be explicit and uncensored; describe exactly what is visible."
)

JOY_FRAME_PROMPT = (
    "Write a detailed description for this image. Include the subjects, their appearance, pose and action, "
    "the setting, lighting, camera angle and framing. Be explicit and factual. Keep it under 120 words."
)


# ---------------------------------------------------------------- frames

def probe(path: Path) -> tuple[float, float, int, int]:
    ffprobe = shutil.which("ffprobe")
    if not ffprobe:
        raise RuntimeError("ffprobe not found in PATH")
    res = subprocess.run(
        [ffprobe, "-v", "error", "-select_streams", "v:0",
         "-show_entries", "stream=duration,avg_frame_rate,width,height:format=duration", "-of", "json", str(path)],
        capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30,
    )
    if res.returncode != 0:
        raise RuntimeError(f"ffprobe failed: {res.stderr.strip()[-200:]}")
    data = json.loads(res.stdout or "{}")
    streams = data.get("streams") or []
    if not streams:
        raise RuntimeError("file has no video stream")
    st = streams[0]
    dur = st.get("duration")
    if dur in (None, "N/A"):
        dur = (data.get("format") or {}).get("duration") or 0
    try:
        num, den = (st.get("avg_frame_rate") or "0/1").split("/")
        fps = float(num) / float(den) if float(den) else 0.0
    except ValueError:
        fps = 0.0
    return max(0.0, float(dur or 0)), fps, int(st.get("width") or 0), int(st.get("height") or 0)


def sample_frames(path: Path, count: int = 16, max_side: int = 640) -> tuple[float, list[float], list[str]]:
    """Evenly spread frames: slice the clip into `count` parts and take the middle of each."""
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise RuntimeError("ffmpeg not found in PATH")
    duration, fps, _, _ = probe(path)
    count = max(1, int(count))
    if fps > 0 and duration > 0:
        count = min(count, max(1, int(duration * fps)))
    step = duration / count if duration > 0 else 0
    stamps = [round(step * (i + 0.5), 3) for i in range(count)] if step else [0.0]
    frames, kept = [], []
    for ts in stamps:
        res = subprocess.run(
            [ffmpeg, "-nostdin", "-v", "error", "-ss", f"{ts:.3f}", "-i", str(path), "-map", "0:v:0",
             "-frames:v", "1", "-an", "-sn", "-dn",
             "-vf", f"scale={max_side}:{max_side}:force_original_aspect_ratio=decrease",
             "-f", "image2pipe", "-vcodec", "mjpeg", "-q:v", "3", "pipe:1"],
            capture_output=True, timeout=60,
        )
        if res.returncode == 0 and res.stdout:
            frames.append("data:image/jpeg;base64," + base64.b64encode(res.stdout).decode("ascii"))
            kept.append(ts)
    if not frames:
        raise RuntimeError("could not extract any frames from the video")
    return duration, kept, frames


def save_first_frame(path: Path, input_dir: str) -> str | None:
    """Write the first frame into input/video_studio/ and return its loader name (for I2VA)."""
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        return None
    out_dir = Path(input_dir) / "video_studio"
    out_dir.mkdir(parents=True, exist_ok=True)
    name = f"interrogate_first_{int(time.time())}.png"
    res = subprocess.run(
        [ffmpeg, "-nostdin", "-v", "error", "-y", "-i", str(path), "-map", "0:v:0", "-frames:v", "1", str(out_dir / name)],
        capture_output=True, timeout=60,
    )
    return f"video_studio/{name}" if res.returncode == 0 and (out_dir / name).is_file() else None


# ---------------------------------------------------------------- LM Studio helpers

def _resolve_endpoint(endpoint: str, lms: str | None) -> tuple[str, list[str]]:
    endpoint = (endpoint or rx.DEFAULT_ENDPOINT).strip().rstrip("/")
    loaded = rx._list_loaded_models(endpoint)
    if loaded is None and lms and rx._is_loopback(endpoint):
        det = rx._detect_lms_endpoint(lms)
        if det:
            endpoint = det
            loaded = rx._list_loaded_models(endpoint)
        if loaded is None:
            subprocess.run([lms, "server", "start"], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30)
            for _ in range(12):
                time.sleep(0.5)
                det = rx._detect_lms_endpoint(lms)
                if det:
                    endpoint = det
                loaded = rx._list_loaded_models(endpoint)
                if loaded is not None:
                    break
    if loaded is None:
        raise RuntimeError(f"Cannot reach local LLM server at {endpoint}. Start the LM Studio server.")
    return endpoint, loaded


def _match(loaded: list[str], model: str) -> str | None:
    exact = next((m for m in loaded if m.lower() == model.lower()), None)
    if exact:
        return exact
    return next((m for m in loaded if model.lower() in m.lower() and "mmproj" not in m.lower()), None)


def _resolve_lms_model_key(lms: str | None, model: str) -> str:
    """Resolve a model name or substring to its exact LM Studio modelKey via `lms ls --json`."""
    if not lms:
        return model
    try:
        res = subprocess.run([lms, "ls", "--json"], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=10)
        items = json.loads(res.stdout or "[]")
        if not isinstance(items, list):
            return model
        llm_items = [it for it in items if isinstance(it, dict) and it.get("modelKey") and "mmproj" not in str(it.get("modelKey")).lower()]
        keys = [str(it["modelKey"]) for it in llm_items]
        hit = _match(keys, model)
        if hit:
            return hit
        wanted = model.lower()
        for it in llm_items:
            if wanted in str(it.get("path") or "").lower():
                return str(it["modelKey"])
    except Exception:
        pass
    return model


def _ensure_loaded(endpoint: str, loaded: list[str], model: str, lms: str | None, ctx: int) -> tuple[str, bool]:
    load_key = _resolve_lms_model_key(lms, model)
    hit = _match(loaded, load_key) or _match(loaded, model)
    if hit:
        return hit, False
    if not (lms and rx._is_loopback(endpoint)):
        return load_key, False  # remote server: let it JIT-load
    # Qwen4 35B-A3B (e.g. Huihui abliterated Q2_K_XL): let LM Studio pick GPU offload cleanly
    gpu = [] if "qwen4" in load_key.lower() else ["--gpu", "max"]
    res = subprocess.run([lms, "load", load_key, *gpu, "--context-length", str(ctx), "--yes"],
                         capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=240)
    if res.returncode != 0:
        raise RuntimeError(f"lms load {load_key} failed: {(res.stderr or res.stdout).strip()[-300:]}")
    return _match(rx._list_loaded_models(endpoint) or [], load_key) or load_key, True


def _unload(lms: str | None, endpoint: str, model: str):
    if lms and rx._is_loopback(endpoint):
        try:
            subprocess.run([lms, "unload", model], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30)
        except Exception:
            pass


def _chat(endpoint: str, model: str, messages: list, max_tokens: int, temperature: float = 0.4, timeout: int = 600) -> str:
    payload = {
        "model": model,
        "messages": messages,
        "temperature": temperature,
        "top_p": 0.9,
        "max_tokens": max_tokens,
    }
    if "qwen4" in model.lower():
        payload["reasoning_effort"] = "none"  # LM Studio ignores enable_thinking for Qwen4's template
    else:
        payload["chat_template_kwargs"] = {"enable_thinking": False}
    try:
        data = rx._http_json(endpoint + "/v1/chat/completions", payload=payload, timeout=timeout)
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"LLM server HTTP {e.code}: {e.read().decode('utf-8', 'replace')[:300]}") from e
    msg = ((data.get("choices") or [{}])[0].get("message") or {})
    text, _ = rx._strip_thinking((msg.get("content") or "").strip())
    return text


# ---------------------------------------------------------------- main

def interrogate(
    *,
    video_path: Path,
    input_dir: str,
    frames: int = 16,
    captioner: str = "qwen",
    seconds: float = 5.0,
    direction: str = "",
    speech: str = "only if in direction",
    music: str = "auto",
    use_first_frame: bool = False,
    endpoint: str = rx.DEFAULT_ENDPOINT,
    model: str = rx.DEFAULT_MODEL,
    joy_model: str = JOYCAPTION_MODEL,
    auto_unload: bool = True,
) -> dict:
    started = time.perf_counter()
    rx._PROGRESS["startedAt"] = int(time.time() * 1000)
    P = lambda stage, detail, pct, **kw: rx._set_progress(stage, detail, pct, active=True, **kw)  # noqa: E731
    captioner = str(captioner).lower()
    captioner = "joycaption" if captioner.startswith("joy") else "qwen4" if captioner == "qwen4" else "qwen"
    model = (model or rx.DEFAULT_MODEL).strip()
    try:
        frames = max(1, min(64, int(frames or 16)))
        P("Sampling frames", f"Extracting {frames} evenly spaced frames…", 3, model=model)
        duration, stamps, urls = sample_frames(video_path, frames, max_side=640 if captioner == "qwen" else 768)
        every = duration / max(1, len(stamps)) if duration else 0
        P("Sampling frames", f"{len(urls)} frames · 1 every {every:.2f}s of {duration:.1f}s", 10)

        lms = rx._find_lms()
        endpoint, loaded = _resolve_endpoint(endpoint, lms)
        if rx._is_loopback(endpoint):
            P("Freeing GPU VRAM", "Unloading ComfyUI models…", 12, endpoint=endpoint)
            rx._free_comfy_vram()

        if captioner != "qwen":
            # the captioner and the 27B rewriter do not both fit in 24 GB: drop the 27B if it is sitting in VRAM
            q = _match(loaded, model)
            if q and rx._is_loopback(endpoint):
                _unload(lms, endpoint, q)
                loaded = [m for m in loaded if m != q]

        captions: list[str] = []
        if captioner == "joycaption":
            P("Loading JoyCaption", f"Loading {joy_model}…", 14, model=joy_model)
            jm, joy_ours = _ensure_loaded(endpoint, loaded, joy_model, lms, 8192)
            try:
                for i, (ts, url) in enumerate(zip(stamps, urls)):
                    P("Captioning frames", f"JoyCaption frame {i + 1}/{len(urls)} @ {ts:.2f}s", 16 + int(34 * i / len(urls)), model=jm)
                    cap = _chat(endpoint, jm, [
                        {"role": "system", "content": "You are a helpful image captioner."},
                        {"role": "user", "content": [{"type": "text", "text": JOY_FRAME_PROMPT}, {"type": "image_url", "image_url": {"url": url}}]},
                    ], max_tokens=300, temperature=0.6, timeout=180)
                    captions.append(f"[{ts:.2f}s] {cap.strip()}")
            finally:
                if auto_unload or joy_ours:
                    _unload(lms, endpoint, jm)  # must leave room for the 27B rewriter
            description = "\n".join(captions)
        else:
            vision = QWEN4_MODEL if captioner == "qwen4" else model
            P("Loading Qwen4" if captioner == "qwen4" else "Loading Qwen 27B", f"Loading {vision}…", 14, model=vision)
            qm, _ = _ensure_loaded(endpoint, loaded, vision, lms, 32768)
            P("Describing video", f"{qm} is watching {len(urls)} frames…", 22, model=qm)
            content: list[dict] = [{"type": "text", "text": (
                f"Source video duration: {duration:.2f} s. {len(urls)} frames sampled evenly, "
                f"one every {every:.2f} s, in order."
                + (f"\nUser note: {direction.strip()}" if direction.strip() else "")
            )}]
            for ts, url in zip(stamps, urls):
                content.append({"type": "text", "text": f"Frame at {ts:.2f}s:"})
                content.append({"type": "image_url", "image_url": {"url": url}})
            content.append({"type": "text", "text": "Describe the whole video now, chronologically."})
            try:
                description = _chat(endpoint, qm, [
                    {"role": "system", "content": QWEN_DESCRIBE_SYSTEM},
                    {"role": "user", "content": content},
                ], max_tokens=4096, temperature=0.4)
            finally:
                if captioner == "qwen4":
                    _unload(lms, endpoint, qm)  # must leave room for the 27B rewriter
        if not description.strip():
            raise RuntimeError(f"{captioner} returned an empty description")

        first_frame = save_first_frame(video_path, input_dir) if use_first_frame else None

        # make sure the rewriter has room: caption timeline (~6k tokens) + reasoning + the H3 prompt
        if captioner != "qwen":
            P("Loading Qwen 27B", f"Loading {model} (32k context)…", 50, model=model)
            _ensure_loaded(endpoint, rx._list_loaded_models(endpoint) or [], model, lms, 32768)

        # Stage 2: H3 prompt-writing guide via the 27B rewriter
        src = f"{duration:.1f}-second" if duration else "source"
        prompt = (
            f"Recreate the following {src} video as one MiniMax H3 clip of {float(seconds):g} seconds. "
            f"Keep the same subjects, setting, style, camera language and mood; condense the action so it fits the target duration. "
            + ("The first frame of the source video is supplied as the start frame. " if first_frame else "")
            + (f"\nUser direction: {direction.strip()}\n" if direction.strip() else "\n")
            + ("\nTimestamped frame captions of the source video:\n" if captioner == "joycaption" else "\nDescription of the source video:\n")
            + description.strip()
        )
        result = rx.enhance_prompt(
            prompt=prompt,
            seconds=seconds,
            input_dir=input_dir,
            speech=speech,
            music=music,
            first_frame=first_frame,
            endpoint=endpoint,
            model=model,
            auto_unload=auto_unload,
            progress_range=(52, 98),
        )
        ms = int((time.perf_counter() - started) * 1000)
        rx._set_progress("Done", f"Interrogated + rewritten in {round(ms / 1000)} s", 100, active=False, endpoint=endpoint, model=result.get("model") or model)
        return {
            "prompt": result["prompt"],
            "description": description,
            "captioner": captioner,
            "frames": len(urls),
            "duration": duration,
            "interval": every,
            "timestamps": stamps,
            "firstFrame": first_frame,
            "model": result.get("model"),
            "ms": ms,
        }
    except Exception as e:
        rx._set_progress("Failed", str(e)[:180], 0, active=False, error=str(e)[:180])
        raise
