import { Schema } from "effect";

export const Fill = Schema.TaggedUnion({
  Login: { username: Schema.String, password: Schema.String },
  Factor: { code: Schema.String },
});
export type Fill = typeof Fill.Type;

export const place = (
  expected: string,
  content: Fill,
): "filled" | "mismatch" | "missing" | "ambiguous" => {
  if (location.origin !== expected || window !== window.top) return "mismatch";
  const available = (field: HTMLInputElement) =>
    field.isConnected &&
    !field.matches(":disabled") &&
    !field.readOnly &&
    !field.closest("[inert],[hidden],[aria-hidden='true']") &&
    field.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
    Array.from(field.getClientRects()).some((rect) => rect.width > 0 && rect.height > 0);
  const allowed = (field: HTMLInputElement) => {
    if (!available(field) || location.origin !== expected) return false;
    const form = field.form;
    if (!form) return true;
    if (URL.parse(form.action || document.URL, document.baseURI)?.origin !== expected) return false;
    return Array.from(form.elements).every((button) => {
      const target = button.getAttribute("formaction");
      return target === null || URL.parse(target, document.baseURI)?.origin === expected;
    });
  };
  const payment = (field: HTMLInputElement) =>
    /(?:^|\s)(?:cc-[\w-]+|transaction-[\w-]+)(?:$|\s)/i.test(field.autocomplete) ||
    /(?:^|[\s_-])(?:cvv2?|cvc2?|card[-_ ]?code|card[-_ ]?security[-_ ]?code)(?:$|[\s_-])/i.test(
      [field.name, field.id, field.placeholder, field.getAttribute("aria-label")].join(" "),
    );
  const inputs = Array.from(document.querySelectorAll("input")).filter(
    (field) => available(field) && !payment(field),
  );
  const autocomplete = (field: HTMLInputElement, name: string) =>
    field.autocomplete?.toLowerCase().split(/\s+/).includes(name);
  const original = new Map(
    inputs.map((field) => [
      field,
      { form: field.form, type: field.type, autocomplete: field.autocomplete },
    ]),
  );
  const assign = (field: HTMLInputElement, value: string) => {
    const before = original.get(field);
    if (
      !before ||
      before.form !== field.form ||
      before.type !== field.type ||
      before.autocomplete !== field.autocomplete ||
      payment(field) ||
      !allowed(field)
    )
      return false;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    if (!set) return false;
    set.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    field.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  };
  const choose = (fields: HTMLInputElement[]) =>
    fields.length === 1 ? fields[0] : fields.find((field) => field === document.activeElement);
  if (content._tag === "Factor") {
    const marked = inputs.filter((field) => autocomplete(field, "one-time-code"));
    const possible = marked.length
      ? marked
      : inputs.filter(
          (field) =>
            ["text", "tel", "number", "password"].includes(field.type) &&
            /\b(otp|2fa|totp|verification[-_ ]?code|security[-_ ]?code)\b/i.test(
              [field.name, field.id, field.getAttribute("aria-label"), field.placeholder].join(" "),
            ),
        );
    const all_cells =
      possible.length === content.code.length &&
      possible.every((field) => field.maxLength === 1 && field.form === possible[0]!.form);
    const field = all_cells ? possible[0] : choose(possible);
    if (!field) return possible.length ? "ambiguous" : "missing";
    if (!allowed(field)) return "mismatch";
    if (field.maxLength !== 1) return assign(field, content.code) ? "filled" : "mismatch";
    const cells = inputs.slice(inputs.indexOf(field), inputs.indexOf(field) + content.code.length);
    if (
      cells.length !== content.code.length ||
      (possible.length > 1 && !cells.every((cell) => possible.includes(cell))) ||
      !cells.every(
        (cell) =>
          cell.form === field.form &&
          cell.maxLength === 1 &&
          ["text", "number", "tel", "password"].includes(cell.type) &&
          allowed(cell),
      )
    )
      return "missing";
    return cells.every((cell, index) => assign(cell, content.code[index]!)) ? "filled" : "mismatch";
  }
  const passwords = inputs.filter(
    (field) =>
      field.type === "password" &&
      !autocomplete(field, "new-password") &&
      !autocomplete(field, "one-time-code") &&
      !/(?:^|[\s_-])(?:otp|totp|2fa|security[-_ ]?code|verification[-_ ]?code)(?:$|[\s_-])/i.test(
        [field.name, field.id, field.placeholder].join(" "),
      ),
  );
  const current = passwords.filter((field) => autocomplete(field, "current-password"));
  const password = choose(current.length ? current : passwords);
  if (!password && passwords.length) return "ambiguous";
  const prior = password
    ? inputs.slice(0, inputs.indexOf(password)).filter((field) => field.form === password.form)
    : inputs;
  const accounts = prior.filter(
    (field) =>
      ["email", "text", "tel"].includes(field.type) && !autocomplete(field, "one-time-code"),
  );
  const named = accounts.filter(
    (field) =>
      autocomplete(field, "username") ||
      autocomplete(field, "email") ||
      field.type === "email" ||
      /^(?:username|user|login|email|identifier)$/i.test(field.name || field.id),
  );
  const account = choose(named.length ? named : password ? accounts : []);
  if ((password && !allowed(password)) || (account && !allowed(account))) return "mismatch";
  if (!password && (!account || !content.username)) return "missing";
  if (account && content.username && !assign(account, content.username)) return "mismatch";
  if (password && content.password)
    return assign(password, content.password) ? "filled" : "mismatch";
  return account && content.username ? "filled" : "missing";
};
