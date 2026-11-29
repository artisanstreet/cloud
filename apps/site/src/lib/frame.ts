import { Effect } from "effect";

export const next_frame = Effect.callback<number>((resume) => {
  const frame = requestAnimationFrame((time) => resume(Effect.succeed(time)));
  return Effect.sync(() => cancelAnimationFrame(frame));
});
