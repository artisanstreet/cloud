import computers_dark from "../assets/showcase/computers-dark.webp";
import computers_light from "../assets/showcase/computers-light.webp";
import delegation_dark from "../assets/showcase/delegation-dark.webp";
import delegation_light from "../assets/showcase/delegation-light.webp";
import heatmap_dark from "../assets/showcase/heatmap-dark.webp";
import heatmap_light from "../assets/showcase/heatmap-light.webp";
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
    id: "heatmap",
    alt: "Artisan Editor on macOS showing an agent's reply with commit statistics and a weekday by hour heatmap",
    dark: heatmap_dark,
    light: heatmap_light,
  },
  {
    id: "models",
    alt: "Artisan Editor on macOS with the model picker open, listing Claude Code and Codex models with reasoning, context, speed and permission choices",
    dark: models_dark,
    light: models_light,
  },
  {
    id: "delegation",
    alt: "Artisan Editor on macOS showing a Claude Code thread that delegated a review to an Antigravity agent and compared their findings",
    dark: delegation_dark,
    light: delegation_light,
  },
  {
    id: "machines",
    alt: "Artisan Editor on macOS choosing which paired computer a new thread runs on",
    dark: machines_dark,
    light: machines_light,
  },
  {
    id: "computers",
    alt: "Artisan Editor on macOS listing paired computers and how each one is connected",
    dark: computers_dark,
    light: computers_light,
  },
];

export const following = (index: number) => (index + 1) % scenes.length;

export const preceding = (index: number) => (index - 1 + scenes.length) % scenes.length;
