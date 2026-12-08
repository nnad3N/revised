import { createEffect, createMemo, createSignal, onSettled } from "solid-js";
import { type LensId, type LensState, lensStore, setLensStore } from "../state";
import { clamp, createKeyboardController, createLensWorker } from "./lensRuntime";

const LENS_SIZE_MIN = 0.1;
const LENS_SIZE_MAX = 0.4;
const WHEEL_SENSITIVITY = 0.0002;
const PINCH_WHEEL_SENSITIVITY = 0.004;
const KEYBOARD_MOVE_SPEED = 0.42;
const KEYBOARD_RESIZE_SPEED = 0.24;
const DRAG_THRESHOLD_PX = 6;

type LensProps = {
  id: LensId;
  textureSrc: string;
};

type Point = {
  x: number;
  y: number;
};

type PointerGesture =
  | { kind: "idle" }
  | {
      kind: "pressed";
      pointerId: number;
      downPos: Point;
      moved: boolean;
      canDropOnUp: boolean;
    }
  | {
      kind: "pinching";
      initialDistance: number;
      initialLensSize: number;
    };

const distanceBetween = ({ from, to }: { from: Point; to: Point }) =>
  Math.hypot(to.x - from.x, to.y - from.y);

export const Lens = (props: LensProps) => {
  let root: HTMLDivElement | undefined;
  let canvas: HTMLCanvasElement | undefined;
  let worker: ReturnType<typeof createLensWorker> | null = null;
  let dragOffset: Point = { x: 0, y: 0 };
  let gesture: PointerGesture = { kind: "idle" };
  const touches = new Map<number, Point>();

  const [hovered, setHovered] = createSignal(false);
  const [focused, setFocused] = createSignal(false);
  const [keyboardFocused, setKeyboardFocused] = createSignal(false);
  const [keyboardActive, setKeyboardActive] = createSignal(false);

  const lens = () => lensStore[props.id];
  const lit = createMemo(() => hovered() || focused());
  const lifted = createMemo(() => lens().grabbed || keyboardFocused() || keyboardActive());

  const update = (fn: (state: LensState) => void) => {
    setLensStore((store) => {
      fn(store[props.id]);
    });
  };

  const keyboard = createKeyboardController({
    onActiveChange: setKeyboardActive,
    onStep: ({ dx, dy, resize, duration }) => {
      update((state) => {
        state.center.x = clamp(state.center.x + dx * KEYBOARD_MOVE_SPEED * duration, {
          min: 0,
          max: 1,
        });
        state.center.y = clamp(state.center.y + dy * KEYBOARD_MOVE_SPEED * duration, {
          min: 0,
          max: 1,
        });
        state.lensSize = clamp(state.lensSize + resize * KEYBOARD_RESIZE_SPEED * duration, {
          min: LENS_SIZE_MIN,
          max: LENS_SIZE_MAX,
        });
      });
    },
  });

  const centerFromPointer = ({ clientX, clientY }: { clientX: number; clientY: number }): Point => {
    const rect = root!.getBoundingClientRect();
    return {
      x: clamp((clientX - rect.left) / rect.width - dragOffset.x, {
        min: 0,
        max: 1,
      }),
      y: clamp((clientY - rect.top) / rect.height - dragOffset.y, {
        min: 0,
        max: 1,
      }),
    };
  };

  const setDragOffsetFromPointer = ({ clientX, clientY }: { clientX: number; clientY: number }) => {
    const rect = root!.getBoundingClientRect();
    const { center } = lens();
    dragOffset = {
      x: (clientX - rect.left) / rect.width - center.x,
      y: (clientY - rect.top) / rect.height - center.y,
    };
  };

  const clearGesture = () => {
    gesture = { kind: "idle" };
    touches.clear();
  };

  const drop = (nextCenter?: Point) => {
    clearGesture();
    update((state) => {
      if (nextCenter) {
        state.center.x = nextCenter.x;
        state.center.y = nextCenter.y;
      }
      state.grabbed = false;
    });
  };

  createEffect(
    () => {
      const state = lens();
      return {
        centerX: state.center.x,
        centerY: state.center.y,
        lensSize: state.lensSize,
        lifted: lifted(),
        lit: lit(),
      };
    },
    (target) => {
      worker?.setState(target);
    },
  );

  createEffect(
    () => lens().grabbed,
    (isGrabbed) => {
      if (!isGrabbed) clearGesture();
    },
    { defer: true },
  );

  onSettled(() => {
    if (!root || !canvas) return;
    const currentRoot = root;

    const initial = lens();
    worker = createLensWorker({
      root: currentRoot,
      canvas,
      textureSrc: props.textureSrc,
      initialTarget: {
        centerX: initial.center.x,
        centerY: initial.center.y,
        lensSize: initial.lensSize,
        lifted: lifted(),
        lit: lit(),
      },
      onReady: () => {
        update((state) => {
          state.ready = true;
        });
      },
    });

    const handleWheel = (event: WheelEvent) => {
      if (!lens().grabbed) return;
      event.preventDefault();
      const sensitivity = event.ctrlKey ? PINCH_WHEEL_SENSITIVITY : WHEEL_SENSITIVITY;
      update((state) => {
        state.lensSize = clamp(state.lensSize - event.deltaY * sensitivity, {
          min: LENS_SIZE_MIN,
          max: LENS_SIZE_MAX,
        });
      });
    };

    const handlePointerEnd = (event: PointerEvent) => {
      touches.delete(event.pointerId);

      if (gesture.kind === "pinching") {
        if (touches.size === 0) gesture = { kind: "idle" };
        return;
      }

      if (gesture.kind === "pressed" && gesture.pointerId === event.pointerId) {
        const shouldDrop =
          event.type === "pointerup" && lens().grabbed && gesture.canDropOnUp && !gesture.moved;
        gesture = { kind: "idle" };
        if (shouldDrop) drop();
      }
    };

    const handleOutsidePointerDown = (event: PointerEvent) => {
      if (!lens().grabbed || touches.size > 0) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      if (event.target instanceof Node && currentRoot.contains(event.target)) return;
      drop();
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && lens().grabbed) drop();
    };

    currentRoot.addEventListener("wheel", handleWheel, { passive: false });
    window.addEventListener("pointerdown", handleOutsidePointerDown, { capture: true });
    window.addEventListener("pointerup", handlePointerEnd);
    window.addEventListener("pointercancel", handlePointerEnd);
    window.addEventListener("keydown", handleEscape);

    return () => {
      clearGesture();
      keyboard.stop();
      currentRoot.removeEventListener("wheel", handleWheel);
      window.removeEventListener("pointerdown", handleOutsidePointerDown, { capture: true });
      window.removeEventListener("pointerup", handlePointerEnd);
      window.removeEventListener("pointercancel", handlePointerEnd);
      window.removeEventListener("keydown", handleEscape);
      worker?.dispose();
      worker = null;
    };
  });

  const handleRootPointerLeave = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    setHovered(false);
    if (lens().grabbed) {
      drop(centerFromPointer(event));
    }
  };

  const handleButtonPointerDown = (event: PointerEvent) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (lens().grabbed) return;

    event.stopPropagation();
    setDragOffsetFromPointer(event);
    gesture = {
      kind: "pressed",
      pointerId: event.pointerId,
      downPos: { x: event.clientX, y: event.clientY },
      moved: false,
      canDropOnUp: false,
    };

    if (event.pointerType === "touch") {
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }

    update((state) => {
      state.grabbed = true;
    });
  };

  const handleRootPointerDown = (event: PointerEvent) => {
    if (!lens().grabbed) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;

    if (event.pointerType === "touch") {
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });

      if (touches.size === 2) {
        const [from, to] = Array.from(touches.values());
        gesture = {
          kind: "pinching",
          initialDistance: distanceBetween({ from, to }),
          initialLensSize: lens().lensSize,
        };
        return;
      }

      if (touches.size > 2) return;
    }

    setDragOffsetFromPointer(event);
    gesture = {
      kind: "pressed",
      pointerId: event.pointerId,
      downPos: { x: event.clientX, y: event.clientY },
      moved: false,
      canDropOnUp: true,
    };
  };

  const handleRootPointerMove = (event: PointerEvent) => {
    if (!lens().grabbed) return;

    if (event.pointerType === "touch") {
      if (!touches.has(event.pointerId)) return;
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });

      if (gesture.kind === "pinching") {
        if (touches.size >= 2 && gesture.initialDistance > 0) {
          const [from, to] = Array.from(touches.values());
          const nextSize = clamp(
            gesture.initialLensSize * (distanceBetween({ from, to }) / gesture.initialDistance),
            { min: LENS_SIZE_MIN, max: LENS_SIZE_MAX },
          );
          update((state) => {
            state.lensSize = nextSize;
          });
        }
        return;
      }

      if (gesture.kind !== "pressed" || gesture.pointerId !== event.pointerId) {
        return;
      }
    }

    if (
      gesture.kind === "pressed" &&
      gesture.pointerId === event.pointerId &&
      !gesture.moved &&
      distanceBetween({
        from: gesture.downPos,
        to: { x: event.clientX, y: event.clientY },
      }) >= DRAG_THRESHOLD_PX
    ) {
      gesture.moved = true;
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
    keyboard.onKeyDown(event);
  };

  return (
    <div
      class="absolute inset-0 touch-pan-y data-grabbed:cursor-none data-grabbed:touch-none"
      data-grabbed={lens().grabbed ? "" : undefined}
      onPointerEnter={(event) => {
        if (event.pointerType === "touch") return;
        setHovered(true);
      }}
      onPointerLeave={handleRootPointerLeave}
      onPointerDown={handleRootPointerDown}
      onPointerMove={handleRootPointerMove}
      ref={(el) => {
        root = el;
      }}
    >
      <canvas
        class="pointer-events-none absolute inset-0 size-full opacity-0 transition-opacity duration-400 ease-[ease] data-ready:opacity-100"
        data-ready={lens().ready ? "" : undefined}
        aria-hidden="true"
        ref={(el) => {
          canvas = el;
        }}
      />
      <button
        class="absolute top-(--lens-y) left-(--lens-x) size-(--lens-size) -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none rounded-full transition-transform duration-200 outline-none data-grabbed:cursor-none data-lifted:scale-[1.035]"
        style={{
          "--lens-x": `${lens().center.x * 100}%`,
          "--lens-y": `${lens().center.y * 100}%`,
          "--lens-size": `${lens().lensSize * 100}%`,
        }}
        data-grabbed={lens().grabbed ? "" : undefined}
        data-lifted={lifted() ? "" : undefined}
        type="button"
        aria-pressed={lens().grabbed ? "true" : "false"}
        aria-label="Magnifying lens. Click to pick up or place down, scroll or pinch while held to resize, or use the arrow keys and plus or minus."
        onPointerDown={handleButtonPointerDown}
        onFocus={(event) => {
          setFocused(true);
          setKeyboardFocused(event.currentTarget.matches(":focus-visible"));
        }}
        onBlur={() => {
          keyboard.stop();
          setFocused(false);
          setKeyboardFocused(false);
        }}
        onKeyDown={handleButtonKeyDown}
        onKeyUp={keyboard.onKeyUp}
      />
    </div>
  );
};
