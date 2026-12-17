/**
 * The tools: every tool the run registered sits at the table's edge, each its own small character, asleep. By default
 * every registered tool is offered to the model on each call, so all of them are here the whole time. Only a tool the
 * framework brings a call to wakes up: it rises, takes the call, answers, and falls back asleep. A tool nobody calls
 * sleeps through the whole film.
 */
import { BoxGeometry, ConeGeometry, CylinderGeometry, Group, SphereGeometry, TorusGeometry, type Object3D, type Sprite } from 'three';
import { Card } from './card';
import { say } from './ink';
import { hash } from './math';
import type { Kit } from './kit';

type Build = (kit: Kit, body: Object3D) => { eyes: readonly [number, number, number]; gap: number; tone: string };

/** Each registered tool's own look, by its name. A name not here gets a plain rounded one in its own colour. */
const LOOKS: Record<string, Build> = {
  weather: (kit, body) => {
    kit.part(body, new SphereGeometry(0.13, 32, 24), kit.skin('#7fb5ee', { sheen: 0.5, sheenColor: '#d6ecff' }), [0, 0.13, 0], [1, 0.92, 1]);
    const sun = kit.skin('#ffc44d', { emissive: '#ffb020', emissiveIntensity: 0.9 });
    kit.part(body, new SphereGeometry(0.05, 16, 12), sun, [0.07, 0.29, -0.04]);
    const cloud = kit.skin('#f7f7fb', { roughness: 0.6 });
    for (const [x, y, r] of [[-0.06, 0.27, 0.05], [0, 0.29, 0.062], [0.06, 0.265, 0.045]] as const) kit.part(body, new SphereGeometry(r, 16, 12), cloud, [x, y, 0.01]);
    return { eyes: [0, 0.15, 0.115], gap: 0.042, tone: '#7fb5ee' };
  },
  search: (kit, body) => {
    kit.part(body, new SphereGeometry(0.12, 32, 24), kit.skin('#5ccfa2'), [0, 0.12, 0]);
    const rim = kit.skin('#c9ccd6', { metalness: 0.9, roughness: 0.25 });
    kit.part(body, new TorusGeometry(0.05, 0.009, 8, 28), rim, [0.042, 0.14, 0.115]);
    kit.part(body, new CylinderGeometry(0.008, 0.008, 0.09, 8), rim, [0.1, 0.07, 0.11]).rotation.z = 0.7;
    return { eyes: [0, 0.14, 0.105], gap: 0.042, tone: '#5ccfa2' };
  },
  files: (kit, body) => {
    kit.part(body, new BoxGeometry(0.24, 0.2, 0.18), kit.skin('#ee9f45'), [0, 0.1, 0]);
    const dark = kit.skin('#6b3d12', { roughness: 0.6 });
    kit.part(body, new BoxGeometry(0.2, 0.008, 0.004), dark, [0, 0.085, 0.091]);
    kit.part(body, new BoxGeometry(0.05, 0.014, 0.012), kit.skin('#d9d9df', { metalness: 0.9, roughness: 0.3 }), [0, 0.055, 0.094]);
    return { eyes: [0, 0.15, 0.092], gap: 0.045, tone: '#ee9f45' };
  },
  calendar: (kit, body) => {
    kit.part(body, new BoxGeometry(0.22, 0.2, 0.12), kit.skin('#f1eee6'), [0, 0.1, 0]);
    kit.part(body, new BoxGeometry(0.222, 0.05, 0.122), kit.skin('#e5484d'), [0, 0.19, 0]);
    const ring = kit.skin('#c9ccd6', { metalness: 0.9, roughness: 0.25 });
    for (const x of [-0.05, 0.05]) kit.part(body, new TorusGeometry(0.018, 0.005, 6, 16), ring, [x, 0.225, 0]);
    return { eyes: [0, 0.11, 0.062], gap: 0.045, tone: '#e5484d' };
  },
  notes: (kit, body) => {
    kit.part(body, new BoxGeometry(0.17, 0.23, 0.06), kit.skin('#ffe27a'), [0, 0.115, 0]);
    const coil = kit.skin('#c9ccd6', { metalness: 0.9, roughness: 0.25 });
    for (const x of [-0.05, -0.017, 0.017, 0.05]) kit.part(body, new TorusGeometry(0.012, 0.0035, 6, 12), coil, [x, 0.232, 0]);
    const pencil = new Group();
    pencil.position.set(0.11, 0.1, 0.01);
    pencil.rotation.z = -0.25;
    body.add(pencil);
    kit.part(pencil, new CylinderGeometry(0.01, 0.01, 0.16, 8), kit.skin('#2f6fd6'));
    kit.part(pencil, new ConeGeometry(0.01, 0.03, 8), kit.skin('#f2d3a8'), [0, -0.095, 0]).rotation.z = Math.PI;
    return { eyes: [0, 0.14, 0.032], gap: 0.04, tone: '#ffe27a' };
  },
};

const plain: (name: string) => Build = (name) => (kit, body) => {
  const tone = `hsl(${Math.round(hash(name.length * 7 + name.charCodeAt(0)) * 360)}, 55%, 62%)`;
  kit.part(body, new SphereGeometry(0.12, 28, 20), kit.skin(tone), [0, 0.12, 0]);
  return { eyes: [0, 0.14, 0.105], gap: 0.042, tone };
};

/** A sleeper's "z": a small letter that drifts up and fades, drawn under every card that says something. */
const zed = () => {
  const z = new Card(0.12, 0.12, (pen) => {
    say(pen, 'z', 0.06, 0.06, 0.1, '#dfe8ff', 800, { align: 'center', italic: true });
  });
  z.renderOrder = 15;
  return z;
};

export class ToolFigure extends Group {
  readonly tone: string;
  private readonly body = new Group();
  private readonly eyes;
  private readonly zs: Card[] = [zed(), zed()];
  private readonly halo: Sprite;
  private readonly phase: number;

  constructor(kit: Kit, readonly name: string) {
    super();
    this.add(this.body);
    const look = (LOOKS[name] ?? plain(name))(kit, this.body);
    this.tone = look.tone;
    this.eyes = kit.eyes(this.body, look.eyes, look.gap, 0.016);
    this.halo = kit.glow(look.tone, 0.7, 0);
    this.halo.position.y = 0.05;
    this.add(this.halo);
    for (const z of this.zs) this.add(z);
    this.phase = hash(name.length + name.charCodeAt(0)) * 6;
  }

  /** `awake` 0 asleep, 1 up and working; `shown` how far the set has risen. */
  draw(clock: number, awake: number, shown: number) {
    const breath = Math.sin(clock * 1.5 + this.phase);
    this.body.position.y = awake * 0.16;
    this.body.scale.set(1 + awake * 0.12, (1 + awake * 0.12) * (1 + breath * 0.025 * (1 - awake)), 1 + awake * 0.12);
    this.body.rotation.z = (1 - awake) * 0.1 + Math.sin(clock * 3) * 0.04 * awake;
    this.eyes.set(awake);
    this.halo.material.opacity = awake * 0.55 * shown;
    this.zs.forEach((z, i) => {
      const k = (clock * 0.32 + this.phase + i * 0.5) % 1;
      z.position.set(0.12 + k * 0.1, 0.3 + k * 0.22, 0);
      z.show((1 - awake) * shown * Math.sin(k * Math.PI) * 0.9, false);
      z.scale.setScalar(0.7 + k * 0.5);
    });
  }

  /** The words that turn to the camera. */
  get cards(): readonly Card[] {
    return this.zs;
  }
}
