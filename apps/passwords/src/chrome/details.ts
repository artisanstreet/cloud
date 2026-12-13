import { Schema } from "effect";
import { type Content } from "@artisanstreet/passwords";
import type { SiteFields } from "../../../site/src/lib/passwords/platform.ts";

export const Details = Schema.TaggedUnion({
  Inspect: {},
  Registration: { username: Schema.String, password: Schema.String },
  Profile: { values: Schema.Record(Schema.String, Schema.String) },
  Payment: { values: Schema.Record(Schema.String, Schema.String) },
});
export type Details = typeof Details.Type;

export const to_details = (content: Content) => {
  switch (content._tag) {
    case "Login":
      return Details.cases.Registration.make({
        username: content.username,
        password: content.password,
      });
    case "Identity": {
      return Details.cases.Profile.make({
        values: {
          name: content.name,
          email: content.email,
          tel: content.phone,
          "street-address": content.address,
          "address-line1": content.address.split("\n")[0] ?? "",
          "address-line2": content.address.split("\n").slice(1).join(", "),
          "address-level2": content.city,
          "address-level1": content.region,
          "postal-code": content.postal,
          "country-name": content.country,
          country: content.country,
        },
      });
    }
    case "Card": {
      const date = /^(0?[1-9]|1[0-2])\s*\/\s*(\d\d|\d\d\d\d)$/.exec(content.expiry.trim());
      const month = date?.[1]?.padStart(2, "0") ?? "";
      const year = date?.[2]?.padStart(4, "20") ?? "";
      return Details.cases.Payment.make({
        values: {
          "cc-name": content.holder,
          "cc-number": content.number.replace(/[ -]/g, ""),
          "cc-exp": date ? month + "/" + year.slice(-2) : "",
          "cc-exp-month": month,
          "cc-exp-year": year,
          "cc-csc": content.code,
        },
      });
    }
    default:
      return null;
  }
};

export const place_details = (
  expected: string,
  content: Details,
): SiteFields | "filled" | "missing" | "ambiguous" | "mismatch" => {
  if (location.origin !== expected || window !== window.top) return "mismatch";
  type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
  const visible = (field: Control) =>
    field.isConnected &&
    !field.matches(":disabled") &&
    (!("readOnly" in field) || !field.readOnly) &&
    !field.closest("[inert],[hidden],[aria-hidden=true]") &&
    field.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
    Array.from(field.getClientRects()).some((rect) => rect.width > 0 && rect.height > 0);
  const allowed = (field: Control) => {
    if (location.origin !== expected || !visible(field)) return false;
    const form = field.form;
    if (!form) return true;
    if (URL.parse(form.action || document.URL, document.baseURI)?.origin !== expected) return false;
    return Array.from(form.elements).every((button) => {
      const action = button.getAttribute("formaction");
      return action === null || URL.parse(action, document.baseURI)?.origin === expected;
    });
  };
  const kind = (field: Control) =>
    field.getAttribute("autocomplete")?.trim().toLowerCase().split(/\s+/).at(-1) ?? "";
  const password = (field: Control) =>
    field instanceof HTMLInputElement &&
    field.type === "password" &&
    kind(field) === "new-password";
  const acceptable = (field: Control) =>
    !(field instanceof HTMLInputElement) ||
    ["text", "tel", "email", "number", "month", "search"].includes(field.type) ||
    (field.type === "password" && kind(field) === "cc-csc");
  const fields = Array.from(document.querySelectorAll<Control>("input,textarea,select")).filter(
    visible,
  );
  const candidates = fields.filter(acceptable);
  if (content._tag === "Inspect")
    return {
      signup: fields.some((field) => password(field) && allowed(field)),
      identity: candidates.some(
        (field) =>
          [
            "name",
            "street-address",
            "address-line1",
            "address-level2",
            "postal-code",
            "country-name",
            "tel",
          ].includes(kind(field)) && allowed(field),
      ),
      card: candidates.some((field) => kind(field) === "cc-number" && allowed(field)),
    };
  const anchors =
    content._tag === "Registration"
      ? fields.filter(password)
      : candidates.filter((field) =>
          content._tag === "Payment"
            ? kind(field) === "cc-number"
            : Object.hasOwn(content.values, kind(field)) && kind(field) !== "email",
        );
  if (!anchors.length) return "missing";
  const focus = fields.find((field) => field === document.activeElement);
  const selected =
    anchors.find((field) => field === focus) ??
    anchors.find((field) => focus && field.form === focus.form) ??
    anchors[0]!;
  if (
    anchors.some((field) => field.form !== selected.form) &&
    (!focus || focus.form !== selected.form)
  )
    return "ambiguous";
  const form = selected.form;
  const group = (field: Control) =>
    field.getAttribute("autocomplete")?.trim().toLowerCase().split(/\s+/).slice(0, -1).join(" ") ??
    "";
  const section = group(selected);
  if (
    content._tag !== "Registration" &&
    anchors.some((field) => field.form === form && group(field) !== section) &&
    (!focus || group(focus) !== section)
  )
    return "ambiguous";
  const related = (field: Control) =>
    field.form === form && (content._tag === "Registration" || section === group(field));
  const values = new Map<Control, string>();
  if (content._tag === "Registration") {
    const passwords = fields.filter((field) => related(field) && password(field));
    if (!content.password || passwords.length > 2) return "ambiguous";
    const usernames = candidates.filter(
      (field) =>
        related(field) &&
        (kind(field) === "username" || kind(field) === "email" || field.type === "email"),
    );
    if (content.username && usernames.length === 1) values.set(usernames[0]!, content.username);
    for (const field of passwords) values.set(field, content.password);
  } else {
    const seen = new Set<string>();
    for (const field of candidates.filter(related)) {
      const token = kind(field);
      if (!Object.hasOwn(content.values, token)) continue;
      let value = content.values[token];
      if (!value) continue;
      if (seen.has(token)) return "ambiguous";
      seen.add(token);
      if (token === "cc-exp-year" && field instanceof HTMLInputElement && field.maxLength === 2)
        value = value.slice(-2);
      if (token === "cc-exp" && field.type === "month")
        value = content.values["cc-exp-year"] + "-" + content.values["cc-exp-month"];
      if (field instanceof HTMLSelectElement) {
        const possible = [value.toLowerCase()];
        if (token === "cc-exp-month") possible.push(String(Number(value)));
        if (token === "cc-exp-year") possible.push(value.slice(-2));
        const match = Array.from(field.options).find(
          (option) =>
            !option.disabled &&
            (possible.includes(option.value.toLowerCase()) ||
              possible.includes(option.text.trim().toLowerCase())),
        );
        if (!match) continue;
        value = match.value;
      }
      values.set(field, value);
    }
  }
  if (!values.size) return "missing";
  const check = (field: Control) => related(field) && allowed(field);
  if (!Array.from(values.keys()).every(check)) return "mismatch";
  const tags = new Map(Array.from(values.keys(), (field) => [field, [kind(field), field.type]]));
  for (const [field, value] of values) {
    if (
      !check(field) ||
      kind(field) !== tags.get(field)?.[0] ||
      field.type !== tags.get(field)?.[1]
    )
      return "mismatch";
    const prototype =
      field instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : field instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
    const set = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
    if (!set) return "mismatch";
    set.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    field.dispatchEvent(new Event("change", { bubbles: true }));
  }
  return "filled";
};
