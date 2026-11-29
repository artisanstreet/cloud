<script lang="ts">
  import "@artisanstreet/ui/secondary-button.css";
  import "@artisanstreet/ui/default-button.css";
  import Horizon from "../lib/horizon/horizon.svelte";
  import EngineField from "../lib/chapters/textures/engine-field.svelte";
  import DeviceField from "../lib/chapters/textures/device-field.svelte";
  import WorldMap from "../lib/chapters/textures/world-map.svelte";
  import PixelField from "../lib/chapters/textures/pixel-field.svelte";
  import Starfield from "../lib/starfield/starfield.svelte";
  import { horizon_line, parallel_arc } from "../lib/horizon/curve.ts";

  type Platform = "Windows" | "Mac" | "Linux";

  const grain_tile = `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter><rect width="180" height="180" filter="url(#n)"/></svg>',
  )}`;

  const haze_tile = `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="420"><filter id="h" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.0045 0.011" numOctaves="5" seed="7" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0.74 0 0 0 0 0.72 0 0 0 0 0.9 1.9 0 0 0 -0.62"/></filter><rect width="900" height="420" filter="url(#h)"/></svg>',
  )}`;

  const smear_tile = `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><filter id="s" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.011 0.0009" numOctaves="2" seed="3" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0.86 0 0 0 0 0.9 0 0 0 0 1 2.2 0 0 0 -1.05"/><feGaussianBlur stdDeviation="6 18"/></filter><rect width="1200" height="800" filter="url(#s)"/></svg>',
  )}`;

  const detect_platform = (source: string): Platform => {
    const lower = source.toLowerCase();
    if (lower.includes("mac")) return "Mac";
    if (lower.includes("win")) return "Windows";
    if (lower.includes("linux")) return "Linux";
    return "Windows";
  };

  interface Chapter {
    readonly id: string;
    readonly index: string;
    readonly label: string;
    readonly title: string;
    readonly body: string;
    readonly shade: string;
  }

  const chapters: readonly Chapter[] = [
    {
      id: "engines",
      index: "01",
      label: "Engines",
      title: "Bring your own subscriptions.",
      body: "Artisan Editor runs on your existing plans, with no token markup. Halfway through a thread you can swap engine or model, or let one agent message and delegate to another on a different engine.",
      shade: "linear-gradient(180deg, oklch(0.22 0 0) 0%, oklch(0.18 0 0) 100%)",
    },
    {
      id: "machines",
      index: "02",
      label: "Machines",
      title: "One workspace for every computer.",
      body: "Artisan Editor pairs your computers into one fleet to run agents on, and sets each one up for you with your skills, MCP servers and global prompt. Number of paired computers subject to your plan's limits.",
      shade: "linear-gradient(180deg, oklch(0.24 0.01 255) 0%, oklch(0.18 0.008 260) 100%)",
    },
    {
      id: "anywhere",
      index: "03",
      label: "Anywhere",
      title: "Anywhere, anytime in the world.",
      body: "Artisan Editor works on all your devices. Sign in with your Artisan account and your agents are right there, ready to watch a run, answer an approval or steer the work from wherever you are.",
      shade: "linear-gradient(180deg, oklch(0.23 0.008 240) 0%, oklch(0.17 0.006 250) 100%)",
    },
    {
      id: "craft",
      index: "04",
      label: "Craft",
      title: "Back to native.",
      body: "Artisan Editor is built from the ground up as a native app. It opens the moment you click, stays smooth through the longest threads and shows diffs, charts and images right where the work happens.",
      shade: "linear-gradient(180deg, oklch(0.21 0 0) 0%, oklch(0.16 0 0) 100%)",
    },
  ];

  let width = $state(1440);
  let height = $state(900);
  let scroll_y = $state(0);
  let egg_revealed = $state(false);
  let egg_charge = $state(0);
  let egg_lift_target = $state(0);
  let egg_lift = $state(0);
  let egg_roar = $state(0);
  let platform = $state<Platform>("Windows");

  const clamp = (low: number, value: number, high: number) => Math.min(Math.max(value, low), high);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const smoothstep = (t: number) => t * t * (3 - 2 * t);

  const font_size = $derived(clamp(32, width * 0.046, 64));
  const gap = $derived(clamp(150, height * 0.23, 230));
  const lower_lift = $derived(gap + font_size * 0.3);
  const upper_lift = $derived(lower_lift + font_size * 1.15);
  const below_top = $derived(horizon_line * height - lower_lift + clamp(20, font_size * 0.45, 32));

  const dock_distance = $derived(Math.max(height, 1));
  const chapters_distance = $derived(Math.max(height * 2.2, 1));
  const runway_height = $derived(Math.round(chapters_distance + height));

  const dock_t = $derived(smoothstep(clamp(0, scroll_y / dock_distance, 1)));
  const chapter_t = $derived(clamp(0, (scroll_y - dock_distance) / chapters_distance, 1));

  const dock_card_w = $derived(Math.min(width * 0.55, 1040, ((height - 120) * 16) / 9));
  const dock_card_h = $derived((dock_card_w * 9) / 16);
  const dock_card_x = $derived(leg_pad);
  const lego_gap = $derived(Math.round(clamp(20, width * 0.022, 32)));
  const leg_pad = $derived(Math.round(clamp(24, width * 0.026, 52)));

  const piece_left = $derived(dock_card_x - leg_pad);
  const piece_right = $derived(width - dock_card_x + leg_pad);
  const giant_size = $derived(clamp(80, width * 0.185, 336));
  const footer_bar_h = $derived(Math.round(giant_size * 1.28));
  const seat_card_w = $derived(
    Math.max(240, Math.min(width * 0.46, 820, ((height - footer_bar_h - leg_pad * 2 - lego_gap * 2) * 16) / 9)),
  );
  const seat_card_h = $derived((seat_card_w * 9) / 16);
  const dock_leg_right = $derived(dock_card_x + dock_card_w + leg_pad);
  const seat_leg_right = $derived(dock_card_x + seat_card_w + leg_pad);
  const leg_drop = $derived(Math.round(seat_card_h + leg_pad * 2));

  const footer_split = $derived(seat_leg_right + lego_gap);
  const footer_step = $derived(leg_drop + lego_gap);
  const footer_height = $derived(footer_step + footer_bar_h);

  const pres_card_x = $derived(dock_card_x);
  const pres_card_w = $derived(dock_card_w);
  const pres_card_h = $derived(dock_card_h);
  const pres_card_y = $derived((height - pres_card_h) / 2);

  const hero_card_w = $derived(Math.min(1024, width - 48));
  const hero_card_x = $derived((width - hero_card_w) / 2);
  const hero_card_y = $derived(horizon_line * height + clamp(2.4, height * 0.008, 10.4));

  const footer_t = $derived(
    smoothstep(clamp(0, (scroll_y - (dock_distance + chapters_distance)) / Math.max(footer_height, 1), 1)),
  );
  const seated_card_y = $derived(height - footer_height + leg_pad);

  const egg_offset_y = $derived(lerp(height * 0.37, 0, smoothstep(egg_lift)));
  const egg_font_size = $derived(giant_size);
  const egg_artisan_y = $derived(height * 0.5);
  const egg_street_x = $derived(width / 2 + egg_font_size * 2.18);
  const egg_street_y = $derived(egg_artisan_y - egg_font_size * 0.52);
  const egg_street_size = $derived(egg_font_size * 0.518);
  const egg_intensity = $derived(1 + egg_roar * 1.1);

  const handle_egg_wheel = (event: WheelEvent) => {
    if (event.deltaY === 0) return;
    const max_scroll = document.documentElement.scrollHeight - window.innerHeight;
    const at_bottom = scroll_y >= max_scroll - 4;

    if (!egg_revealed) {
      if (at_bottom && event.deltaY > 0) {
        event.preventDefault();
        egg_charge = Math.min(240, egg_charge + event.deltaY);
        if (egg_charge >= 220) {
          egg_revealed = true;
          egg_charge = 0;
          egg_lift_target = 0;
          egg_roar = 1;
        }
      } else if (egg_charge > 0 && event.deltaY < 0) {
        egg_charge = Math.max(0, egg_charge + event.deltaY);
      }
      return;
    }

    event.preventDefault();
    if (event.deltaY > 0) {
      const next = clamp(0, egg_lift_target + event.deltaY / Math.max(height * 0.85, 1), 1);
      if (next > egg_lift_target + 0.002) {
        egg_roar = Math.min(1, egg_roar + 0.18);
      }
      egg_lift_target = next;
    } else if (egg_lift_target > 0.02) {
      egg_lift_target = clamp(0, egg_lift_target + event.deltaY / Math.max(height * 0.85, 1), 1);
    } else {
      egg_charge = Math.min(160, egg_charge - event.deltaY);
      if (egg_charge >= 120) {
        egg_revealed = false;
        egg_charge = 0;
        egg_lift_target = 0;
      }
    }
  };

  const card_x = $derived(lerp(hero_card_x, dock_card_x, dock_t));
  const card_y = $derived(lerp(lerp(hero_card_y, pres_card_y, dock_t), seated_card_y, footer_t));
  const seat_room = $derived(story_bottom - unstick_y - (card_y + dock_card_h + leg_pad));
  const seat_room_docked = $derived(Math.max(1, story_bottom - (pres_card_y + dock_card_h + leg_pad)));
  const seat_t = $derived(footer_t <= 0 ? 0 : smoothstep(1 - clamp(0, seat_room / seat_room_docked, 1)));
  const card_w = $derived(lerp(lerp(hero_card_w, dock_card_w, dock_t), seat_card_w, seat_t));
  const card_h = $derived((card_w * 9) / 16);
  const card_tilt_x = $derived(lerp(5, 0, dock_t));
  const card_padding = $derived(lerp(20, 0, dock_t));
  const pane_radius = $derived(lerp(12, 24, dock_t));
  const docked = $derived(dock_t > 0.94);

  const active_chapter = $derived(
    dock_t < 0.45 ? -1 : clamp(0, Math.round(chapter_t * (chapters.length - 1)), chapters.length - 1),
  );

  const piece_w = $derived(piece_right - piece_left);
  const leg_local_r = $derived(seat_leg_right - piece_left);
  const story_local_r = $derived(dock_leg_right - piece_left);
  const deck_left = $derived(dock_leg_right + lego_gap - piece_left);
  const deck_w = $derived(width - dock_leg_right - lego_gap);
  const deck_bleed = 96;
  const story_pad_y = $derived(Math.round(clamp(24, height * 0.04, 44)));
  const story_top = $derived(story_pad_y);
  const story_bottom = $derived(height - story_pad_y);
  const unstick_y = $derived(Math.max(0, scroll_y - (dock_distance + chapters_distance)));
  const card_bottom_in_view = $derived(story_bottom - unstick_y);
  const leg_current_h = $derived(
    dock_t < 0.99 ? 0 : Math.round(clamp(0, card_y + card_h + leg_pad - card_bottom_in_view, leg_drop + story_pad_y)),
  );

  const story_radius = $derived(Math.round(clamp(22, width * 0.022, 32)));
  const deck_h = $derived(story_bottom - story_top);
  const deck_progress = $derived(chapter_t * (chapters.length - 1));
  const deck_cards = $derived(
    chapters.map((chapter, index) => {
      const entering = smoothstep(clamp(0, index - deck_progress, 1));
      const covered = clamp(0, deck_progress - index, 3);
      return {
        chapter,
        index,
        x: entering * (deck_w + 48),
        scale: 1 - Math.min(covered, 1) * 0.04,
        dim: Math.min(covered, 1),
      };
    }),
  );

  const build_story_path = (inset: number) => {
    const l = -piece_left - 2;
    const t = story_top + inset;
    const r_edge = story_local_r - inset;
    const b_main = story_bottom - inset;
    const lr = leg_local_r - inset;
    const h = leg_current_h;
    const r = Math.max(0, story_radius - inset);
    const arc = (radius: number, x: number, y: number, sweep: 0 | 1) => `A ${radius} ${radius} 0 0 ${sweep} ${x} ${y}`;

    if (h < 2) {
      return [
        `M ${l} ${b_main}`,
        `L ${l} ${t}`,
        `L ${r_edge - r} ${t}`,
        arc(r, r_edge, t + r, 1),
        `L ${r_edge} ${b_main - r}`,
        arc(r, r_edge - r, b_main, 1),
        "Z",
      ].join(" ");
    }

    const b_leg = story_bottom + h - inset;
    const r_leg = Math.max(0, Math.min(r, h / 2));
    const r_inner = Math.max(0, Math.min(story_radius + inset, h / 2));
    return [
      `M ${l} ${b_leg}`,
      `L ${l} ${t}`,
      `L ${r_edge - r} ${t}`,
      arc(r, r_edge, t + r, 1),
      `L ${r_edge} ${b_main - r}`,
      arc(r, r_edge - r, b_main, 1),
      `L ${lr + r_inner} ${b_main}`,
      arc(r_inner, lr, b_main + r_inner, 0),
      `L ${lr} ${b_leg - r_leg}`,
      arc(r_leg, lr - r_leg, b_leg, 1),
      "Z",
    ].join(" ");
  };

  const story_fill_path = $derived(build_story_path(0));
  const story_rim_path = $derived(build_story_path(0.5));
  const story_highlight_path = $derived(build_story_path(1.5));
  const story_shade_path = $derived(build_story_path(2.5));

  const footer_radius = $derived(Math.round(clamp(24, width * 0.026, 36)));

  const footer_path = $derived.by(() => {
    const r = footer_radius;
    return [
      `M 0 ${footer_height}`,
      `L 0 ${footer_step}`,
      `L ${footer_split - r} ${footer_step}`,
      `A ${r} ${r} 0 0 0 ${footer_split} ${footer_step - r}`,
      `L ${footer_split} ${lego_gap + r}`,
      `A ${r} ${r} 0 0 1 ${footer_split + r} ${lego_gap}`,
      `L ${width} ${lego_gap}`,
      `L ${width} ${footer_height}`,
      "Z",
    ].join(" ");
  });

  const footer_edge_path = (inset: number) => {
    const r = footer_radius;
    const step = footer_step + inset;
    const wall = footer_split + inset;
    const top = lego_gap + inset;
    return [
      `M 0 ${step}`,
      `L ${footer_split - r} ${step}`,
      `A ${r + inset} ${r + inset} 0 0 0 ${wall} ${footer_step - r}`,
      `L ${wall} ${lego_gap + r}`,
      `A ${r - inset} ${r - inset} 0 0 1 ${footer_split + r} ${top}`,
      `L ${width} ${top}`,
    ].join(" ");
  };

  const footer_rim_path = $derived(footer_edge_path(0.5));
  const footer_sheen_path = $derived(footer_edge_path(1.5));

  const jump_to_chapter = (index: number) => {
    const target = dock_distance + (index / (chapters.length - 1)) * chapters_distance;
    window.scrollTo({ top: target, behavior: "smooth" });
  };

  $effect(() => {
    platform = detect_platform(`${navigator.platform} ${navigator.userAgent}`);
  });

  const egg_armed = $derived(
    egg_revealed || egg_charge > 0 || scroll_y >= document.documentElement.scrollHeight - height - 48,
  );

  $effect(() => {
    if (!egg_armed) return;
    window.addEventListener("wheel", handle_egg_wheel, { passive: false });
    return () => window.removeEventListener("wheel", handle_egg_wheel);
  });

  $effect(() => {
    if (!egg_revealed && egg_lift < 0.001 && egg_roar < 0.001) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      const diff = egg_lift_target - egg_lift;
      egg_lift = Math.abs(diff) < 0.0005 ? egg_lift_target : egg_lift + diff * (1 - Math.exp(-9 * dt));
      egg_roar = egg_roar < 0.002 ? 0 : egg_roar * Math.exp(-2.1 * dt);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  });
