import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { renderStory } from './src/story/render.js';

const root = import.meta.dirname;
const SITE = process.env.SITE_URL ?? 'https://lactee.pages.dev/'; // social networks want full addresses

// The list of scenes is a glob: refresh it when a new scene folder appears (hot reload is off).
const sceneList = {
  name: 'scene-list',
  configureServer({ watcher, moduleGraph }) {
    watcher.on('add', (file) => {
      if (!/scenes\/[^/]+\/index\.js$/.test(file)) return;
      for (const m of moduleGraph.getModulesByFile(resolve(root, 'src/scenes/index.js')) ?? []) moduleGraph.invalidateModule(m);
    });
  },
};

// The words of the story are in the page itself: readable without JavaScript, and by search engines.
const story = {
  name: 'story',
  transformIndexHtml: (html) => html.replace('<!--story-->', renderStory('fr')).replaceAll('%SITE%', SITE),
};

// The page of wrong addresses is shown at any depth (/a/b/c): it needs addresses that start from the root.
const lost = { name: 'lost', transformIndexHtml: { order: 'post', handler: (html, { path }) => (path.endsWith('/404.html') ? html.replaceAll('="./', '="/') : html) } };

export default defineConfig({
  base: './',
  plugins: [sceneList, story, lost],
  server: { host: '127.0.0.1', port: 8470, strictPort: true, hmr: false, watch: { ignored: ['**/.review/**', '**/raw/**'] } },
  preview: { host: '127.0.0.1', port: 8471, strictPort: true },
  optimizeDeps: { include: ['three'] },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
    rollupOptions: { input: { main: resolve(root, 'index.html'), lost: resolve(root, '404.html') } },
  },
});
