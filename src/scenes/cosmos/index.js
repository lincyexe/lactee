// Scene `cosmos`: the beginning of the Universe (`begin`) and the first star (`dawn`).
import * as THREE from 'three';
import { createBegin } from './begin.js';
import { createDawn } from './dawn.js';

export async function create(ctx) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 200);
  const target = new THREE.Vector3();

  const [begin, dawn] = await Promise.all([createBegin(ctx), Promise.resolve(createDawn(ctx))]);
  scene.add(begin.group, dawn.group);

  const look = { exposure: 1.0, bloom: 0.55, spread: 0.72, vignette: 0.28, saturation: 1.06, grain: 0.018 };
  let activeShot = 'begin';

  return {
    scene,
    camera,
    target,
    shots: ['begin', 'dawn'],
    msaa: false,
    look,
    update(frame) {
      activeShot = frame.shot === 'dawn' ? 'dawn' : 'begin';
      const isBegin = activeShot === 'begin';
      begin.group.visible = isBegin;
      dawn.group.visible = !isBegin;

      const showBeginVol = isBegin && frame.p > 0.18;
      begin.volume.enabled = showBeginVol;
      begin.volume.mesh.visible = showBeginVol;
      dawn.volume.enabled = !isBegin;
      dawn.volume.mesh.visible = !isBegin;

      if (isBegin) {
        begin.update(camera, target, frame, look);
      } else {
        dawn.update(camera, target, frame, look);
      }
    },
    // Runs after engine.aim() so camera matrices (with lens shift and orbit) are final
    prerender() {
      if (activeShot === 'begin') begin.syncCamera(camera);
    },
    anchors(frame) {
      if (frame.shot === 'dawn') {
        return [{ id: 'first', at: dawn.firstPos, show: dawn.anchorShow(frame.p) }];
      }
      return [];
    },
  };
}