</script>

<svelte:window bind:innerWidth={width} bind:innerHeight={height} bind:scrollY={scroll_y} />

<svelte:head>
  <title>Artisan Street</title>
  <meta
    name="description"
    content="Introducing Artisan Editor. Our first flagship release. Highly performant and makes it remarkably easy to build with agents. Now generally available."
  />
</svelte:head>

<main aria-label="Artisan Street">
  <Starfield />
  <div class="horizon-stage">
    <Horizon />
  </div>
  <span class="wordmark" role="img" aria-label="Artisan"></span>
  <h1 class="visually-hidden">Introducing Artisan Editor</h1>
  <svg class="tagline" viewBox="0 0 {width} {height}" aria-hidden="true" style:font-size="{font_size}px">
    <defs>
      <path id="tagline-upper" d={parallel_arc(width, height, upper_lift)} />
      <path id="tagline-lower" d={parallel_arc(width, height, lower_lift)} />
      <linearGradient id="tagline-polar" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0.15" stop-color="#ffffff" />
        <stop offset="0.45" stop-color="#dcecff" />
        <stop offset="0.8" stop-color="#a9c8e6" />
        <stop offset="1" stop-color="#8db2d8" />
      </linearGradient>
    </defs>
    <text><textPath href="#tagline-upper" startOffset="50%">Introducing</textPath></text>
    <text><textPath href="#tagline-lower" startOffset="50%">Artisan Editor</textPath></text>
  </svg>
  <div class="hero-below" style:top="{below_top}px">
    <p class="subtext">
      Our first flagship release. Highly performant and makes it remarkably easy to build with agents. Now generally available.
    </p>
    <button type="button" class="secondary-button download">
      <span>Download for {platform}</span>
      <span class="arrow" aria-hidden="true"></span>
    </button>
  </div>
  <div
    class="showcase"
    aria-hidden="true"
    style:transform="translate3d({card_x}px, {card_y}px, 0)"
    style:width="{card_w}px"
  >
    <div
      class="glass-card"
      data-docked={docked}
      style:padding="{card_padding}px"
      style:transform="rotateX({card_tilt_x}deg)"
    >
      <div class="app-pane" style:border-radius="{pane_radius}px">
        <div class="screen" data-active={active_chapter === -1}></div>
        {#each chapters as chapter, index (chapter.id)}
          <div
            class="screen"
            data-active={active_chapter === index}
            style:background={chapter.shade}
          >
            <span class="screen-badge">{chapter.index} · {chapter.label}</span>
          </div>
        {/each}
      </div>
    </div>
  </div>
  <section
    class="story-runway"
    style:height="{runway_height}px"
    style:margin-inline="{piece_left}px"
    aria-label="Artisan Editor presentation"
  >
    <div class="story-sticky">
      <div class="story-spill" style:top="{story_top}px" style:left="{-piece_left}px" style:width="{story_local_r + piece_left}px" aria-hidden="true"></div>
      <svg
        class="story-surface"
        viewBox="0 0 {piece_w} {height + leg_drop + story_pad_y}"
        style:height="{height + leg_drop + story_pad_y}px"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient
            id="story-sky"
            gradientUnits="userSpaceOnUse"
            x1="0"
            y1={story_top}
            x2="0"
            y2={story_bottom}
          >
            <stop offset="0" stop-color="oklch(0.20727 0.07434 269.72)" stop-opacity="0.55" />
            <stop offset="0.16" stop-color="oklch(0.26775 0.09639 267.84)" stop-opacity="0.72" />
            <stop offset="0.4" stop-color="oklch(0.37028 0.11361 264.77)" stop-opacity="0.93" />
            <stop offset="0.68" stop-color="oklch(0.49743 0.10638 256.73)" />
            <stop offset="0.9" stop-color="oklch(0.64097 0.08534 251.38)" />
            <stop offset="1" stop-color="oklch(0.67642 0.07468 250.22)" />
          </linearGradient>
          <linearGradient
            id="story-sheen"
            gradientUnits="userSpaceOnUse"
            x1="0"
            y1={story_top}
            x2="0"
            y2={story_bottom + leg_current_h}
          >
            <stop offset="0" stop-color="oklch(0.9369 0.031 252.69)" stop-opacity="0.3" />
            <stop offset="0.04" stop-color="oklch(0.9369 0.031 252.69)" stop-opacity="0.15" />
            <stop offset="0.3" stop-color="oklch(0.9369 0.031 252.69)" stop-opacity="0.09" />
            <stop offset="1" stop-color="oklch(0.9369 0.031 252.69)" stop-opacity="0.12" />
          </linearGradient>
          <linearGradient
            id="story-shade"
            gradientUnits="userSpaceOnUse"
            x1="0"
            y1={story_bottom + leg_current_h - story_radius * 1.2}
            x2="0"
            y2={story_bottom + leg_current_h}
          >
            <stop offset="0" stop-color="#000" stop-opacity="0" />
            <stop offset="1" stop-color="#000" stop-opacity="0.28" />
          </linearGradient>
          <pattern id="story-grain" patternUnits="userSpaceOnUse" width="180" height="180">
            <image href={grain_tile} width="180" height="180" />
          </pattern>
        </defs>
        <path d={story_fill_path} fill="url(#story-sky)" />
        <defs>
          <linearGradient id="story-haze-fade" gradientUnits="userSpaceOnUse" x1="0" y1={story_top} x2="0" y2={story_bottom}>
            <stop offset="0" stop-color="#fff" />
            <stop offset="0.4" stop-color="#fff" stop-opacity="0.55" />
            <stop offset="0.72" stop-color="#fff" stop-opacity="0" />
          </linearGradient>
          <mask id="story-haze-mask" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse">
            <path d={story_fill_path} fill="url(#story-haze-fade)" />
          </mask>
        </defs>
        <image
          class="story-haze"
          href={haze_tile}
          x={-piece_left}
          y={story_top}
          width={story_local_r + piece_left}
          height={story_bottom - story_top}
          preserveAspectRatio="none"
          mask="url(#story-haze-mask)"
        />
        <path class="story-grain" d={story_fill_path} fill="url(#story-grain)" />
        <path d={story_rim_path} fill="none" stroke="oklch(0.2214 0.0814 267.91)" stroke-width="1" />
        <path d={story_highlight_path} fill="none" stroke="url(#story-sheen)" stroke-width="1" />
        <path d={story_shade_path} fill="none" stroke="url(#story-shade)" stroke-width="1" />
      </svg>
      <div
        class="story-details"
        style:top="{story_top}px"
        style:left="{-piece_left}px"
        style:width="{story_local_r + piece_left}px"
        style:height="{story_bottom - story_top}px"
        aria-hidden="true"
      >
        <div class="story-grid"></div>
        <div class="story-smear" style:background-image={`url("${smear_tile}")`}></div>
        <div class="story-ruler" style:--ruler-progress={chapter_t} style:opacity={1 - seat_t}>
          <span class="story-ruler-marker"></span>
        </div>
      </div>
      <div
        class="deck"
        style:left="{deck_left - deck_bleed}px"
        style:width="{deck_w + deck_bleed}px"
        style:--deck-bleed="{deck_bleed}px"
        style:top="{story_top}px"
        style:height="{deck_h}px"
        style:--deck-radius="{story_radius}px"
      >
        {#each deck_cards as card (card.chapter.id)}
          <article
            class="deck-card"
            data-active={active_chapter === card.index}
            style:height="{deck_h}px"
            style:z-index={card.index + 1}
            style:transform="translate3d({card.x}px, 0, 0) scale({card.scale})"
            style:--dim={card.dim}
          >
            <div class="deck-art" data-art={card.chapter.id} aria-hidden="true">
              {#if card.chapter.id === "engines"}
                <div class="art-engines"><EngineField size={64} columns={9} rows={7} /></div>
              {:else if card.chapter.id === "machines"}
                <div class="art-devices"><DeviceField columns={7} rows={5} pitch={104} /></div>
              {:else if card.chapter.id === "anywhere"}
                <div class="art-world"><WorldMap /></div>
              {:else}
                <div class="art-pixels"><PixelField glyph="Aa" pitch={10} /></div>
              {/if}
            </div>
            <div class="deck-haze" style:background-image={`url("${haze_tile}")`} aria-hidden="true"></div>
            <div class="deck-grain" style:background-image={`url("${grain_tile}")`} aria-hidden="true"></div>
            <div class="deck-copy">
              <h3>{card.chapter.title}</h3>
              <p>{card.chapter.body}</p>
            </div>
          </article>
        {/each}
        <div class="chapter-dots" role="tablist" aria-label="Presentation sections">
          {#each chapters as chapter, index (chapter.id)}
            <button
              type="button"
              class="chapter-dot"
              role="tab"
              aria-label="{chapter.index} {chapter.label}"
              aria-selected={active_chapter === index}
              data-active={active_chapter === index}
              onclick={() => jump_to_chapter(index)}
            ></button>
          {/each}
        </div>
      </div>
    </div>
  </section>

  <div class="story-leg" style:height="{leg_drop}px" aria-hidden="true"></div>

  <footer
    class="footer"
    style:height="{footer_height}px"
    style:margin-top="{-leg_drop}px"
    style:--footer-split="{footer_split}px"
    style:--footer-step="{footer_step}px"
    style:--lego-gap="{lego_gap}px"
    style:--giant-size="{giant_size}px"
  >
    <svg class="footer-shape" viewBox="0 0 {width} {footer_height}" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="footer-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="oklch(0.20727 0.07434 269.72)" stop-opacity="0.5" />
          <stop offset="0.18" stop-color="oklch(0.26775 0.09639 267.84)" stop-opacity="0.68" />
          <stop offset="0.42" stop-color="oklch(0.37028 0.11361 264.77)" stop-opacity="0.9" />
          <stop offset="0.68" stop-color="oklch(0.49743 0.10638 256.73)" />
          <stop offset="0.88" stop-color="oklch(0.64097 0.08534 251.38)" />
          <stop offset="1" stop-color="oklch(0.67642 0.07468 250.22)" />
        </linearGradient>
        <linearGradient id="footer-haze-fade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#fff" />
          <stop offset="0.45" stop-color="#fff" stop-opacity="0.6" />
          <stop offset="0.75" stop-color="#fff" stop-opacity="0" />
        </linearGradient>
        <mask id="footer-haze-mask" maskContentUnits="userSpaceOnUse">
          <path d={footer_path} fill="url(#footer-haze-fade)" />
        </mask>
        <linearGradient id="footer-sheen" gradientUnits="userSpaceOnUse" x1="0" y1={lego_gap} x2="0" y2={footer_step + 2}>
          <stop offset="0" stop-color="oklch(0.9369 0.031 252.69)" stop-opacity="0.3" />
          <stop offset="0.06" stop-color="oklch(0.9369 0.031 252.69)" stop-opacity="0.15" />
          <stop offset="0.5" stop-color="oklch(0.9369 0.031 252.69)" stop-opacity="0.09" />
          <stop offset="0.9" stop-color="oklch(0.9369 0.031 252.69)" stop-opacity="0.12" />
          <stop offset="1" stop-color="oklch(0.9369 0.031 252.69)" stop-opacity="0.26" />
        </linearGradient>
        <pattern id="footer-grain" patternUnits="userSpaceOnUse" width="180" height="180">
          <image href={grain_tile} width="180" height="180" />
        </pattern>
      </defs>
      <path d={footer_path} fill="url(#footer-sky)" />
      <image
        class="footer-haze"
        href={haze_tile}
        width={width}
        height={footer_height}
        preserveAspectRatio="none"
        mask="url(#footer-haze-mask)"
      />
      <path class="footer-grain" d={footer_path} fill="url(#footer-grain)" />
      <path d={footer_rim_path} fill="none" stroke="oklch(0.2214 0.0814 267.91)" stroke-width="1" />
      <path d={footer_sheen_path} fill="none" stroke="url(#footer-sheen)" stroke-width="1" />
    </svg>
    <div class="footer-shoulder">
      <p class="footer-heading">Ready when you are.</p>
      <p class="footer-body">Download Artisan Editor and bring the agents you already pay for. Sign in to pick up your threads from any device.</p>
      <div class="footer-actions">
        <button type="button" class="secondary-button download">
          <span>Download for {platform}</span>
          <span class="arrow" aria-hidden="true"></span>
        </button>
        <a class="default-button sign-in" href="/auth">Sign in</a>
      </div>
    </div>
    <div class="footer-bar">
      <span class="footer-giant" aria-hidden="true">ARTI<span class="footer-anchor">SAN<span class="footer-street">STREET</span></span></span>
    </div>
  </footer>

  <div class="egg-stage" data-revealed={egg_revealed} aria-hidden="true">
    {#if egg_revealed}
      <div class="egg-mover" style:transform="translate3d(0, {egg_offset_y}px, 0)">
        <div class="egg-shader">
          <Horizon intensity={() => egg_intensity} />
        </div>
        <svg class="egg-mask-overlay" viewBox="0 0 {width} {height}" preserveAspectRatio="none">
          <defs>
            <mask id="egg-cutout">
              <rect width={width} height={height} fill="white" />
              <text
                class="egg-cutout-text"
                x={width / 2}
                y={egg_artisan_y}
                font-size={egg_font_size}
                text-anchor="middle"
                dominant-baseline="central"
                fill="black"
              >
                ARTISAN
              </text>
              <text
                class="egg-cutout-text"
                x={egg_street_x}
                y={egg_street_y}
                font-size={egg_street_size}
                text-anchor="end"
                fill="black"
              >
                STREET
              </text>
            </mask>
          </defs>
          <rect width={width} height={height} fill="#000" mask="url(#egg-cutout)" />
          <text
            class="egg-glow-text"
            x={width / 2}
            y={egg_artisan_y}
            font-size={egg_font_size}
            text-anchor="middle"
            dominant-baseline="central"
            style:opacity={0.45 + egg_roar * 0.45}
          >
            ARTISAN
          </text>
          <text
            class="egg-glow-text"
            x={egg_street_x}
            y={egg_street_y}
            font-size={egg_street_size}
            text-anchor="end"
            style:opacity={0.45 + egg_roar * 0.45}
          >
            STREET
          </text>
        </svg>
      </div>
    {/if}
  </div>
</main>

<style>
  main {
    position: relative;
    overflow-x: clip;
    background: #000;
  }

  .horizon-stage {
    position: relative;
    height: 100dvh;
  }

  .wordmark {
    position: absolute;
    top: clamp(1.5rem, 3vw, 2rem);
    left: clamp(1.5rem, 3vw, 2rem);
    display: block;
    height: 6rem;
    aspect-ratio: 311 / 512;
    background: oklch(0.97 0 0);
    mask: url("../lib/assets/wordmark.svg") center / contain no-repeat;
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .tagline {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100dvh;
    pointer-events: none;
    font-family: var(--font-display);
    font-weight: 400;
    letter-spacing: -0.04em;
    filter: drop-shadow(0 1px 18px oklch(0.2 0.07 270 / 0.4));
  }

  .tagline text {
    fill: url(#tagline-polar);
    text-anchor: middle;
  }

  @media (forced-colors: active) {
    .tagline text {
      fill: CanvasText;
    }
  }

  .hero-below {
    position: absolute;
    left: 50%;
    transform: translateX(-50%);
    z-index: 2;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1.5rem;
    width: min(35rem, calc(100vw - 3rem));
    text-align: center;
  }

  .subtext {
    margin: 0;
    font-size: clamp(0.9375rem, 1.1vw, 1.0625rem);
    line-height: 1.55;
    letter-spacing: -0.01em;
    color: oklch(0.93 0.02 250 / 0.82);
    text-wrap: balance;
    text-shadow: 0 1px 12px oklch(0.18 0.06 270 / 0.45);
  }

  .download.download {
    --bg: var(--white);
    --ink: var(--black);
    --shadow-tint: var(--gray-900);
    --secondary-button-height: 2.5rem;
    --secondary-button-radius: 0.5rem;
    padding-inline: 1.25rem;
    font-size: 0.9375rem;
    box-shadow:
      inset 0 1px 0 color-mix(in oklch, var(--bg), var(--ink) 12%),
      inset 0 -1px 0 color-mix(in oklch, var(--bg), oklch(0 0 0) 25%),
      inset 0 2px 5px oklch(from var(--shadow-tint) l c h / 0.18),
      inset 0 -3px 6px oklch(from var(--shadow-tint) l c h / 0.14),
      var(--shadow-rest);
  }

  .arrow {
    display: inline-block;
    width: 1rem;
    height: 1rem;
    background: currentColor;
    mask: url("../lib/assets/arrow-right.svg") center / contain no-repeat;
  }

  .showcase {
    position: fixed;
    top: 0;
    left: 0;
    z-index: 5;
    perspective: 1400px;
    pointer-events: none;
    will-change: transform, width;
  }

  .glass-card {
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    aspect-ratio: 16 / 9;
    padding: 1.25rem;
    border-radius: 1.5rem;
    background: linear-gradient(
      168deg,
      oklch(1 0 0 / 0.055) 0%,
      oklch(1 0 0 / 0.01) 22%,
      oklch(1 0 0 / 0) 58%,
      oklch(1 0 0 / 0.025) 100%
    );
    box-shadow:
      inset 0 12px 24px -16px oklch(1 0 0 / 0.24),
      0 24px 64px oklch(0 0 0 / 0.65);
    backdrop-filter: blur(10px) brightness(1.18) saturate(1.45);
    -webkit-backdrop-filter: blur(10px) brightness(1.18) saturate(1.45);
    transform-origin: 50% 0%;
    will-change: transform;
    transition: box-shadow 320ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .glass-card[data-docked="true"] {
    box-shadow:
      inset 0 12px 24px -16px oklch(0.85 0.06 250 / 0.32),
      0 0 0 1px oklch(0.76 0.08 250 / 0.16),
      0 20px 56px oklch(0 0 0 / 0.55);
  }

  .app-pane {
    position: relative;
    flex: 1;
    width: 100%;
    overflow: hidden;
    border-radius: 0.75rem;
    background: var(--bg);
    border: 1px solid oklch(1 0 0 / 0.1);
    box-shadow:
      inset 0 1px 0 oklch(1 0 0 / 0.07),
      0 0 0 1px oklch(0 0 0 / 0.45),
      0 10px 32px oklch(0 0 0 / 0.5);
  }

  .screen {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: flex-end;
    justify-content: flex-start;
    padding: 1.25rem 1.5rem;
    opacity: 0;
    transform: scale(0.985);
    transition:
      opacity 360ms cubic-bezier(0.22, 1, 0.36, 1),
      transform 420ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .screen[data-active="true"] {
    opacity: 1;
    transform: scale(1);
  }

  .screen-badge {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    letter-spacing: 0.04em;
    color: oklch(0.86 0.02 250 / 0.55);
  }

  .story-runway {
    position: relative;
    z-index: 2;
  }

  .story-surface {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    overflow: visible;
    pointer-events: none;
    display: block;
  }

  .story-spill {
    position: absolute;
    left: -8%;
    right: -8%;
    height: 340px;
    transform: translateY(-100%);
    background:
      radial-gradient(ellipse 46% 100% at 50% 100%, oklch(0.52 0.13 262 / 0.2), transparent 72%),
      radial-gradient(ellipse 70% 55% at 50% 100%, oklch(0.42 0.1 266 / 0.14), transparent 80%);
    pointer-events: none;
  }

  .story-haze {
    opacity: 0.14;
  }

  .story-details {
    position: absolute;
    left: 0;
    right: 0;
    pointer-events: none;
  }

  .story-grid {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background-image: radial-gradient(circle, oklch(1 0 0 / 0.075) 0.8px, transparent 1.3px);
    background-size: 22px 22px;
    background-position: 11px 11px;
    mask-image: radial-gradient(ellipse 80% 75% at 50% 45%, #000 20%, transparent 85%);
    -webkit-mask-image: radial-gradient(ellipse 80% 75% at 50% 45%, #000 20%, transparent 85%);
  }

  .story-smear {
    position: absolute;
    inset: 0;
    background-size: 100% 100%;
    opacity: 0.09;
    mask-image: linear-gradient(180deg, transparent 4%, #000 30%, #000 70%, transparent 96%);
    -webkit-mask-image: linear-gradient(180deg, transparent 4%, #000 30%, #000 70%, transparent 96%);
  }

  .story-ruler {
    position: absolute;
    left: 44px;
    right: 44px;
    bottom: 22px;
    height: 9px;
    background:
      repeating-linear-gradient(90deg, oklch(0.2 0.05 260 / 0.38) 0 1px, transparent 1px 80px) bottom / 100% 9px no-repeat,
      repeating-linear-gradient(90deg, oklch(0.2 0.05 260 / 0.26) 0 1px, transparent 1px 10px) bottom / 100% 4px no-repeat;
  }

  .story-ruler-marker {
    position: absolute;
    bottom: 0;
    left: calc(var(--ruler-progress) * 100%);
    width: 1.5px;
    height: 15px;
    background: oklch(0.99 0.01 250 / 0.85);
    box-shadow: 0 0 8px oklch(0.99 0.01 250 / 0.6);
  }

  .story-grain {
    opacity: 0.07;
  }

  .story-leg {
    position: relative;
    z-index: 2;
    width: 100%;
    pointer-events: none;
  }

  .story-sticky {
    position: sticky;
    top: 0;
    height: 100dvh;
    overflow: visible;
  }

  .deck {
    position: absolute;
    overflow-x: clip;
  }

  .deck-card {
    position: absolute;
    inset: 0 0 auto var(--deck-bleed);
    overflow: hidden;
    isolation: isolate;
    border-radius: var(--deck-radius) 0 0 var(--deck-radius);
    background: linear-gradient(180deg,
      oklch(0.20727 0.07434 269.72 / 0.94) 0%,
      oklch(0.26775 0.09639 267.84 / 0.96) 16%,
      oklch(0.37028 0.11361 264.77) 40%,
      oklch(0.49743 0.10638 256.73) 68%,
      oklch(0.64097 0.08534 251.38) 90%,
      oklch(0.67642 0.07468 250.22) 100%);
    box-shadow:
      0 0 0 1px oklch(0.2214 0.0814 267.91),
      inset 0 1px 0 oklch(0.9369 0.031 252.69 / 0.3),
      inset 0 0 0 1px oklch(0.9369 0.031 252.69 / 0.09),
      inset 0 -28px 30px -24px oklch(0 0 0 / 0.22),
      0 -18px 50px -20px oklch(0.06 0.04 270 / 0.7);
    transform-origin: 0 50%;
    filter: brightness(calc(1 - var(--dim) * 0.4));
    will-change: transform;
  }

  .deck-art {
    position: absolute;
    inset: 0;
    overflow: hidden;
    mask: linear-gradient(180deg, #000 0%, #000 38%, transparent 78%);
  }

  .deck-art[data-art="craft"] {
    mask: linear-gradient(180deg, #000 0%, #000 50%, transparent 88%);
  }

  .art-engines {
    position: absolute;
    inset: -20% -30%;
    display: grid;
    place-items: center;
    --field-rest: 0.13;
    --field-peak: 0.34;
  }

  .art-devices {
    position: absolute;
    inset: -6% -14% 18% -8%;
    --field-rest: 0.2;
    --field-lit: 0.6;
    --field-link: 0.12;
  }

  .art-world {
    position: absolute;
    inset: -4% -40% 22% -18%;
    --map-ink: rgba(214, 232, 255, 0.42);
    --map-dot: 0.55;
  }

  .art-pixels {
    position: absolute;
    inset: 0;
    --glyph-size: min(30rem, 62vh);
    --glyph-inset: -0.14em -0.04em auto auto;
    --glyph-opacity: 0.36;
    --field-rest: 0.025;
  }

  .deck-haze {
    position: absolute;
    inset: 0;
    background-size: 900px 420px;
    opacity: 0.12;
    mix-blend-mode: screen;
    pointer-events: none;
    mask: linear-gradient(180deg, #000 0%, transparent 70%);
  }

  .deck-grain {
    position: absolute;
    inset: 0;
    background-size: 180px 180px;
    opacity: 0.07;
    mix-blend-mode: overlay;
    pointer-events: none;
  }

  .deck-copy {
    position: absolute;
    inset: auto 0 0 0;
    display: grid;
    gap: 0.875rem;
    padding: clamp(1.75rem, 3vw, 2.75rem);
    opacity: calc(1 - var(--dim));
  }

  .deck-copy h3 {
    max-width: 18ch;
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(1.625rem, 2.3vw, 2.25rem);
    font-weight: 500;
    line-height: 1.1;
    letter-spacing: -0.022em;
    color: transparent;
    background: linear-gradient(180deg, #ffffff 15%, #dcecff 45%, #a9c8e6 80%, #8db2d8 100%) 0 0 / 100% 1.1em repeat-y;
    -webkit-background-clip: text;
    background-clip: text;
    text-wrap: balance;
  }

  .deck-copy p {
    max-width: 44ch;
    margin: 0;
    font-size: clamp(0.9375rem, 1vw, 1rem);
    line-height: 1.6;
    letter-spacing: -0.005em;
    color: oklch(0.97 0.015 250 / 0.82);
    text-wrap: pretty;
  }

  .chapter-dots {
    position: absolute;
    z-index: 10;
    top: 50%;
    right: 1rem;
    transform: translateY(-50%);
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .chapter-dot {
    width: 0.375rem;
    height: 0.375rem;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: oklch(1 0 0 / 0.25);
    cursor: pointer;
    transition:
      height 240ms cubic-bezier(0.22, 1, 0.36, 1),
      background 240ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .chapter-dot[data-active="true"] {
    height: 1.25rem;
    background: oklch(0.96 0.02 250);
  }

  .footer {
    position: relative;
    z-index: 1;
    width: 100%;
    overflow: hidden;
    background: transparent;
  }

  .footer-shape {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
    pointer-events: none;
  }

  .footer-shoulder {
    position: absolute;
    top: var(--lego-gap);
    left: var(--footer-split);
    right: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.875rem;
    padding: clamp(2rem, 3.5vw, 3.5rem);
  }

  .footer-body {
    max-width: 44ch;
    margin: 0 0 0.625rem;
    font-size: clamp(0.9375rem, 1vw, 1rem);
    line-height: 1.6;
    letter-spacing: -0.005em;
    color: oklch(0.97 0.015 250 / 0.75);
    text-wrap: pretty;
  }

  .footer-actions {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .sign-in.sign-in {
    --default-button-height: 2.5rem;
    --default-button-radius: 0.5rem;
    padding-inline: 1.25rem;
    font-size: 0.9375rem;
  }

  .footer-heading {
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(1.625rem, 2.3vw, 2.25rem);
    font-weight: 500;
    line-height: 1.2;
    letter-spacing: -0.035em;
    color: transparent;
    background: linear-gradient(180deg, #ffffff 15%, #dcecff 45%, #a9c8e6 80%, #8db2d8 100%) 0 0 / 100% 1.2em repeat-y;
    -webkit-background-clip: text;
    background-clip: text;
  }

  .footer-bar {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    top: var(--footer-step);
    display: flex;
    align-items: flex-end;
    justify-content: center;
    padding: 0 clamp(2rem, 4.5vw, 4.5rem);
    overflow: hidden;
  }

  .footer-giant {
    display: block;
    width: 100%;
    text-align: center;
    font-family: "Sigurd Variable", serif;
    font-size: var(--giant-size);
    font-weight: 400;
    line-height: 0.9;
    letter-spacing: 0.02em;
    font-kerning: normal;
    color: oklch(0.99 0.01 250 / 0.24);
    padding-top: 0.48em;
    margin-bottom: -0.18em;
    user-select: none;
    pointer-events: none;
    mask-image: linear-gradient(180deg, #000 0%, oklch(0 0 0 / 0.72) 68%, transparent 100%);
    -webkit-mask-image: linear-gradient(180deg, #000 0%, oklch(0 0 0 / 0.72) 68%, transparent 100%);
  }

  .footer-anchor {
    position: relative;
  }

  .footer-street {
    position: absolute;
    right: 0;
    bottom: 100%;
    margin-bottom: -0.1em;
    font-size: 0.518em;
    line-height: 0.8;
    white-space: nowrap;
  }

  .footer-haze {
    opacity: 0.16;
  }

  .footer-grain {
    opacity: 0.07;
  }

  .egg-stage {
    position: fixed;
    inset: 0;
    z-index: 9;
    background: #000;
    opacity: 0;
    pointer-events: none;
    transition: opacity 720ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .egg-stage[data-revealed="true"] {
    opacity: 1;
  }

  .egg-mover {
    position: absolute;
    inset: 0;
    will-change: transform;
  }

  .egg-shader {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }

  .egg-mask-overlay {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
  }

  .egg-cutout-text,
  .egg-glow-text {
    font-family: "Sigurd Variable", serif;
    font-weight: 400;
    letter-spacing: 0.02em;
    font-kerning: normal;
  }

  .egg-glow-text {
    fill: none;
    stroke: oklch(0.84 0.09 250 / 0.35);
    stroke-width: 1.5;
    filter: drop-shadow(0 0 24px oklch(0.66 0.12 252 / 0.65)) drop-shadow(0 0 64px oklch(0.48 0.13 262 / 0.45));
  }
</style>
