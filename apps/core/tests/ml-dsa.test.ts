import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { verify_ml_dsa_65 } from "../src/ml-dsa.ts";

const FORGE = "mch_11111111111111111111111111";
const FORGE_ED25519 = "_RckOFqgx1tk-3jNYC-h2ZH96_drE8WO1wLqyDXp9hg";

it("accepts the registration Forge's Rust signer makes, and only for the machine it names", () => {
  const sent = readFileSync(new URL("./fixtures/forge-ml-dsa-registration.json", import.meta.url));
  expect(createHash("sha256").update(sent).digest("hex")).toBe(
    "0560e843015660421a8f51c2c5db34ceb50eb26ac6ef5f71a1b6dd894ec5b4d5",
  );
  const { mlDsaKey, proof } = JSON.parse(sent.toString());
  const message = (machine: string) => `machine-ml-dsa-key\n${machine}\n${FORGE_ED25519}\n${mlDsaKey}`;
  expect(verify_ml_dsa_65(mlDsaKey, proof, message(FORGE))).toBe(true);
  expect(verify_ml_dsa_65(mlDsaKey, proof, message("mch_22222222222222222222222222"))).toBe(false);
});
