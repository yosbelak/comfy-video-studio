import { app } from "../../scripts/app.js";

// Adds "Extensions > Open Video Studio" to the ComfyUI menu.
app.registerExtension({
  name: "ComfyVideoStudio.Launcher",
  commands: [
    {
      id: "ComfyVideoStudio.Open",
      label: "Open Video Studio",
      icon: "pi pi-video",
      function: () => window.open(new URL("video/", document.baseURI).href, "_blank"),
    },
  ],
  menuCommands: [{ path: ["Extensions"], commands: ["ComfyVideoStudio.Open"] }],
});
