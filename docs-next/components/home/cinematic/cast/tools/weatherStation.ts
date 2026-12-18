/**
 * The weather tool: a small brass weather station on a walnut base. A short pole, a compass cross with N/E/S/W letters,
 * a weather vane (arrow and tail), and a cup anemometer on top. Only while the tool works do the cups spin and the vane
 * swing; at rest both stand still. A small fill light in front keeps the vane and the letters from going dark against
 * the warm light behind.
 */
import {
  BoxGeometry,
  CanvasTexture,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  Mesh,
  PlaneGeometry,
  PointLight,
  Shape,
  SphereGeometry,
  TorusGeometry,
} from 'three';
import { brass, walnut } from '../../look/finishes';
import type { Materials } from '../../look/materials';
import { SERIF } from '../../look/paper';
import type { DeskObject } from './registry';

/** Heights on the pole. */
const BASE_H = 0.1;
const COMPASS_Y = 0.62;
const VANE_Y = 0.8;
const CUPS_Y = 1.0;
/** The compass cross's turn on the pole: off square, so E and W read and N and S show at an angle. */
const TURN = Math.PI / 4 + 0.25;

function letterMask(letter: string): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const pen = canvas.getContext('2d')!;
  pen.fillStyle = '#000';
  pen.fillRect(0, 0, 128, 128);
  pen.fillStyle = '#fff';
  pen.font = `900 112px ${SERIF}`;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillText(letter, 64, 70);
  return new CanvasTexture(canvas);
}

