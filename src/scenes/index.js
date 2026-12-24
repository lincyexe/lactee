// Every folder of src/scenes is a scene, loaded on demand: { galaxy: () => import('./galaxy/index.js'), ... }
export const scenes = Object.fromEntries(Object.entries(import.meta.glob('./*/index.js')).map(([path, load]) => [path.split('/')[1], load]));
