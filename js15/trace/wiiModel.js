// The game's own animated models (creatures, the dragon wall, the spike ball, springs, statues, dice...), played with the
// game's own clips. models.json is written by tools/extract_models.py straight from the game's files; nothing here is tuned.
//
//   const M = await loadModels(base);  const m = makeModel(T, 'mr001_01');  m.pose('mr001_01_2', frame);  scene.add(m.root)
//
// Units are the game's. A model's root takes the place, turn and size the recording gives it.

const RAD = Math.PI / 180;
let DATA = null, loading = null;

/** Load models.json (once). `embedded`: its text, in the single-file page. */
export function loadModels(base = '', embedded = null, data = null) {
  if (DATA) return Promise.resolve(DATA);
  if (!loading) loading = (data ? Promise.resolve(data) : embedded ? Promise.resolve(JSON.parse(embedded)) : fetch(`${base}models.json`).then((r) => { if (!r.ok) throw new Error('models.json ' + r.status); return r.json(); }))
    .then((d) => (DATA = d));
  return loading;
}
export const modelsReady = () => !!DATA;
export const hasClip = (c) => !!(DATA && DATA.clips[c]);
export const clipFrames = (c) => (DATA && DATA.clips[c] ? DATA.clips[c].frames : 0);
export function useModels(d) { DATA = d; } // (tests)
/** More models (a recorded turn brings its own small ones). */
export function addModels(d) { for (const k of ['models', 'clips', 'textures']) Object.assign(DATA[k], d[k]); }

const bytes = (b64) => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
const f32 = (b) => new Float32Array(bytes(b).buffer);

/** A track: a number, or [frames, values] with straight lines between. */
export function track(t, f) {
  if (typeof t === 'number') return t;
  const K = t[0], V = t[1], n = K.length;
  if (f <= K[0]) return V[0];
  if (f >= K[n - 1]) return V[n - 1];
  let a = 0, b = n - 1;
  while (b - a > 1) { const m = (a + b) >> 1; if (K[m] <= f) a = m; else b = m; }
  return V[a] + (V[b] - V[a]) * (f - K[a]) / (K[b] - K[a]);
}

const geoCache = new Map(), texCache = new Map(), pics = new Map();
/** Unpack every picture now, so that nothing shows up black for a moment the first time it is used. */
export function warmPictures() {
  if (typeof Image === 'undefined') return Promise.resolve();
  return Promise.all(Object.keys(DATA.textures).map((n) => { const im = new Image(); im.src = 'data:image/png;base64,' + DATA.textures[n]; pics.set(n, im); return im.decode ? im.decode().catch(() => {}) : null; }));
}
function geometry(T, name, i, p) {
  const key = `${name}/${i}`; let g = geoCache.get(key);
  if (g) return g;
  g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(f32(p.pos), 3));
  g.setIndex(new T.BufferAttribute(new Uint16Array(bytes(p.idx).buffer), 1));
  if (p.uv) g.setAttribute('uv', new T.BufferAttribute(f32(p.uv), 2));
  if (p.uv2) g.setAttribute('uv2nd', new T.BufferAttribute(f32(p.uv2), 2));
  if (p.nrm) g.setAttribute('normal', new T.BufferAttribute(new Int8Array(bytes(p.nrm).buffer), 3, true)); else g.computeVertexNormals();
  if (p.col) { const c = bytes(p.col), v = new Float32Array(c.length); for (let k = 0; k < c.length; k++) v[k] = k % 4 === 3 ? c[k] / 255 : Math.pow(c[k] / 255, 2.2); g.setAttribute('color', new T.BufferAttribute(v, 4)); }   // (the game multiplies the numbers as they are; here light is multiplied)
  if (p.si) { g.setAttribute('skinIndex', new T.BufferAttribute(bytes(p.si), 4)); g.setAttribute('skinWeight', new T.BufferAttribute(f32(p.sw), 4)); }
  geoCache.set(key, g);
  return g;
}
const WRAP = (T) => [T.ClampToEdgeWrapping, T.RepeatWrapping, T.MirroredRepeatWrapping];
function texture(T, name, wrap, own) { // (own: a copy that can slide)
  const key = `${name}/${wrap}`;
  let t = own ? null : texCache.get(key);
  if (t) return t;
  if (typeof Image === 'undefined') t = new T.Texture();
  else {
    let im = pics.get(name); if (!im) { im = new Image(); im.src = 'data:image/png;base64,' + DATA.textures[name]; pics.set(name, im); }
    t = new T.Texture(im); if (im.complete && im.naturalWidth) t.needsUpdate = true; else im.addEventListener('load', () => { t.needsUpdate = true; });
  }
  t.flipY = false; const W = WRAP(T); t.wrapS = W[wrap[0]]; t.wrapT = W[wrap[1]];
  if (T.SRGBColorSpace) t.colorSpace = T.SRGBColorSpace;
  if (!own) texCache.set(key, t);
  return t;
}

