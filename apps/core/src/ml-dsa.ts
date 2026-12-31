import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { base64url_decode } from "./crypto.ts";

const KEY_TEXT = /^[A-Za-z0-9_-]{2603}$/;
const SIGNATURE_TEXT = /^[A-Za-z0-9_-]{4412}$/;

export const verify_ml_dsa_65 = (key: string, signature: string, message: string): boolean =>
  KEY_TEXT.test(key) &&
  SIGNATURE_TEXT.test(signature) &&
  ml_dsa65.verify(base64url_decode(signature), new TextEncoder().encode(message), base64url_decode(key));
