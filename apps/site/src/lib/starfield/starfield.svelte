<script lang="ts" effect>
  import { Effect, Option } from "effect";
  import { mount_starfield } from "./renderer.ts";

  let canvas = $state<HTMLCanvasElement>();

  yield* Option.match(Option.fromNullishOr(canvas), {
    onNone: () => Effect.void,
    onSome: (element) => mount_starfield(element).pipe(
      Effect.catchTag("CanvasUnavailable", () => Effect.void),
    ),
  });
</script>

<canvas bind:this={canvas} aria-hidden="true"></canvas>

<style>
  canvas {
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
    pointer-events: none;
    background: #000;
  }
</style>
