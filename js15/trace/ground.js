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
