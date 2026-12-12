import { Option } from "effect";

const app_path = /^\/[a-z0-9/_-]*$/i;

const path_of = (value: string) => value.split(/[?#]/)[0] ?? "";

const is_safe_path = (value: string) => !value.startsWith("//") && app_path.test(path_of(value));

const same_origin_path = (origin: string) => (candidate: string) =>
  Option.fromNullishOr(URL.parse(candidate)).pipe(
    Option.filter((url) => url.origin === URL.parse(origin)?.origin),
    Option.map((url) => `${url.pathname}${url.search}`),
  );

export const parse_return_to =
  (site_origin: string) =>
  (raw: string | null | undefined): Option.Option<string> =>
    Option.fromNullishOr(raw).pipe(
      Option.map((value) => value.trim()),
      Option.filter((value) => value.length > 0 && value.length <= 512),
      Option.flatMap((value) =>
        /^https?:\/\//i.test(value) ? same_origin_path(site_origin)(value) : Option.some(value),
      ),
      Option.filter(is_safe_path),
    );

export interface ReturnOrigins {
  readonly site: string;
  readonly editor: string;
}

const editor_return = (editor_origin: string) => (raw: string | null | undefined): Option.Option<string> =>
  Option.fromNullishOr(raw).pipe(
    Option.map((value) => value.trim()),
    Option.filter((value) => value.length <= 512 && /^https:\/\//i.test(value)),
    Option.flatMap((value) => Option.fromNullishOr(URL.parse(value))),
    Option.filter((url) => url.origin === URL.parse(editor_origin)?.origin),
    Option.filter((url) => is_safe_path(`${url.pathname}${url.search}`)),
    Option.map((url) => url.href),
  );

export const retired = (path: string) => /^\/dashboard(?:\/|$)/.test(path_of(path));

export const return_url = (origins: ReturnOrigins, return_to: string | null | undefined): string =>
  Option.getOrElse(editor_return(origins.editor)(return_to), () =>
    Option.match(parse_return_to(origins.site)(return_to), {
      onNone: () => new URL("/auth/account", origins.site).href,
      onSome: (path) => new URL(retired(path) ? "/auth/account" : path, origins.site).href,
    }),
  );
