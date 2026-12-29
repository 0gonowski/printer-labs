// The same light rig for the plumage, horn, skin and eyes. Work in linear light and put the
// highlights through a soft shoulder before writing the transparent canvas.
import { Color, DoubleSide, ShaderMaterial, Vector3 } from './vendor/three-0.188.0/three.js';
import { NECK } from './shape.js?v=7bccd72c3a';

export const LOOKS = {
  day: { sun: '#ffefd9', sky: '#c4e1ff', ground: '#ffc79a', rim: '#fff3cd', strength: 1.54, fill: 0.53, edge: 0.75, under: '#142139', feet: '#cd6b36' },
  night: { sun: '#ffebdd', sky: '#93bcff', ground: '#9282bd', rim: '#9ae7ff', strength: 1.36, fill: 0.68, edge: 1.68, under: '#13213d', feet: '#eb8144' },
};

const LIGHT = /* glsl */`
  uniform vec3 uSun, uSunColor, uSky, uGround, uRimColor;
  uniform float uSunPower, uAmbient, uRimPower;
  vec3 lit(vec3 albedo, vec3 n, float open, float sun) {
    float light = clamp((dot(n, uSun) + 0.34) / 1.34, 0.0, 1.0);
    vec3 fill = mix(uGround * 0.63, uSky, 0.5 + 0.5 * n.y);
    return albedo * (fill * uAmbient * open + uSunColor * uSunPower * light * light * sun);
  }
  vec4 finish(vec3 c) {
    vec3 bright = max(c - 0.72, 0.0);
    c = min(c, 0.72) + bright / (1.0 + 3.57 * bright);
    return vec4(1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, 1.0);
  }`;

const FEATHER_VERTEX = /* glsl */`
  attribute vec3 iPos, iNor, iDir, iTint;
  attribute vec4 iSize; // length, width, lift, curl
  attribute vec4 iMark; // openness, sunshine, variation, tract (body, flight, bar, covert, tail)
  uniform vec4 uHead;
  uniform vec3 uNeck, uHeadOffset, uTouch;
  uniform float uFold, uPuff, uTime, uBreath, uTouchPower, uWind;
  varying vec3 vNor, vDir, vEye, vColor;
  varying vec2 vUv;
  varying vec4 vMark;
  vec3 rotateJoint(vec3 v, vec4 q) {
    return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
  }
  void main() {
    vec3 p = iPos, n = iNor, d = iDir;
    float body = 1.0 - step(0.5, iMark.w);
    float head = smoothstep(0.96, 1.305, p.y + 0.14 * max(0.0, p.x - 0.38)) * body;
    p += n * uBreath * (1.0 - smoothstep(0.55, 1.12, p.y)) * body;
    float stir = sin(uTime * 2.1 + iPos.x * 5.0 + iPos.y * 3.0 + iMark.z * 6.0) * 0.5 + 0.5;
    float loose = body * mix(1.0, 0.16, head);
    vec3 off = p - uTouch;
    float touch = exp(-dot(off, off) * 9.0) * uTouchPower * loose;
    float lift = iSize.z + (uPuff * (0.32 + 0.21 * iMark.z) + uWind * stir * 0.13) * loose + touch * 0.40;
    d = normalize(d + normalize(off - n * dot(off, n) + 1e-4) * touch * 0.65);
    p += n * uPuff * 0.031 * loose;
    vec3 side = normalize(cross(n, d));
    float v = position.y, u = position.x, halfWidth = iSize.y * 0.5 * abs(position.z);
    float down = 1.0 - step(0.0, position.z);
    float flyaway = fract(iMark.z * 41.53 + u * 7.19);
    float freeEnd = down * step(0.9, v);
    float reach = v + freeEnd * (0.22 * flyaway - 0.135);
    u += freeEnd * (flyaway - 0.5) * 0.37;
    // The vane arches away from the skin and comes back down. Body feathers share the local
    // surface normal so that fine barbs catch light without a metallic glint on every feather.
    float curve = v * (lift - iSize.w * v) + freeEnd * (0.038 + 0.099 * flyaway);
    vec3 at = p + d * (reach * iSize.x) + side * (u * halfWidth)
                + n * (iSize.x * curve - u * u * halfWidth * mix(0.19, 0.075, body));
    vec3 nor = n + d * (2.0 * v * iSize.w - lift) + side * u * mix(0.26, 0.075, body);
    // Blend a rotation, not two positions. Even at full yaw the neck keeps its volume.
    // Weight each vertex independently so feathers bend across the joint.
    float w = smoothstep(1.15, 1.405, at.y + 0.26 * at.x) * body * step(-0.5, iMark.w);
    vec4 joint = normalize(mix(vec4(0.0, 0.0, 0.0, 1.0), uHead, w));
    at = rotateJoint(at - uNeck, joint) + uNeck + w * uHeadOffset;
    nor = rotateJoint(nor, joint);
    d = rotateJoint(d, joint);
    vec4 eye = modelViewMatrix * vec4(at, 1.0);
    vNor = normalize(normalMatrix * nor);
    vDir = normalize(normalMatrix * d);
    vEye = -eye.xyz;
    vUv = vec2(u, v - 0.15 * down);
    vMark = iMark;
    // Soft shadows at the attachment of the wing and under the lower mandible.
    float wing = smoothstep(0.34, 0.48, abs(iPos.z)) * (1.0 - smoothstep(0.08, 0.36, iPos.x))
                 * smoothstep(0.29, 0.59, iPos.y) * (1.0 - smoothstep(0.93, 1.26, iPos.y));
    float bib = smoothstep(0.54, 0.79, iPos.x) * (1.0 - smoothstep(0.0, 0.34, abs(iPos.y - 1.235)));
    float contact = mix(1.0, 1.0 - wing * uFold * 0.57 - bib * 0.39, body);
    vColor = iTint * contact * mix(1.0, 0.66 + flyaway * 0.93, down);
    gl_Position = projectionMatrix * eye;
  }`;

