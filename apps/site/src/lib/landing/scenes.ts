import delegation_dark from "../assets/showcase/delegation-dark.webp";
import delegation_light from "../assets/showcase/delegation-light.webp";
import machines_dark from "../assets/showcase/machines-dark.webp";
import machines_light from "../assets/showcase/machines-light.webp";
import models_dark from "../assets/showcase/models-dark.webp";
import models_light from "../assets/showcase/models-light.webp";

export interface Scene {
  readonly id: string;
  readonly alt: string;
  readonly dark: string;
  readonly light: string;
}

export const scenes: readonly Scene[] = [
  {
    id: "delegation",
    alt: "Artisan Editor on macOS showing a Claude Code thread that sent two other agents to review a release and summed up their findings in a table",
    dark: delegation_dark,
    light: delegation_light,
  },
  {
    id: "models",
    alt: "Artisan Editor on macOS with the model picker open, listing Claude Code and ChatGPT models next to the reasoning and context choices for Opus 5.6",
    dark: models_dark,
    light: models_light,
  },
  {
    id: "machines",
    alt: "Artisan Editor on macOS choosing which Mac, Linux or Windows computer a new thread runs on",
    dark: machines_dark,
    light: machines_light,
  },
];

export const following = (index: number) => (index + 1) % scenes.length;

export const preceding = (index: number) => (index - 1 + scenes.length) % scenes.length;
