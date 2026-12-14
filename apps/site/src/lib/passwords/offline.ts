import { Effect } from "effect";
import { Unavailable, type Operation } from "@artisanstreet/passwords";

export const chrome_desktop = () =>
  !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) &&
  !(navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

export const prepare_offline = (offer: (install: Operation<void> | null) => void) =>
  Effect.gen(function* () {
    if (!import.meta.env.PROD || !("serviceWorker" in navigator) || self !== top) return;
    const installed = () => offer(null);
    const prompt = (event: Event) => {
      if (!("prompt" in event) || typeof event.prompt !== "function") return;
      const install = event.prompt.bind(event) as () => Promise<unknown>;
      event.preventDefault();
      offer(
        Effect.tryPromise({
          try: async () => {
            installed();
            await install();
          },
          catch: () =>
            new Unavailable({ message: "Use the install option in your browser’s menu." }),
        }),
      );
    };
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        window.addEventListener("beforeinstallprompt", prompt);
        window.addEventListener("appinstalled", installed);
      }),
      () =>
        Effect.sync(() => {
          window.removeEventListener("beforeinstallprompt", prompt);
          window.removeEventListener("appinstalled", installed);
        }),
    );
    yield* Effect.tryPromise(() =>
      navigator.serviceWorker.register("/service-worker.js", {
        scope: "/passwords",
        updateViaCache: "none",
      }),
    ).pipe(Effect.ignore, Effect.forkScoped);
  });
