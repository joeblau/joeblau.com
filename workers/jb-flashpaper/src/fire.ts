import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Mesh,
  MirroredRepeatWrapping,
  OrthographicCamera,
  PlaneGeometry,
  Points,
  Scene,
  ShaderMaterial,
  TextureLoader,
  Vector2,
  WebGLRenderer,
} from "three";
import paperFragment from "./paper.frag?raw";
import emberVertex from "./embers.vert?raw";
import emberFragment from "./embers.frag?raw";

export async function lightPaper(canvas: HTMLCanvasElement, context: WebGL2RenderingContext) {
  const loader = new TextureLoader();
  const [paper, edge, fire] = await Promise.all(
    ["/paper.webp", "/edge.webp", "/flame.webp"].map((url) => loader.loadAsync(url)),
  );
  fire.wrapS = MirroredRepeatWrapping;
  const renderer = new WebGLRenderer({ canvas, context });
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const scene = new Scene();
  const uniforms = {
    paper: { value: paper },
    edge: { value: edge },
    fire: { value: fire },
    time: { value: 0 },
    viewport: { value: new Vector2() },
    pixelRatio: { value: 1 },
  };

  scene.add(new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    uniforms,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0., 1.);
      }
    `,
    fragmentShader: paperFragment,
    depthTest: false,
  })));

  const embers = new BufferGeometry();
  const maxEmbers = 600;
  const seeds = Float32Array.from({ length: maxEmbers * 3 }, () => Math.random());
  embers.setAttribute("position", new BufferAttribute(seeds, 3));
  const sparks = new Points(embers, new ShaderMaterial({
    uniforms,
    vertexShader: emberVertex,
    fragmentShader: emberFragment,
    transparent: true,
    blending: AdditiveBlending,
    depthTest: false,
  }));
  sparks.frustumCulled = false;
  scene.add(sparks);

  let lastTime = 0;
  function draw(now: number) {
    uniforms.time.value += Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    renderer.render(scene, camera);
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height || context.isContextLost()) return;
    // Limit fragment work on high-density screens and large external displays.
    const ratio = Math.min(window.devicePixelRatio, 2, Math.sqrt(2_400_000 / (width * height)));
    renderer.setDrawingBufferSize(width, height, ratio);
    uniforms.viewport.value.set(width, height);
    uniforms.pixelRatio.value = ratio;
    embers.setDrawRange(0, Math.min(maxEmbers, Math.round(76 + width * height / 3300)));
    renderer.render(scene, camera);
  }

  new ResizeObserver(resize).observe(canvas);
  canvas.addEventListener("webglcontextrestored", resize);
  return (playing: boolean) => {
    const lost = context.isContextLost();
    canvas.classList.toggle("lit", !lost);
    if (playing && !lost) {
      lastTime = performance.now();
      renderer.setAnimationLoop(draw);
    } else {
      renderer.setAnimationLoop(null);
    }
  };
}
