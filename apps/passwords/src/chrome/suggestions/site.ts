import { login_button, page_state, submission } from "./forms.ts";
import type { Observation, PageState } from "./protocol.ts";

const install = () => {
  const key = Symbol.for("artisan.passwords.suggestions");
  if (window !== window.top || location.protocol !== "https:" || Reflect.has(globalThis, key))
    return;
  Reflect.set(globalThis, key, true);
  const control = new AbortController();
  const options = { capture: true, signal: control.signal };
  let until = 0;
  let expires = 0;
  let pending = "";
  let challenge = false;
  let navigated = false;
  let path = location.pathname;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let renewal: ReturnType<typeof setTimeout> | undefined;
  let last: PageState = "editing";
  let repeats = 0;
  let sequence = 0;

  const stop = () => {
    clearTimeout(timer);
    clearTimeout(renewal);
    control.abort();
    Reflect.deleteProperty(globalThis, key);
    if (chrome.runtime?.id) chrome.runtime.onMessage.removeListener(refresh);
  };
  const active = () => chrome.runtime?.id && !control.signal.aborted && Date.now() < until;
  const observe = () => {
    if (!active() || !pending) return;
    if (expires <= Date.now()) {
      pending = "";
      challenge = false;
      return;
    }
    if (
      document.body &&
      document.readyState !== "loading" &&
      document.visibilityState === "visible"
    ) {
      const outcome = page_state(navigated || location.pathname !== path);
      repeats = outcome === last ? repeats + 1 : 1;
      last = outcome;
      if (outcome === "challenge") challenge = true;
      if (
        outcome === "rejected" ||
        (outcome === "complete" && repeats >= 2) ||
        (outcome === "challenge" && repeats === 1)
      ) {
        send({ outcome, attempt: pending });
        return;
      }
    }
    timer = setTimeout(observe, 550);
  };
  const send = (signal: Observation) => {
    if (!chrome.runtime?.id || control.signal.aborted) return;
    clearTimeout(timer);
    const ticket = ++sequence;
    chrome.runtime.sendMessage(signal, (reply: unknown) => {
      const failed = chrome.runtime.lastError;
      if (sequence !== ticket || control.signal.aborted) return;
      if (
        failed ||
        !reply ||
        typeof reply !== "object" ||
        !("until" in reply) ||
        typeof reply.until !== "number"
      )
        return stop();
      until = reply.until;
      clearTimeout(renewal);
      if (until > Date.now())
        renewal = setTimeout(() => send({ ready: true }), until - Date.now() + 1);
      expires = "expires" in reply && typeof reply.expires === "number" ? reply.expires : 0;
      pending = "attempt" in reply && typeof reply.attempt === "string" ? reply.attempt : "";
      challenge = "challenge" in reply && reply.challenge === true;
      navigated = "navigated" in reply && reply.navigated === true;
      if (pending) timer = setTimeout(observe, 500);
    });
  };
  const refresh = (
    message: unknown,
    sender: chrome.runtime.MessageSender,
    reply: (ok: boolean) => void,
  ) => {
    if (sender.id !== chrome.runtime.id || sender.tab) return;
    if (message === "stop-suggestions") stop();
    if (message === "refresh-suggestions") {
      reply(true);
      send({ ready: true });
    }
  };
  const consider = (event: Event, scope: HTMLElement, button: HTMLElement | null) => {
    if (
      !event.isTrusted ||
      !navigator.userActivation.isActive ||
      !active() ||
      (challenge && Date.now() < expires) ||
      document.visibilityState !== "visible"
    )
      return;
    const attempt = submission(scope, button);
    if (!attempt) return;
    last = "editing";
    repeats = 0;
    path = location.pathname;
    send(attempt);
  };
  chrome.runtime.onMessage.addListener(refresh);
  document.addEventListener(
    "submit",
    (event) => {
      if (event.target instanceof HTMLFormElement) consider(event, event.target, event.submitter);
    },
    options,
  );
  document.addEventListener(
    "click",
    (event) => {
      if (!event.isTrusted || !active() || !(event.target instanceof Element)) return;
      const button = event.target.closest("button, input[type=button], [role=button]");
      if (!(button instanceof HTMLElement) || !login_button(button)) return;
      if (button instanceof HTMLButtonElement && button.form && button.type === "submit") return;
      const form = button.closest("form, [role=form], [role=dialog], main");
      if (form instanceof HTMLElement) consider(event, form, button);
    },
    options,
  );
  window.addEventListener(
    "pageshow",
    (event) => {
      if (event.persisted) send({ ready: true });
    },
    options,
  );
  send({ ready: true });
};
install();
