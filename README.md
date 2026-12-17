<div align="center">

<img src="public/favicon.svg" width="88" alt="Comfy Video Studio icon">

# Comfy Video Studio

**A calm, prompt-first video studio for ComfyUI and MiniMax H3.**  
Write a shot, drop frames or subject references, press <kbd>Ctrl</kbd>+<kbd>Enter</kbd>. Video and synchronized audio render together — no node graph required.

<p>
  <img src="https://img.shields.io/badge/ComfyUI-Custom_Node-ffb547?style=flat-square&logo=python&logoColor=1f1300" alt="ComfyUI Custom Node">
  <img src="https://img.shields.io/badge/Engine-MiniMax_H3-ff6b4a?style=flat-square" alt="MiniMax H3">
  <img src="https://img.shields.io/badge/React_19-TypeScript-3178c6?style=flat-square&logo=react&logoColor=white" alt="React 19 + TypeScript">
  <img src="https://img.shields.io/badge/Tailwind_CSS-v4-38bdf8?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS v4">
  <img src="https://img.shields.io/badge/Tested-RTX_3090_24GB-76b900?style=flat-square&logo=nvidia&logoColor=white" alt="RTX 3090 24GB">
</p>

**ComfyUI Custom Node · Desktop · Phones & Tablets**

[Features](#features) · [Enhance & Upscale Presets](#enhance--upscale-presets-rtx-3090-24-gb) · [Screenshots](#screenshots) · [Install](#install) · [Shortcuts](#keyboard-shortcuts) · [Development](#development)

<br>

<img src="docs/screenshots/studio.webp" alt="Comfy Video Studio: a 15-second sunset clip on the stage, its first frame in the setup panel and the rest of the story in the takes rail" width="100%">

<sub>Every clip above was generated in the studio: six 15-second takes at 1344×768, each <b>extended</b> from the last frame of the one before.</sub>

</div>

---

## Features

| | Capability | Details |
| :---: | :--- | :--- |
| **1** | **Every H3 Mode in One View** | Text-to-Video (`T2V`), Image-to-Video (`I2V`), First + Last Frame (`FL2V`), End-on-Frame (`L2V`), and Reference-to-Video (`R2V`) — auto-detected from your inputs. |
| **2** | **References & RefMods** | Anchor identities with up to **9 reference images** (`<Picture 1..9>`) and **3 reference videos** (`<Video 1..3>`), plus up to **8 no-training RefMods** (`models/refmods/`) with per-adapter strength, copies, and master retention. |
| **3** | **Video → H3 & AI Enhance** | Drop any video to interrogate sampled frames into a structured MiniMax H3 prompt (Qwen 27B / Qwen4 35B / JoyCaption), or expand rough ideas via local **Qwen 3.8-27B-Ref2VA** (LM Studio) or ComfyUI VLM. |
| **4** | **Native Audio & Avatar Lip-Sync** | H3 generates dialogue, SFX, and music natively — or attach an **Avatar Audio** track (MP3/WAV/MP4) to lock exact voice/song lip-sync. |
| **5** | **Benchmark-Backed Enhance & Upscale** | One-click presets for **DLSS 5**, **RelayVSR 2×**, **Kandinsky 6.0 VSR 2×**, **FaceRefine Plus** (Track → H3 img2img → Stitch Plus → Flow Lock → Tone Match), and **RIFE ×2 → 48 fps**. |
| **6** | **Speed & VRAM Guards** | Supports **pi-H3 2-step (DWD)**, 8-step Turbo/FastH3 checkpoints, lightx2v 4/8-step, Hyperflow 8-step, and TaoMate 3-step — with automatic **SLA Attention**, **Tiled H3 VAE (512px)**, **Spatial Tiling**, and **Context Windows** to fit 24 GB VRAM. |
| **7** | **Extend & Movie Editor** | Click **Extend** (`E`) to continue any take from its last frame, then sequence clips in the **Movie** tab (`3`) and export one stitched MP4. |
| **8** | **Live Stage, Library & Mobile** | Live REC preview + step progress on the stage, shared multi-device clip library with Favorites/Reuse/Bulk Delete, full keyboard control, and installable phone/tablet layout. |

---

## Enhance & Upscale Presets (RTX 3090 24 GB)

Built directly into the sidebar with measured extra render time on a 5-second `1344×768` clip:

| Preset | Pipeline | Extra Time | Output | Best For |
| :--- | :--- | :---: | :---: | :--- |
| **Off · Native Draft** | Native H3 | `+0s` | `1×` (`768p`) | Iterating prompts, framing, and motion |
| **Quick Polish · DLSS 5** | DLSS 5 1× DLAA (Preset M) | `~15s` | `1×` (`768p`) | Fast skin & edge polish, ~6.5% lower temporal flicker |
| **Fast 2× · RelayVSR** | RelayVSR 2× (1-step int8) | `~20s` | `2×` (`1536p`) | **Daily driver** — fastest crisp 2× upscale |
| **Keeper 4K · Kandinsky 2×** | Kandinsky 6.0 VSR 2× (2-step bf16) | `~75s` | `2×` (`1536p+`) | **Best 2× quality** — top temporal stability & texture |
| **Max Quality · Kandinsky + DLSS 5** | Kandinsky 2× → DLSS 5 Preset M | `~95s` | `2×` (`1536p+`) | Hero / showcase shots with maximum micro-detail |
| **Portrait · FaceRefine + RelayVSR** | FaceRefine Plus (`0.30`) → RelayVSR 2× | `~130s` | `2×` (`1536p`) | Medium/wide & Ref2V shots needing locked facial likeness |

> **RIFE ×2 → 48 fps** can be toggled alongside any preset (`+~8s` at 1×, `+~25s` at 2×).

---

## Screenshots

<p align="center">
  <img src="docs/screenshots/references.webp" alt="References, RefMods, and AI Enhance controls in Comfy Video Studio" width="100%"><br>
  <sub><b>References, RefMods &amp; AI Enhance</b> — anchor subjects with <code>&lt;Picture 1..9&gt;</code>, stack RefMods adapters, and enhance prompts in place.</sub>
</p>

<p align="center">
  <img src="docs/screenshots/movie.webp" alt="Movie Editor tab sequencing clips into an exported MP4" width="100%"><br>
  <sub><b>Movie Editor</b> — sequence takes on a timeline, preview back-to-back, and export one stitched MP4.</sub>
</p>

<table>
  <tr>
    <td width="70%"><img src="docs/screenshots/shortcuts.webp" alt="The keyboard shortcuts overlay"><p align="center"><sub><b>Shortcuts</b> — press <kbd>?</kbd> anywhere</sub></p></td>
    <td width="30%"><img src="docs/screenshots/mobile.webp" alt="Comfy Video Studio on a phone"><p align="center"><sub><b>Phone</b> — responsive stacked studio</sub></p></td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/library.webp" alt="Library grid of generated video clips" width="100%"><br>
  <sub><b>Library</b> — every take stored with its prompt and settings; bulk select &amp; favorite filtering.</sub>
</p>

---

## Install

1. Download `ComfyUI-VideoStudio-v<version>.zip` from Releases (or build from source below).
2. Unzip it into `ComfyUI/custom_nodes/` and restart ComfyUI.
3. Open `http://127.0.0.1:8188/video/`, or click **Extensions → Open Video Studio** in ComfyUI.

Clips are saved to `ComfyUI/output/video_studio/` and indexed in `ComfyUI/user/video_studio/library.json`.

### Requirements

| Component | What You Need |
| :--- | :--- |
| **ComfyUI** | Recent build with core MiniMax H3 nodes (`MiniMaxH3ImageToVideo`, `MiniMaxH3ReferenceToVideo`, `MiniMaxH3SigmaShift`). |
| **Base Models** | An H3 video checkpoint in `diffusion_models/` (default: `10Eros_Max_8stepTurbo_v1.0_hybrid-int8_HQ.safetensors`), text encoder `qwen3vl_32b_minimax_h3_*` in `text_encoders/`, and H3 video & audio VAEs in `vae/`. |
| **VRAM Guard** | [ComfyUI-Pixaroma](https://gitlab.com/pixaroma/ComfyUI-Pixaroma) (`PixaromaFreeVram`) so 5–15s clips decode cleanly inside 24 GB VRAM. |
| **Optional Post-Processing** | `relayvsr_x2_lightx2v_int8_convrot.safetensors` + Flash VAE for **RelayVSR 2×**; **Kandinsky 6.0 VSR 2.0** (`kandinsky-sr/`) for **Kandinsky 2×**; **DLSS 5** nodes; `rife_v4.26.safetensors` for **48 fps**; `yolo26m-face.pt` for **FaceRefine Plus**. |

---

## Keyboard Shortcuts

| Keys | Action |
| :--- | :--- |
| <kbd>Ctrl</kbd>+<kbd>Enter</kbd> | Queue takes (uses the `×1` / `×2` / `×4` picker; works while typing) |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Enter</kbd> · <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>Enter</kbd> | Queue one take · queue four |
| <kbd>Ctrl</kbd>+<kbd>.</kbd> | Cancel the running take |
| <kbd>Space</kbd> · <kbd>←</kbd> <kbd>→</kbd> · <kbd>L</kbd> | Play/pause · previous/next clip · follow live render |
| <kbd>E</kbd> · <kbd>R</kbd> · <kbd>F</kbd> · <kbd>D</kbd> · <kbd>Shift</kbd>+<kbd>Del</kbd> | Extend · reuse settings &amp; seed · favorite · download · delete |
| <kbd>/</kbd> · <kbd>N</kbd> · <kbd>S</kbd> · <kbd>[</kbd> <kbd>]</kbd> · <kbd>T</kbd> | Focus prompt · new seed · next aspect · length −/+ 1s · cycle takes |
| <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> · <kbd>?</kbd> · <kbd>Esc</kbd> | Studio / Library / Movie · shortcuts help · close |

*(On macOS, <kbd>Ctrl</kbd> is <kbd>⌘</kbd>.)*

---

## Development

```bash
npm install
npm run dev        # http://localhost:5192 (proxies ComfyUI on :8188)
npm test           # vitest: graph builder, shortcuts, node classes
npm run build      # tsc -b && vite build
npm run package -- --install ../ComfyUI/custom_nodes
```

- Set `COMFY_TARGET` to proxy a remote ComfyUI instance during development.
- Frontend-only changes go live after copying `dist/` into `ComfyUI/custom_nodes/ComfyUI-VideoStudio/dist` (no ComfyUI restart needed); Python changes in `package/` require a restart.

**Built with** React 19, Vite 8, TypeScript, Tailwind CSS v4, Zustand, and Lucide Icons.
