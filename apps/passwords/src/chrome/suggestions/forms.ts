import type { Observation, PageState } from "./protocol.ts";

type Scope = HTMLFormElement | HTMLElement;
const login_action =
  /\b(?:sign[ -]?in|log[ -]?in|sign[ -]?up|register|create (?:an )?account|(?:change|reset|update|save) password)\b/i;
const federated =
  /\b(?:oauth|sso|single sign.on|(?:connect|continue|sign[ -]?(?:in|up)|log[ -]?in) (?:with|using) (?!email|username|password)\w+)/i;
const rejected =
  /\b(?:invalid|incorrect|failed|wrong|errors?|try again|denied|expired|unable|not (?:match|correct|valid|recognised|recognized)|too many attempts|locked|blocked|suspended|forbidden|unavailable|not found|unauthorized|unsuccessful|try later|access restricted|(?:couldn.t|could not) (?:log|sign) in)\b/i;
const challenge_heading =
  /\b(?:enter (?:your |the |a )?(?:\d[ -]digit )?code|verify|verification|authenticate|challenge|check your (?:inbox|messages)|approve (?:your |this )?(?:login|sign.in))\b/i;
const challenge =
  /\b(?:otp|totp|mfa|2fa|two[ -]?(?:factor|step)|one[ -]?(?:time|use)|single[ -]use|pass[ -]?code|authenticator|pin|tan|(?:sms|e-?mail|text|security|verification|temporary|confirmation|recovery|backup|authentication|access|login|auth|six[ -]digit|\d[ -]digit)[ -]?(?:pin|code|token|password)|verify (?:it.s you|your identity|your email)|check your (?:email|phone)|einmalcode|engangskode|bekreftelseskode|código de verificación|code de vérification)\b|验证码|認証コード/i;
const sensitive =
  /\b(?:card|credit|debit|cvv2?|cvc2?|csc|cc[ -]\w+|transaction|gift code|captcha|api key|private key|secret key|token|recovery phrase|seed phrase)\b/i;
const normalize = (text: string) => text.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]/g, " ");
const marked = (input: HTMLInputElement, hint: string) =>
  input.autocomplete.toLowerCase().split(/\s+/).includes(hint);
const visible = (element: Element) =>
  element.isConnected &&
  !element.closest('[hidden],[inert],[aria-hidden="true"]') &&
  element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
  Array.from(element.getClientRects()).some((box) => box.width > 0 && box.height > 0);
const description = (field: HTMLInputElement) =>
  normalize(
    [
      field.autocomplete,
      field.name,
      field.id,
      field.placeholder,
      field.getAttribute("aria-label"),
      ...Array.from(field.labels ?? [], (element) => element.textContent?.slice(0, 200)),
      ...[field.getAttribute("aria-labelledby"), field.getAttribute("aria-describedby")]
        .join(" ")
        .split(/\s+/)
        .map((id) => (id ? document.getElementById(id)?.textContent?.slice(0, 200) : "")),
    ].join(" "),
  );
const controls = (scope: Scope) =>
  Array.from(
    scope instanceof HTMLFormElement ? scope.elements : scope.querySelectorAll("input"),
  ).filter(
    (field): field is HTMLInputElement =>
      field instanceof HTMLInputElement &&
      field.type !== "hidden" &&
      !field.matches(":disabled") &&
      visible(field),
  );
const heading = (scope: ParentNode) =>
  Array.from(scope.querySelectorAll("h1, h2, legend, [role=heading]"))
    .filter(visible)
    .slice(0, 5)
    .map((h) => h.textContent?.slice(0, 200))
    .join(" ");
const text = (element: HTMLElement) =>
  (
    element.getAttribute("aria-label") ??
    (element instanceof HTMLInputElement ? element.value : element.textContent) ??
    ""
  )
    .trim()
    .slice(0, 180);
const is_code = (field: HTMLInputElement) => {
  const label = description(field);
  return (
    marked(field, "one-time-code") ||
    field.maxLength === 1 ||
    challenge.test(label) ||
    /\b(?:code|passcode|recovery key|backup key|otp\d*)\b/i.test(label)
  );
};
const delegated = (url: URL) =>
  /\/(?:oauth2?|sso|saml)(?:\/|$)/i.test(url.pathname) ||
  (url.searchParams.has("client_id") && url.searchParams.has("redirect_uri"));
const same_site = (form: HTMLFormElement, button: HTMLElement | null) => {
  const destination = button?.getAttribute("formaction") ?? form.getAttribute("action");
  const url = URL.parse(destination || location.href, document.baseURI);
  const target =
    button?.getAttribute("formtarget") ??
    form.getAttribute("target") ??
    document.querySelector("base[target]")?.getAttribute("target");
  return (
    url?.origin === location.origin &&
    url.protocol === location.protocol &&
    !url.username &&
    !url.password &&
    !delegated(url) &&
    (!target || target.toLowerCase() === "_self") &&
    (button?.getAttribute("formmethod") ?? form.getAttribute("method") ?? "").toLowerCase() !==
      "dialog"
  );
};

