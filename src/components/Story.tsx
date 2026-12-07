import { createEffect, createMemo, createSignal, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { Nav } from "./Nav";
import { storyScrollTarget } from "../state";
import "./story.css";

const LINE_IDS = [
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

const LAST_INDEX = LINE_IDS.length - 1;

type StoryLayout = {
  lineOffsets: number[];
  contactTop: number;
  scrollRange: number;
  scrollHeight: number;
};

type ViewportSample = {
  scrollY: number;
  visualTop: number;
  visualHeight: number;
};

type Context = {
  scrollViewport: HTMLDivElement | undefined;
  storyTrack: HTMLDivElement | undefined;
  syncHashOnChange: boolean;
};

const indexFromHash = (hash: string) => {
  const index = LINE_IDS.indexOf(hash.slice(1) as (typeof LINE_IDS)[number]);
  return index < 0 ? 0 : index;
};

const syncHash = (index: number) => {
  const hash = `#${LINE_IDS[index]}`;
  if (location.hash !== hash) {
    history.replaceState(null, "", hash);
  }
};

const layoutFromDom = (ctx: Context): StoryLayout => {
  const scrollHeight = document.documentElement.scrollHeight;
  const viewportHeight = ctx.scrollViewport?.offsetHeight ?? window.innerHeight;
  const lines = ctx.storyTrack
    ? (Array.from(ctx.storyTrack.children) as HTMLElement[])
    : [];
  const centers = lines.map((line) => line.offsetTop + line.offsetHeight / 2);
  const firstCenter = centers[0] ?? 0;

  return {
    lineOffsets: centers.map((center) => firstCenter - center),
    contactTop: ctx.storyTrack
      ? ctx.storyTrack.offsetTop + ctx.storyTrack.offsetHeight
      : 0,
    scrollRange: Math.max(0, scrollHeight - viewportHeight),
    scrollHeight,
  };
};

const sampleViewport = (): ViewportSample => ({
  scrollY: window.scrollY,
  visualTop: window.visualViewport?.pageTop ?? window.scrollY,
  visualHeight: window.visualViewport?.height ?? window.innerHeight,
});

type StoryLineProps = {
  id: string;
  spaced?: boolean;
  children: JSX.Element;
};

const StoryLine = (props: StoryLineProps) => (
  <p
    class={[
      "text-balance lg:whitespace-nowrap",
      { "mt-7 lg:mt-9": Boolean(props.spaced) },
    ]}
    data-story-line-id={props.id}
  >
    {props.children}
  </p>
);

export const Story = () => {
  const ctx: Context = {
    scrollViewport: undefined,
    storyTrack: undefined,
    syncHashOnChange: false,
  };

  const [ready, setReady] = createSignal(false);
  const [layout, setLayout] = createSignal<StoryLayout>({
    lineOffsets: LINE_IDS.map(() => 0),
    contactTop: 0,
    scrollRange: 0,
    scrollHeight: 0,
  });
  const [viewport, setViewport] = createSignal<ViewportSample>({
    scrollY: 0,
    visualTop: 0,
    visualHeight: 0,
  });

  const position = createMemo(() => {
    const range = layout().scrollRange;
    if (range <= 0) return 0;
    const progress = Math.min(Math.max(viewport().scrollY / range, 0), 1);
    return progress * LAST_INDEX;
  });

  const scrollOffset = createMemo(() => {
    const offsets = layout().lineOffsets;
    if (offsets.length === 0) return 0;
    const pos = position();
    const from = Math.floor(pos);
    const to = Math.ceil(pos);
    return offsets[from] + (offsets[to] - offsets[from]) * (pos - from);
  });

  const activeIndex = createMemo(() => Math.round(position()));

  const atEnd = createMemo(() => {
    const { scrollHeight, scrollRange } = layout();
    if (scrollHeight <= 0) return false;
    const { scrollY, visualTop, visualHeight } = viewport();
    return (
      scrollHeight - visualTop - visualHeight <= 1 ||
      (scrollRange > 0 && scrollY >= scrollRange - 1)
    );
  });

  const scrollToIndex = (index: number, behavior: ScrollBehavior) => {
    const nextLayout = layoutFromDom(ctx);
    const { visualHeight } = sampleViewport();
    setLayout(nextLayout);
    syncHash(index);

    const top =
      index >= LAST_INDEX
        ? Math.max(
            nextLayout.scrollRange,
            nextLayout.scrollHeight - visualHeight,
          )
        : nextLayout.scrollRange * (index / LAST_INDEX);

    window.scrollTo({ top, behavior });
  };

  createEffect(
    () => ready(),
    (isReady) => {
      document.documentElement.toggleAttribute("data-story-ready", isReady);
    },
  );

  createEffect(
    () => atEnd(),
    (isAtEnd) => {
      document.documentElement.toggleAttribute("data-story-end", isAtEnd);
    },
  );

  createEffect(
    () => (ready() ? activeIndex() : null),
    (index) => {
      if (index !== null && ctx.syncHashOnChange) {
        syncHash(index);
      }
    },
  );

  createEffect(
    () => storyScrollTarget(),
    (target) => {
      if (!target) return;
      const index = LINE_IDS.indexOf(target.id as (typeof LINE_IDS)[number]);
      if (index < 0) return;
      ctx.syncHashOnChange = true;
      scrollToIndex(index, "smooth");
    },
    { defer: true },
  );

  onSettled(() => {
    const root = document.documentElement;
    const visualViewport = window.visualViewport;

    history.scrollRestoration = "manual";
    root.removeAttribute("data-story-end");
    root.removeAttribute("data-story-ready");

    const syncLayout = () => {
      ctx.syncHashOnChange = false;
      setLayout(layoutFromDom(ctx));
      setViewport(sampleViewport());
    };

    const handleScroll = () => {
      ctx.syncHashOnChange = true;
      setViewport(sampleViewport());
    };

    const handleViewportResize = () => {
      ctx.syncHashOnChange = false;
      setViewport(sampleViewport());
    };

    const handleHashChange = () => {
      ctx.syncHashOnChange = false;
      scrollToIndex(indexFromHash(location.hash), "auto");
    };

    const initialLayout = layoutFromDom(ctx);
    const { visualHeight } = sampleViewport();
    const initialIndex = indexFromHash(location.hash);
    const initialTop =
      initialIndex >= LAST_INDEX
        ? Math.max(
            initialLayout.scrollRange,
            initialLayout.scrollHeight - visualHeight,
          )
        : initialLayout.scrollRange * (initialIndex / LAST_INDEX);

    ctx.syncHashOnChange = false;
    setLayout(initialLayout);
    window.scrollTo({ top: initialTop, behavior: "auto" });
    setViewport(sampleViewport());

    const readyFrame = requestAnimationFrame(() => setReady(true));

    window.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("hashchange", handleHashChange);
    visualViewport?.addEventListener("resize", handleViewportResize);

    const observer = new ResizeObserver(syncLayout);
    if (ctx.scrollViewport) observer.observe(ctx.scrollViewport);
    if (ctx.storyTrack) observer.observe(ctx.storyTrack);
    observer.observe(root);

    return () => {
      cancelAnimationFrame(readyFrame);
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("hashchange", handleHashChange);
      visualViewport?.removeEventListener("resize", handleViewportResize);
      observer.disconnect();
      root.removeAttribute("data-story-end");
      root.removeAttribute("data-story-ready");
    };
  });

  return (
    <div class="fixed inset-x-0 bottom-0 z-20 grid h-60 bg-paper text-lg lg:sticky lg:inset-x-auto lg:top-0 lg:bottom-auto lg:h-screen lg:w-full">
      <div
        class="pointer-events-none invisible fixed top-0 left-0 h-lvh w-0"
        aria-hidden="true"
        ref={(el) => {
          ctx.scrollViewport = el;
        }}
      />
      <Nav class="relative z-50 col-start-1 row-start-1 max-lg:hidden" />
      <div
        class="pointer-events-none absolute inset-x-0 top-0 z-50 h-32 -translate-y-1/2 bg-linear-to-b from-transparent via-paper to-transparent to-75% in-data-story-ready:transition-opacity in-data-story-ready:duration-300 in-data-story-ready:ease-in-out in-data-story-end:opacity-0 lg:hidden"
        aria-hidden="true"
      />
      <section class="relative z-40 col-start-1 row-start-1 h-full [--story-mask-center:calc(2rem+0.5lh)] lg:pr-5 lg:[--story-mask-center:50%]">
        <div class="_story-mask relative h-full overflow-hidden">
          <div
            class="absolute top-(--story-mask-center) mt-[-0.5lh] w-full translate-y-(--story-scroll-offset) text-light-tx-2 will-change-transform max-lg:px-5"
            style={{ "--story-scroll-offset": `${scrollOffset()}px` }}
            ref={(el) => {
              ctx.storyTrack = el;
            }}
          >
            <StoryLine id="one">
              software should <i>feel</i> simple
            </StoryLine>
            <StoryLine id="two" spaced>
              so you can focus on what matters.
            </StoryLine>
            <StoryLine id="three" spaced>
              good software moves out of your way.
            </StoryLine>
            <StoryLine id="four">it works quietly in the background</StoryLine>
            <StoryLine id="five">without asking you for attention.</StoryLine>
            <StoryLine id="six" spaced>
              your time should go into the work itself.
            </StoryLine>
            <StoryLine id="seven">the complexity should be invisible</StoryLine>
            <StoryLine id="eight">and it is my job to hide it.</StoryLine>
            <StoryLine id="nine" spaced>
              bring me the complexity,
            </StoryLine>
            <StoryLine id="ten" spaced>
              i will turn it into <i>simple</i> software.
            </StoryLine>
          </div>
        </div>
        <p
          class="pointer-events-none absolute inset-x-0 top-(--story-contact-top) z-50 translate-y-(--story-scroll-offset) text-light-tx-2 opacity-0 in-data-story-ready:transition-opacity in-data-story-ready:duration-300 in-data-story-ready:ease-in-out in-data-story-end:pointer-events-auto in-data-story-end:opacity-100 max-lg:px-5"
          style={{
            "--story-contact-top": `${layout().contactTop}px`,
            "--story-scroll-offset": `${scrollOffset()}px`,
          }}
          aria-hidden={atEnd() ? undefined : "true"}
        >
          <a
            class="text-inherit no-underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-black"
            href="mailto:contact@revised.pl"
            tabindex={atEnd() ? undefined : -1}
          >
            contact@revised.pl
          </a>
        </p>
      </section>
    </div>
  );
};
