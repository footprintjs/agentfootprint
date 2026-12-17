/**
 * The laptop on the table: aluminium, a dark keyboard whose Enter key goes down and lights up, and a screen showing
 * the chat (chat.ts). Its screen is where the light comes from.
 */
import { BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3, type MeshPhysicalMaterial } from 'three';
import { SCREEN, chatKey, drawChat, type Chat } from './chat';
import { Easel } from './ink';
import { LAPTOP } from './set';
import type { Kit } from './kit';

const BASE = { w: 1.72, d: 1.18, t: 0.05 } as const;
const TILT = 0.27;
const ENTER = new Vector3(0.62, BASE.t + 0.012, -0.17);

export class Laptop extends Group {
  private readonly screen = new Easel(SCREEN.w, SCREEN.h, 760);
  private readonly display: MeshBasicMaterial;
  private readonly enter: Mesh;
  private readonly enterSkin: MeshPhysicalMaterial;
  private readonly lid = new Group();
  private drawn = '';

  constructor(kit: Kit) {
    super();
    this.position.set(LAPTOP.x, 0, LAPTOP.z);
    this.rotation.y = LAPTOP.turn;
    const shell = kit.skin('#a7a9b0', { metalness: 1, roughness: 0.3, clearcoat: 0, clippingPlanes: [] });
    const dark = kit.skin('#101115', { roughness: 0.7, clearcoat: 0, clippingPlanes: [] });
    kit.part(this, new BoxGeometry(BASE.w, BASE.t, BASE.d), shell, [0, BASE.t / 2, 0]);
    kit.part(this, new BoxGeometry(1.52, 0.004, 0.56), dark, [0, BASE.t + 0.001, -0.14]);
    kit.part(this, new BoxGeometry(0.62, 0.003, 0.34), kit.skin('#8d9097', { metalness: 0.9, roughness: 0.22, clearcoat: 0, clippingPlanes: [] }), [0, BASE.t + 0.001, 0.33]);
    /* the keys: four rows; the long key at the end of the second row is Enter */
    const keys = new InstancedMesh(kit.keep(new BoxGeometry(0.092, 0.014, 0.085)), kit.skin('#1b1c21', { roughness: 0.55, clearcoat: 0.2, clippingPlanes: [] }), 52);
    const place = new Matrix4();
    let n = 0;
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 13; col++) {
        if (row === 1 && col >= 11) continue;
        place.makeTranslation(-0.66 + col * 0.11, BASE.t + 0.009, -0.34 + row * 0.1);
        keys.setMatrixAt(n++, place);
      }
    }
    keys.count = n;
    keys.castShadow = keys.receiveShadow = true;
    this.add(keys);
    this.enterSkin = kit.skin('#1b1c21', { roughness: 0.55, emissive: '#5aa0ff', emissiveIntensity: 0, clippingPlanes: [] });
    this.enter = kit.part(this, new BoxGeometry(0.2, 0.014, 0.085), this.enterSkin, [ENTER.x, ENTER.y, ENTER.z]);
    /* the lid, hinged at the back edge */
    this.lid.position.set(0, BASE.t, -BASE.d / 2);
    this.lid.rotation.x = -TILT;
    this.add(this.lid);
    kit.part(this.lid, new BoxGeometry(BASE.w, 1.12, 0.026), shell, [0, 0.56, -0.013]);
    kit.part(this.lid, new PlaneGeometry(BASE.w - 0.04, 1.08), new MeshBasicMaterial({ color: '#050507' }), [0, 0.56, 0.001]);
    this.display = new MeshBasicMaterial({ map: this.screen.texture, toneMapped: false });
    kit.part(this.lid, new PlaneGeometry(SCREEN.w, SCREEN.h), this.display, [0, 0.57, 0.002]).castShadow = false;
  }

  /** Shows `chat` on the screen at `glow` brightness; `press` is how far Enter is down. */
  draw(chat: Chat, glow: number, press: number) {
    const key = chatKey(chat);
    if (key !== this.drawn) {
      this.drawn = key;
      this.screen.paint((pen) => drawChat(pen, chat));
    }
    this.display.color.setScalar(glow);
    this.enter.position.y = ENTER.y - press * 0.009;
    this.enterSkin.emissiveIntensity = press * 2.5;
  }

  /** The middle of the screen, in the world: where the light leaves from. */
  screenMiddle(): Vector3 {
    return this.lid.localToWorld(new Vector3(0, 0.57, 0.02));
  }

  /** Where the Enter key is, in the world. */
  enterAt(): Vector3 {
    return this.localToWorld(ENTER.clone().setY(ENTER.y + 0.02));
  }

  dispose() {
    this.screen.dispose();
    this.display.dispose();
  }
}
