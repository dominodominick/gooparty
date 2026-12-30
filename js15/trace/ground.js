// The island's ground mixed the way the game mixes it: (picture x (light a + first colour) + light b x second colour) x how much,
// then the paint on the points, all in the Wii's own numbers. ground.json: tools/extract_ground.py, straight from the map file.
export function gameGround(T, island, d) {
  const pics = {}, made = new Map(), swapped = [];
  const load = (n) => (pics[n] ||= (() => { const t = new T.TextureLoader().load('data:image/png;base64,' + d.pics[n]); t.flipY = false; t.colorSpace = T.NoColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 4; return t; })());
  const make = (was, m) => {
    const map = was.map.clone(); map.colorSpace = T.NoColorSpace; map.needsUpdate = true; const v = (c) => new T.Vector3(...c).divideScalar(255);
    const M = new T.ShaderMaterial({
      name: was.name, side: was.side, transparent: was.transparent, depthWrite: was.depthWrite, vertexColors: was.vertexColors, fog: true, alphaTest: was.alphaTest, polygonOffset: was.polygonOffset, polygonOffsetFactor: was.polygonOffsetFactor, polygonOffsetUnits: was.polygonOffsetUnits,
      uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), map: { value: null }, la: { value: null }, lb: { value: null }, c0: { value: v(m.c0) }, c1: { value: v(m.c1) }, much: { value: m.times } },
      vertexShader: `#ifndef USE_UV1
        attribute vec2 uv1;
        #endif
        varying vec2 a, b; varying vec4 paint; #include <fog_pars_vertex>
        void main() { a = uv; b = uv1; ${was.vertexColors ? 'paint = vec4(color.rgb, 1.0);\n#ifdef USE_COLOR_ALPHA\npaint.a = color.a;\n#endif\n' : 'paint = vec4(1.0);'} vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
        }`.replace('varying vec4 paint; ', 'varying vec4 paint;\n').replace('#include <fog_pars_vertex>', '#include <fog_pars_vertex>\n'),
      fragmentShader: `uniform sampler2D map, la, lb; uniform vec3 c0, c1; uniform float much; varying vec2 a, b; varying vec4 paint;
        #include <fog_pars_fragment>
        void main() { vec3 c = clamp(texture2D(la, b).rrr + c0, 0.0, 1.0) * texture2D(map, a).rgb; c = clamp((c + texture2D(lb, b).rrr * c1) * much, 0.0, 1.0);
        ${m.painted && was.vertexColors ? 'c *= pow(paint.rgb, vec3(1.0 / 2.2));' : ''}
        #ifdef USE_FOG
          c = mix(c, pow(fogColor, vec3(1.0 / 2.2)), clamp((vFogDepth - fogNear) / (fogFar - fogNear), 0.0, 1.0));
        #endif
        gl_FragColor = vec4(c, paint.a); }`,
    });
    M.uniforms.map.value = map; M.uniforms.la.value = load(m.a); M.uniforms.lb.value = load(m.b); return M;
  };
  island.traverse((o) => { if (!o.isMesh || Array.isArray(o.material) || !o.geometry.attributes.uv1) return; const m = d.mats[o.material.name]; if (!m || !o.material.map) return; const was = o.material; if (!made.has(was)) made.set(was, make(was, m)); swapped.push([o, was]); o.material = made.get(was); });
  return { count: swapped.length, dispose() { for (const [o, was] of swapped) o.material = was; for (const M of made.values()) { M.uniforms.map.value.dispose(); M.dispose(); } for (const k in pics) pics[k].dispose(); } };
}

