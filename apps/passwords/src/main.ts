import { device, native_fetch } from "./device.ts";
import { mount } from "svelte";
import { Effect } from "effect";
import { Unavailable } from "@artisanstreet/passwords";
import { api } from "@artisanstreet/passwords/api";
import type { Platform } from "../../site/src/lib/passwords/platform.ts";
import App from "../../site/src/lib/passwords/app.svelte";
import { passkeys } from "./chrome/passkey.ts";
import { memory } from "./chrome/session.ts";
import { agents } from "./chrome/agents.ts";
import { browser } from "./chrome/browser.ts";
import { suggestions } from "./chrome/suggestions/client.ts";
import "@artisanstreet/ui/tokens.css";
import "@artisanstreet/ui/surfaces.css";
import "../../site/src/app.css";
import "./shell.css";

const extension = import.meta.env.MODE === "extension";
const popup = extension && new URLSearchParams(location.search).has("popup");
const site = import.meta.env.VITE_PASSWORDS_SITE ?? "https://artisan.st";
const endpoint = import.meta.env.VITE_CORE_API_URL ?? "https://api.artisan.st";
const platform: Platform = {
  site,
  api: api(endpoint, device ? native_fetch : fetch.bind(window)),
  label: extension ? "Chrome extension" : "Artisan Passwords",
  account: false,
  ...(extension ? { memory, passkeys, agents, suggestions } : {}),
  ...(device ? { device, label: device.label, biometric: device.biometric } : {}),
  ...(popup ? { popup: browser } : {}),
  clear_request: () => history.replaceState(null, "", location.pathname + location.search),
  link:
    device?.link ??
    ((url) =>
      Effect.try({
        try: () => {
          window.open(url, "_blank", "noopener,noreferrer");
        },
        catch: () => new Unavailable({ message: "This device couldn’t open the link." }),
      })),
};

document.documentElement.classList.toggle("popup", popup);
window.addEventListener("pointerdown", () => {
  document.documentElement.dataset.modality = "pointer";
});
window.addEventListener("keydown", () => {
  document.documentElement.dataset.modality = "keyboard";
});
mount(App, { target: document.getElementById("passwords")!, props: { platform } });
