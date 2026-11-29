import claude_logo from "../assets/engines/claude.svg?url";
import codex_logo from "../assets/engines/codex.svg?url";
import opencode_logo from "../assets/engines/opencode.svg?url";
import antigravity_logo from "../assets/engines/antigravity.svg?url";

export interface Engine {
  readonly name: string;
  readonly logo: string;
  readonly mask: "alpha" | "luminance";
}

export const engines: readonly Engine[] = [
  { name: "Claude Code", logo: claude_logo, mask: "alpha" },
  { name: "Codex", logo: codex_logo, mask: "alpha" },
  { name: "OpenCode", logo: opencode_logo, mask: "luminance" },
  { name: "Antigravity", logo: antigravity_logo, mask: "alpha" },
];

export const logo_url = (engine: Engine) => `url("${engine.logo}")`;
