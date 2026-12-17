/**
 * The desk's finishes, shared by every object made of them: polished brass, oiled walnut, clear glass, blued steel.
 * Each is made through the kit, so the scene frees it.
 */
import type { MeshPhysicalMaterial } from 'three';
import type { Materials } from './materials';
import { woodTexture } from './wood';

export const brass = (kit: Materials): MeshPhysicalMaterial =>
  kit.skin('#d4a95e', { metalness: 1, roughness: 0.24, clearcoat: 0.3, clearcoatRoughness: 0.2, envMapIntensity: 5 });

/** Walnut, its grain `x` by `y` repeats over the part. */
export const walnut = (kit: Materials, tone = '#7a543c', x = 0.4, y = 0.4): MeshPhysicalMaterial =>
  kit.skin(tone, { map: kit.keep(woodTexture(x, y)), roughness: 0.32, clearcoat: 0.85, clearcoatRoughness: 0.12 });

/** Clear glass: mostly its reflections and a faint body, so no extra render pass is needed. */
export const glass = (kit: Materials, tint = '#f4fbff', opacity = 0.16): MeshPhysicalMaterial =>
  kit.skin(tint, { roughness: 0.03, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 4, transparent: true, opacity, depthWrite: false });

export const steel = (kit: Materials): MeshPhysicalMaterial => kit.skin('#151a26', { metalness: 0.8, roughness: 0.3 });
