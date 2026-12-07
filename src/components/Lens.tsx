import { createEffect, onSettled } from "solid-js";
import LensWorker from "../workers/lens.worker?worker";
import { LENS_SIZE, type LensState, lensStore, setLensStore } from "../state";

const MAX_DPR = 1.5;
const LENS_SIZE_MIN = 0.1;
const LENS_SIZE_MAX = 0.4;
const WHEEL_SENSITIVITY = 0.0002;
const PINCH_WHEEL_SENSITIVITY = 0.004;
const LENS_BEZEL = 0.012;
const LENS_ZOOM = 1.5;
const LENS_REFRACTION = 0.01;
const HOVER_LIGHT_ANGLE = (Math.PI * 5) / 180;
const LIGHT_ROTATE_DURATION = 250;
const KEYBOARD_MOVE_SPEED = 0.42;
const KEYBOARD_RESIZE_SPEED = 0.24;
const KEYBOARD_NUDGE_DURATION = 1 / 40;
const KEYBOARD_MAX_FRAME_DURATION = 1 / 20;
const DRAG_THRESHOLD_PX = 6;

type LensProps = {
  id: string;
  textureSrc: string;
};

type Point = {
  x: number;
  y: number;
};

type KeyboardAction =
  "move-up" | "move-down" | "move-left" | "move-right" | "grow" | "shrink";

type Context = {
  root: HTMLDivElement | undefined;
  canvas: HTMLCanvasElement | undefined;
  handle: HTMLButtonElement | undefined;
  worker: Worker | null;
  dragOffset: Point;
  activePointerId: number | null;
  pointerDownPos: Point;
  pointerMoved: boolean;
  pickedUpOnThisDown: boolean;
  pinchedInGesture: boolean;
  touches: Map<number, Point>;
  pinchDistance: number;
  pinchLensSize: number;
  pressFrame: number | null;
  lightFrame: number | null;
  keyboardActions: Set<KeyboardAction>;
  keyboardFrame: number | null;
  keyboardLastTime: number;
};

const clamp = (value: number, { min, max }: { min: number; max: number }) =>
  Math.min(Math.max(value, min), max);

const distanceBetween = ({ from, to }: { from: Point; to: Point }) =>
  Math.hypot(to.x - from.x, to.y - from.y);

const uniformsFromState = (state: LensState) => ({
  centerX: state.center.x,
  centerY: state.center.y,
  lensSize: state.lensSize,
  bezelWidth: LENS_BEZEL * (state.lensSize / LENS_SIZE),
  zoom: LENS_ZOOM * Math.sqrt(state.lensSize / LENS_SIZE),
  refraction: LENS_REFRACTION,
  press: state.press,
  lightAngle: state.lightAngle,
});

const keyboardActionFromEvent = (
  event: KeyboardEvent,
): KeyboardAction | null => {
  if (event.key === "ArrowUp") return "move-up";
  if (event.key === "ArrowDown") return "move-down";
  if (event.key === "ArrowLeft") return "move-left";
  if (event.key === "ArrowRight") return "move-right";
  if (event.key === "+" || event.code === "NumpadAdd") return "grow";
  if (event.key === "-" || event.code === "NumpadSubtract") return "shrink";
  return null;
};