const FEATHER_FRAGMENT = /* glsl */`
  varying vec3 vNor, vDir, vEye, vColor;
  varying vec2 vUv;
  varying vec4 vMark;
  ${LIGHT}
  void main() {
    float u = vUv.x, v = vUv.y, a = abs(u), seed = vMark.z;
    float longVane = step(0.5, vMark.w);
    float bar = 1.0 - step(0.5, abs(vMark.w - 2.0));
    vec3 e = normalize(vEye), n = normalize(vNor), d = normalize(vDir);
    if (dot(n, e) < 0.0) n = -n;
    // Split tips and fine rays. Filter frequencies smaller than a screen pixel in flight.
    float phase = (u * (6.7 + seed * 2.0) + v * (u * 1.2 + seed - 0.5)) * 3.14159;
    float barb = (a * (6.0 - 2.0 * longVane) - v * mix(2.0, 22.0, longVane)) * 6.283 + seed * 21.0;
    float ridges = sin(barb) * (1.0 - smoothstep(1.2, 4.5, fwidth(barb)));
    float strands = (sin(phase) + 0.53 * sin(phase * 2.47)) * (1.0 - smoothstep(2.0, 7.0, fwidth(phase)));
    float rim = max(a, v);
    float fringe = smoothstep(0.52, 1.0, rim);
    float tear = 0.084 + 0.081 * strands + 0.038 * ridges;
    if (rim > 1.0 - tear * (1.0 - longVane * 0.85)) discard;

    float shaft = (1.0 - smoothstep(0.008, 0.046, a)) * (1.0 - smoothstep(0.62, 1.0, v));
    float vane = smoothstep(0.75, 0.97, a) * longVane;
    float cover = smoothstep(0.0, 0.84, v);
    vec3 pigment = vColor * (0.90 + seed * 0.20);
    pigment *= mix(0.68, 1.0, cover) * (1.0 + (0.085 + longVane * 0.13) * ridges + strands * (0.145 + fringe * 0.125));
    pigment = mix(pigment, vec3(0.49, 0.81, 1.0), vane * 0.14 + shaft * longVane * 0.07);
    pigment = mix(pigment, vec3(0.74, 0.87, 0.96), bar * smoothstep(0.69, 0.87, v) * (0.75 + 0.21 * seed));
    float shade = mix(0.71, 1.0, cover);
    // Transmitted sky light shows the individual vanes on the underside in flight.
    float backLight = max(0.0, -dot(n, uSun)) * longVane;
    pigment += vec3(0.054, 0.115, 0.22) * backLight * (0.32 + 0.68 * cover);
    vec3 color = lit(pigment, n, vMark.x * shade, vMark.y * shade);
    // A broad satin reflection follows the feather tract. The thin edge picks up the sky.
    vec3 h = normalize(uSun + e);
    float face = clamp(dot(n, e), 0.0, 1.0);
    float scatter = pow(max(0.0, dot(n, h)), 9.0) * (1.0 - 0.85 * abs(dot(d, h)));
    float edge = pow(1.0 - face, 3.5) * smoothstep(-0.49, 0.75, n.y + n.x * 0.55);
    float sheen = clamp(pigment.b * 4.0 - pigment.r * 3.0, 0.0, 1.0);
    color += mix(uSky, vec3(0.14, 0.65, 1.0), sheen) * scatter * (0.034 + sheen * 0.105) * vMark.x * shade;
    color += uRimColor * uRimPower * edge * (0.46 + 0.40 * fringe) * shade;
    gl_FragColor = finish(color);
  }`;

