import { Effect } from "effect";
export const prepare_offline = Effect.gen(function* () {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator) || self !== top) return;
  yield* Effect.tryPromise(() =>
    navigator.serviceWorker.register("/service-worker.js", {
      scope: "/passwords",
      updateViaCache: "none",
    }),
  ).pipe(Effect.ignore, Effect.forkScoped);
});
