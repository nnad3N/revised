# AGENTS.md

## Stack & Verify

- Astro shell + Solid 2.0 islands (`solid-js`, `@solidjs/web`), Tailwind v4, `nub`, `oxfmt`.
- Configs as `.ts` (`astro.config.ts`, `oxfmt.config.ts`) -> type-checked by `tsc`.
- Push rules to lowest layer: types > formatter > prose -> compiler catches bugs, less doc bloat.
- After code/style edit -> run `nub run format`, `nub run typecheck`, `nub run check`.

## Code Style

- Prefer `type` over `interface` -> uniform syntax, no accidental merging.
- Export directly (`export const`), never `export { ... }` -> visibility clear at definition.
- Components as `const Comp = () => {}`, never `function` -> consistent style.
- > 1 consecutive arg of same type -> use object param -> impossible to swap args.
- Repeated styles -> local component in same file, never `const fooClass = "..."` -> markup owns style.
- Helper used once -> inline; no one-liner helper files -> flat, readable code.
- Pure helpers named for result (`layoutFromDom`, `centerFromPointer`); side-effect funcs use verbs (`set`, `update`, `sync`, `apply`, `render`).

## State & Architecture

- Invalid state must not compile -> discriminated unions (`PointerGesture`, `WorkerState`), literal ID unions (`LensId`, `StoryLineId`), `null` instead of fake zero sentinels -> zero impossible states.
- No giant god-`Context` -> split into small cohesive controllers owning own resources (worker, keyboard, pointer) -> clear boundaries.
- Derive secondary state with `createMemo` + `createEffect` instead of scattering imperative calls across handlers -> state cannot drift.
- Bind `data-*` directly on element using it -> skip `document.documentElement` attribute effects, `group/*`, deep `**:` selectors, dead query attrs.
- Repeatable event signals -> `createSignal(null, { equals: false })` -> no `seq` or `resetCount` counter hacks.

## Solid 2.0

- Two-arg `createEffect(compute, apply)` only; `onSettled` returning cleanup for lifecycle.
- Never destructure `props` -> kills reactivity.
- Never write signals in render body; never call `flush()` inside `onSettled` -> halts reactive graph.

## Styling

- Tailwind utilities for normal layout/style; raw CSS only for complex masks/gradients, prefixed with `_`.
- UI state via `data-*` + Tailwind data variants -> never toggle style classes from JS.
- JS-computed numbers -> CSS custom props consumed by Tailwind utilities (`top-(--foo)`).

## Real-Time / WebGL

- Never pump 120fps shader-only tweens through Solid store -> run one `Tick(dt)` with exponential damping (`FInterpTo`) in worker, coalesce messages to 1 draw/rAF, sleep when settled.
- Cache `getBoundingClientRect()` outside `pointermove` -> no layout thrash in hot path.
- Heavy off-screen islands -> `client:visible`; above-fold -> `client:load` -> defer workers & VRAM.
- Shaders: tight bounding quad + early-out + CPU-precomputed frame uniforms + `uTexelSize` AA -> cut overdraw, crisp on all DPRs.
