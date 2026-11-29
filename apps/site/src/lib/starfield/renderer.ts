import { Data, Effect, Option } from "effect";
import { build_catalogue, layer_depths, star_alpha, star_tints, wrap_unit, type Star } from "./catalogue.ts";
import { render_galaxy } from "./galaxy.ts";
import { next_frame } from "../frame.ts";

class CanvasUnavailable extends Data.TaggedError("CanvasUnavailable")<{
  readonly reason: string;
}> {}

const sprite_size = 32;

const make_sprite = (tint: string) =>
  Effect.gen(function* () {
    const sprite = yield* Effect.sync(() => document.createElement("canvas"));
    yield* Effect.sync(() => {
      sprite.width = sprite_size;
      sprite.height = sprite_size;
    });
    const context = yield* Effect.fromOption(
      Option.fromNullishOr(sprite.getContext("2d")),
      () => new CanvasUnavailable({ reason: "Could not create star sprite" }),
    );
    yield* Effect.sync(() => {
      const centre = sprite_size / 2;
      const glow = context.createRadialGradient(centre, centre, 0, centre, centre, centre);
      glow.addColorStop(0, tint);
      glow.addColorStop(0.1, tint);
      glow.addColorStop(0.2, `${tint}10`);
      glow.addColorStop(1, `${tint}00`);
      context.fillStyle = glow;
      context.fillRect(0, 0, sprite_size, sprite_size);
    });
    return sprite;
  });

const galaxy_scale = 4;

const galaxy_depth = layer_depths[0];

const scroll_parallax = 0.32;

const time_drift = 1.2;

const twinkle_threshold = 0.24;

const twinkles = (star: Star) => star.brightness > twinkle_threshold;

const star_nearness = (star: Star) => 0.7 + star.depth * 0.36;

const blank_layer = (width: number, height: number) => {
  const layer = document.createElement("canvas");
  layer.width = width;
  layer.height = height;
  return layer;
};

const paint_galaxy = (target: CanvasRenderingContext2D, width: number, height: number) => {
  const columns = Math.max(1, Math.ceil(width / galaxy_scale));
  const rows = Math.max(1, Math.ceil(height / galaxy_scale));
  const texture = blank_layer(columns, rows);
  texture.getContext("2d")?.putImageData(new ImageData(render_galaxy(columns, rows), columns, rows), 0, 0);
  target.imageSmoothingQuality = "high";
  target.drawImage(texture, 0, 0, width, height);
};

const paint_star = (
  target: CanvasRenderingContext2D,
  sprites: readonly HTMLCanvasElement[],
  star: Star,
  y: number,
  alpha: number,
  width: number,
  height: number,
) => {
  const sprite = sprites[star.tint];
  if (!sprite) return;
  const size = star.radius * 16 * star_nearness(star);
  target.globalAlpha = Math.min(alpha * star_nearness(star), 1);
  target.drawImage(sprite, star.x * width - size / 2, y * height - size / 2, size, size);
};

const bake_layers = (
  catalogue: readonly Star[],
  sprites: readonly HTMLCanvasElement[],
  width: number,
  height: number,
) =>
  layer_depths.map((depth) => {
    const layer = blank_layer(width, height);
    const target = layer.getContext("2d");
    if (!target) return layer;
    target.globalCompositeOperation = "lighter";
    if (depth === galaxy_depth) paint_galaxy(target, width, height);
    for (const star of catalogue) {
      if (star.depth !== depth || twinkles(star)) continue;
      paint_star(target, sprites, star, star.y, star.brightness * (1 - star.twinkle_depth * 0.5), width, height);
    }
    return layer;
  });

export const mount_starfield = (canvas: HTMLCanvasElement) =>
  Effect.gen(function* () {
    const context = yield* Effect.fromOption(
      Option.fromNullishOr(canvas.getContext("2d", { alpha: false })),
      () => new CanvasUnavailable({ reason: "Could not create starfield context" }),
    );
    const sprites = yield* Effect.forEach(star_tints, make_sprite);
    const motion = yield* Effect.sync(() => matchMedia("(prefers-reduced-motion: reduce)"));
    const started = yield* Effect.sync(() => performance.now());
    let layers: readonly HTMLCanvasElement[] = [];
    let twinklers: readonly Star[] = [];
    let catalogue_key = "";

    const draw = (time: number) => Effect.sync(() => {
      const width = Math.max(1, Math.round(canvas.clientWidth));
      const height = Math.max(1, Math.round(canvas.clientHeight));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      const key = `${width}x${height}`;
      if (key !== catalogue_key) {
        const catalogue = build_catalogue(width, height);
        layers = bake_layers(catalogue, sprites, width, height);
        twinklers = catalogue.filter(twinkles);
        catalogue_key = key;
      }
      const seconds = motion.matches ? 0 : (time - started) / 1000;
      const drift = (window.scrollY * scroll_parallax + seconds * time_drift) / height;
      context.fillStyle = "#000";
      context.fillRect(0, 0, width, height);
      context.globalCompositeOperation = "lighter";
      context.globalAlpha = 1;
      layers.forEach((layer, index) => {
        const depth = layer_depths[index];
        if (depth === undefined) return;
        const shift = Math.round(wrap_unit(drift * depth) * height);
        context.drawImage(layer, 0, -shift);
        context.drawImage(layer, 0, height - shift);
      });
      for (const star of twinklers) {
        paint_star(context, sprites, star, wrap_unit(star.y - drift * star.depth), star_alpha(star, seconds), width, height);
      }
      context.globalAlpha = 1;
      context.globalCompositeOperation = "source-over";
    });

    yield* draw(started);
    yield* Effect.forkScoped(Effect.gen(function* () {
      const time = yield* motion.matches
        ? Effect.gen(function* () { yield* Effect.sleep("250 millis"); return yield* Effect.sync(() => performance.now()); })
        : next_frame;
      yield* draw(time);
    }).pipe(Effect.forever));
  });
