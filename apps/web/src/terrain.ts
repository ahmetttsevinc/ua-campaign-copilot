import { DoubleSide, InstancedMesh, Matrix4, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, Vector3, Vector4, WebGLRenderer } from 'three';
import { type Peak, RIDGE_HEIGHT, roasScale } from './lib/landscape';

const COUNT = 24;
const studio = {
  segments: [300, 90],
  mobile: [170, 56],
  dpr: 2,
  tilt: 0.03,
  damping: 7,
  /** Seconds the terrain takes to move from one week to the other. */
  morph: 1.5,
  light: new Vector3(-0.45, 0.8, 0.55).normalize(),
};

// Heights combine with a high power mean instead of a sum: a summit then stands exactly at its
// own campaign's ROAS, no matter how close its neighbours are. Keep summitTop() in sync.
const vertexShader = `
uniform vec4 peaks[${COUNT}];
uniform vec2 marks[${COUNT}];
uniform float ridgeHeight[3], phase, week;
varying vec2 coord;
varying vec3 world;
varying float layer, heat, lit;
void main(){
  int i = gl_InstanceID;
  layer = float(i);
  coord = uv;
  float x = uv.x, z = uv.y, sum = 0., dz = (z-.31)*2.6;
  heat = 0.; lit = 0.;
  for(int k=0;k<${COUNT};k++){
    if(abs(peaks[k].y-layer)>.5) continue;
    float dx = (x-peaks[k].x-.22*(z-.31))*marks[k].y;
    float g = exp(-dx*dx-dz*dz);
    float h = mix(peaks[k].z,peaks[k].w,week)*g;
    sum += h*h*h*h;
    float loss = 1.-peaks[k].w/max(peaks[k].z,.001);
    // Paused campaigns fall to zero but are not a problem, so only partial losses glow.
    heat += step(.15,loss)*step(.01,peaks[k].w)*exp(-dx*dx*.8-dz*dz*.6)*week;
    lit += marks[k].x*g;
  }
  float height = pow(sum,.25)*ridgeHeight[i];
  float t = phase + layer*2.;
  height += (.012*sin(x*22.+t*.65)+.006*sin(x*47.-t+z*9.))*sin(3.14159*min(1.,z*1.4))*(1.-smoothstep(.02,.16,height));
  float y = .38-layer*.1-.32*(z-.05)+height;
  world = vec3(x-.5,y-.5,(layer+z)*.26-.42);
  gl_Position = projectionMatrix*modelViewMatrix*vec4(world,1.);
}`;

const fragmentShader = `
varying vec2 coord;
varying vec3 world;
varying float layer, heat, lit;
uniform vec3 light;
uniform float density, dark;
void main(){
  vec3 n = normalize(cross(dFdx(world),dFdy(world)));
  float shine = max(0.,dot(n,light));
  vec2 grid = coord*vec2(190.,74.)*density;
  vec2 fw = max(fwidth(grid),vec2(.001));
  vec2 cell = abs(fract(grid+.5)-.5);
  vec2 lines = 1.-smoothstep(vec2(0.),fw*.92,cell);
  lines *= 1.-smoothstep(vec2(.35),vec2(1.4),fw);
  float dotMask = 1.-smoothstep(.35,1.35,length(cell/fw));
  float shade = clamp(.16+shine*.7-.1*layer+.3*lit,0.,1.);
  vec3 body = mix(vec3(.015,.105,.77),vec3(.18,.56,1.),shade);
  vec3 hot = mix(vec3(.8,.07,.1),vec3(1.,.4,.3),shade);
  float h = smoothstep(.12,.55,heat);
  // Haze: ridges get lighter with distance, which is what separates them.
  body = mix(body,vec3(.5,.72,1.),(2.-layer)*.2*(1.-dark*.7));
  body = mix(body,hot,h);
  vec3 color = mix(body,mix(vec3(.83,.95,1.),vec3(1.,.9,.86),h),pow(shade,3.)*.8);
  color = mix(color,body*.8,.2*lines.x);
  color = mix(color,mix(vec3(.78,.97,1.),vec3(1.,.9,.86),h),lines.y*.5+dotMask*.09);
  color = mix(color,vec3(1.),dotMask*.5);
  color *= mix(1.,.86,dark);
  float fade = smoothstep(.04,.3,coord.x+coord.y*.12)*smoothstep(0.,.2,coord.y)*(1.-smoothstep(.45,1.,coord.y));
  gl_FragColor = vec4(color,(.78+.1*layer)*fade);
}`;

export interface TerrainState {
  /** 0 = the week before, 1 = last week. */
  week: number;
  /** Campaign to light up, if any. */
  lit: string | null;
}

export interface Terrain {
  set(state: TerrainState): void;
  dispose(): void;
}

/**
 * Draws the peaks into `el`. Frames are only rendered while something moves; with reduced motion
 * every change is a single frame. Returns null without hardware WebGL, and the caller keeps its
 * poster: drawing this on the CPU would block the page while an answer is streaming in.
 */