/** A picture as it is, in the Wii's own numbers (for shaders that mix as the Wii does). */
export function rawTexture(T, name, wrap = [1, 1]) { const t = texture(T, name, wrap, true); t.colorSpace = T.NoColorSpace; return t; }

/** Colours in models.json are as the Wii shows them; three.js mixes in linear light. */
const LIT = /^mr001_|^op001_jump|^op001_dice/; // (these have no light painted on: they are lit by the scene)

/** The lamps of the board, as the game sets them (read from its drawing): which way each one is, and its colour. The volcano has two, red ones. */
export const LAMPS = { way: { value: [0, 0, 0, 0, 0, 0, 0, 0, 0] }, hue: { value: [0, 0, 0, 0, 0, 0, 0, 0, 0] } };
const SETS = {
  island: [[-0.196, 0.784, 0.588, 0.531, -0.758, -0.379, 0, 0.97, -0.243], [240, 240, 230, 245, 245, 245, 240, 240, 230]],
  volcano: [[-0.375, 0.874, -0.308, 0.485, -0.665, 0.568, 0, 1, 0], [200, 35, 0, 240, 35, 35, 0, 0, 0]],
};
export function setLamps(place) { const S = SETS[place]; LAMPS.way.value = S[0]; LAMPS.hue.value = S[1].map((v) => v / 255); }
setLamps('island');
const LAMP_V = (glow) => `uniform float lampWay[9]; uniform float lampHue[9]; varying vec3 vLamp;
  vec3 lampOn(vec3 n) { vec3 c = vec3(${glow.map((v) => (v / 255).toFixed(4)).join(', ')}); for (int k = 0; k < 3; k++) c += max(dot(n, normalize(vec3(lampWay[k * 3], lampWay[k * 3 + 1], lampWay[k * 3 + 2]))), 0.0) * vec3(lampHue[k * 3], lampHue[k * 3 + 1], lampHue[k * 3 + 2]); return min(c, 1.0); }`;
const LAMP_AT = `#include <project_vertex>
  #ifdef USE_SKINNING
    vLamp = lampOn(normalize((vec4(transformedNormal, 0.0) * viewMatrix).xyz));
  #else
    vLamp = lampOn(normalize(mat3(modelMatrix) * normal));
  #endif`;
function lamps(M, light, shade = true) {
  const before = M.onBeforeCompile, key = M.customProgramCacheKey ? M.customProgramCacheKey() : '';
  M.onBeforeCompile = (sh, r) => {
    before.call(M, sh, r); sh.uniforms.lampWay = LAMPS.way; sh.uniforms.lampHue = LAMPS.hue;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + LAMP_V(light[0])).replace('#include <project_vertex>', LAMP_AT);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLamp;');
    if (shade) sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= pow(vLamp, vec3(2.2));');
  };
  M.customProgramCacheKey = () => key + 'lamps' + light[0] + shade;
}