const SOLID_VERTEX = /* glsl */`
  attribute vec3 color;
  varying vec3 vNor, vEye, vColor, vLocal;
  void main() {
    vec4 eye = modelViewMatrix * vec4(position, 1.0);
    vNor = normalize(normalMatrix * normal);
    vEye = -eye.xyz;
    vColor = color;
    vLocal = position;
    gl_Position = projectionMatrix * eye;
  }`;
const SOLID_FRAGMENT = /* glsl */`
  varying vec3 vNor, vEye, vColor, vLocal;
  uniform float uGloss;
  ${LIGHT}
  void main() {
    vec3 n = normalize(vNor), e = normalize(vEye);
    if (dot(n, e) < 0.0) n = -n;
    vec3 h = normalize(uSun + e);
    float s = max(dot(n, h), 0.0), edge = pow(1.0 - max(dot(n, e), 0.0), 3.0);
    vec3 color = lit(vColor, n, 1.0, 1.0);
    color += (uSunColor * (pow(s, 92.0) * 0.46 + pow(s, 16.0) * 0.19) + uSky * edge * 0.18) * uGloss;
    gl_FragColor = finish(color);
  }`;

const EYE_FRAGMENT = /* glsl */`
  varying vec3 vNor, vEye, vLocal;
  uniform float uLid, uMembrane, uGaze;
  ${LIGHT}
  void main() {
    // Radial iris behind a curved, wet cornea. Reflections stay in world space as the bird looks about.
    vec2 p = vLocal.xy;
    vec2 pupil = p - vec2(max(0.0, -uGaze) * 0.3, uGaze);
    float r = length(pupil);
    float angle = atan(pupil.y, pupil.x);
    float fiber = 0.83 + 0.10 * sin(angle * 41.0 + r * 9.0) + 0.07 * sin(angle * 77.0);
    vec3 iris = mix(vec3(0.092, 0.027, 0.009), vec3(0.36, 0.15, 0.032), 0.5 - p.y * 0.5);
    float aperture = smoothstep(0.63, 0.68, r) * (1.0 - smoothstep(0.77, 0.87, r));
    vec3 c = mix(vec3(0.003, 0.004, 0.009), iris * fiber, aperture);
    vec3 n = normalize(vNor), e = normalize(vEye);
    vec3 refl = reflect(-e, n);
    float fresnel = pow(1.0 - clamp(dot(e, n), 0.0, 1.0), 3.0);
    c += uSky * (0.035 + 0.24 * fresnel) * smoothstep(-0.03, 0.45, refl.y);
    c += uGround * 0.047 * smoothstep(0.65, 1.0, -refl.y);
    c += vec3(3.0) * (1.0 - smoothstep(0.19, 0.28, length(refl - uSun)));
    c += uSky * 1.6 * (1.0 - smoothstep(0.064, 0.115, length(refl - normalize(vec3(0.36, 0.57, 0.75)))));
    // Clear the cornea from the bill outwards, then draw the upper lid down.
    // The glints disappear under the membrane before the lids meet.
    float sweep = p.x + 0.21 * p.y - 0.16 * p.y * p.y;
    float film = smoothstep(1.09, 1.24, sweep + 2.64 * uMembrane);
    vec3 veil = lit(vec3(0.14, 0.22, 0.27), n, 0.86, 0.78);
    c = mix(c, veil * 0.63 + min(c, vec3(0.18)) * 0.37, film);
    float arch = 1.0 - p.x * p.x;
    float seam = -0.22 * arch + 0.05 * p.x;
    float upper = mix(1.10 - 0.30 * p.x * p.x, seam, uLid);
    float lower = mix(-1.10 + 0.30 * p.x * p.x, seam, uLid);
    float gap = min(upper - p.y, p.y - lower);
    float aa = clamp(fwidth(gap), 0.025, 0.18);
    float lid = 1.0 - smoothstep(-aa, aa, gap + 0.02);
    vec3 skin = lit(vec3(0.012, 0.036, 0.069), n, 0.87, 0.58);
    float creases = sin(45.0 * gap + 1.8 * sin(7.0 * p.x)) * (1.0 - smoothstep(0.04, 0.15, aa));
    skin *= 0.89 + 0.085 * creases + 0.075 * smoothstep(0.0, 0.24, abs(gap));
    skin *= 0.18 + 0.82 * smoothstep(0.01, 0.19, abs(gap));
    skin += uSky * 0.013 * smoothstep(0.03, 0.16, p.y - upper);
    gl_FragColor = finish(mix(c, skin, max(lid, smoothstep(0.91, 1.0, uLid))));
  }`;