export const Lens = (props: LensProps) => {
  const ctx: Context = {
    root: undefined,
    canvas: undefined,
    handle: undefined,
    worker: null,
    dragOffset: { x: 0, y: 0 },
    activePointerId: null,
    pointerDownPos: { x: 0, y: 0 },
    pointerMoved: false,
    pickedUpOnThisDown: false,
    pinchedInGesture: false,
    touches: new Map(),
    pinchDistance: 0,
    pinchLensSize: LENS_SIZE,
    pressFrame: null,
    lightFrame: null,
    keyboardActions: new Set(),
    keyboardFrame: null,
    keyboardLastTime: 0,
  };

  const lens = () => lensStore.lenses[props.id];

  const update = (fn: (state: LensState) => void) => {
    setLensStore((store) => {
      fn(store.lenses[props.id]);
    });
  };

  const centerFromPointer = ({
    clientX,
    clientY,
  }: {
    clientX: number;
    clientY: number;
  }): Point => {
    const rect = ctx.root!.getBoundingClientRect();
    return {
      x: clamp((clientX - rect.left) / rect.width - ctx.dragOffset.x, {
        min: 0,
        max: 1,
      }),
      y: clamp((clientY - rect.top) / rect.height - ctx.dragOffset.y, {
        min: 0,
        max: 1,
      }),
    };
  };

  const setDragOffsetFromPointer = ({
    clientX,
    clientY,
  }: {
    clientX: number;
    clientY: number;
  }) => {
    const rect = ctx.root!.getBoundingClientRect();
    const { center } = lens();
    ctx.dragOffset = {
      x: (clientX - rect.left) / rect.width - center.x,
      y: (clientY - rect.top) / rect.height - center.y,
    };
  };

  const animateLightAngle = (target: number) => {
    if (ctx.lightFrame !== null) cancelAnimationFrame(ctx.lightFrame);
    const from = lens().lightAngle;
    if (from === target) {
      ctx.lightFrame = null;
      return;
    }

    const start = performance.now();
    const tick = (now: number) => {
      const progress = clamp((now - start) / LIGHT_ROTATE_DURATION, {
        min: 0,
        max: 1,
      });
      const eased = 0.5 - Math.cos(progress * Math.PI) * 0.5;
      update((state) => {
        state.lightAngle =
          progress < 1 ? from + (target - from) * eased : target;
      });
      ctx.lightFrame = progress < 1 ? requestAnimationFrame(tick) : null;
    };
    ctx.lightFrame = requestAnimationFrame(tick);
  };

  const animatePress = (target: number) => {
    if (ctx.pressFrame !== null) cancelAnimationFrame(ctx.pressFrame);
    const from = lens().press;
    if (from === target) {
      ctx.pressFrame = null;
      return;
    }

    const start = performance.now();
    const duration = target > from ? 180 : 240;
    const tick = (now: number) => {
      const progress = clamp((now - start) / duration, { min: 0, max: 1 });
      const eased = 1 - Math.pow(1 - progress, target > from ? 3 : 4);
      update((state) => {
        state.press = progress < 1 ? from + (target - from) * eased : target;
      });
      ctx.pressFrame = progress < 1 ? requestAnimationFrame(tick) : null;
    };
    ctx.pressFrame = requestAnimationFrame(tick);
  };

  const stopKeyboardMotion = () => {
    ctx.keyboardActions.clear();
    if (ctx.keyboardFrame !== null) {
      cancelAnimationFrame(ctx.keyboardFrame);
      ctx.keyboardFrame = null;
    }
  };

  const applyKeyboardMotion = (duration: number) => {
    let dx =
      Number(ctx.keyboardActions.has("move-right")) -
      Number(ctx.keyboardActions.has("move-left"));
    let dy =
      Number(ctx.keyboardActions.has("move-down")) -
      Number(ctx.keyboardActions.has("move-up"));
    const length = Math.hypot(dx, dy);
    if (length > 1) {
      dx /= length;
      dy /= length;
    }

    let resize = 0;
    for (const action of ctx.keyboardActions) {
      if (action === "grow") resize = 1;
      if (action === "shrink") resize = -1;
    }

    update((state) => {
      state.center.x = clamp(
        state.center.x + dx * KEYBOARD_MOVE_SPEED * duration,
        { min: 0, max: 1 },
      );
      state.center.y = clamp(
        state.center.y + dy * KEYBOARD_MOVE_SPEED * duration,
        { min: 0, max: 1 },
      );
      state.lensSize = clamp(
        state.lensSize + resize * KEYBOARD_RESIZE_SPEED * duration,
        { min: LENS_SIZE_MIN, max: LENS_SIZE_MAX },
      );
    });
  };

  const startKeyboardMotion = () => {
    if (ctx.keyboardFrame !== null) return;
    ctx.keyboardLastTime = performance.now();
    animatePress(1);

    const tick = (now: number) => {
      if (ctx.keyboardActions.size === 0) {
        ctx.keyboardFrame = null;
        return;
      }
      const duration = clamp((now - ctx.keyboardLastTime) / 1000, {
        min: 0,
        max: KEYBOARD_MAX_FRAME_DURATION,
      });
      ctx.keyboardLastTime = now;
      applyKeyboardMotion(duration);
      ctx.keyboardFrame = requestAnimationFrame(tick);
    };
    ctx.keyboardFrame = requestAnimationFrame(tick);
  };

  const drop = (nextCenter?: Point) => {
    ctx.activePointerId = null;
    ctx.pointerMoved = false;
    ctx.pickedUpOnThisDown = false;
    ctx.pinchedInGesture = false;
    ctx.touches.clear();
    ctx.pinchDistance = 0;

    update((state) => {
      if (nextCenter) {
        state.center.x = nextCenter.x;
        state.center.y = nextCenter.y;
      }
      state.grabbed = false;
    });
    animatePress(0);
  };

  const cancelActiveWork = () => {
    if (ctx.pressFrame !== null) {
      cancelAnimationFrame(ctx.pressFrame);
      ctx.pressFrame = null;
    }
    if (ctx.lightFrame !== null) {
      cancelAnimationFrame(ctx.lightFrame);
      ctx.lightFrame = null;
    }
    stopKeyboardMotion();
    ctx.dragOffset = { x: 0, y: 0 };
    ctx.activePointerId = null;
    ctx.pointerMoved = false;
    ctx.pickedUpOnThisDown = false;
    ctx.pinchedInGesture = false;
    ctx.touches.clear();
    ctx.pinchDistance = 0;
    ctx.pinchLensSize = LENS_SIZE;
    ctx.keyboardLastTime = 0;
  };

  createEffect(
    () => uniformsFromState(lens()),
    (uniforms) => {
      ctx.worker?.postMessage({ type: "render", ...uniforms });
    },
  );

  createEffect(() => lensStore.resetCount, cancelActiveWork, { defer: true });

  onSettled(() => {
    const root = ctx.root;
    const canvas = ctx.canvas;
    if (!root || !canvas) return;

    const worker = new LensWorker();
    ctx.worker = worker;

    const handleWorkerMessage = (event: MessageEvent<{ type: string }>) => {
      if (event.data.type === "ready") {
        update((state) => {
          state.ready = true;
        });
      }
    };
    worker.addEventListener("message", handleWorkerMessage);

    const canvasSize = () =>
      Math.max(
        1,
        Math.round(
          root.clientWidth * Math.min(window.devicePixelRatio || 1, MAX_DPR),
        ),
      );

    const offscreen = canvas.transferControlToOffscreen();
    worker.postMessage(
      {
        type: "init",
        canvas: offscreen,
        textureSrc: props.textureSrc,
        size: canvasSize(),
        ...uniformsFromState(lens()),
      },
      [offscreen],
    );

    const resizeObserver = new ResizeObserver(() => {
      worker.postMessage({ type: "resize", size: canvasSize() });
    });
    resizeObserver.observe(root);

    const handleWheel = (event: WheelEvent) => {
      if (!lens().grabbed) return;
      event.preventDefault();
      const sensitivity = event.ctrlKey
        ? PINCH_WHEEL_SENSITIVITY
        : WHEEL_SENSITIVITY;
      update((state) => {
        state.lensSize = clamp(state.lensSize - event.deltaY * sensitivity, {
          min: LENS_SIZE_MIN,
          max: LENS_SIZE_MAX,
        });
      });
    };

    const handlePointerEnd = (event: PointerEvent) => {
      if (ctx.touches.has(event.pointerId)) {
        ctx.touches.delete(event.pointerId);
        if (ctx.touches.size < 2) ctx.pinchDistance = 0;
      }

      if (event.pointerId === ctx.activePointerId) {
        const shouldDrop =
          event.type === "pointerup" &&
          lens().grabbed &&
          !ctx.pickedUpOnThisDown &&
          !ctx.pointerMoved &&
          !ctx.pinchedInGesture;

        ctx.activePointerId = null;
        ctx.pickedUpOnThisDown = false;
        ctx.pointerMoved = false;

        if (shouldDrop) drop();
      }

      if (ctx.touches.size === 0) ctx.pinchedInGesture = false;
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && lens().grabbed) drop();
    };

    root.addEventListener("wheel", handleWheel, { passive: false });
    window.addEventListener("pointerup", handlePointerEnd);
    window.addEventListener("pointercancel", handlePointerEnd);
    window.addEventListener("keydown", handleEscape);

    return () => {
      cancelActiveWork();
      root.removeEventListener("wheel", handleWheel);
      window.removeEventListener("pointerup", handlePointerEnd);
      window.removeEventListener("pointercancel", handlePointerEnd);
      window.removeEventListener("keydown", handleEscape);
      resizeObserver.disconnect();
      worker.removeEventListener("message", handleWorkerMessage);
      worker.terminate();
      ctx.worker = null;
    };
  });

  const handleRootPointerLeave = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    if (lens().grabbed) {
      drop(centerFromPointer(event));
    }
    animateLightAngle(0);
  };

  const handleButtonPointerDown = (event: PointerEvent) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (lens().grabbed) return;

    event.stopPropagation();
    setDragOffsetFromPointer(event);
    ctx.activePointerId = event.pointerId;
    ctx.pointerDownPos = { x: event.clientX, y: event.clientY };
    ctx.pointerMoved = false;
    ctx.pickedUpOnThisDown = true;
    ctx.pinchedInGesture = false;

    if (event.pointerType === "touch") {
      ctx.touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }

    update((state) => {
      state.grabbed = true;
    });
    animatePress(1);
  };

  const handleRootPointerDown = (event: PointerEvent) => {
    if (!lens().grabbed) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;

    if (event.pointerType === "touch") {
      ctx.touches.set(event.pointerId, { x: event.clientX, y: event.clientY });

      if (ctx.touches.size === 2) {
        ctx.pinchedInGesture = true;
        ctx.activePointerId = null;
        const [from, to] = Array.from(ctx.touches.values());
        ctx.pinchDistance = distanceBetween({ from, to });
        ctx.pinchLensSize = lens().lensSize;
        return;
      }

      if (ctx.touches.size > 2) return;
    }

    setDragOffsetFromPointer(event);
    ctx.activePointerId = event.pointerId;
    ctx.pointerDownPos = { x: event.clientX, y: event.clientY };
    ctx.pointerMoved = false;
    ctx.pickedUpOnThisDown = false;
    ctx.pinchedInGesture = false;
  };

  const handleRootPointerMove = (event: PointerEvent) => {
    if (!lens().grabbed) return;

    if (event.pointerType === "touch") {
      if (!ctx.touches.has(event.pointerId)) return;
      ctx.touches.set(event.pointerId, { x: event.clientX, y: event.clientY });

      if (ctx.touches.size >= 2 && ctx.pinchDistance > 0) {
        const [from, to] = Array.from(ctx.touches.values());
        const nextSize = clamp(
          ctx.pinchLensSize *
            (distanceBetween({ from, to }) / ctx.pinchDistance),
          { min: LENS_SIZE_MIN, max: LENS_SIZE_MAX },
        );
        update((state) => {
          state.lensSize = nextSize;
        });
        return;
      }

      if (event.pointerId !== ctx.activePointerId || ctx.pinchedInGesture) {
        return;
      }
    }

    if (
      event.pointerId === ctx.activePointerId &&
      !ctx.pointerMoved &&
      distanceBetween({
        from: ctx.pointerDownPos,
        to: { x: event.clientX, y: event.clientY },
      }) >= DRAG_THRESHOLD_PX
    ) {
      ctx.pointerMoved = true;
    }

    const next = centerFromPointer(event);
    update((state) => {
      state.center.x = next.x;
      state.center.y = next.y;
    });
  };

  const handleButtonKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && lens().grabbed) {
      event.preventDefault();
      drop();
      return;
    }

    const action = keyboardActionFromEvent(event);
    if (action === null) return;

    event.preventDefault();
    if (ctx.keyboardActions.has(action)) return;

    ctx.keyboardActions.add(action);
    applyKeyboardMotion(KEYBOARD_NUDGE_DURATION);
    startKeyboardMotion();
  };

  const handleButtonKeyUp = (event: KeyboardEvent) => {
    const action = keyboardActionFromEvent(event);
    if (action === null) return;

    event.preventDefault();
    ctx.keyboardActions.delete(action);
    if (ctx.keyboardActions.size === 0) {
      stopKeyboardMotion();
      if (!lens().grabbed && !ctx.handle?.matches(":focus-visible")) {
        animatePress(0);
      }
    }
  };

  return (
    <div
      class="group/lens absolute inset-0 touch-pan-y data-grabbed:cursor-none data-grabbed:touch-none data-grabbed:**:cursor-none"
      data-ready={lens().ready ? "" : undefined}
      data-grabbed={lens().grabbed ? "" : undefined}
      onPointerEnter={() => animateLightAngle(HOVER_LIGHT_ANGLE)}
      onPointerLeave={handleRootPointerLeave}
      onPointerDown={handleRootPointerDown}
      onPointerMove={handleRootPointerMove}
      ref={(el) => {
        ctx.root = el;
      }}
    >
      <canvas
        class="pointer-events-none absolute inset-0 size-full opacity-0 transition-opacity duration-400 ease-[ease] group-data-ready/lens:opacity-100"
        aria-hidden="true"
        ref={(el) => {
          ctx.canvas = el;
        }}
      />
      <button
        class="absolute top-(--lens-y) left-(--lens-x) size-(--lens-size) -translate-x-1/2 -translate-y-1/2 scale-(--lens-press-scale) cursor-grab touch-none rounded-full outline-none group-data-grabbed/lens:cursor-none"
        style={{
          "--lens-x": `${lens().center.x * 100}%`,
          "--lens-y": `${lens().center.y * 100}%`,
          "--lens-size": `${lens().lensSize * 100}%`,
          "--lens-press-scale": `${1 + lens().press * 0.035}`,
        }}
        data-lens-handle=""
        type="button"
        aria-pressed={lens().grabbed ? "true" : "false"}
        aria-label="Magnifying lens. Click to pick up or place down, scroll or pinch while held to resize, or use the arrow keys and plus or minus."
        onPointerDown={handleButtonPointerDown}
        onFocus={() => {
          if (ctx.handle?.matches(":focus-visible") && !lens().grabbed) {
            animatePress(1);
          }
          animateLightAngle(HOVER_LIGHT_ANGLE);
        }}
        onBlur={() => {
          stopKeyboardMotion();
          if (!lens().grabbed) animatePress(0);
          animateLightAngle(0);
        }}
        onKeyDown={handleButtonKeyDown}
        onKeyUp={handleButtonKeyUp}
        ref={(el) => {
          ctx.handle = el;
        }}
      />
    </div>
  );
};
