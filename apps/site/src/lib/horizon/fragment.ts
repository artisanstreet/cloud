import { horizon_bend, horizon_perspective, horizon_tilt } from "./curve.ts";

const bend = horizon_bend.toFixed(4);
const tilt_radians = (horizon_tilt * Math.PI) / 180;
const tilt_cos = Math.cos(tilt_radians).toFixed(6);
const tilt_k = (Math.sin(tilt_radians) / horizon_perspective).toFixed(6);

export const fragment_source = `
precision highp float;
uniform vec2 resolution;
uniform float elapsed;
uniform float horizon;
uniform float intensity;
varying vec2 uv;
const vec3 palette_0 = vec3(0.163456716, 0.052060486, 272.012543358);
const vec3 palette_1 = vec3(0.243426037, 0.089919545, 269.533697112);
const vec3 palette_2 = vec3(0.366245696, 0.114125729, 264.287669929);
const vec3 palette_3 = vec3(0.571379214, 0.097190555, 254.273530282);
const vec3 palette_4 = vec3(0.805291980, 0.046041412, 246.342348214);
vec3 srgb(vec3 linear_rgb) {
    vec3 low = linear_rgb * 12.92;
    vec3 high = 1.055 * pow(max(linear_rgb, 0.0), vec3(1.0 / 2.4)) - 0.055;
    return vec3(linear_rgb.r <= 0.0031308 ? low.r : high.r,
        linear_rgb.g <= 0.0031308 ? low.g : high.g,
        linear_rgb.b <= 0.0031308 ? low.b : high.b);
}

vec3 oklab(vec3 lch) {
    float hue = radians(lch.z);
    return vec3(lch.x, lch.y * cos(hue), lch.y * sin(hue));
}

vec3 lab_srgb(vec3 lab) {
    vec3 lms = vec3(lab.x + 0.3963377774 * lab.y + 0.2158037573 * lab.z,
        lab.x - 0.1055613458 * lab.y - 0.0638541728 * lab.z,
        lab.x - 0.0894841775 * lab.y - 1.2914855480 * lab.z);
    lms = lms * lms * lms;
    vec3 linear_rgb = vec3(4.0767416621 * lms.x - 3.3077115913 * lms.y + 0.2309699292 * lms.z,
        -1.2684380046 * lms.x + 2.6097574011 * lms.y - 0.3413193965 * lms.z,
        -0.0041960863 * lms.x - 0.7034186147 * lms.y + 1.7076147010 * lms.z);
    return srgb(max(linear_rgb, 0.0));
}

vec3 gradient_segment(vec3 a, vec3 b, vec3 slope_a, vec3 slope_b, float width, float position) {
    float t = clamp(position / width, 0.0, 1.0);
    float t2 = t * t;
    float t3 = t2 * t;
    return (2.0 * t3 - 3.0 * t2 + 1.0) * a
        + (t3 - 2.0 * t2 + t) * width * slope_a
        + (-2.0 * t3 + 3.0 * t2) * b
        + (t3 - t2) * width * slope_b;
}

vec3 sky_color(float altitude) {
    vec3 p0 = oklab(palette_0);
    vec3 p1 = oklab(palette_1);
    vec3 p2 = oklab(palette_2);
    vec3 p3 = oklab(palette_3);
    vec3 p4 = oklab(palette_4);
    vec3 m0 = (p1 - p0) / 0.24;
    vec3 m1 = (p2 - p0) / 0.46;
    vec3 m2 = (p3 - p1) / 0.44;
    vec3 m3 = (p4 - p2) / 0.42;
    vec3 m4 = (p4 - p3) / 0.20;
    vec3 lab = altitude < 0.24
        ? gradient_segment(p0, p1, m0, m1, 0.24, altitude)
        : altitude < 0.46
            ? gradient_segment(p1, p2, m1, m2, 0.22, altitude - 0.24)
            : altitude < 0.68
                ? gradient_segment(p2, p3, m2, m3, 0.22, altitude - 0.46)
                : gradient_segment(p3, p4, m3, m4, 0.20, altitude - 0.68);
    return lab_srgb(lab);
}

float screen_noise(vec2 p) {
    return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

float hash(vec2 p) {
    vec3 q = fract(vec3(p.x, p.y, p.x) * 0.1031);
    q += vec3(dot(q, q.yzx + vec3(33.33)));
    return fract((q.x + q.y) * q.z);
}

float noise(vec2 p) {
    vec2 cell = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(cell), hash(cell + vec2(1.0, 0.0)), f.x),
        mix(hash(cell + vec2(0.0, 1.0)), hash(cell + vec2(1.0, 1.0)), f.x), f.y);
}

void main() {
    vec3 sunlight = lab_srgb(oklab(vec3(0.97, 0.012, 220.0)));
    vec2 size = resolution;
    float time = elapsed;
    float unit = min(size.x, size.y * 1.4);
    float screen_x = (uv.x - 0.5) * size.x / unit;
    float screen_y = (uv.y - horizon) * size.y / unit;
    float depth = max(${tilt_cos} + screen_y * ${tilt_k}, 0.1);
    float x = screen_x * ${tilt_cos} / depth;
    float y = screen_y / depth;
    float altitude = ${bend} * x * x - y;
    float pixel = 1.0 / (unit * depth);
    vec3 background = vec3(0.0);
    float above = smoothstep(-pixel, pixel * 1.5, altitude);
    float sun_side = exp(-x * x * 3.2);
    float lift = max(altitude, 0.0);
    float smear_column = x * 20.0 + (noise(vec2(lift * 4.0, x * 1.2)) - 0.5) * 2.2;
    float streak = noise(vec2(smear_column, lift * 2.0 + smear_column * 0.02))
        + 0.15 * noise(vec2(smear_column * 1.7, lift * 3.0 - smear_column * 0.015));
    float smear_reach = smoothstep(0.02, 0.1, lift) * (1.0 - smoothstep(0.26, 0.4, lift));
    float smear = (streak / 1.15 - 0.5) * 0.034 * smear_reach;
    float gradient = 0.88 - lift * 2.2 + smear + sin(time * 0.03) * 0.002;
    vec3 color = mix(background, sky_color(gradient), above);
    float roar = max(intensity - 1.0, 0.0);
    float burn_time = time * (0.55 + roar * 0.55);
    float coarse = noise(vec2(x * 22.0 - burn_time * 0.3, burn_time * 0.4));
    float serration = noise(vec2(x * 100.0 - burn_time * 0.5, burn_time * 1.4));
    float chatter = noise(vec2(x * 270.0 + burn_time * 0.8, burn_time * 3.7));
    float warp = ((coarse - 0.5) * 0.0012 + (chatter - 0.5) * 0.0006) * (1.0 + roar * 3.0);
    float distance_to_rim = altitude + warp;
    float flame_scale = 1.0 + roar * 4.2;
    float reach = (0.0010 + serration * serration * serration * 0.005) * flame_scale;
    float flame = noise(vec2(x * 180.0 + coarse - 0.5, altitude * (180.0 / (1.0 + roar * 0.55)) - burn_time * (2.5 + roar * 1.4)));
    float burn = exp(-abs(distance_to_rim) / reach) * smoothstep(0.25 - roar * 0.04, 0.85 - roar * 0.08, flame)
        * (1.0 - smoothstep(0.004 * flame_scale, 0.009 * flame_scale, distance_to_rim))
        * smoothstep(-0.003 * (1.0 + roar * 1.2), 0.001, distance_to_rim);
    float rim = exp(-abs(distance_to_rim) * (1000.0 / (1.0 + roar * 0.85))) * (0.85 + chatter * 0.12)
        * (0.95 + serration * 0.10);
    float glow = exp(-abs(distance_to_rim) * (150.0 / (1.0 + roar * 0.75))) * (0.20 + roar * 0.12);
    float sun = exp(-x * x * (35.0 / (1.0 + roar * 1.4))) * exp(-abs(distance_to_rim) * (140.0 / (1.0 + roar * 0.7))) * (0.10 + roar * 0.08);
    float burn_boost = 1.0 + roar * 0.45;
    color += sunlight * (rim * (0.70 + roar * 0.16) + burn * 0.40 * burn_boost + glow * 0.40 + sun);
    color += sky_color(0.68) * (glow * 0.40 + burn * 0.50 * burn_boost);
    float haze = exp(min(distance_to_rim, 0.0) * 7.5) * (1.0 - above) * mix(0.35, 1.3, sun_side);
    color += sky_color(0.62) * haze * 0.16 + sky_color(0.82) * exp(min(distance_to_rim, 0.0) * 28.0) * (1.0 - above) * 0.10;
    vec2 screen_pixel = floor(gl_FragCoord.xy);
    vec3 dither = vec3(screen_noise(screen_pixel),
        screen_noise(screen_pixel + vec2(17.0, 59.0)),
        screen_noise(screen_pixel + vec2(43.0, 11.0))) - 0.5;
    color += dither / 255.0;
    float veil = exp(min(distance_to_rim, 0.0) * 6.0) * (1.0 - above) * mix(0.55, 0.9, sun_side);
    float starlight = (1.0 - smoothstep(0.08, 0.62, gradient)) * 0.85;
    gl_FragColor = vec4(max(color, 0.0), mix(veil, 1.0 - starlight, above));
}
`;
