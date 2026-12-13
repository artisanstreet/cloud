import { Effect } from "effect";
import {
  Content,
  Login,
  Note,
  Secret,
  Card,
  Contact,
  otp_uri,
  parse_otp,
  website,
  invalid,
  type Fields,
} from "@artisanstreet/passwords";
import type { Kind } from "./navigation.ts";

export const contact_names = {
  name: "Full name",
  email: "Email",
  phone: "Phone",
  address: "Street address",
  city: "City",
  region: "State or region",
  postal: "Postal code",
  country: "Country",
};
export const contacts = Object.keys(contact_names) as (keyof typeof contact_names)[];

export const draft = (kind: Kind, initial: Fields | undefined, current: string | null) => {
  const content = initial?.content;
  const login = content?._tag === "Login" ? content : null;
  const card = content?._tag === "Card" ? content : null;
  const secret = content?._tag === "Secret" ? content : null;
  const address = content?._tag === "Identity" ? content : null;
  return {
    title: initial?.title ?? (current && kind === "Login" ? (URL.parse(current)?.host ?? "") : ""),
    kind,
    notes: initial?.notes ?? "",
    tags: initial?.tags.join(", ") ?? "",
    website: login?.website ?? current ?? "",
    username: login?.username ?? "",
    password: login?.password ?? "",
    otp: login?.otp ? otp_uri(login.otp) : "",
    authenticator: login?.authenticator,
    holder: card?.holder ?? "",
    number: card?.number ?? "",
    expiry: card?.expiry ?? "",
    code: card?.code ?? "",
    project: secret?.project ?? "",
    environment: secret?.environment ?? "Development",
    variable: secret?.variable ?? "",
    value: secret?.value ?? "",
    format: secret?.format ?? "string",
    identity: {
      name: address?.name ?? "",
      email: address?.email ?? "",
      phone: address?.phone ?? "",
      address: address?.address ?? "",
      city: address?.city ?? "",
      region: address?.region ?? "",
      postal: address?.postal ?? "",
      country: address?.country ?? "",
    },
    policy: initial?.policy ? { ...initial.policy } : null,
    attachments: [...(initial?.attachments ?? [])],
  };
};
export type Draft = ReturnType<typeof draft>;

const content_of = (form: Draft, previous?: Fields) =>
  Effect.gen(function* () {
    switch (form.kind) {
      case "Login": {
        const site = website(form.website);
        if (site === null)
          return yield* invalid("Use an HTTPS website or a local development address.");
        const otp = form.otp.trim() ? yield* parse_otp(form.otp) : null;
        const linked =
          previous?.content._tag === "Login" && previous.content.authenticator
            ? previous.content
            : null;
        if (linked && (linked.website !== site || linked.username !== form.username || otp))
          return yield* invalid("Remove phone verification before changing this account.");
        return Login.make({
          website: site,
          username: form.username,
          password: form.password,
          otp,
          ...(linked?.authenticator ? { authenticator: linked.authenticator } : {}),
        });
      }
      case "Note":
        return Note.make({});
      case "Identity":
        return Contact.make(form.identity);
      case "Card":
        return Card.make({
          holder: form.holder,
          number: form.number,
          expiry: form.expiry,
          code: form.code,
        });
      case "Secret": {
        if (!form.project.trim() || !form.environment.trim() || !form.variable.trim())
          return yield* invalid("Enter the project, environment and variable name.");
        return Secret.make({
          project: form.project.trim(),
          environment: form.environment.trim(),
          variable: form.variable.trim(),
          value: form.value,
          format: form.format,
        });
      }
      case "Passkey":
        if (!previous || !Content.guards.Passkey(previous.content))
          return yield* invalid("Register a passkey on the website first.");
        return previous.content;
    }
  });

export const to_fields = (form: Draft, previous?: Fields) =>
  Effect.gen(function* () {
    const content = yield* content_of(form, previous);
    const title =
      form.title.trim() ||
      (content._tag === "Secret"
        ? content.variable
        : content._tag === "Login"
          ? URL.parse(content.website)?.host
          : content._tag === "Identity"
            ? content.name
            : "");
    if (!title) return yield* invalid("Give this item a name.");
    const tags = Array.from(
      new Set(
        form.tags
          .split(",")
          .map((tag) => tag.trim())
          .filter(Boolean),
      ),
    );
    return {
      title,
      content,
      tags,
      notes: form.notes,
      policy: form.policy,
      attachments: form.attachments,
    };
  });
