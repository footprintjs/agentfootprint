/**
 * The brain's surface, made in the shader so the folds stay smooth at any distance. A height field H(p) (0 on a
 * fold's crown, -1 deep in a groove) pushes the surface in along the grooves, and each pixel takes its normal from
 * H's slope. Most folds are the zero set of warped noise, at a scale that changes over the brain (broader at the
 * front, finer behind). Over them lie the grooves placed by hand: the lateral fissure, up and back from the temple;
 * the central sulcus, from the top of the midline down and forward, with the folds beside it running along it; and,
 * between the hemispheres, the inner faces shaded dark. Wet clearcoat, and a faint violet glow from inside the folds
 * only while the model works. No pictures are downloaded: it is all numbers.
 */
import { Color, MeshPhysicalMaterial } from 'three';
import type { Materials } from '../look/materials';

const SNOISE = /* glsl */ `
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+10.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0);const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy));vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz);vec3 l=1.0-g;vec3 i1=min(g.xyz,l.zxy);vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx;vec3 x2=x0-i2+C.yyy;vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857;vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z);vec4 x_=floor(j*ns.z);vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy;vec4 y=y_*ns.x+ns.yyyy;vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy);vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0;vec4 s1=floor(b1)*2.0+1.0;vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy;vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x);vec3 p1=vec3(a0.zw,h.y);vec3 p2=vec3(a1.xy,h.z);vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x;p1*=norm.y;p2*=norm.z;p3*=norm.w;
  vec4 m=max(0.5-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0);m=m*m;
  return 105.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}`;

/**
 * The cortex. The hemisphere's own coordinates: x out from the midline (mirrored on the left), y up, z to the front.
 */
export const CORTEX = /* glsl */ `
uniform float freq;
float folds(vec3 p){
  float scale = 1.0 + 0.3 * snoise(p * 1.3 + vec3(4.0, 1.0, -2.0)) - 0.18 * p.z;
  vec3 q = p * freq * scale;
  q += 0.7 * vec3(snoise(q*0.45+vec3(1.7,0.0,0.0)), snoise(q*0.45+vec3(0.0,5.2,0.0)), snoise(q*0.45+vec3(0.0,0.0,9.7)));
  float n = abs(snoise(q));
  float g = pow(smoothstep(0.0, 0.55, n), 0.55) - 1.0;
  float fine = 1.0 - smoothstep(0.0, 0.09, abs(snoise(q*1.9+vec3(3.1,-2.0,7.0))));
  return g - 0.07 * fine * smoothstep(0.4, 0.8, n);
}
float H(vec3 p){
  float h = folds(p);
  float out_ = abs(p.x);
  /* the lateral fissure: from the temporal pole up and back, on the outer face */
  float ys = -0.05 - 0.36 * (p.z - 0.12);
  float along = smoothstep(-0.42, -0.12, p.z) * smoothstep(0.56, 0.3, p.z) * smoothstep(0.12, 0.3, out_);
  float lateral = exp(-pow((p.y - ys) / 0.03, 2.0)) * along;
  /* the central sulcus: from the top of the midline down and forward, stopping just above the lateral fissure */
  float zc = 0.15 - 0.42 * p.y + 0.022 * sin(p.y * 31.0) + 0.018 * snoise(p * 6.0 + vec3(2.0));
  float d = (p.z - zc) * 0.92;
  float above = smoothstep(ys + 0.03, ys + 0.09, p.y) * smoothstep(0.62, 0.2, p.z) * smoothstep(-0.5, -0.2, p.z);
  /* beside it the folds run along it, one in front and one behind, before the noise takes over */
  float beside = exp(-pow(d / 0.12, 2.0)) * above;
  h = mix(h, -(0.5 + 0.5 * cos(d * 6.2832 / 0.105)), 0.82 * beside);
  h = min(h, -1.4 * exp(-pow(d / 0.017, 2.0)) * above);
  return min(h, -1.6 * lateral);
}`;

/** The cerebellum: fine parallel folds that wander a little. */
export const FOLIA = /* glsl */ `
uniform float freq;
float H(vec3 p){
  float w = p.y * freq + 0.9 * snoise(p * 5.0) + 0.25 * snoise(p * 13.0);
  return pow(smoothstep(0.0, 0.9, abs(sin(w))), 0.5) - 1.0;
}`;

/**
 * A brain surface from a height field. The geometry carries `foldAmt`: 1 where the folds show, less on the flat inner
 * face, which is shaded as the dark cleft between the hemispheres. `glow` is shared, so the scene lights the folds.
 */
export function brainSkin(kit: Materials, height: string, freq: number, amp: number, glow: { value: number }): MeshPhysicalMaterial {
  const skin = kit.skin('#ffffff', { roughness: 0.42, clearcoat: 0.9, clearcoatRoughness: 0.22, sheen: 0.35, sheenColor: new Color('#ffc4b8'), sheenRoughness: 0.5 });
  skin.onBeforeCompile = (shader) => {
    shader.uniforms.freq = { value: freq };
    shader.uniforms.amp = { value: amp };
    shader.uniforms.glow = glow;
    shader.uniforms.crown = { value: new Color('#d8a49b') };
    shader.uniforms.deep = { value: new Color('#4a1820') };
    shader.uniforms.glowColor = { value: new Color('#a07cff') };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${SNOISE}\n${height}\nuniform float amp;\nattribute float foldAmt;\nvarying vec3 vRest;\nvarying float vAmt;\nvarying vec3 vObjN;\n`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvObjN = objectNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position; vAmt = foldAmt;\ntransformed += normalize(objectNormal) * amp * foldAmt * H(position);');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\n${SNOISE}\n${height}\nuniform float amp;\nuniform float glow;\nuniform vec3 crown;\nuniform vec3 deep;\nuniform vec3 glowColor;\nuniform mat3 normalMatrix;\nvarying vec3 vRest;\nvarying float vAmt;\nvarying vec3 vObjN;\nfloat gFold;\nfloat gCleft;\n`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        gFold = clamp(-H(vRest), 0.0, 1.0) * vAmt;
        gCleft = clamp((1.0 - vAmt) / 0.75, 0.0, 1.0) * smoothstep(-0.2, 0.15, vRest.y);
        diffuseColor.rgb *= mix(crown, deep, clamp(pow(gFold, 1.15) * 0.92 + gCleft * 0.8, 0.0, 1.0));`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          float e = 0.0025;
          vec3 g = vec3(H(vRest+vec3(e,0,0))-H(vRest-vec3(e,0,0)), H(vRest+vec3(0,e,0))-H(vRest-vec3(0,e,0)), H(vRest+vec3(0,0,e))-H(vRest-vec3(0,0,e)))/(2.0*e);
          vec3 n0 = normalize(vObjN);
          normal = normalize(normalMatrix * normalize(n0 - amp * vAmt * (g - n0 * dot(g, n0))));
        }`,
      )
      .replace('#include <clearcoat_normal_fragment_maps>', '#include <clearcoat_normal_fragment_maps>\nclearcoatNormal = normal;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += glowColor * glow * (pow(gFold, 3.0) * 1.4 + gCleft * 0.5);')
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
        float occ = 1.0 - 0.75 * pow(max(gFold, gCleft * 0.9), 1.6);
        reflectedLight.indirectDiffuse *= occ;
        reflectedLight.directDiffuse *= mix(1.0, occ, 0.6);
        reflectedLight.directSpecular *= occ;`,
      );
  };
  skin.customProgramCacheKey = () => `brain-${freq}-${amp}-${height.length}`;
  return skin;
}
