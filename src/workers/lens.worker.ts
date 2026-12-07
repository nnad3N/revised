/// <reference lib="webworker" />

import fragmentShader from "../shaders/lens.frag.glsl?raw";
import vertexShader from "../shaders/lens.vert.glsl?raw";

const LENS_BASE_SIZE = 0.2;
const LENS_BASE_BEZEL = 0.012;
const LENS_BASE_ZOOM = 1.5;
const LENS_REFRACTION = 0.01;
const HOVER_LIGHT_ANGLE = (Math.PI * 5) / 180;
const PRESS_RISE_SPEED = 22;
const PRESS_FALL_SPEED = 16;
const LIGHT_INTERP_SPEED = 14;
const MAX_DT = 1 / 20;
const SETTLE_EPSILON = 0.0005;
const QUAD_SHADOW_MARGIN = 0.05;

const BASE_SHADOW_LENGTH = Math.hypot(0.72, -0.7);
const BASE_SHADOW_X = 0.72 / BASE_SHADOW_LENGTH;
const BASE_SHADOW_Y = -0.7 / BASE_SHADOW_LENGTH;

type LensTarget = {
  centerX: number;
  centerY: number;
  lensSize: number;
  lifted: boolean;
  lit: boolean;
};

type InitMessage = LensTarget & {
  type: "init";
  canvas: OffscreenCanvas;
  textureSrc: string;
  size: number;
};

type StateMessage = LensTarget & {
  type: "state";
};

type ResizeMessage = {
  type: "resize";
  size: number;
};

type LensMessage = InitMessage | StateMessage | ResizeMessage;

type Uniforms = {
  lensCenter: WebGLUniformLocation;
  quadHalfSize: WebGLUniformLocation;
  lensSize: WebGLUniformLocation;
  bezelWidth: WebGLUniformLocation;
  zoom: WebGLUniformLocation;
  refraction: WebGLUniformLocation;
  press: WebGLUniformLocation;
  shadowDir: WebGLUniformLocation;
  texelSize: WebGLUniformLocation;
};

type ReadyState = {
  kind: "ready";
  canvas: OffscreenCanvas;
  gl: WebGLRenderingContext;
  program: WebGLProgram;
  uniforms: Uniforms;
  target: LensTarget;
  press: number;
  lightAngle: number;
  pendingSize: number | null;
};

type WorkerState =
  | { kind: "idle" }
  | {
      kind: "initializing";
      canvas: OffscreenCanvas;
      target: LensTarget;
      pendingSize: number | null;
    }
  | ReadyState;

let state: WorkerState = { kind: "idle" };
let frame: number | null = null;
let lastTickTime: number | null = null;

const damp = ({
  current,
  target,
  speed,
  dt,
}: {
  current: number;
  target: number;
  speed: number;
  dt: number;
}) => {
  if (Math.abs(target - current) <= SETTLE_EPSILON) return target;
  return current + (target - current) * (1 - Math.exp(-speed * dt));
};

const compileShader = ({
  gl,
  type,
  source,
}: {
  gl: WebGLRenderingContext;
  type: number;
  source: string;
}) => {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("Could not create WebGL shader");

  gl.shaderSource(shader, source);
  gl.compileShader(shader);

  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(shader) ?? "Unknown shader error";
    gl.deleteShader(shader);
    throw new Error(message);
  }

  return shader;
};

const createProgram = (gl: WebGLRenderingContext) => {
  const program = gl.createProgram();
  if (!program) throw new Error("Could not create WebGL program");

  const vertex = compileShader({
    gl,
    type: gl.VERTEX_SHADER,
    source: vertexShader,
  });
  const fragment = compileShader({
    gl,
    type: gl.FRAGMENT_SHADER,
    source: fragmentShader,
  });
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const message = gl.getProgramInfoLog(program) ?? "Unknown link error";
    gl.deleteProgram(program);
    throw new Error(message);
  }

  return program;
};

const getUniform = ({
  gl,
  program,
  name,
}: {
  gl: WebGLRenderingContext;
  program: WebGLProgram;
  name: string;
}) => {
  const location = gl.getUniformLocation(program, name);
  if (!location) throw new Error(`Missing WebGL uniform: ${name}`);
  return location;
};

