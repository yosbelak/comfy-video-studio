# Comfy Video Studio (ComfyUI node)

A MiniMax H3 audio+video studio served by ComfyUI at `/video/`.

- Open `http://127.0.0.1:8188/video/`, or **Extensions → Open Video Studio**.
- The clip library is kept in `ComfyUI/user/video_studio/library.json`; videos go to `output/video_studio/`, and deleted ones move to `output/video_studio/.trash/`.
- Needs the core MiniMax H3 nodes, [ComfyUI-Pixaroma](https://gitlab.com/pixaroma/ComfyUI-Pixaroma) (Free VRAM), an H3 video checkpoint, the H3 text encoder and the H3 video and audio VAEs. RIFE (`rife_v4.26.safetensors`) is optional.

Source and docs: see the repository README.
