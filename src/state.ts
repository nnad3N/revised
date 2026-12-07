import { createSignal, createStore } from "solid-js";

export const LENS_SIZE = 0.2;
export const LENS_INITIAL_CENTER = 1 - LENS_SIZE / 2 - 0.03;

export type LensState = {
  center: { x: number; y: number };
  lensSize: number;
  grabbed: boolean;
  press: number;
  lightAngle: number;
  ready: boolean;
};

const initialLens = (): LensState => ({
  center: { x: LENS_INITIAL_CENTER, y: LENS_INITIAL_CENTER },
  lensSize: LENS_SIZE,
  grabbed: false,
  press: 0,
  lightAngle: 0,
  ready: false,
});

export const [lensStore, setLensStore] = createStore<{
  lenses: Record<string, LensState>;
  resetCount: number;
}>({
  lenses: {
    scene1: initialLens(),
    scene2: initialLens(),
    scene3: initialLens(),
  },
  resetCount: 0,
});

export const resetAllLenses = () => {
  setLensStore((state) => {
    for (const id of Object.keys(state.lenses)) {
      const ready = state.lenses[id].ready;
      state.lenses[id] = { ...initialLens(), ready };
    }
    state.resetCount += 1;
  });
};

let scrollSeq = 0;
export const [storyScrollTarget, setStoryScrollTarget] = createSignal<{
  id: string;
  seq: number;
} | null>(null);

export const scrollToStoryLine = (id: string) => {
  scrollSeq += 1;
  setStoryScrollTarget({ id, seq: scrollSeq });
};
