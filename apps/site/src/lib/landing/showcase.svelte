<script lang="ts" effect>
  import { browser } from "$app/environment";
  import { Effect, Match, Schedule, Stream } from "effect";
  import { MediaQuery } from "svelte/reactivity";
  import { following, preceding, scenes } from "./scenes.ts";

  let { dark }: { dark: boolean } = $props();

  let active = $state(0);
  const mounted = $derived(new Set([preceding(active), active, following(active)]));
  const reduced_motion = new MediaQuery("prefers-reduced-motion: reduce");

  const rotate = Stream.fromSchedule(Schedule.spaced("6 seconds")).pipe(
    Stream.runForEach(() =>
      Effect.sync(() => {
        active = following(active);
      }),
    ),
  );

  yield* Match.value(browser && !reduced_motion.current).pipe(
    Match.when(true, () => rotate),
    Match.orElse(() => Effect.void),
  );
</script>

<div class="stack">
  {#each scenes as scene, index (scene.id)}
    {#if mounted.has(index)}
      <img
        src={dark ? scene.dark : scene.light}
        alt={index === active ? scene.alt : ""}
        aria-hidden={index !== active}
        data-active={index === active}
        width="2700"
        height="1800"
        fetchpriority={index === 0 ? "high" : "auto"}
      />
    {/if}
  {/each}
</div>

<style>
  .stack {
    display: grid;
  }

  img {
    grid-area: 1 / 1;
    display: block;
    width: 100%;
    height: auto;
    border-radius: 14.4px;
    opacity: 0;
    transition: opacity 900ms cubic-bezier(0.4, 0, 0.2, 1);
  }

  img[data-active="true"] {
    opacity: 1;
  }

  @media (prefers-reduced-motion: reduce) {
    img {
      transition: none;
    }
  }
</style>