export function weatherStation(kit: Materials): DeskObject {
  const body = new Group();
  const metal = brass(kit);
  /* the vane and the letters catch a little light of their own, so they read against the warm light behind */
  const lit = kit.skin('#d8ad62', { metalness: 1, roughness: 0.22, clearcoat: 0.3, envMapIntensity: 5, emissive: '#6b4a14', emissiveIntensity: 0.45 });

  /* the walnut base: a stepped block with a brass plate and four brass feet */
  kit.part(body, new BoxGeometry(0.46, 0.06, 0.46), walnut(kit, '#9a6b4a', 0.3, 0.3), [0, 0.04, 0]);
  kit.part(body, new BoxGeometry(0.38, 0.04, 0.38), walnut(kit, '#b07a54', 0.3, 0.3), [0, 0.09, 0]);
  kit.part(body, new CylinderGeometry(0.1, 0.12, 0.018, 48), metal, [0, BASE_H + 0.012, 0]);
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) kit.part(body, new SphereGeometry(0.022, 16, 12), metal, [x * 0.2, 0.012, z * 0.2]);

  /* the pole, with collars */
  kit.part(body, new CylinderGeometry(0.016, 0.022, CUPS_Y - BASE_H, 24), metal, [0, (CUPS_Y + BASE_H) / 2, 0]);
  for (const y of [BASE_H + 0.03, COMPASS_Y, VANE_Y - 0.05]) kit.part(body, new CylinderGeometry(0.03, 0.03, 0.022, 24), metal, [0, y, 0]);
  kit.part(body, new SphereGeometry(0.032, 24, 16), metal, [0, COMPASS_Y, 0]);

  /* the compass cross: four arms, a letter at each end, in the plane of its arm */
  const compass = new Group();
  compass.position.y = COMPASS_Y;
  /* turned a quarter off the front, so all four letters read from the film's camera */
  compass.rotation.y = TURN;
  body.add(compass);
  const dirs: [string, number][] = [['N', Math.PI], ['E', Math.PI / 2], ['S', 0], ['W', -Math.PI / 2]];
  for (const [letter, a] of dirs) {
    const arm = new Group();
    arm.rotation.y = a;
    compass.add(arm);
    kit.part(arm, new CylinderGeometry(0.007, 0.007, 0.2, 12), metal, [0, 0, 0.1]).rotation.x = Math.PI / 2;
    kit.part(arm, new SphereGeometry(0.012, 12, 10), metal, [0, 0, 0.2]);
    const map = kit.keep(letterMask(letter));
    const plate = new Mesh(kit.keep(new PlaneGeometry(0.11, 0.11)), kit.skin('#e0b56a', { metalness: 1, roughness: 0.22, alphaMap: map, alphaTest: 0.5, side: DoubleSide, envMapIntensity: 5, emissive: '#8a6420', emissiveIntensity: 0.9 }));
    plate.position.set(0, 0.0, 0.25);
    /* the letter stands in the vertical plane of its arm, its face to the front of the table, so none reads mirrored */
    const turn = a + TURN;
    plate.rotation.y = -Math.sin(turn) >= 0 ? Math.PI / 2 : -Math.PI / 2;
    plate.castShadow = true;
    arm.add(plate);
  }

  /* the vane: an arrow on a rod, a broad tail, turning round the pole */
  const vane = new Group();
  vane.position.y = VANE_Y;
  body.add(vane);
  kit.part(vane, new CylinderGeometry(0.008, 0.008, 0.52, 12), lit, [0, 0, 0]).rotation.z = Math.PI / 2;
  const head = kit.part(vane, new ConeGeometry(0.045, 0.1, 4), lit, [0.3, 0, 0]);
  head.rotation.z = -Math.PI / 2;
  head.scale.set(1, 1, 0.25);
  const tail = new Shape();
  tail.moveTo(0, 0);
  tail.lineTo(-0.05, 0.075);
  tail.lineTo(-0.17, 0.09);
  tail.lineTo(-0.13, 0.0);
  tail.lineTo(-0.17, -0.09);
  tail.lineTo(-0.05, -0.075);
  tail.closePath();
  const fin = kit.part(vane, new ExtrudeGeometry(tail, { depth: 0.006, bevelEnabled: false }), lit, [-0.12, 0, -0.003]);
  fin.castShadow = true;
  kit.part(vane, new SphereGeometry(0.026, 20, 14), metal);

  /* the anemometer: a hub on top, three arms, a hemispherical cup at each */
  const rotor = new Group();
  rotor.position.y = CUPS_Y + 0.03;
  body.add(rotor);
  kit.part(rotor, new CylinderGeometry(0.03, 0.036, 0.05, 24), metal);
  kit.part(rotor, new SphereGeometry(0.03, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), metal, [0, 0.025, 0]);
  const cupGeo = kit.keep(new SphereGeometry(0.066, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2));
  const cupSkin = kit.skin('#d8ad62', { metalness: 1, roughness: 0.2, side: DoubleSide, envMapIntensity: 5 });
  const rim = kit.keep(new TorusGeometry(0.066, 0.0045, 8, 40));
  const ARM = 0.2;
  for (let i = 0; i < 3; i++) {
    const arm = new Group();
    arm.rotation.y = (i * Math.PI * 2) / 3;
    rotor.add(arm);
    kit.part(arm, new CylinderGeometry(0.006, 0.006, ARM, 10), metal, [ARM / 2, 0, 0]).rotation.z = Math.PI / 2;
    /* the cup opens sideways, all three the same way round, so the wind pushes them round */
    const cup = new Group();
    cup.position.set(ARM + 0.03, 0, 0);
    cup.rotation.x = -Math.PI / 2;
    arm.add(cup);
    const shell = new Mesh(cupGeo, cupSkin);
    shell.castShadow = true;
    cup.add(shell);
    const lip = new Mesh(rim, metal);
    lip.rotation.x = Math.PI / 2;
    cup.add(lip);
  }
  /* a faint brass blur that shows while the cups spin fast */
  const blur = new Mesh(kit.keep(new TorusGeometry(ARM + 0.03, 0.05, 6, 64)), kit.skin('#d8ad62', { metalness: 0.6, roughness: 0.5, transparent: true, opacity: 0, depthWrite: false }));
  blur.rotation.x = Math.PI / 2;
  blur.scale.set(1, 1, 0.35);
  blur.castShadow = false;
  rotor.add(blur);

  /* the fill: a small warm light in front, low enough to reach the vane and the letters, too faint to show on the table */
  const fill = new PointLight('#ffe9cc', 1.1, 1.5, 1.6);
  fill.position.set(0.15, VANE_Y + 0.05, 0.55);
  body.add(fill);

  body.scale.setScalar(0.95);
  return {
    body,
    lies: false,
    work(much, clock, worked) {
      /* three cups: a third of a turn looks the same, so the clock's part winds back unseen as the work stops */
      rotor.rotation.y = 0.578 - worked * 70 - much * ((clock * 9) % ((Math.PI * 2) / 3));
      (blur.material as { opacity: number }).opacity = 0.18 * much;
      vane.rotation.y = 0.35 + much * 0.5 * Math.sin(clock * 1.3 + worked * 9);
    },
  };
}

