"""Self-check for the /video/ routes without starting ComfyUI.

  python tests/test_routes.py                      run the checks
  python tests/test_routes.py --serve 8199 OUTDIR  serve the routes standalone (library in a temp dir,
                                                   files from OUTDIR) for `VIDEO_API_TARGET` in dev
"""
import asyncio
import importlib.util
import os
import sys
import tempfile
import types

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TMP = tempfile.mkdtemp(prefix="video_studio_test_")


def load_package(routes, output_dir):
    # stand-ins for ComfyUI's modules: only what the package touches
    server = types.ModuleType("server")
    server.PromptServer = types.SimpleNamespace(instance=types.SimpleNamespace(routes=routes))
    fp = types.ModuleType("folder_paths")
    fp.get_user_directory = lambda: os.path.join(TMP, "user")
    fp.get_output_directory = lambda: output_dir
    sys.modules.update({"server": server, "folder_paths": fp})
    spec = importlib.util.spec_from_file_location("video_studio", os.path.join(HERE, "__init__.py"), submodule_search_locations=[HERE])
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


async def main():
    routes = web.RouteTableDef()
    out = os.path.join(TMP, "output")
    mod = load_package(routes, out)
    assert mod.WEB_DIRECTORY == "./web"
    app = web.Application()
    app.add_routes(routes)
    async with TestClient(TestServer(app)) as c:
        r = await c.get("/video", allow_redirects=False)
        assert r.status == 302 and r.headers["Location"] == "/video/"
        assert (await (await c.get("/video/api/info")).json())["outputRoot"] == "video_studio"
        assert (await (await c.get("/video/api/library")).json()) == {"clips": []}
        assert (await c.put("/video/api/clip/bad id!", json={})).status in (400, 404)

        os.makedirs(os.path.join(out, "video_studio"))
        mine = os.path.join(out, "video_studio", "clip_00001_.mp4")
        open(mine, "wb").write(b"x")
        outside = os.path.join(out, "other.mp4")
        open(outside, "wb").write(b"x")
        a = {"title": "A", "video": {"filename": "clip_00001_.mp4", "subfolder": "video_studio", "type": "output"}}
        b = {"title": "B", "video": {"filename": "../other.mp4", "subfolder": "video_studio", "type": "output"}}
        assert (await c.put("/video/api/clip/a", json=a)).status == 200
        assert (await c.put("/video/api/clip/b", json=b)).status == 200
        lib = (await (await c.get("/video/api/library")).json())["clips"]
        assert [x["id"] for x in lib] == ["b", "a"]
        # update keeps place and createdAt
        created = lib[1]["createdAt"]
        await c.put("/video/api/clip/a", json={**a, "favorite": True})
        lib = (await (await c.get("/video/api/library")).json())["clips"]
        assert [x["id"] for x in lib] == ["b", "a"] and lib[1]["favorite"] and lib[1]["createdAt"] == created

        r = await (await c.delete("/video/api/clip/a")).json()
        assert r["filesMovedToTrash"] == 1 and not os.path.exists(mine)
        # a path escaping the studio folder is never touched
        r = await (await c.delete("/video/api/clip/b")).json()
        assert r["filesMovedToTrash"] == 0 and os.path.exists(outside)
        assert (await c.delete("/video/api/clip/zzz")).status == 404

        # Ref2VA status, progress & validation routes
        st = await (await c.get("/video/api/ref2va/status")).json()
        assert st["guidesReady"] is True and "endpoint" in st
        pr = await (await c.get("/video/api/ref2va/progress")).json()
        assert pr["active"] is False and "stage" in pr and "percent" in pr
        assert (await c.post("/video/api/enhance-ref2va", json={"prompt": ""})).status == 400
        # Pure message builder works for base T2VA and Ref2VA modes
        msgs = mod.ref2va_enhancer.build_ref2va_messages(
            "A rainy alley at dusk", 5, input_dir=TMP, speech="no speech", music="N/A"
        )
        assert len(msgs) == 2 and "integrated_multimodal_description" in msgs[0]["content"]
        assert "STRICTLY NO speech" in msgs[1]["content"][0]["text"]
    print("video studio routes: ok")


def serve(port, output_dir):
    routes = web.RouteTableDef()
    load_package(routes, output_dir)
    app = web.Application()
    app.add_routes(routes)
    print(f"serving /video/api on :{port}, library in {TMP}")
    web.run_app(app, host="127.0.0.1", port=port)


if __name__ == "__main__":
    if "--serve" in sys.argv:
        i = sys.argv.index("--serve")
        serve(int(sys.argv[i + 1]), sys.argv[i + 2])
    else:
        asyncio.run(main())
