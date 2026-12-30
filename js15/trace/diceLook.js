// The dice, drawn the way the game's own material does it, step by step (read from the shader in op001_dice*.brres):
//   plain die: its picture x the lamp;  bonus die: its shine picture, placed by the way each side faces;  then the spots on top.
// The lamp is the game's (scene s001_00, dice_light0). All in the Wii's own colour numbers, as it mixes them.
/** `as` ('01', '02', '03'): one of our bonus dice: 1 to 6 like the plain one, with that die's shine. */
export function diceLook(T, model, textureOf, as = null) {
  const plain = model.name === 'op001_dice00' && !as, K = { '01': 'mr001_t201', '02': 'mr001_t203', '03': 'mr001_t204' }[as || model.name.slice(-2)];
  const [a, shine, spots] = plain ? ['mr001_t200a', null, 'mr001_t200b'] : as ? ['mr001_t200a', K + 'b', 'mr001_t200b'] : [K + 'a', K + 'b', K + 'c'];
  for (const m of model.meshes) m.material = new T.ShaderMaterial({
    uniforms: { a: { value: textureOf(a) }, b: { value: shine ? textureOf(shine) : null }, c: { value: textureOf(spots) }, lamp: { value: new T.Vector3(-250, 750, 250).normalize() } },
    vertexShader: 'attribute vec2 uv2nd; varying vec2 vA; varying vec2 vC; varying vec3 vN; varying vec3 vE; void main() { vA = uv; vC = uv2nd; vN = normalize(mat3(modelMatrix) * normal); vE = normalize(mat3(viewMatrix) * vN); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D a; uniform sampler2D b; uniform sampler2D c; uniform vec3 lamp; varying vec2 vA; varying vec2 vC; varying vec3 vN; varying vec3 vE;
      void main() { vec3 k = ${plain ? 'texture2D(a, vA).rgb * min(1.0, 0.32 + max(0.0, dot(normalize(vN), lamp)))' : 'texture2D(b, vec2(0.5 + 0.5 * vE.x, 0.5 - 0.5 * vE.y)).rgb'}; vec4 s = texture2D(c, vC); gl_FragColor = vec4(mix(k, s.rgb, s.a), 1.0); }`,
  });
}
