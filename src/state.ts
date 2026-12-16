import { createSignal, createStore } from "solid-js";

const LENS_SIZE = 0.2;
const LENS_INITIAL_CENTER = 1 - LENS_SIZE / 2 - 0.03;

export const STORY_LINE_IDS = [
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
] as const;

export type StoryLineId = (typeof STORY_LINE_IDS)[number];

export type LensId = "scene1" | "scene2" | "scene3";

export type LensState = {
  center: { x: number; y: number };
  lensSize: number;
  grabbed: boolean;
  ready: boolean;
};

const initialLens = (): LensState => ({
  center: { x: LENS_INITIAL_CENTER, y: LENS_INITIAL_CENTER },
  lensSize: LENS_SIZE,
  grabbed: false,
  ready: false,
});

export const [lensStore, setLensStore] = createStore<Record<LensId, LensState>>({
  scene1: initialLens(),
  scene2: initialLens(),
  scene3: initialLens(),
});

export const resetAllLenses = () => {
  setLensStore((state) => {
    for (const id of Object.keys(state) as LensId[]) {
      const ready = state[id].ready;
      state[id] = { ...initialLens(), ready };
    }
  });
};

const [readStoryScrollTarget, setStoryScrollTarget] = createSignal<StoryLineId | null>(null, {
  equals: false,
});

export const storyScrollTarget = readStoryScrollTarget;

export const scrollToStoryLine = (id: StoryLineId) => {
  setStoryScrollTarget(id);
};
