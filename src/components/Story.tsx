import { createEffect, createMemo, createSignal, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { Nav } from "./Nav";
import { STORY_LINE_IDS, storyScrollTarget } from "../state";
import "./story.css";

const LAST_INDEX = STORY_LINE_IDS.length - 1;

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

const indexFromHash = (hash: string) => {
  const id = hash.slice(1);
  const index = STORY_LINE_IDS.findIndex((lineId) => lineId === id);
  return index < 0 ? 0 : index;
};

const syncHash = (index: number) => {
  const hash = `#${STORY_LINE_IDS[index]}`;
  if (location.hash !== hash) {
    history.replaceState(null, "", hash);
  }
};

const sampleViewport = (): ViewportSample => ({
  scrollY: window.scrollY,
  visualTop: window.visualViewport?.pageTop ?? window.scrollY,
  visualHeight: window.visualViewport?.height ?? window.innerHeight,
});

const positionFromScroll = ({ scrollY, scrollRange }: { scrollY: number; scrollRange: number }) => {
  if (scrollRange <= 0) return 0;
  return Math.min(Math.max(scrollY / scrollRange, 0), 1) * LAST_INDEX;
};

const scrollTopFromIndex = ({
  index,
  layout,
  visualHeight,
}: {
  index: number;
  layout: StoryLayout;
  visualHeight: number;
}) =>
  index >= LAST_INDEX
    ? Math.max(layout.scrollRange, layout.scrollHeight - visualHeight)
    : layout.scrollRange * (index / LAST_INDEX);

type StoryLineProps = {
  spaced?: boolean;
  children: JSX.Element;
};

const StoryLine = (props: StoryLineProps) => (
  <p class={["text-balance lg:whitespace-nowrap", { "mt-7 lg:mt-9": Boolean(props.spaced) }]}>
    {props.children}
  </p>
);

export const Story = () => {
  let scrollViewport: HTMLDivElement | undefined;
  let storyTrack: HTMLDivElement | undefined;

  const [ready, setReady] = createSignal(false);
  const [layout, setLayout] = createSignal<StoryLayout | null>(null);
  const [viewport, setViewport] = createSignal<ViewportSample>({
    scrollY: 0,
    visualTop: 0,
    visualHeight: 0,
  });

  const layoutFromDom = (): StoryLayout => {
    const scrollHeight = document.documentElement.scrollHeight;
    const viewportHeight = scrollViewport?.offsetHeight ?? window.innerHeight;
    const lines = storyTrack ? (Array.from(storyTrack.children) as HTMLElement[]) : [];
    const centers = lines.map((line) => line.offsetTop + line.offsetHeight / 2);
    const firstCenter = centers[0] ?? 0;

    return {
      lineOffsets: centers.map((center) => firstCenter - center),
      contactTop: storyTrack ? storyTrack.offsetTop + storyTrack.offsetHeight : 0,
      scrollRange: Math.max(0, scrollHeight - viewportHeight),
      scrollHeight,
    };
  };

  const scrollOffset = createMemo(() => {
    const current = layout();
    if (!current || current.lineOffsets.length === 0) return 0;
    const pos = positionFromScroll({
      scrollY: viewport().scrollY,
      scrollRange: current.scrollRange,
    });
    const from = Math.floor(pos);
    const to = Math.ceil(pos);
    const { lineOffsets } = current;
    return lineOffsets[from] + (lineOffsets[to] - lineOffsets[from]) * (pos - from);
  });

  const atEnd = createMemo(() => {
    const current = layout();
    if (!current) return false;
    const { visualTop, visualHeight } = viewport();
    return current.scrollHeight - visualTop - visualHeight <= 1;
  });

  const scrollToIndex = (index: number, behavior: ScrollBehavior) => {
    const nextLayout = layoutFromDom();
    const { visualHeight } = sampleViewport();
    setLayout(nextLayout);
    syncHash(index);
    window.scrollTo({
      top: scrollTopFromIndex({ index, layout: nextLayout, visualHeight }),
      behavior,
    });
  };

  createEffect(
    () => storyScrollTarget(),
    (targetId) => {
      if (!targetId) return;
      scrollToIndex(STORY_LINE_IDS.indexOf(targetId), "smooth");
    },
    { defer: true },
  );

  onSettled(() => {
    const root = document.documentElement;
    const visualViewport = window.visualViewport;
    history.scrollRestoration = "manual";

    const syncLayout = () => {
      setLayout(layoutFromDom());
      setViewport(sampleViewport());
    };

    const handleScroll = () => {
      const sample = sampleViewport();
      setViewport(sample);

      const current = layout();
      if (current) {
        syncHash(
          Math.round(
            positionFromScroll({
              scrollY: sample.scrollY,
              scrollRange: current.scrollRange,
            }),
          ),
        );
      }
    };

    const handleViewportChange = () => {
      setViewport(sampleViewport());
    };

    const handleHashChange = () => {
      scrollToIndex(indexFromHash(location.hash), "auto");
    };

    const initialLayout = layoutFromDom();
    const { visualHeight } = sampleViewport();
    const initialTop = scrollTopFromIndex({
      index: indexFromHash(location.hash),
      layout: initialLayout,
      visualHeight,
    });

    setLayout(initialLayout);
    window.scrollTo({ top: initialTop, behavior: "auto" });
    setViewport(sampleViewport());

    const readyFrame = requestAnimationFrame(() => setReady(true));

    window.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("hashchange", handleHashChange);
    visualViewport?.addEventListener("resize", handleViewportChange);
    visualViewport?.addEventListener("scroll", handleViewportChange);

    const observer = new ResizeObserver(syncLayout);
    if (scrollViewport) observer.observe(scrollViewport);
    if (storyTrack) observer.observe(storyTrack);
    observer.observe(root);

    return () => {
      cancelAnimationFrame(readyFrame);
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("hashchange", handleHashChange);
      visualViewport?.removeEventListener("resize", handleViewportChange);
      visualViewport?.removeEventListener("scroll", handleViewportChange);
      observer.disconnect();
    };
  });

  return (
    /*
     * iOS 26 WebKit (`LocalFrameView::fixedContainerEdges`) spawns a native translucent
     * `WKColorExtensionView` for fixed bottom elements whose height is <= 1.05x viewport,
     * which sweeps across the screen in iOS Chrome when the bottom toolbar expands on scroll-up.
     * Sizing the fixed grid to `110lvh` (> 1.05x viewport) with `content-end` opts out of
     * edge sampling while keeping native scrolling and toolbar behavior.
     */
    <div class="pointer-events-none fixed inset-x-0 bottom-0 z-20 grid h-[110lvh] grid-rows-[4rem_15rem] content-end text-lg lg:pointer-events-auto lg:sticky lg:inset-x-auto lg:top-0 lg:bottom-auto lg:h-screen lg:w-full lg:grid-rows-1 lg:content-normal lg:bg-paper">
      <div
        class="pointer-events-none invisible fixed top-0 left-0 h-lvh w-0"
        aria-hidden="true"
        ref={(el) => {
          scrollViewport = el;
        }}
      />
      <Nav class="relative z-50 col-start-1 row-start-1 max-lg:hidden" />
      <div
        class="pointer-events-none col-start-1 row-start-1 bg-linear-to-b from-transparent to-paper data-end:opacity-0 data-ready:transition-opacity data-ready:duration-300 data-ready:ease-in-out lg:hidden"
        data-ready={ready() ? "" : undefined}
        data-end={atEnd() ? "" : undefined}
        aria-hidden="true"
      />
      <section class="pointer-events-auto relative z-40 col-start-1 row-start-2 h-full [--story-mask-center:calc(2rem+0.5lh)] max-lg:bg-paper lg:row-start-1 lg:pr-5 lg:[--story-mask-center:50%]">
        <div class="_story-mask relative h-full overflow-hidden">
          <div
            class="absolute top-(--story-mask-center) mt-[-0.5lh] w-full translate-y-(--story-scroll-offset) text-light-tx-2 max-lg:px-5"
            style={{ "--story-scroll-offset": `${scrollOffset()}px` }}
            ref={(el) => {
              storyTrack = el;
            }}
          >
            <StoryLine>
              software should <i>feel</i> simple
            </StoryLine>
            <StoryLine spaced>so you can focus on what matters.</StoryLine>
            <StoryLine spaced>good software moves out of your way.</StoryLine>
            <StoryLine>it works quietly in the background</StoryLine>
            <StoryLine>without asking you for attention.</StoryLine>
            <StoryLine spaced>your time should go into the work itself.</StoryLine>
            <StoryLine>the complexity should be invisible</StoryLine>
            <StoryLine>and it is my job to hide it.</StoryLine>
            <StoryLine spaced>bring me the complexity,</StoryLine>
            <StoryLine spaced>
              i will turn it into <i>simple</i> software.
            </StoryLine>
          </div>
        </div>
        <p
          class="pointer-events-none absolute inset-x-0 top-(--story-contact-top) z-50 translate-y-(--story-scroll-offset) text-light-tx-2 opacity-0 data-end:pointer-events-auto data-end:opacity-100 data-ready:transition-opacity data-ready:duration-300 data-ready:ease-in-out max-lg:px-5"
          style={{
            "--story-contact-top": `${layout()?.contactTop ?? 0}px`,
            "--story-scroll-offset": `${scrollOffset()}px`,
          }}
          data-ready={ready() ? "" : undefined}
          data-end={atEnd() ? "" : undefined}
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
