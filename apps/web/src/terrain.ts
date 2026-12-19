import { DoubleSide, InstancedMesh, Matrix4, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector3, WebGLRenderer } from 'three';

// Normalized studio coordinates. Each data source owns one ridge, back to front.
const studio = {
  // The attribution peak sits behind campaign and fraud data.
  sourceLayer: [1, 0, 2],
  segments: [240, 100],
  mobile: [130, 56],
  dpr: 2,
  tilt: 0.042,
  damping: 9,
  peaks: [0.63, 0.36, 0.82],
  heights: [0.51, 0.36, 0.3],
  light: new Vector3(-0.45, 0.8, 0.55).normalize(),
};

const vertexShader = `
uniform float peaks[3], heights[3], weights[3], phase, progress;
varying vec2 coord;
varying vec3 world;
varying float layer, weight;
void main(){
  int i = gl_InstanceID;
  layer = float(i);
  weight = weights[i];
  coord = uv;
  float x = uv.x;
  float z = uv.y;
  float t = phase + layer * 2.;
  float u = x + .085*sin(4.*z+t*.4) + .024*cos(7.*z+14.*x+t*.3);
  float center = peaks[i] + .28*(z-.32) + .016*sin(t);
  float dx = (x-center)*6.;
  float dz = (z-.31)*2.45;
  float height = heights[i]*exp(-dx*dx-dz*dz);
  height += (.085*sin(u*14.+t*.65)+.038*sin(u*25.-t*.35)+.02*sin(x*40.+z*9.+t))*sin(3.14159*(z+.14));
  float y = .415-layer*.096 - .32*z + height*(1.+.16*weight) + .045*weight - progress*.09*layer;
  world = vec3(x-.5 + .045*sin(z*5.+x*9.+t*.3),y-.5,(layer+z)*.26-.42);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(world,1.);
}`;

const fragmentShader = `
varying vec2 coord;
varying vec3 world;
varying float layer, weight;
uniform vec3 light;
uniform float density;
void main(){
  vec3 n = normalize(cross(dFdx(world),dFdy(world)));
  float shine = max(0.,dot(n,light));
  vec2 grid = coord*vec2(176.,80.)*density;
  vec2 fw = max(fwidth(grid),vec2(.001));
  vec2 cell = abs(fract(grid+.5)-.5);
  vec2 lines = 1.-smoothstep(vec2(0.),fw*.92,cell);
  lines *= 1.-smoothstep(vec2(.35),vec2(1.4),fw);
  float dotMask = 1.-smoothstep(.35,1.35,length(cell/fw));
  float shade = clamp(.14+shine*.66 + .18*sin(coord.y*8.+layer*2.) - .14*layer,0.,1.);
  vec3 blue = mix(vec3(.015,.105,.77), vec3(.18,.56,1.),shade);
  vec3 color = mix(blue,vec3(.83,.95,1.),pow(shade,3.)*.95);
  color = mix(color,vec3(.02,.15,.88),.21*lines.x);
  color = mix(color,vec3(.78,.97,1.),lines.y*.54+dotMask*.09);
  color = mix(color,vec3(1.),dotMask*.55);
  float fade = smoothstep(.03,.27,coord.x)*smoothstep(0.,.14,coord.y)*(1.-smoothstep(.48,1.,coord.y));
  float alpha = (.72+.1*layer+.45*min(weight,0.))*fade;
  gl_FragColor = vec4(color,alpha);
}`;

// Settle after interaction. Keep the poster on context loss.
export function mount(el: HTMLElement, motion: MediaQueryList) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true });
  if (!context) return;
  const renderer = new WebGLRenderer({ canvas, context, alpha: true });
  const camera = new OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0.1, 8);
  camera.position.z = 3;
  const scene = new Scene();
  const mobile = innerWidth < 768;
  const [width, height] = mobile ? studio.mobile : studio.segments;
  const geometry = new PlaneGeometry(1, 1, width, height);
  const weights = [0, 0, 0];
  const uniforms = {
    phase: { value: 0 },
    progress: { value: 0 },
    weights: { value: weights },
    peaks: { value: studio.peaks },
    heights: { value: studio.heights },
    light: { value: studio.light },
    density: { value: mobile ? 0.58 : 1 },
  };
  const material = new ShaderMaterial({ vertexShader, fragmentShader, uniforms, transparent: true, depthWrite: false, side: DoubleSide });
  material.forceSinglePass = true;
  const mesh = new InstancedMesh(geometry, material, 3);
  const identity = new Matrix4();
  for (let i = 0; i < 3; i++) mesh.setMatrixAt(i, identity);
  scene.add(mesh);
  el.prepend(canvas);
  let visible = false,
    frame = 0,
    last = 0,
    x = 0,
    y = 0,
    until = 0;
  function wake() {
    if (!visible || document.hidden || motion.matches || context?.isContextLost()) return;
    until = performance.now() + 1100;
    if (!frame) frame = requestAnimationFrame(draw);
  }
  function draw(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const ease = 1 - Math.exp(-dt * studio.damping);
    const bounds = el.getBoundingClientRect();
    const progress = Math.min(1, Math.max(0, -bounds.top / bounds.height));
    uniforms.progress.value += (progress - uniforms.progress.value) * ease;
    uniforms.phase.value = 0.42 * Math.sin(now * 0.00055);
    const selected = studio.sourceLayer[Number(el.dataset.active)] ?? -1;
    for (let i = 0; i < 3; i++) {
      const current = weights[i] ?? 0;
      weights[i] = current + ((selected < 0 ? 0 : selected === i ? 1 : -0.82) - current) * ease;
    }
    mesh.rotation.y += (x - mesh.rotation.y) * ease;
    mesh.rotation.x += (y - mesh.rotation.x) * ease;
    renderer.render(scene, camera);
    canvas.style.opacity = '1';
    frame = now < until ? requestAnimationFrame(draw) : 0;
  }
  function sync() {
    cancelAnimationFrame(frame);
    frame = 0;
    canvas.style.opacity = '0';
    wake();
  }
  function resize() {
    renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.5 : studio.dpr));
    renderer.setSize(el.clientWidth, el.clientHeight, false);
    wake();
  }
  function move(e: PointerEvent) {
    if (e.pointerType !== 'mouse') return;
    wake();
    const r = el.getBoundingClientRect();
    x = ((e.clientX - r.left) / r.width - 0.5) * 2 * studio.tilt;
    y = ((e.clientY - r.top) / r.height - 0.5) * 2 * studio.tilt;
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
  const selection = new MutationObserver(wake);
  selection.observe(el, { attributes: true, attributeFilter: ['data-active'] });
  size.observe(el);
  view.observe(el);
  const events = new AbortController();
  const options = { signal: events.signal };
  el.addEventListener('pointermove', move, options);
  el.addEventListener('pointerleave', reset, options);
  window.addEventListener('scroll', wake, options);
  document.addEventListener('visibilitychange', sync, options);
  motion.addEventListener('change', sync, options);
  canvas.addEventListener('webglcontextlost', sync, options);
  canvas.addEventListener('webglcontextrestored', sync, options);
  return () => {
    events.abort();
    size.disconnect();
    selection.disconnect();
    view.disconnect();
    cancelAnimationFrame(frame);
    geometry.dispose();
    material.dispose();
    mesh.dispose();
    renderer.dispose();
    canvas.remove();
  };
}