export function mount(el: HTMLElement, peaks: Peak[], initial: TerrainState, motion: MediaQueryList): Terrain | null {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true, failIfMajorPerformanceCaveat: true });
  if (!context) return null;
  const renderer = new WebGLRenderer({ canvas, context, alpha: true });
  const camera = new OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0.1, 8);
  camera.position.z = 3;
  const scene = new Scene();
  const mobile = innerWidth < 768;
  const [width, height] = mobile ? studio.mobile : studio.segments;
  const geometry = new PlaneGeometry(1, 1, width, height);
  const scale = roasScale(peaks);
  const slots = Array.from({ length: COUNT }, (_, i) => peaks[i]);
  // x = how lit the peak is, y = its slope.
  const marks = slots.map((p) => new Vector2(0, p?.slope ?? 1));
  const uniforms = {
    peaks: { value: slots.map((p) => new Vector4(p?.x ?? 0, p?.ridge ?? -9, (p?.before ?? 0) / scale, (p?.after ?? 0) / scale)) },
    marks: { value: marks },
    ridgeHeight: { value: [...RIDGE_HEIGHT] },
    phase: { value: 0 },
    week: { value: initial.week },
    light: { value: studio.light },
    density: { value: mobile ? 0.6 : 1 },
    dark: { value: 0 },
  };
  const material = new ShaderMaterial({ vertexShader, fragmentShader, uniforms, transparent: true, depthWrite: false, side: DoubleSide });
  material.forceSinglePass = true;
  const mesh = new InstancedMesh(geometry, material, 3);
  const identity = new Matrix4();
  for (let i = 0; i < 3; i++) mesh.setMatrixAt(i, identity);
  mesh.frustumCulled = false;
  scene.add(mesh);
  el.prepend(canvas);

  let state = initial;
  let progress = initial.week;
  let visible = false;
  let frame = 0;
  let last = 0;
  let x = 0;
  let y = 0;
  let until = 0;

  function wake() {
    if (!visible || document.hidden || context?.isContextLost()) return;
    until = performance.now() + (studio.morph + 0.4) * 1000;
    if (!frame) {
      last = performance.now();
      frame = requestAnimationFrame(draw);
    }
  }
  function draw(now: number) {
    const still = motion.matches;
    // Slow devices drop frames but still finish in time with the pins, which CSS animates.
    const elapsed = Math.min(0.5, Math.max(0, (now - last) / 1000));
    const dt = Math.min(0.05, elapsed);
    last = now;
    const ease = still ? 1 : 1 - Math.exp(-dt * studio.damping);
    const step = still ? 1 : elapsed / studio.morph;
    progress = state.week > progress ? Math.min(state.week, progress + step) : Math.max(state.week, progress - step);
    // Ease in and out, so summits settle instead of stopping dead.
    uniforms.week.value = progress * progress * (3 - 2 * progress);
    if (!still) uniforms.phase.value = 0.5 * Math.sin(now * 0.0006);
    uniforms.dark.value = document.documentElement.dataset.theme === 'dark' ? 1 : 0;
    slots.forEach((p, i) => {
      const mark = marks[i];
      if (mark) mark.x += ((p && p.id === state.lit ? 1 : 0) - mark.x) * ease;
    });
    mesh.rotation.y += ((still ? 0 : x) - mesh.rotation.y) * ease;
    mesh.rotation.x += ((still ? 0 : y) - mesh.rotation.x) * ease;
    renderer.render(scene, camera);
    canvas.dataset.ready = 'true';
    frame = !still && (now < until || progress !== state.week) ? requestAnimationFrame(draw) : 0;
  }
  function sync() {
    cancelAnimationFrame(frame);
    frame = 0;
    if (context?.isContextLost()) delete canvas.dataset.ready;
    wake();
  }
  function resize() {
    renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.5 : studio.dpr));
    renderer.setSize(el.clientWidth, el.clientHeight, false);
    wake();
  }
  function move(e: PointerEvent) {
    if (e.pointerType !== 'mouse' || motion.matches) return;
    const r = el.getBoundingClientRect();
    x = ((e.clientX - r.left) / r.width - 0.5) * 2 * studio.tilt;
    y = ((e.clientY - r.top) / r.height - 0.5) * 2 * studio.tilt;
    wake();
  }
  function reset() {
    x = y = 0;
    wake();
  }

  const view = new IntersectionObserver(([entry]) => {
    visible = !!entry?.isIntersecting;
    sync();
  });
  const size = new ResizeObserver(resize);
  const theme = new MutationObserver(wake);
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  size.observe(el);
  view.observe(el);
  const events = new AbortController();
  const options = { signal: events.signal };
  el.addEventListener('pointermove', move, options);
  el.addEventListener('pointerleave', reset, options);
  document.addEventListener('visibilitychange', sync, options);
  motion.addEventListener('change', sync, options);
  canvas.addEventListener('webglcontextlost', sync, options);
  canvas.addEventListener('webglcontextrestored', sync, options);

  return {
    set(next) {
      state = next;
      wake();
    },
    dispose() {
      events.abort();
      size.disconnect();
      theme.disconnect();
      view.disconnect();
      cancelAnimationFrame(frame);
      geometry.dispose();
      material.dispose();
      mesh.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
