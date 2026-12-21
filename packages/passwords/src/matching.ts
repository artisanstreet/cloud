import { sha256 } from "@noble/hashes/sha2.js";
import { utf8ToBytes as utf8 } from "@noble/hashes/utils.js";
import { suite } from "./protocol.ts";

export interface Match {
  readonly answer: number;
  readonly choices: ReadonlyArray<number>;
}

const lowest = 10;
const count = 90;

export const match_of = (request: string): Match => {
  const bytes = new DataView(sha256(utf8(JSON.stringify([suite, "phone-match", request]))).buffer);
  const start = bytes.getUint32(0) % count;
  const first = 1 + (bytes.getUint32(4) % (count - 1));
  const rest = 1 + (bytes.getUint32(8) % (count - 2));
  const second = rest < first ? rest : rest + 1;
  const number_at = (offset: number) => lowest + ((start + offset) % count);
  return { answer: number_at(0), choices: [0, first, second].map(number_at).toSorted((a, b) => a - b) };
};