const render = (ready: ReadyState) => {
  const { gl, program, uniforms, target, press, lightAngle, canvas } = ready;

  if (
    ready.pendingSize !== null &&
    (canvas.width !== ready.pendingSize || canvas.height !== ready.pendingSize)
  ) {
    canvas.width = ready.pendingSize;
    canvas.height = ready.pendingSize;
    gl.viewport(0, 0, ready.pendingSize, ready.pendingSize);
  }
  ready.pendingSize = null;

  const sizeRatio = target.lensSize / LENS_BASE_SIZE;
  const radius = target.lensSize * 0.5 * (1 + press * 0.035);
  const sinA = Math.sin(lightAngle);
  const cosA = Math.cos(lightAngle);

  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.useProgram(program);
  gl.uniform2f(uniforms.lensCenter, target.centerX, 1 - target.centerY);
  gl.uniform1f(uniforms.quadHalfSize, radius + QUAD_SHADOW_MARGIN);
  gl.uniform1f(uniforms.lensSize, target.lensSize);
  gl.uniform1f(uniforms.bezelWidth, LENS_BASE_BEZEL * sizeRatio);
  gl.uniform1f(uniforms.zoom, LENS_BASE_ZOOM * Math.sqrt(sizeRatio));
  gl.uniform1f(uniforms.refraction, LENS_REFRACTION);
  gl.uniform1f(uniforms.press, press);
  gl.uniform2f(
    uniforms.shadowDir,
    cosA * BASE_SHADOW_X + sinA * BASE_SHADOW_Y,
    -sinA * BASE_SHADOW_X + cosA * BASE_SHADOW_Y,
  );
  gl.uniform1f(uniforms.texelSize, 1 / Math.max(canvas.width, 1));
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
};

const tick = (now: number) => {
  frame = null;
  if (state.kind !== "ready") return;

  const dt = lastTickTime === null ? 1 / 60 : Math.min((now - lastTickTime) / 1000, MAX_DT);
  lastTickTime = now;

  const targetPress = state.target.lifted ? 1 : 0;
  const targetLightAngle = state.target.lit ? HOVER_LIGHT_ANGLE : 0;

  state.press = damp({
    current: state.press,
    target: targetPress,
    speed: targetPress > state.press ? PRESS_RISE_SPEED : PRESS_FALL_SPEED,
    dt,
  });
  state.lightAngle = damp({
    current: state.lightAngle,
    target: targetLightAngle,
    speed: LIGHT_INTERP_SPEED,
    dt,
  });

  render(state);

  const animating = state.press !== targetPress || state.lightAngle !== targetLightAngle;

  if (animating) {
    frame = self.requestAnimationFrame(tick);
  } else {
    lastTickTime = null;
  }
};

const scheduleFrame = () => {
  if (frame === null) {
    frame = self.requestAnimationFrame(tick);
  }
};

const initialize = async (message: InitMessage) => {
  const { canvas } = message;
  canvas.width = message.size;
  canvas.height = message.size;
  state = {
    kind: "initializing",
    canvas,
    target: {
      centerX: message.centerX,
      centerY: message.centerY,
      lensSize: message.lensSize,
      lifted: message.lifted,
      lit: message.lit,
    },
    pendingSize: null,
  };

  const gl = canvas.getContext("webgl", {
    antialias: false,
    alpha: true,
    depth: false,
    stencil: false,
    premultipliedAlpha: true,
    powerPreference: "high-performance",
  });
  if (!gl) return;

  const program = createProgram(gl);
  gl.useProgram(program);
  gl.clearColor(0, 0, 0, 0);

  const positionBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

  const position = gl.getAttribLocation(program, "aPosition");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  const response = await fetch(message.textureSrc);
  const image = await createImageBitmap(await response.blob(), {
    imageOrientation: "flipY",
  });
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.generateMipmap(gl.TEXTURE_2D);
  image.close();

  gl.uniform1i(getUniform({ gl, program, name: "uImage" }), 0);
  const uniforms: Uniforms = {
    lensCenter: getUniform({ gl, program, name: "uLensCenter" }),
    quadHalfSize: getUniform({ gl, program, name: "uQuadHalfSize" }),
    lensSize: getUniform({ gl, program, name: "uLensSize" }),
    bezelWidth: getUniform({ gl, program, name: "uBezelWidth" }),
    zoom: getUniform({ gl, program, name: "uZoom" }),
    refraction: getUniform({ gl, program, name: "uRefraction" }),
    press: getUniform({ gl, program, name: "uPress" }),
    shadowDir: getUniform({ gl, program, name: "uShadowDir" }),
    texelSize: getUniform({ gl, program, name: "uTexelSize" }),
  };

  if (state.kind !== "initializing") return;

  gl.viewport(0, 0, canvas.width, canvas.height);
  state = {
    kind: "ready",
    canvas,
    gl,
    program,
    uniforms,
    target: state.target,
    press: state.target.lifted ? 1 : 0,
    lightAngle: state.target.lit ? HOVER_LIGHT_ANGLE : 0,
    pendingSize: state.pendingSize,
  };
  render(state);
  self.postMessage({ type: "ready" });
};

self.addEventListener("message", (event: MessageEvent<LensMessage>) => {
  const message = event.data;

  if (message.type === "init") {
    void initialize(message);
    return;
  }

  if (state.kind === "idle") return;

  if (message.type === "resize") {
    state.pendingSize = message.size;
    if (state.kind === "ready") scheduleFrame();
    return;
  }

  state.target = {
    centerX: message.centerX,
    centerY: message.centerY,
    lensSize: message.lensSize,
    lifted: message.lifted,
    lit: message.lit,
  };
  if (state.kind === "ready") scheduleFrame();
});
