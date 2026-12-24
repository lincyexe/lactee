// Where stars are born (nebula), how they live and die (life).
import * as THREE from 'three';
import { createNebula } from './nebula.js';
import { createLife } from './life.js';

export async function create(ctx) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(40, 1, 0.01, 200), target = new THREE.Vector3();
  const life = await createLife(ctx), nebula = await createNebula(ctx); // one after the other: any call to the graphics card waits for a running compilation
  scene.add(nebula.group, life.group);
  const current = { look: nebula.look };
  return {
    scene, camera, target,
    shots: ['nebula', 'life'],
    get look() { return current.look; },
    update(frame) {
      const one = frame.shot === 'life' ? life : nebula;
      nebula.group.visible = nebula.volume.enabled = one === nebula;
      life.group.visible = one === life;
      if (one === nebula) life.volumes.forEach((v) => { v.enabled = false; });
      one.update(frame, camera, target);
      current.look = one.look;
    },
    anchors: (frame) => (frame.shot === 'life' ? life : nebula).anchors(frame),
    setMass: (m) => life.setMass(Number(m)),
    lifeInfo: () => life.lifeInfo(),
  };
}
