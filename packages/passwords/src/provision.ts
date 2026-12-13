import { Effect, Redacted, Schema } from "effect";
import { base64urlnopad as base64 } from "@scure/base";
import { utf8ToBytes as utf8 } from "@noble/hashes/utils.js";
import {
  decrypt,
  digest,
  encrypt,
  fingerprint,
  project_keys,
  token,
  wrap,
  type Box,
} from "./crypto.ts";
import type { Api } from "./api.ts";
import { begin, Environment, decrypt_reply, type Pending, type Request } from "./exchange.ts";
import { License, approval, open_release } from "./grants.ts";
import { type Local, type Session, edit, find_vault } from "./session.ts";
import { create_vault, owner_of } from "./envelope.ts";
import {
  type Secret,
  Secret as Variable,
  Grant,
  counter,
  permission,
  fields,
  uuid,
} from "./model.ts";
import { decode, denied, integrity, invalid } from "./error.ts";
import { Change, environment_id, valid_content, variable_name } from "./items.ts";
import { approved_environment, blocked_variable, environment_secrets } from "./project.ts";

const variables = Schema.Array(Variable).check(Schema.isMaxLength(128));
const receipt = Schema.Struct({
  binding: fingerprint,
  owner: fingerprint,
  vault: uuid,
  revision: counter,
  scope: Schema.NullOr(fingerprint),
  expires: counter,
  secrets: variables,
  connect: Schema.optionalKey(Schema.Boolean),
});
type Target = Pick<
  typeof Environment.Type,
  "project" | "environment" | "agent" | "thread" | "variables" | "duration" | "scripts" | "setup"
>;
export type Application = Pending & {
  readonly seed: Redacted.Redacted<string>;
  readonly binding: string;
};

const validate = (target: Target, items: readonly Secret[]) =>
  Effect.gen(function* () {
    if (![target.project, target.environment].every(environment_id))
      return yield* invalid("Check the project and environment names.");
    if (
      target.variables.length > 128 ||
      new Set(target.variables).size !== target.variables.length ||
      target.variables.some(
        (name) => name.length > 120 || !variable_name.test(name) || blocked_variable.test(name),
      )
    )
      return yield* invalid("Choose up to 128 distinct, safe variable names.");
    if (items.length > 128 || new Set(items.map((item) => item.variable)).size !== items.length)
      return yield* invalid("Choose up to 128 different variables.");
    for (const item of items) {
      if (
        item.project !== target.project ||
        item.environment !== target.environment ||
        valid_content(item) ||
        item.variable.length > 120 ||
        blocked_variable.test(item.variable) ||
        (target.variables.length && !target.variables.includes(item.variable))
      )
        return yield* denied("This request includes an invalid or unrequested variable.");
    }
  });
const context = (recipient: string) => "import/" + digest(recipient);

export const request_project = (remote: Api, target: Target, items: readonly Secret[]) =>
  Effect.gen(function* () {
    yield* validate(target, items);
    const key = yield* token;
    const channel = project_keys(base64.decode(key));
    const binding = yield* token;
    const bytes = utf8(JSON.stringify(items));
    if (bytes.length > 950000) return yield* invalid("Choose an environment smaller than 950 KB.");
    const upload = items.length
      ? yield* encrypt(base64.decode(binding), context(channel.recipient), bytes)
      : null;
    bytes.fill(0);
    const intent = yield* decode(
      Environment,
      { ...Environment.make({ ...target, upload, binding: digest(binding) }) },
      "Invalid project request.",
    );
    const pending = yield* begin(remote, intent, channel);
    return { ...pending, seed: Redacted.make(key), binding };
  });

export const request_link = (site: string, pending: Application) =>
  site + "/passwords#request=" + pending.exchange.id + "." + pending.binding;