export const login_button = (button: HTMLElement) => login_action.test(text(button));

export const submission = (scope: Scope, button: HTMLElement | null): Observation | null => {
  if (delegated(new URL(location.href))) return null;
  if (scope instanceof HTMLFormElement && !same_site(scope, button)) return null;
  const inputs = controls(scope);
  if (!inputs.length || inputs.length > 32) return null;
  const context = [
    heading(document),
    scope.getAttribute("aria-label"),
    button && text(button),
  ].join(" ");
  if (
    challenge.test(context) ||
    challenge_heading.test(context) ||
    /\b(?:recovery|backup) key\b/i.test(context) ||
    (button && federated.test(text(button))) ||
    inputs.some((i) => sensitive.test(description(i)))
  )
    return null;
  const secrets = inputs.filter((i) => i.type === "password" && !i.readOnly);
  const accounts = inputs.filter(
    (i) =>
      ["email", "text", "tel"].includes(i.type) &&
      !is_code(i) &&
      (i.type === "email" ||
        marked(i, "username") ||
        marked(i, "email") ||
        /\b(?:user ?name|user|email|e mail|login|identifier)\b/i.test(description(i))),
  );
  if (accounts.length > 1) return null;
  const username = accounts[0]?.value.trim() ?? "";
  if (username.length > 320) return null;
  if (!secrets.length) {
    if (!username || !login_action.test(context) || inputs.some(is_code)) return null;
    return { account: username };
  }
  const passwords = secrets.filter((i) => !is_code(i));
  if (passwords.length !== secrets.length || !passwords.length) return null;
  const current = passwords.filter(
    (i) =>
      marked(i, "current-password") ||
      (!marked(i, "new-password") && /\b(?:current|old|existing) password\b/i.test(description(i))),
  );
  const fresh = passwords.filter(
    (i) =>
      marked(i, "new-password") ||
      (!current.includes(i) &&
        /\b(?:new password|(?:repeat|confirm|retype)(?: new)? password|password (?:confirmation|again|confirm))\b/i.test(
          description(i),
        )),
  );
  const first = passwords[0]!;
  if (
    passwords.length === 2 &&
    fresh.length === 1 &&
    fresh[0] !== first &&
    !current.length &&
    /\b(?:register|create (?:an )?account|sign[ -]?up)\b/i.test(context)
  )
    fresh.unshift(first);
  const candidate = fresh[0] ?? passwords[0]!;
  if (fresh.length) {
    if (
      fresh.length > 2 ||
      current.length > 1 ||
      fresh.length + current.length !== passwords.length ||
      fresh.some((i) => i.value !== candidate.value)
    )
      return null;
  } else if (
    passwords.length !== 1 ||
    (!current.length &&
      (!login_action.test(context) ||
        (!username &&
          !/\b(?:password|passwort|passord|mot de passe|contraseña)\b/i.test(
            description(candidate),
          ))))
  ) {
    return null;
  }
  if (inputs.some(is_code) && !current.length) return null;
  const password = candidate.value;
  if (
    !password.trim() ||
    password.length > 2048 ||
    /^\p{Nd}{3,10}$/u.test(password.replace(/[\s-]/g, ""))
  )
    return null;
  if (candidate.inputMode === "numeric" || candidate.inputMode === "decimal") return null;
  const previous = fresh.length ? current[0]?.value : undefined;
  if (previous && (previous === password || previous.length > 2048)) return null;
  return { login: { username, password, ...(previous ? { previous } : {}) } };
};

export const page_state = (navigated: boolean): PageState => {
  const title = heading(document);
  if (rejected.test(title)) return "rejected";
  const failure = Array.from(
    document.querySelectorAll(
      "[role=alert], [aria-invalid=true], .error, [data-error], [aria-live=assertive]",
    ),
  ).some(
    (element) =>
      visible(element) &&
      (element.getAttribute("aria-invalid") === "true" ||
        rejected.test(element.textContent?.slice(0, 512) ?? "")),
  );
  if (failure) return "rejected";
  const inputs = controls(document.body);
  if (inputs.some(is_code) || challenge.test(title) || challenge_heading.test(title))
    return "challenge";
  if (inputs.some((i) => i.type === "password")) return navigated ? "rejected" : "editing";
  if (login_action.test(title)) return "editing";
  const signed_in = Array.from(document.querySelectorAll("a, button, [role=button]")).some(
    (item) =>
      item instanceof HTMLElement &&
      /^(?:sign ?out|log ?out|logg ut|abmelden|déconnexion|cerrar sesión)$/i.test(text(item)) &&
      visible(item),
  );
  if (
    signed_in ||
    /\b(?:(?:signed in|logged in) successfully|password (?:changed|updated)|account created)\b/i.test(
      title,
    )
  )
    return "complete";
  if (
    navigated &&
    /^(?:(?:your|my) )?(?:dashboard|account|inbox|workspace|welcome back|overview|home)(?:[!,.:]|\s*$)/i.test(
      title.trim(),
    )
  )
    return "complete";
  return "editing";
};
