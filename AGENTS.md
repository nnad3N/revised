# AGENTS.md

## Stack & Verify

- Astro shell + Solid 2.0 islands (`solid-js`, `@solidjs/web`), native CSS (scoped `<style>` + CSS Modules), `nub`, `oxfmt`.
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

- Native CSS: design tokens & minimal reset in `global.css`, scoped `<style>` in `.astro`, co-located `.module.css` for `.tsx` islands (using native CSS nesting).
- UI state via `data-*` + `&[data-*]` selectors -> never toggle style classes from JS.
- JS-computed numbers -> inline CSS custom props consumed by CSS (`top: var(--foo)`).

## Real-Time / WebGL

- Never pump 120fps shader-only tweens through Solid store -> run `Tick(dt)` with exponential damping (`damp`) in `lens.worker.ts`, coalesce messages to 1 draw/rAF, sleep when settled.
- Eager `client:load` for all 3 lens islands and eager painting images -> instant first-touch interaction.
- Shaders: fullscreen quad without `gl.clear` (tight quad + `gl.clear` caused iOS Metal/OffscreenCanvas drag lag), uniform `texture2D` mipmap control flow, CPU-precomputed `uShadowDir` + `uTexelSize` AA.