export const staging = (request: Request) =>
  Effect.gen(function* () {
    const { intent, exchange, binding } = request;
    if (intent._tag !== "Environment" || !binding || digest(binding) !== intent.binding)
      return yield* integrity();
    if (!intent.upload) {
      yield* validate(intent, []);
      return [];
    }
    const bytes = yield* decrypt(
      base64.decode(binding),
      context(exchange.recipient),
      intent.upload,
    );
    const text = new TextDecoder().decode(bytes);
    bytes.fill(0);
    const items = yield* decode(
      Schema.fromJsonString(variables),
      text,
      "Invalid project environment.",
    );
    yield* validate(intent, items);
    return items;
  });

export const preview = (local: Local, target: Target, items: readonly Secret[]) => {
  const active = environment_secrets(local.vault.entries, target.project, target.environment);
  const names = new Set(target.variables);
  if (names.size === 0) {
    active.forEach(({ secret }) => names.add(secret.variable));
    items.forEach((item) => names.add(item.variable));
  }
  const rows = Array.from(names, (variable) => {
    const existing = active.find((value) => value.secret.variable === variable);
    const supplied = items.find((item) => item.variable === variable);
    const allowed = existing
      ? permission(local.packet.access.policy, existing.entry, "credentials")
      : local.packet.access.policy.credentials;
    const status = existing
      ? supplied &&
        (existing.secret.value !== supplied.value || existing.secret.format !== supplied.format)
        ? "Keep vault value"
        : "Use existing"
      : supplied
        ? "Import"
        : "Missing";
    return { variable, supplied, allowed, status };
  });
  const valid =
    rows.length > 0 &&
    rows.length <= 128 &&
    rows.every(
      (row) =>
        row.allowed !== "Never" && row.status !== "Missing" && !blocked_variable.test(row.variable),
    );
  return { rows, valid, ongoing: valid && rows.every((row) => row.allowed === "Always") };
};

export const private_project = (
  session: Session,
  request: Request,
  items: readonly Secret[],
  now: number,
) =>
  Effect.gen(function* () {
    const { intent } = request;
    if (
      intent._tag !== "Environment" ||
      (!items.length && !intent.setup) ||
      !session.preferences.connection
    )
      return null;
    yield* validate(intent, items);
    const name = intent.project;
    const duplicate = session.vaults.some(
      (local) =>
        environment_secrets(local.vault.entries, intent.project, intent.environment).length > 0,
    );
    if (duplicate) return null;
    const title = session.vaults.some((local) => local.vault.name === name)
      ? name + " · " + intent.environment
      : name;
    const policy = { credentials: "Always" as const, factors: "Never" as const };
    const vault = yield* create_vault(session.user, title, now, [], policy);
    const local: Local = { ...vault, base: null };
    return intent.setup || preview(local, intent, items).valid ? local : null;
  });

