<script lang="ts" effect>
  import { Effect, Option } from "effect";
  import { untrack } from "svelte";
  import { mount_horizon } from "./renderer.ts";

  let { intensity = () => 1 }: { intensity?: () => number } = $props();
  let canvas = $state<HTMLCanvasElement>();

  yield* Option.match(Option.fromNullishOr(canvas), {
    onNone: () => Effect.void,
    onSome: (element) => mount_horizon(element, () => untrack(intensity)).pipe(
      Effect.catchTag("ShaderUnavailable", () => Effect.void),
    ),
  });
</script>

<canvas bind:this={canvas} aria-hidden="true"></canvas>

<style>
  canvas {
    display: block;
    width: 100%;
    height: 100%;
    background: transparent;
  }
</style>