export function materials() {
  const light = {
    uSun: { value: new Vector3(-0.52, 0.69, 0.55).normalize() }, uSunColor: { value: new Color() },
    uSky: { value: new Color() }, uGround: { value: new Color() }, uRimColor: { value: new Color() },
    uSunPower: { value: 1 }, uAmbient: { value: 1 }, uRimPower: { value: 1 },
  };
  const uniforms = {
    ...light, uHead: { value: new Float32Array([0, 0, 0, 1]) },
    uFold: { value: 1 }, uHeadOffset: { value: new Vector3() }, uNeck: { value: new Vector3(...NECK) }, uTouch: { value: new Vector3(9, 9, 9) }, uTouchPower: { value: 0 },
    uPuff: { value: 0 }, uBreath: { value: 0 }, uWind: { value: 0.25 }, uTime: { value: 0 },
  };
  const solid = gloss => new ShaderMaterial({ uniforms: { ...light, uGloss: { value: gloss } }, vertexShader: SOLID_VERTEX, fragmentShader: SOLID_FRAGMENT, side: DoubleSide });
  const eye = new ShaderMaterial({ uniforms: { ...light, uLid: { value: 0 }, uMembrane: { value: 0 }, uGaze: { value: 0 } }, vertexShader: SOLID_VERTEX, fragmentShader: EYE_FRAGMENT });
  const skin = new ShaderMaterial({ uniforms, vertexShader: FEATHER_VERTEX, fragmentShader: FEATHER_FRAGMENT, side: DoubleSide });
  return { uniforms, skin, eye, solid: solid(0.62), dull: solid(0.065) };
}
