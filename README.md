<div align="center">

<img src="public/favicon.svg" width="88" alt="Comfy Video Studio icon">

# Comfy Video Studio

**A prompt-first video studio for ComfyUI and MiniMax H3.** Write a shot, drop in a frame if you like, press <kbd>Ctrl</kbd>+<kbd>Enter</kbd>. Picture and sound come out together. No node graph.

**ComfyUI custom node · Desktop · Phones and tablets**

[Install](#install) · [Features](#features) · [Shortcuts](#keyboard-shortcuts) · [Development](#development)

<img src="docs/screenshots/studio.webp" alt="Comfy Video Studio: a 15-second sunset clip on the stage, its first frame in the setup panel and the rest of the story in the takes rail" width="100%">

<sub>Every clip on this page was made in the studio: six 15-second takes at 1344×768, each one <b>extended</b> from the last frame of the one before.</sub>

</div>

## Features

- **Every H3 mode from one screen.** Leave the frames empty for text to video, drop a first frame for image to video, add a last frame to land on it, or use only a last frame. The mode badge updates as you go.
- **References & RefMods.** Switch Inputs to **References** to anchor subjects with up to 9 reference images (`<Picture 1..9>`) and 3 reference videos (`<Video 1..3>`) via `MiniMaxH3ReferenceToVideo`, and stack no-training **RefMods** adapters (`models/refmods/`) with per-adapter strength, copies, and master retention.
- **AI Prompt Enhance & Format H3.** Turn rough shot ideas into structured H3 prompts with a local VLM (`MiniMaxH3AutoPrompt`) or one-click H3 formatting, complete with speech-direction controls.
- **Movie Editor.** Open the **Movie** tab (<kbd>3</kbd>) to sequence clips from your library into a timeline, preview back-to-back, reorder takes, and export one stitched MP4.
- **Sound included.** H3 writes the soundtrack, ambience and dialogue with the picture. Describe the sound and quote the lines; it lip-syncs them.
- **Extend.** One click takes the last frame of a clip and makes it the first frame of the next take, so short clips chain into longer scenes.
- **Live stage.** The running take plays on the stage with a red REC light, sampler previews and a progress bar. Pick any finished clip to watch it instead; press <kbd>L</kbd> to jump back to the live render.
- **Batch queueing.** Queue ×1, ×2 or ×4 takes at once, each with its own seed (or consecutive seeds when the seed is fixed).
- **Aspect + megapixels.** Eight aspect ratios and a 0.24–4 MP slider; 0.98 MP is H3's native 1344×768. A dropped first frame keeps its exact shape.
- **Speed options.** Turbo checkpoints are detected and run at 8 steps. On the base model, pick TaoMate 3-step, lightx2v 4- or 8-step, Hyperflow 8-step, or no speed LoRA with your own step count.
- **LoRA stack, sparse attention, RIFE ×2.** Add any H3 LoRAs, turn on block-sparse attention (about 30–40 % faster at 768p) and interpolate to 48 fps.
- **Shared library.** Clips are stored on the ComfyUI machine, so every device sees the same library. Favorite, reuse settings and seed, download, and delete one clip, a selection, or everything that is not a favorite (deleted files go to a trash folder).
- **Keyboard first.** Queue, cancel, scrub through clips, extend, favorite, resize and more without the mouse. Press <kbd>?</kbd> for the list.
- **Works on phones.** The layout stacks into stage, prompt and takes on a phone, and on iPhone and iPad the page can be added to the home screen.

<p align="center"><img src="docs/screenshots/references.webp" alt="References, RefMods, and AI Enhance controls in Comfy Video Studio" width="100%"><br><sub><b>References, RefMods &amp; AI Enhance</b>: anchor subjects with <code>&lt;Picture 1..9&gt;</code>, stack RefMods adapters, and format or enhance prompts in place.</sub></p>

<p align="center"><img src="docs/screenshots/movie.webp" alt="Movie Editor tab sequencing clips into an exported MP4" width="100%"><br><sub><b>Movie Editor</b>: append takes into a working timeline, preview back-to-back, and export one stitched MP4.</sub></p>

<table>
  <tr>
    <td width="70%"><img src="docs/screenshots/shortcuts.webp" alt="The keyboard shortcuts overlay"><p align="center"><sub><b>Shortcuts</b>: press <kbd>?</kbd> anywhere</sub></p></td>
    <td width="30%"><img src="docs/screenshots/mobile.webp" alt="Comfy Video Studio on a phone"><p align="center"><sub><b>Phone</b>: the same studio, stacked</sub></p></td>
  </tr>
</table>

<p align="center"><img src="docs/screenshots/library.webp" alt="Library grid with the six clips of the story" width="100%"><br><sub><b>Library</b>: every take with its prompt and settings. <b>Select</b> deletes in bulk.</sub></p>

## Install

1. Build the node (see [Development](#development)) or take `ComfyUI-VideoStudio-v<version>.zip` from a release.
2. Unzip it into `ComfyUI/custom_nodes/` and restart ComfyUI.
3. Open `http://127.0.0.1:8188/video/`, or use **Extensions → Open Video Studio** in ComfyUI.

The node has no Python dependencies; it only serves the page and keeps the clip library in `ComfyUI/user/video_studio/library.json`. Videos are saved to `output/video_studio/`.

### What it needs

| | |
| --- | --- |
| **ComfyUI** | A recent build with the core MiniMax H3 nodes (`MiniMaxH3ImageToVideo`, `MiniMaxH3SigmaShift`) and `BlockSparseAttention`. |
| **Custom nodes** | [ComfyUI-Pixaroma](https://gitlab.com/pixaroma/ComfyUI-Pixaroma) for **Free VRAM**, which runs before the text encoder and before the decode so 15-second clips fit in 24 GB. |
| **Models** | An H3 video checkpoint in `diffusion_models/` (default: 10Eros Max 8-step turbo, int8), the H3 text encoder `qwen3vl_32b_minimax_h3_*` in `text_encoders/`, and the H3 video and audio VAEs in `vae/`. Anything else can be picked in **Models & LoRAs**. |
| **Optional** | `rife_v4.26.safetensors` in `frame_interpolation/` for RIFE ×2; H3 speed LoRAs in `loras/H3/` for the base model. |

### How long it takes

On an RTX 3090 with the 10Eros turbo checkpoint: a 5-second 1024×768 take renders in about 2 minutes. The 15-second 1344×768 clips above, with RIFE to 48 fps, took 13–17 minutes each.

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| <kbd>Ctrl</kbd>+<kbd>Enter</kbd> | Queue takes (uses the ×1/×2/×4 picker; works while typing) |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Enter</kbd> · <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>Enter</kbd> | Queue one take · queue four |
| <kbd>Ctrl</kbd>+<kbd>.</kbd> | Cancel the running take |
| <kbd>Space</kbd> · <kbd>←</kbd> <kbd>→</kbd> · <kbd>L</kbd> | Play/pause · previous/next clip · follow the live render |
| <kbd>E</kbd> · <kbd>R</kbd> · <kbd>F</kbd> · <kbd>D</kbd> · <kbd>Shift</kbd>+<kbd>Del</kbd> | Extend · reuse settings and seed · favorite · download · delete |
| <kbd>/</kbd> · <kbd>N</kbd> · <kbd>S</kbd> · <kbd>[</kbd> <kbd>]</kbd> · <kbd>T</kbd> | Prompt · new seed · next aspect · length −/+ 1 s · cycle takes |
| <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> · <kbd>?</kbd> · <kbd>Esc</kbd> | Studio/Library/Movie · all shortcuts · close |

On a Mac, <kbd>Ctrl</kbd> is <kbd>⌘</kbd>.

## Development

```bash
npm install
npm run dev        # http://localhost:5192, proxies ComfyUI on :8188
npm test           # vitest: graph builder, shortcuts, sizing
npm run package -- --install ../ComfyUI/custom_nodes   # build, zip to release/, copy into ComfyUI
```

`COMFY_TARGET` points the dev proxy at another ComfyUI. Web-only changes go live after `npm run package` without restarting ComfyUI; changes to `package/__init__.py` need a restart. `python package/tests/test_routes.py` checks the library routes without ComfyUI.

**How it works:** the page builds ComfyUI API prompts in [`src/lib/graph.ts`](src/lib/graph.ts) and queues them over ComfyUI's own `/prompt` and WebSocket, so there is no workflow file to load. One `MiniMaxH3ImageToVideo` node covers every mode; the frames you drop in decide which inputs are wired.

**Built with** React 19, Vite, TypeScript, Tailwind CSS 4, Zustand and lucide icons. The node side is a small aiohttp route file inside ComfyUI.