export const prepare = (
  session: Session,
  vault_id: string,
  request: Request,
  minutes: number,
  now: number,
  connect = false,
  entered: readonly Secret[] = [],
) =>
  Effect.gen(function* () {
    const { intent, exchange, binding } = request;
    const original = find_vault(session, vault_id);
    if (intent._tag !== "Environment" || !original || !binding)
      return yield* denied("Choose an environment first.");
    const uploaded = yield* staging(request);
    const staged = [...uploaded, ...entered];
    if (entered.length) {
      yield* validate(intent, staged);
      const before = preview(original, intent, uploaded);
      const new_project = !before.rows.length && !intent.variables.length;
      if (
        !intent.setup ||
        (!new_project &&
          entered.some(
            (value) =>
              !before.rows.some(
                (row) => row.variable === value.variable && row.status === "Missing",
              ),
          ))
      )
        return yield* denied("Only add missing variables during project setup.");
    }
    const plan = preview(original, intent, staged);
    if (!plan.valid) return yield* denied("Review the missing variables and agent permissions.");
    const owner = owner_of(original.packet.access);
    if (
      minutes < 0 ||
      minutes > intent.duration ||
      (minutes && (!plan.ongoing || session.user.profile.id !== owner))
    )
      return yield* denied(
        "Ongoing access requires the vault owner and Always permission on every selected variable.",
      );
    const added = plan.rows.flatMap((row) =>
      row.supplied && row.status === "Import" ? [fields(row.variable, row.supplied)] : [],
    );
    const imported = added.length
      ? yield* edit(session, vault_id, Change.Add({ fields: added }), now)
      : session;
    const local = find_vault(imported, vault_id)!;
    const { project, environment, agent, thread } = intent;
    const chosen = yield* approved_environment(
      local.vault.entries,
      local.packet.access,
      project,
      environment,
      plan.rows.map((item) => item.variable),
    );
    const subject = [project, environment, agent, thread].join(" · ");
    const expires = minutes ? now + minutes * 60000 : 0;
    let next = imported;
    let scope: string | null = null;
    if (minutes) {
      const active = environment_secrets(local.vault.entries, project, environment);
      const entries = chosen.map((secret) => ({
        id: active.find((item) => item.secret.variable === secret.variable)!.entry.id,
        variable: secret.variable,
      }));
      const grant = yield* decode(
        Grant,
        {
          id: exchange.credential_hash,
          recipient: exchange.recipient,
          project,
          environment,
          agent,
          thread,
          entries,
          issued: now,
          expires,
        },
        "Invalid grant details.",
      );
      const grants = [
        ...local.vault.grants.filter((g) => g.expires > now && g.id !== grant.id),
        grant,
      ];
      next = yield* edit(
        imported,
        vault_id,
        Change.Grants({ grants, action: "Granted project access", subject }),
        now,
      );
      scope = approval(grant).scope;
    } else {
      const role = local.packet.access.members.find(
        (m) => m.profile.id === session.user.profile.id,
      )?.role;
      if (role !== "Viewer")
        next = yield* edit(
          imported,
          vault_id,
          Change.Audit({ action: "Approved once", subject }),
          now,
        );
    }
    const revision = find_vault(next, vault_id)!.packet.revision;
    const bytes = utf8(
      JSON.stringify({
        binding,
        owner,
        vault: vault_id,
        revision,
        scope,
        expires,
        secrets: chosen,
        ...(intent.scripts?.length ? { connect } : {}),
      }),
    );
    if (bytes.length > 1400000) return yield* invalid("Select fewer variables.");
    const box = yield* wrap(exchange.recipient, exchange.id, bytes).pipe(
      Effect.ensuring(Effect.sync(() => bytes.fill(0))),
    );
    return { next, box };
  });

export const accept = (application: Application, box: Box) =>
  Effect.gen(function* () {
    const reply = yield* decode(
      Schema.fromJsonString(receipt),
      yield* decrypt_reply(application, box),
      "Invalid project response.",
    );
    if (reply.binding !== application.binding || application.intent._tag !== "Environment")
      return yield* integrity();
    yield* validate(application.intent, reply.secrets);
    if (
      !reply.secrets.length ||
      application.intent.variables.some(
        (name) => !reply.secrets.some((item) => item.variable === name),
      )
    )
      return yield* integrity();
    const license = reply.scope
      ? License.make({
          key: Redacted.value(application.seed),
          scope: reply.scope,
          vault: reply.vault,
          expires: reply.expires,
          owner: reply.owner,
          revision: reply.revision,
        })
      : null;
    if (reply.connect && !application.intent.scripts?.length) return yield* integrity();
    return { secrets: reply.secrets, license, connect: reply.connect ?? false };
  });

export const refresh_project = (remote: Api, license: License, now: number) =>
  Effect.gen(function* () {
    if (license.expires <= now) return yield* denied("This project grant expired.");
    const keys = project_keys(base64.decode(license.key));
    Redacted.value(keys.secret).fill(0);
    const reply = yield* remote
      .release(Redacted.value(keys.credential))
      .pipe(Effect.catchTag("Invalid", () => denied("Project access expired or was revoked.")));
    const { secrets, grant, revision } = yield* open_release(license, reply, now);
    yield* validate(
      { ...grant, variables: grant.entries.map((e) => e.variable), duration: 0 },
      secrets,
    );
    return { secrets, license: { ...license, revision } };
  });