/** What the game paints over a model by the way it faces: a picture times the model's own, or one added in a colour (in the Wii's own numbers). */
function shine(T, M, list, lit) {
  const before = M.onBeforeCompile, key = M.customProgramCacheKey ? M.customProgramCacheKey() : '', pics_ = {};
  list.forEach(([, t, wrap], k) => { if (DATA.textures[t]) pics_['sheen' + k] = { value: rawTexture(T, t, wrap) }; });
  const at = (zoom) => (zoom === 2 ? 'vec2(vFace.x, -vFace.y)' : `vec2(${(zoom / 2).toFixed(4)} * vFace.x + ${(zoom / 2).toFixed(4)}, ${(1 - zoom / 2).toFixed(4)} - ${(zoom / 2).toFixed(4)} * vFace.y)`);
  const step = (how) => list.map(([h, , , zoom, c], k) => (h !== how || !pics_['sheen' + k] ? '' : how === 'times' ? `raw_ = clamp(raw_ * texture2D(sheen${k}, ${at(zoom)}).rgb * ${(c || 2).toFixed(1)}, 0.0, 1.0); ` : `raw_ = clamp(raw_ + texture2D(sheen${k}, ${at(zoom)}).rgb * vec3(${c.map((v) => (v / 255).toFixed(4)).join(', ')}), 0.0, 1.0); `)).join('');
  const wrapIn = (x) => (x ? `{ vec3 raw_ = pow(max(CC, 0.0), vec3(1.0 / 2.2)); ${x} CC = pow(raw_, vec3(2.2)); }` : '');
  M.onBeforeCompile = (sh, r) => {
    before.call(M, sh, r); Object.assign(sh.uniforms, pics_);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFace;').replace('#include <project_vertex>', `#include <project_vertex>
      ${lit ? 'vFace = transformedNormal;' : '#ifdef USE_SKINNING\nvFace = transformedNormal;\n#else\nvFace = normalMatrix * normal;\n#endif'}
      vFace = normalize(vFace);`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vFace; ${Object.keys(pics_).map((k) => `uniform sampler2D ${k};`).join(' ')}`)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + wrapIn(step('times')).replace(/CC/g, 'diffuseColor.rgb'))
      .replace('#include <opaque_fragment>', wrapIn(step('plus')).replace(/CC/g, 'outgoingLight') + '\n#include <opaque_fragment>');
  };
  M.customProgramCacheKey = () => key + JSON.stringify(list) + lit;
}

/**
 * A model: { root, bones (by name), pose(clip, frame, weight), alpha(a), show(on), dispose() }.
 * `opts.lit`: lit by the scene's lamps (creatures, springs and dice; the map's own pieces have their light painted on).
 */
