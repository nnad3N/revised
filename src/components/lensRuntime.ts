import LensWorker from "../workers/lens.worker?worker";
import type { LensMessage, LensTarget } from "../workers/lens.worker";

const MAX_DPR = 1.5;
const KEYBOARD_NUDGE_DURATION = 1 / 40;
const KEYBOARD_MAX_FRAME_DURATION = 1 / 20;

export const clamp = (value: number, { min, max }: { min: number; max: number }) =>
  Math.min(Math.max(value, min), max);

type KeyboardAction = "move-up" | "move-down" | "move-left" | "move-right" | "grow" | "shrink";

const KEY_ACTIONS: Partial<Record<string, KeyboardAction>> = {
  ArrowUp: "move-up",
  ArrowDown: "move-down",
  ArrowLeft: "move-left",
  ArrowRight: "move-right",
  "+": "grow",
  "-": "shrink",
};

const CODE_ACTIONS: Partial<Record<string, KeyboardAction>> = {
  NumpadAdd: "grow",
  NumpadSubtract: "shrink",
};

const keyboardActionFromEvent = (event: KeyboardEvent): KeyboardAction | null =>
  KEY_ACTIONS[event.key] ?? CODE_ACTIONS[event.code] ?? null;

export const createKeyboardController = ({
  onStep,
  onActiveChange,
}: {
  onStep: (step: { dx: number; dy: number; resize: number; duration: number }) => void;
  onActiveChange: (active: boolean) => void;
}) => {
  const actions = new Set<KeyboardAction>();
  let frame: number | null = null;
  let lastTime = 0;

  const applyStep = (duration: number) => {
    let dx = Number(actions.has("move-right")) - Number(actions.has("move-left"));
    let dy = Number(actions.has("move-down")) - Number(actions.has("move-up"));
    const length = Math.hypot(dx, dy);
    if (length > 1) {
      dx /= length;
      dy /= length;
    }

    let resize = 0;
    for (const action of actions) {
      if (action === "grow") resize = 1;
      if (action === "shrink") resize = -1;
    }

    onStep({ dx, dy, resize, duration });
  };

  const stop = () => {
    const wasActive = actions.size > 0;
    actions.clear();
    if (frame !== null) {
      cancelAnimationFrame(frame);
      frame = null;
    }
    if (wasActive) onActiveChange(false);
  };

  const start = () => {
    if (frame !== null) return;
    lastTime = performance.now();
    onActiveChange(true);

    const tick = (now: number) => {
      if (actions.size === 0) {
        frame = null;
        return;
      }
      const duration = clamp((now - lastTime) / 1000, {
        min: 0,
        max: KEYBOARD_MAX_FRAME_DURATION,
      });
      lastTime = now;
      applyStep(duration);
      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const action = keyboardActionFromEvent(event);
    if (action === null) return false;

    event.preventDefault();
    if (actions.has(action)) return true;

    actions.add(action);
    applyStep(KEYBOARD_NUDGE_DURATION);
    start();
    return true;
  };

  const onKeyUp = (event: KeyboardEvent) => {
    const action = keyboardActionFromEvent(event);
    if (action === null) return;

    event.preventDefault();
    actions.delete(action);
    if (actions.size === 0) stop();
  };

  return { onKeyDown, onKeyUp, stop };
};

export const createLensWorker = ({
  root,
  canvas,
  textureSrc,
  initialTarget,
  onReady,
}: {
  root: HTMLElement;
  canvas: HTMLCanvasElement;
  textureSrc: string;
  initialTarget: LensTarget;
  onReady: () => void;
}) => {
  const worker = new LensWorker();
  const post = (message: LensMessage, transfer?: Transferable[]) => {
    if (transfer) {
      worker.postMessage(message, transfer);
    } else {
      worker.postMessage(message);
    }
  };

  const canvasSize = () =>
    Math.max(1, Math.round(root.clientWidth * Math.min(window.devicePixelRatio || 1, MAX_DPR)));

  const handleMessage = (event: MessageEvent<{ type: string }>) => {
    if (event.data.type === "ready") onReady();
  };
  worker.addEventListener("message", handleMessage);

  const offscreen = canvas.transferControlToOffscreen();
  post(
    {
      type: "init",
      canvas: offscreen,
      textureSrc,
      size: canvasSize(),
      ...initialTarget,
    },
    [offscreen],
  );

  const resizeObserver = new ResizeObserver(() => {
    post({ type: "resize", size: canvasSize() });
  });
  resizeObserver.observe(root);

  return {
    setState: (target: LensTarget) => {
      post({ type: "state", ...target });
    },
    dispose: () => {
      resizeObserver.disconnect();
      worker.removeEventListener("message", handleMessage);
      worker.terminate();
    },
  };
};
