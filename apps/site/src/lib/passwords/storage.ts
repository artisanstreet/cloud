import { Effect, Option, Schema } from "effect";
import { get, set, update } from "idb-keyval";
import { Conflict, Unavailable, decode } from "@artisanstreet/passwords";
import { Local } from "@artisanstreet/passwords/unlock";
import { Snapshot } from "@artisanstreet/passwords/session";

const slot = "artisan.passwords.snapshot";
const blocked = () =>
  new Unavailable({
    message:
      "Passwords couldn’t use this device’s storage. Check site permissions and available space.",
  });

const unlock_slot = "artisan.passwords.unlock";
export const read_unlock = Effect.gen(function* () {
  const value = yield* Effect.tryPromise({ try: () => get<unknown>(unlock_slot), catch: blocked });
  return Option.getOrNull(Schema.decodeUnknownOption(Local)(value));
});
export const save_unlock = (local: Local | null) =>
  Effect.tryPromise({ try: () => set(unlock_slot, local), catch: blocked });

export const read = Effect.gen(function* () {
  const stored = yield* Effect.tryPromise({ try: () => get<unknown>(slot), catch: blocked });
  if (stored === undefined || stored === null) return null;
  return yield* decode(
    Snapshot,
    stored,
    "Passwords couldn’t read this device’s vault. Restore an encrypted backup to continue.",
  );
});

export const store = (next: Snapshot | null, expected: string | null) =>
  Effect.gen(function* () {
    let conflict = false;
    yield* Effect.tryPromise({
      try: () =>
        update<unknown>(slot, (current) => {
          if (current === undefined || current === null) conflict = expected !== null;
          else conflict = !Schema.is(Snapshot)(current) || current.version !== expected;
          return conflict ? current : next;
        }),
      catch: blocked,
    });
    if (conflict)
      return yield* Effect.fail(
        new Conflict({
          message: "Passwords changed in another window. Lock and unlock to load those changes.",
        }),
      );
  });

export const copy = (value: string) =>
  Effect.tryPromise({
    try: () => navigator.clipboard.writeText(value),
    catch: () => new Unavailable({ message: "Allow clipboard access to copy this value." }),
  });

export const download = (name: string, blob: Blob) =>
  Effect.try({
    try: () => {
      const href = URL.createObjectURL(blob);
      const target = document.createElement("a");
      target.download = name;
      target.href = href;
      target.click();
      setTimeout(() => URL.revokeObjectURL(href), 30000);
    },
    catch: () => new Unavailable({ message: "Passwords couldn’t save the file." }),
  });

export const read_file = (file: File, limit: number) =>
  Effect.gen(function* () {
    if (file.size > limit)
      return yield* Effect.fail(
        new Unavailable({ message: "Choose a file smaller than " + limit / 1000000 + " MB." }),
      );
    const data = yield* Effect.tryPromise({
      try: () => file.arrayBuffer(),
      catch: () => new Unavailable({ message: "Passwords couldn’t read this file." }),
    });
    return new Uint8Array(data);
  });