export function makeModel(T, name, opts = {}) {
  const D = DATA && DATA.models[name];
  if (!D) return null;
  const root = new T.Group(); root.name = name;
  const bones = D.bones.map((b) => { const o = new T.Bone(); o.name = b[0]; o.rotation.order = 'ZYX'; return o; });
  D.bones.forEach((b, i) => { (b[1] < 0 ? root : bones[b[1]]).add(bones[i]); });
  const rest = (i) => { const b = D.bones[i], o = bones[i]; o.position.set(b[2], b[3], b[4]); o.rotation.set(b[5] * RAD, b[6] * RAD, b[7] * RAD); o.scale.set(b[8], b[9], b[10]); };
  bones.forEach((_, i) => rest(i));
  const byName = Object.fromEntries(D.bones.map((b, i) => [b[0], i]));
  const billboards = D.bones.map((b, i) => (b[11] ? i : -1)).filter((i) => i >= 0);
  const slides = new Set(); for (const [cn, c] of Object.entries(DATA.clips)) if (cn.startsWith(name) && c.srt) for (const m of Object.keys(c.srt)) slides.add(m);
  const lit = opts.lit === undefined ? LIT.test(name) : opts.lit;
  const mats = {}, matOf = (mn, piece) => {
    const key = mn + (piece.col ? '+' : '');
    if (mats[key]) return mats[key];
    const m = D.mats[mn], side = m.cull === 2 ? T.FrontSide : m.cull === 1 ? T.BackSide : T.DoubleSide;
    const o = { name: mn, side, vertexColors: !!piece.col };
    if (m.tex[0] && DATA.textures[m.tex[0]]) o.map = texture(T, m.tex[0], m.wrap[0] || [1, 1], slides.has(mn) || !!m.st || name === 'm001_43');
    if (o.map && m.st) { o.map.repeat.set(m.st[0], m.st[1]); o.map.offset.set(-m.st[3] * m.st[0], 1 - m.st[1] + m.st[4] * m.st[1]); }
    if (m.color) o.color = new T.Color(`rgb(${m.color})`);
    const B = m.blend || [0, 4, 5];
    if (B[0]) { o.transparent = true; if (B[2] === 1) o.blending = T.AdditiveBlending; }
    else if (m.test && m.test[2] === 6) o.alphaTest = m.test[0] / 255;
    if (m.z) { o.depthTest = !!m.z[0]; o.depthWrite = !!m.z[1]; }
    if (m.paint && !m.color) o.color = new T.Color(`rgb(${m.paint})`);
    const byLamp = m.light && !!piece.nrm && !opts.lit; if (byLamp && !m.color && !piece.col) o.color = new T.Color(`rgb(${m.light[1]})`);
    const M = new (lit && !byLamp ? T.MeshLambertMaterial : T.MeshBasicMaterial)(o);
    if (B[2] === 1 && B[0]) M.fog = false;
    M.userData.fades = !!B[0];
    if (o.map && m.tex[1] && DATA.textures[m.tex[1]]) { // a second picture on top: pips, faces (by its own see-through), or the glowing twin of the first (by the clip)
      const fade = /^m001_4[01]$/.test(name), two = !!piece.uv2 && m.set[1] > 0;
      if (fade || /dice/.test(name) || mn.endsWith('r')) {
        const u = M.userData.second = { map2: { value: texture(T, m.tex[1], m.wrap[1] || [1, 1]) }, glow: { value: fade ? 0 : 1 } };
        M.onBeforeCompile = (sh) => {
          Object.assign(sh.uniforms, u);
          sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${two ? 'attribute vec2 uv2nd;' : ''}\nvarying vec2 vPic2;`).replace('#include <uv_vertex>', `#include <uv_vertex>\nvPic2 = ${two ? 'uv2nd' : 'uv'};`);
          sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D map2; uniform float glow; varying vec2 vPic2;')
            .replace('#include <map_fragment>', `#include <map_fragment>\n{ vec4 p2 = texture2D(map2, vPic2); diffuseColor.rgb = mix(diffuseColor.rgb, p2.rgb, ${fade ? 'glow' : 'p2.a * glow'}); }`);
        };
        M.customProgramCacheKey = () => `second${fade}${two}`;
      }
    }
    if (o.map && m.blendTo && o.vertexColors) { // the points' colours mix from the mixer's colour to the picture's (the saucer's beam)
      const c = m.color || [0, 0, 0]; M.color.set(0xffffff); M.map.colorSpace = T.NoColorSpace; M.userData.blendTo = true;
      M.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `vec4 pic = texture2D(map, vMapUv); diffuseColor.rgb = pow(mix(vec3(${c.map((v) => (v / 255).toFixed(4)).join(', ')}), pic.rgb, pow(vColor.rgb, vec3(1.0 / 2.2)) * vLamp), vec3(2.2)); diffuseColor.a *= pic.r * vColor.a;`).replace('#include <color_fragment>', ''); };
      M.customProgramCacheKey = () => 'blendTo' + c; lamps(M, m.light || [[0, 0, 0]], false);
    } else if (byLamp) lamps(M, m.light);
    if (o.map && m.mist) { M.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= sampledDiffuseColor.rgb;'); }; M.customProgramCacheKey = () => 'mist'; }
    if (o.map && m.mix) { // the picture mixes two colours, then the points' own colours (the light rays at the top, the glows of an eruption)
      const [a, b, k] = m.mix, c3 = (c) => `vec3(${c.map((v) => (v / 255).toFixed(4)).join(', ')})`, u = M.userData.strength = { value: k }; M.color.set(0xffffff); M.map.colorSpace = T.NoColorSpace;
      M.onBeforeCompile = (sh) => { sh.uniforms.strength = u;
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float strength;').replace('#include <map_fragment>', `vec4 pic = texture2D(map, vMapUv); diffuseColor.rgb = pow(mix(${c3(a)}, ${c3(b)}, pic.rgb), vec3(2.2)); diffuseColor.a *= pic.r * strength;`); };
      M.customProgramCacheKey = () => 'mix' + m.mix;
    }
    if (m.shine && piece.nrm) shine(T, M, m.shine, lit && !byLamp);
    return (mats[key] = M);
  };
  let skeleton = null; const meshes = [];
  D.pieces.forEach((p, i) => { if (p.mat === 'tms_mat') return;                    // (marks that are never drawn)
    const g = geometry(T, name, i, p), mat = matOf(p.mat, p); let m;
    if (p.si) {
      if (!skeleton) { // (the game's own inverse bind matrices, row by row)
        const B = f32(D.bind), inv = bones.map((_, k) => { const q = B.subarray(k * 12, k * 12 + 12), M4 = new T.Matrix4(); M4.set(...q, 0, 0, 0, 1); return M4; });
        skeleton = new T.Skeleton(bones, inv);
      }
      m = new T.SkinnedMesh(g, mat); m.skeleton = skeleton; m.bindMatrix.identity(); m.frustumCulled = false; root.add(m);
      m.userData.skinned = true;
    } else { m = new T.Mesh(g, mat); bones[p.bone].add(m); }
    m.renderOrder = p.mat === 'mr001m059' ? -0.5 : p.xlu ? 2 + p.prio / 256 : 0;   // (the light rays at the top come before the water, which covers them)
    m.userData.bone = p.bone; m.visible = !!D.bones[p.bone][12];
    meshes.push(m);
  });
  const q = new T.Quaternion(), qp = new T.Quaternion();
  const api = {
    root, bones, meshes, name, clip: null, frame: 0,
    bone: (n) => bones[byName[n]],
    /** The model as it is at a frame of one of its clips (looping clips wrap; others hold their last frame). */
    pose(clip, frame) {
      if (!clip && (name === 'm001_30' || name === 'm001_31')) { clip = name + '_1'; frame = 0; }        // (a statue at rest: its light is out)
      const C = DATA.clips[clip];
      if (!C) { if (api.clip !== null) { bones.forEach((_, i) => rest(i)); for (const m of meshes) m.visible = !!D.bones[m.userData.bone][12]; for (const k in mats) if (mats[k].userData.fades) mats[k].opacity = 1; api.clip = null; } return api; }
      const f = C.loop && C.frames ? ((frame % C.frames) + C.frames) % C.frames : Math.max(0, Math.min(C.frames, frame));
      if (api.clip !== clip) { bones.forEach((_, i) => rest(i)); for (const m of meshes) m.visible = !!D.bones[m.userData.bone][12]; }
      api.clip = clip; api.frame = f;
      for (const n in C.bones) {
        const o = bones[byName[n]], t = C.bones[n]; if (!o) continue;
        o.position.set(track(t[0], f), track(t[1], f), track(t[2], f));
        o.rotation.set(track(t[3], f) * RAD, track(t[4], f) * RAD, track(t[5], f) * RAD);
        o.scale.set(track(t[6], f), track(t[7], f), track(t[8], f));
      }
      if (C.vis) for (const m of meshes) { const v = C.vis[D.bones[m.userData.bone][0]]; if (v) { let on = v[0]; for (let k = 1; k < v.length && v[k] <= f; k++) on ^= 1; m.visible = !!on; } }
      if (C.clr) for (const key in mats) { const c = C.clr[key.replace('+', '')], M = mats[key]; const a = c && (c.mat0 || c.c0 || c.k0); if (a) { if (M.userData.fades) M.opacity = track(a[3], f) * (api.fade === undefined ? 1 : api.fade); } }
      if (C.srt) for (const key in mats) {
        const s = C.srt[key.replace('+', '')], M = mats[key]; if (!s || !M.map) continue;
        if (s.su !== undefined) M.map.repeat.set(track(s.su, f), track(s.sv, f));
        if (s.u !== undefined) M.map.offset.set(-track(s.u, f) * M.map.repeat.x, 1 - M.map.repeat.y + track(s.v, f) * M.map.repeat.y);   // (as the console places a picture)
      }
      return api;
    },
    /** Turn the model's always-facing pieces to the camera. */
    face(camera) {
      if (!billboards.length) return;
      root.updateWorldMatrix(true, true); camera.getWorldQuaternion(q);
      for (const i of billboards) {
        const o = bones[i]; o.parent.getWorldQuaternion(qp);
        if (D.bones[i][11] >= 5) { // (kinds 5 and 6 keep their own upright and turn round it: rays of light)
          const e = o.matrixWorld.elements, y = new T.Vector3(e[4], e[5], e[6]).normalize(), z = new T.Vector3(0, 0, 1).applyQuaternion(q), x = new T.Vector3().crossVectors(y, z); if (x.lengthSq() < 1e-8) continue; x.normalize(); z.crossVectors(x, y);
          o.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(x, y, z)).premultiply(qp.invert()); continue;
        } o.quaternion.copy(qp.invert().multiply(q)); }
    },
    /** Every bone where the recording has it: `m` holds 12 numbers a bone (its place in the world), from `at`. */
    bend(names, m, at) {
      const w = {}, inv = new T.Matrix4();
      names.forEach((n, k) => { const o = at + k * 12; (w[n] = new T.Matrix4()).set(m[o], m[o + 1], m[o + 2], m[o + 3], m[o + 4], m[o + 5], m[o + 6], m[o + 7], m[o + 8], m[o + 9], m[o + 10], m[o + 11], 0, 0, 0, 1); });
      D.bones.forEach((b, i) => { const p = b[1] < 0 ? root.matrix : w[D.bones[b[1]][0]]; if (!w[b[0]] || !p) return; inv.copy(p).invert().multiply(w[b[0]]).decompose(bones[i].position, bones[i].quaternion, bones[i].scale); });
      api.clip = undefined; // (the next pose starts from rest)
    },
    show(on) { root.visible = on; },
    dispose() { if (root.parent) root.parent.remove(root); for (const k in mats) { if (slides.has(k.replace('+', '')) && mats[k].map) mats[k].map.dispose(); mats[k].dispose(); } },
  };
  return api;
}
