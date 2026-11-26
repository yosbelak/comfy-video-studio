import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

// Dev server proxies ComfyUI (and this node's /video/api routes) so the browser talks to one origin.
// ComfyUI 403s loopback requests whose Origin differs from Host, so Origin is stripped.
const COMFY_ROUTES = ['/prompt', '/queue', '/history', '/interrupt', '/object_info', '/view', '/upload', '/system_stats', '/free', '/ws', '/video/api'];

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const target = env.COMFY_TARGET || 'http://127.0.0.1:8188';
  // VIDEO_API_TARGET: run the package's routes standalone while ComfyUI hasn't loaded the node yet
  const apiTarget = env.VIDEO_API_TARGET || target;
  const proxy = Object.fromEntries(
    COMFY_ROUTES.map((route) => [
      route,
      {
        target: route === '/video/api' ? apiTarget : target,
        changeOrigin: true,
        ws: route === '/ws',
        configure: (p: any) => {
          p.on('proxyReq', (req: any) => req.removeHeader('origin'));
          p.on('proxyReqWs', (req: any) => req.removeHeader('origin'));
        },
      },
    ]),
  );
  return {
    base: './',
    define: { __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? 'dev') },
    plugins: [react(), tailwindcss()],
    resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
    server: { port: 5192, strictPort: true, proxy },
    preview: { port: 5192, proxy },
    build: { chunkSizeWarningLimit: 1200 },
  };
});
