import { Array as Arr, Schema } from "effect";
import {
  EditorManifest,
  EditorManifestResp,
  SkillFile,
  SkillFileResp,
  SkillRef,
  SkillRefResp,
} from "./v1.ts";

export const to_skill_file_resp = (f: SkillFile): SkillFileResp => ({
  path: f.path,
  content_base64: f.contentBase64,
  sha256: f.sha256,
});

export const to_skill_ref_resp = (s: typeof SkillRef.Type): typeof SkillRefResp.Type => ({
  name: s.name,
  source: s.source,
  ...(s.version === undefined ? {} : { version: s.version }),
  ...(s.bundle === undefined
    ? {}
    : { bundle: { files: Arr.map(s.bundle.files, to_skill_file_resp) } }),
});

export const to_editor_manifest_resp = (m: EditorManifest): EditorManifestResp => ({
  format: m.format,
  mcp_servers: Arr.map(m.mcpServers, (s) => s),
  skills: Arr.map(m.skills, to_skill_ref_resp),
  ...(m.globalPrompt === undefined ? {} : { global_prompt: m.globalPrompt }),
});

export const StoredManifest = Schema.Union(EditorManifestResp, EditorManifest);
export type StoredManifest = typeof StoredManifest.Type;

export const is_manifest_resp = (v: StoredManifest): v is EditorManifestResp =>
  "mcp_servers" in (v as Record<string, unknown>);
