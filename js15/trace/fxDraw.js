// The game's effects (sparkles, dust, punches, the explosion): every little picture as the game drew it, frame by frame
// (tools/trace/fx.py reads them, tools/trace/overlay.py packs them). A square's corners are measured from the camera, so they hang on it.
// (packed by tools/trace/fxpack.py: of every square 20 half floats, its corners and its places in the picture, then its colours and how it is mixed)
let HALF = null;
const halves = () => { if (HALF) return HALF; HALF = new Float32Array(65536); for (let i = 0; i < 65536; i++) { const e = i >> 10 & 31, m = i & 1023; HALF[i] = (i >> 15 ? -1 : 1) * (e ? 2 ** (e - 15) * (1 + m / 1024) : m * 2 ** -24); } return HALF; };
/** The bytes of a turn's effects: all the low ones, then all the high ones. */
export function unpackFx(u) { const n = u.length >> 1, q = new Uint16Array(n); for (let i = 0; i < n; i++) q[i] = u[i] | u[n + i] << 8; return q; }

export class FxDraw {
  constructor(T, d) {
    this.T = T; this.at = d.at; this.q = d.q; this.count = d.q.length / 25; halves(); this.pics = d.pics.map((p, k) => {
      const im = new Image(), t = new T.Texture(im), W = [T.ClampToEdgeWrapping, T.RepeatWrapping, T.MirroredRepeatWrapping]; im.onload = () => { t.needsUpdate = true; }; im.src = 'data:image/png;base64,' + p;
      t.flipY = false; t.colorSpace = T.NoColorSpace; t.generateMipmaps = false; t.minFilter = T.LinearFilter; t.premultiplyAlpha = false; t.wrapS = W[d.wrap[k] & 3] || W[0]; t.wrapT = W[d.wrap[k] >> 2 & 3] || W[0]; return t;
    });
    const n = this.pics.length, uniforms = Object.fromEntries(this.pics.map((t, k) => ['p' + k, { value: t }]));
    this.mat = new T.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor,
      vertexShader: 'attribute vec4 c0; attribute vec3 c1; attribute float how; varying vec4 a; varying vec3 b; varying vec2 v; flat varying float h; void main() { a = c0; b = c1; v = uv; h = how; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); if (mod(floor(how / 8.0), 2.0) > 0.5) gl_Position.z = -gl_Position.w * 0.9999; }',
      // the Wii's own mixing: how & 1: colour x picture, else between two colours by the picture; how & 2: laid over, else added
      fragmentShader: `${Object.keys(uniforms).map((k) => `uniform sampler2D ${k};`).join(' ')} varying vec4 a; varying vec3 b; varying vec2 v; flat varying float h;
        void main() { int k = int(h / 16.0 + 0.01); vec4 t = ${this.pics.map((_, k) => (k < n - 1 ? `k == ${k} ? texture2D(p${k}, v) : ` : `texture2D(p${k}, v)`)).join('')};
          bool plain = mod(h, 2.0) > 0.5, over = mod(floor(h / 2.0), 2.0) > 0.5;
          vec3 c = plain ? a.rgb * t.rgb : mix(a.rgb, b, t.rgb); float s = plain ? a.a : a.a * t.a; gl_FragColor = vec4(c * s, over ? s : 0.0); }`,
    });
    const most = Math.max(...this.at.slice(1).map((x, i) => x - this.at[i]));
    const mesh = (name) => {
      const g = new T.BufferGeometry(), add = (n_, k) => g.setAttribute(n_, new T.BufferAttribute(new Float32Array(most * 4 * k), k).setUsage(T.DynamicDrawUsage)), ix = new Uint32Array(most * 6);
      add('position', 3); add('uv', 2); add('c0', 4); add('c1', 3); add('how', 1); for (let i = 0; i < most; i++) ix.set([0, 1, 2, 0, 2, 3].map((j) => i * 4 + j), i * 6); g.setIndex(new T.BufferAttribute(ix, 1));
      const m = new T.Mesh(g, this.mat); m.name = name; m.frustumCulled = false; m.matrixAutoUpdate = false; m.renderOrder = 60; return m;
    };
    this.near = mesh('effects'); this.flat = mesh('dice effects');
  }

  show(at, cam, flatCam, unit, flatAt = at) {
    for (const [m, flat] of [[this.near, 0], [this.flat, 1]]) {
      const i = flat ? flatAt : at, A = m.geometry.attributes, q = this.q, N = this.count, h = HALF; let n = 0;
      for (let k = this.at[i]; k < this.at[i + 1]; k++) {
        const how = q[k + 24 * N]; if ((how >> 2 & 1) !== flat) continue;
        const rg = q[k + 20 * N], ba = q[k + 21 * N], r1 = q[k + 22 * N], b1 = q[k + 23 * N];
        for (let j = 0; j < 4; j++) {
          const v = n * 4 + j; A.position.setXYZ(v, h[q[k + j * 3 * N]], h[q[k + (j * 3 + 1) * N]], h[q[k + (j * 3 + 2) * N]]); A.uv.setXY(v, h[q[k + (12 + j * 2) * N]], h[q[k + (13 + j * 2) * N]]);
          A.c0.setXYZW(v, (rg & 255) / 255, (rg >> 8) / 255, (ba & 255) / 255, (ba >> 8) / 255); A.c1.setXYZ(v, (r1 & 255) / 255, (r1 >> 8) / 255, b1 / 255); A.how.setX(v, how);
        }
        n++;
      }
      m.visible = n > 0; m.geometry.setDrawRange(0, n * 6); if (n) for (const k in A) A[k].needsUpdate = true;
      const c = flat ? flatCam : cam; c.updateMatrixWorld(); m.matrix.copy(c.matrixWorld); if (!flat) m.matrix.scale(new this.T.Vector3(unit, unit, unit)); m.matrixWorldNeedsUpdate = true;
    }
  }
  dispose() { for (const m of [this.near, this.flat]) m.geometry.dispose(); this.mat.dispose(); for (const p of this.pics) p.dispose(); }
}