/** The river, its pools and falls, the waves and the foam, mixed as the game mixes them. ground.json's `water`: its pictures and movements. */
export function gameWater(T, island, d) {
  const made = new Map(), swapped = [], pics = {}, W = d.water, frame = { value: 0 };
  const load = (n, wrap) => (pics[n] ||= (() => { const t = new T.TextureLoader().load('data:image/png;base64,' + W.pics[n]); t.flipY = false; t.colorSpace = T.NoColorSpace; t.generateMipmaps = false; t.minFilter = T.LinearFilter; t.wrapS = [T.ClampToEdgeWrapping, T.RepeatWrapping][wrap[0]]; t.wrapT = [T.ClampToEdgeWrapping, T.RepeatWrapping][wrap[1]]; return t; })());
  const vec = (r, g, b) => `vec3(${(r / 255).toFixed(5)}, ${(g / 255).toFixed(5)}, ${(b / 255).toFixed(5)})`;
  const bend = 'vec3 bump(vec2 p) { vec4 q = texture2D(ti, p); return (vec3(q.a, q.r, q.r) * 255.0 - 128.0); }';
  const surface = (solid) => `vec3 q = bump(uv0 + vec2(0.0, frame / 6000.0)); vec2 o = vec2(819.0 * q.y, -655.0 * q.x) / 1024.0 / 16.0;
        vec2 s = vec2(-0.1809 * eye.x / eye.z + 0.48, 0.5093 * eye.y / eye.z + 0.4775); float l = texture2D(tl, s + o / 64.0).r;
        vec4 b = texture2D(tb, uv0 * 10.0 + vec2(-frame / 600.0, -9.0) + o / 128.0);
        vec3 c = mix(${vec(72, 149, 177)}, ${vec(175, 188, 190)}, l); float k = clamp(0.125 + l * l, 0.0, 1.0);
        c = clamp(c + c * b.rgb - 0.5, 0.0, 1.0); c = clamp(${vec(13, 67, 122)} + c * k * b.a, 0.0, 1.0); float a = ${solid ? '1.0' : '0.7451 * paint.a'};`;
  const lava = `vec2 u2 = uv0 * 2.0; float f2 = frame * 0.002; vec3 q = bump(u2 + vec2(0.0, f2)); vec2 o = 819.0 * vec2(q.y, -q.x) / 1024.0 / 16.0;   // (the volcano's lava: the river's recipe in other colours)
        vec2 s = vec2(-0.1809 * eye.x / eye.z + 0.48, 0.5093 * eye.y / eye.z + 0.4775); float l = texture2D(tl, s + o / 64.0).r;
        vec4 b = texture2D(tb, u2 + vec2(-f2, 0.0) + o / 128.0);
        vec3 c = mix(${vec(255, 70, 38)}, ${vec(191, 179, 176)}, l); float k = clamp(0.125 + l * l, 0.0, 1.0);
        c = clamp(c + c * b.rgb - 0.5, 0.0, 1.0); c = clamp(${vec(222, 142, 6)} + c * k * b.a, 0.0, 1.0) * raw(paint.rgb); float a = 0.8627 * paint.a;`;
  const KIND = {
    mr001m004_2: { body: lava, clear: 'over' },
    mr001m004: { body: surface(true) }, mr001m004v: { body: surface(false), clear: 'over' },
    mr001m008: { clear: 'add', body: `vec3 q = bump(vec2(-0.7, 0.2) * uv0 + vec2(0.0, 0.8)); vec4 t = texture2D(t8, uv0 + vec2(0.0, -0.012 * frame) + 598.0 * q.xy / 1024.0 / 8.0 / vec2(64.0, 128.0)); vec3 c = t.rgb * raw(paint.rgb); float a = t.a * paint.a * 160.0 / 255.0;` },
    mr001m009: { clear: 'add', body: 'vec4 t = texture2D(t9, uv0 + vec2(0.0, -0.025 * frame)); vec3 c = min(t.rgb + 160.0 / 255.0, 1.0); float a = t.a * paint.a;' },
    mr001m051: { clear: 'add', body: 'vec4 t = texture2D(t51, vec2(uv0.x - foam.y, uv0.y * foam.x + 1.0 - foam.x)); vec3 c = t.rgb * 100.0 / 255.0; float a = paint.a;' },
    mr001m998: { clear: 'less', body: 'vec3 c = paint.aaa * (1.0 - raw(paint.rgb)); float a = 1.0;' },
  };
  const foam = new T.Vector2(1, 0), at = (t, f) => { if (typeof t === 'number') return t; const [K, V] = t; let a = 0, b = K.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (K[m] <= f) a = m; else b = m; } return V[a] + (V[b] - V[a]) * (f - K[a]) / (K[b] - K[a]); };
  const make = (was) => {
    const k = KIND[was.name], M = new T.ShaderMaterial({
      name: was.name, side: was.side, vertexColors: was.vertexColors, fog: true, transparent: !!k.clear, depthWrite: !k.clear, polygonOffset: was.polygonOffset, polygonOffsetFactor: was.polygonOffsetFactor, polygonOffsetUnits: was.polygonOffsetUnits,
      uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), frame, foam: { value: foam }, tl: { value: load('mr001_t004l', [0, 0]) }, ti: { value: load('mr001_t004i', [1, 1]) }, tb: { value: load('mr001_t004', [1, 1]) }, t8: { value: load('mr001_t008', [1, 1]) }, t9: { value: load('mr001_t009', [1, 1]) }, t51: { value: load('mr001_t051', [1, 0]) } },
      vertexShader: `varying vec2 uv0; varying vec3 eye; varying vec4 paint;
        #include <fog_pars_vertex>
        void main() { uv0 = uv; paint = vec4(1.0);
        #ifdef USE_COLOR_ALPHA
          paint = color;
        #elif defined(USE_COLOR)
          paint.rgb = color;
        #endif
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); eye = mvPosition.xyz; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
        }`,
      fragmentShader: `uniform sampler2D tl, ti, tb, t8, t9, t51; uniform float frame; uniform vec2 foam; varying vec2 uv0; varying vec3 eye; varying vec4 paint;
        #include <fog_pars_fragment>
        vec3 raw(vec3 c) { return pow(c, vec3(1.0 / 2.2)); } ${bend}
        void main() { ${k.body} float mist = 0.0;
        #ifdef USE_FOG
          mist = clamp((vFogDepth - fogNear) / (fogFar - fogNear), 0.0, 1.0);
        #endif
        ${k.clear === 'add' ? 'gl_FragColor = vec4(c * a * (1.0 - mist), 0.0);' : k.clear === 'less' ? 'gl_FragColor = vec4(c * (1.0 - mist), 0.0);' : `c = mix(c, raw(fogColor), mist); gl_FragColor = vec4(c${k.clear ? ' * a' : ''}, a);`} }`,
    });
    if (!k.clear) { M.transparent = true; M.blending = T.NoBlending; }           // (solid, but drawn after the light rays at the top, as the game does)
    if (k.clear) { M.blending = T.CustomBlending; M.blendSrc = T.OneFactor; M.blendDst = k.clear === 'over' ? T.OneMinusSrcAlphaFactor : T.OneFactor; if (k.clear === 'less') M.blendEquation = T.ReverseSubtractEquation; }
    return M;
  };
  island.traverse((o) => { if (!o.isMesh || Array.isArray(o.material) || !KIND[o.material.name]) return; const was = o.material; if (!made.has(was)) made.set(was, make(was)); swapped.push([o, was, o.renderOrder]); o.material = made.get(was); if (!KIND[was.name].clear) o.renderOrder = -0.4; });
  return {
    count: swapped.length,
    /** Frame f of the water's loop of 6000. */
    at(f) { f = ((f % 6000) + 6000) % 6000; frame.value = f; foam.set(at(W.foam.sv, f), at(W.foam.u, f)); },
    dispose() { for (const [o, was, order] of swapped) { o.material = was; o.renderOrder = order; } for (const M of made.values()) M.dispose(); for (const k in pics) pics[k].dispose(); },
  };
}
