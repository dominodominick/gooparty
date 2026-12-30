// A Mii lit and shaded the way the game does it on the board, step by step (read from its drawing): the lamps of the place he is in,
// a small round highlight, and a quarter of the bright rim. FFL's heads and the bodies share one shader; its last step is swapped for the game's.
import { LAMPS, rawTexture } from './wiiModel.js';

const OLD = 'color.rgb = (ambient + diffuse) * color.rgb + specular + rimColor;';
export function gameMiis(T, pawns) {
  const pics = { miiRim: { value: rawTexture(T, 'RIMTEXq', [2, 2]) }, miiSpot: { value: rawTexture(T, 'MIIHL', [0, 0]) } }, done = [];
  for (const p of pawns) p.group.traverse((o) => {
    for (const m of [].concat(o.material || [])) {
      if (!m.uniforms || !m.uniforms.u_light_dir || !m.fragmentShader.includes(OLD) || done.some((d) => d.m === m)) continue;
      let head = false; for (let q = o; q; q = q.parent) if (p.fflHead && q === p.fflHead) head = true;
      const flat = m.transparent && head;                       // (the mask of the face, the line of the nose, glasses: lit, but no highlight)
      done.push({ m, was: m.fragmentShader });
      Object.assign(m.uniforms, pics, { lampWay: LAMPS.way, lampHue: LAMPS.hue });
      m.fragmentShader = m.fragmentShader.replace('void main()', 'uniform sampler2D miiRim, miiSpot; uniform float lampWay[9]; uniform float lampHue[9];\nvoid main()').replace(OLD, `
        vec3 wn = normalize((vec4(norm, 0.0) * viewMatrix).xyz), lamp = vec3(0.6431, 0.5373, 0.4549);
        for (int k = 0; k < 3; k++) lamp += max(dot(wn, normalize(vec3(lampWay[k * 3], lampWay[k * 3 + 1], lampWay[k * 3 + 2]))), 0.0) * vec3(lampHue[k * 3], lampHue[k * 3 + 1], lampHue[k * 3 + 2]);
        lamp = min(lamp, 1.0) * vec3(0.9412, 0.9412, 0.8627);
        float spot = ${flat ? '0.0' : 'texture2D(miiSpot, vec2(0.5 + 0.5 * norm.x, 0.5 - 0.5 * norm.y)).r'}, rim = ${flat ? '0.0' : 'texture2D(miiRim, vec2(0.95 * norm.x, -0.95 * norm.y)).r * 0.251'};
        color.rgb = min(${head ? 'min(color.rgb + spot, 1.0) * lamp' : 'color.rgb * lamp + spot'} + rim, 1.0);`);
      m.needsUpdate = true;
    }
  });
  return { count: done.length, dispose() { for (const { m, was } of done) { m.fragmentShader = was; m.needsUpdate = true; } } };
}
