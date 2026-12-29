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
    alt: "Artisan Editor on macOS showing an agent's reply after speeding up a search, with before and after figures and a heatmap of response times per device",
    dark: heatmap_dark,
    light: heatmap_light,
  },
  {
    id: "models",
    alt: "Artisan Editor on macOS with the model picker open, listing Claude Code and ChatGPT models next to the reasoning, context and permission choices for Opus 5.6",
    dark: models_dark,
    light: models_light,
  },
  {
    id: "delegation",
    alt: "Artisan Editor on macOS showing a Claude Code thread that sent two other agents to review a release and summed up their findings in a table",
    dark: delegation_dark,
    light: delegation_light,
  },
  {
    id: "machines",
    alt: "Artisan Editor on macOS choosing which Mac, Linux or Windows computer a new thread runs on",
    dark: machines_dark,
    light: machines_light,
  },
  {
    id: "computers",
    alt: "Artisan Editor on macOS showing six connected computers, each with buttons for a new thread and remote desktop",
    dark: computers_dark,
    light: computers_light,
  },
];

export const following = (index: number) => (index + 1) % scenes.length;

export const preceding = (index: number) => (index - 1 + scenes.length) % scenes.length;
