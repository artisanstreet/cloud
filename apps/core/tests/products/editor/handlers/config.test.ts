import { describe, expect, it, vi } from "vitest";
import { api, b64url, bearer, enroll_machine, machine_headers, setup_rig, sha256_hex_str, signup } from "../../../helpers/http.ts";
import * as cryptoMod from "../../../../src/crypto.ts";

const ORIGIN = { origin: "http://localhost" };
const manifest = {
  format: "ast-editor-config/1",
  mcpServers: [{ name: "x", command: "x" }],
  skills: [{ name: "s", source: "local" }],
  globalPrompt: "be good" };

describe("editor config bundles", () => {
  it("publishes versioned content-hashed bundles; machines report revisions without regression", async () => {
    const rig = await setup_rig();
    const acct = await signup(rig, "cfg@example.com");
    const cookie = { cookie: acct.cookie, ...ORIGIN };
    const { machine_id, keys } = await enroll_machine(rig, { cookie: acct.cookie }, "forge-cfg");

    const p1 = await api(rig.app, "POST", "/v1/config/bundles", { headers: cookie, body: { manifest } });
    expect(p1.status).toBe(201);
    const b1 = p1.json as { id: string; version: number; content_hash: string; r2_key: string };
    expect(b1.version).toBe(1);
    expect(b1.content_hash).toMatch(/^[0-9a-f]{64}$/);

    // Identical content dedups instead of minting a duplicate revision.
    const p1b = await api(rig.app, "POST", "/v1/config/bundles", { headers: cookie, body: { manifest } });
    expect(p1b.status).toBe(201);
    expect((p1b.json as { version: number }).version).toBe(1);

    const p2 = await api(rig.app, "POST", "/v1/config/bundles", {
      headers: cookie,
      body: { manifest: { ...manifest, globalPrompt: "be great" } } });
    expect(p2.status).toBe(201);
    const b2 = p2.json as { id: string; version: number; content_hash: string };
    expect(b2.version).toBe(2);

    // Latest serves the manifest for sync.
    const latestPath = "/v1/config/bundles/latest";
    const latest = await api(rig.app, "GET", latestPath, {
      headers: await machine_headers(machine_id, keys, "GET", latestPath, "") });
    expect(latest.status).toBe(200);
    expect((latest.json as { bundle: { version: number } }).bundle.version).toBe(2);

    // Manifest bytes come from R2, hash-verified, immutable + private.
    const mpath = `/v1/config/bundles/2/manifest`;
    const mbytes = await api(rig.app, "GET", mpath, {
      headers: await machine_headers(machine_id, keys, "GET", mpath, "") });
    expect(mbytes.status).toBe(200);
    expect(mbytes.headers.get("x-content-sha256")).toBe(b2.content_hash);
    expect(mbytes.headers.get("etag")).toBe(`"${b2.content_hash}"`);
    expect(mbytes.headers.get("cache-control")).toContain("immutable");
    expect(mbytes.headers.get("cache-control")).toContain("private");
    expect(mbytes.headers.get("cache-control")).not.toContain("public");

    // Checksum-based invalidation: unchanged hash → 304, changed → 200.
    const h1 = await api(rig.app, "GET", latestPath, {
      headers: { ...(await machine_headers(machine_id, keys, "GET", latestPath, "")), "if-none-match": `"${b2.content_hash}"` } });
    expect(h1.status).toBe(304);
    expect(h1.headers.get("etag")).toBe(`"${b2.content_hash}"`);
    expect(h1.text).toBe("");

    const p3 = await api(rig.app, "POST", "/v1/config/bundles", {
      headers: cookie,
      body: { manifest: { ...manifest, skills: [{ name: "t", source: "local" }] } } });
    expect(p3.status).toBe(201);
    const b3 = p3.json as { content_hash: string };
    const h2 = await api(rig.app, "GET", latestPath, {
      headers: { ...(await machine_headers(machine_id, keys, "GET", latestPath, "")), "if-none-match": `"${b2.content_hash}"` } });
    expect(h2.status).toBe(200);
    expect(h2.headers.get("etag")).toBe(`"${b3.content_hash}"`);

    // Manifest blob revalidates too.
    const m304 = await api(rig.app, "GET", mpath, {
      headers: { ...(await machine_headers(machine_id, keys, "GET", mpath, "")), "if-none-match": `"${b2.content_hash}"` } });
    expect(m304.status).toBe(304);

    // Authentication runs before conditional evaluation: bad auth + a
    // matching tag is still a 401, never a 304.
    const unauth = await api(rig.app, "GET", latestPath, {
      headers: { authorization: "Bearer ast_sess_nope", "if-none-match": `"${b3.content_hash}"` } });
    expect(unauth.status).toBe(401);

    // Machine reports the applied revision.
    const rpath = "/v1/config/state";
    const rbody = JSON.stringify({ bundleId: b2.id, status: "applied" });
    const rep = await api(rig.app, "POST", rpath, {
      headers: await machine_headers(machine_id, keys, "POST", rpath, rbody),
      raw_body: rbody });
    expect(rep.status).toBe(200);

    // Reordered/replayed reports cannot regress the revision.
    const rold = JSON.stringify({ bundleId: b1.id, status: "applied" });
    const reg = await api(rig.app, "POST", rpath, {
      headers: await machine_headers(machine_id, keys, "POST", rpath, rold),
      raw_body: rold });
    expect(reg.status).toBe(409);

    // Bundle with an embedded skill installs onto new machines.
    const skillMd = "# Test Skill\n\nA bundled skill.\n";
    const skillBytes = new TextEncoder().encode(skillMd);
    const withSkill = {
      ...manifest,
      skills: [
        {
          name: "bundled",
          source: "builtin",
          bundle: {
            files: [{ path: "SKILL.md", contentBase64: b64url(skillBytes), sha256: await sha256_hex_str(skillBytes) }] } },
      ] };
    const pb = await api(rig.app, "POST", "/v1/config/bundles", { headers: cookie, body: { manifest: withSkill } });
    expect(pb.status).toBe(201);
    const latest2 = await api(rig.app, "GET", latestPath, {
      headers: await machine_headers(machine_id, keys, "GET", latestPath, "") });
    const got = (latest2.json as { manifest: { skills: Array<{ name: string; bundle: { files: Array<{ path: string }> } }> } }).manifest;
    expect(got.skills.find((s) => s.name === "bundled")?.bundle.files.map((f) => f.path)).toEqual(["SKILL.md"]);

    // Invalid bundles are rejected: no SKILL.md, escaping path, hash mismatch.
    const badSkillMd = await sha256_hex_str(skillBytes);
    for (const files of [
      [{ path: "notes.md", contentBase64: b64url(skillBytes), sha256: badSkillMd }],
      [{ path: "../evil.md", contentBase64: b64url(skillBytes), sha256: badSkillMd }],
      [{ path: "SKILL.md", contentBase64: b64url(skillBytes), sha256: "0".repeat(64) }],
    ]) {
      const bad = await api(rig.app, "POST", "/v1/config/bundles", {
        headers: cookie,
        body: { manifest: { ...manifest, skills: [{ name: "bad", source: "x", bundle: { files } }] } } });
      expect(bad.status).toBe(400);
    }

    // Unknown bundles and cross-account machines are refused, not regressed.
    const rbogus = JSON.stringify({ bundleId: "bundle_AAAAAAAAAAAAAAAAAAAAAAAAAA", status: "applied" });
    const bogus = await api(rig.app, "POST", rpath, {
      headers: await machine_headers(machine_id, keys, "POST", rpath, rbogus),
      raw_body: rbogus });
    expect(bogus.status).toBe(403);

    const other = await signup(rig, "cfg2@example.com");
    const { machine_id: m2, keys: k2 } = await enroll_machine(rig, { cookie: other.cookie }, "forge-cfg2");
    const rcross = JSON.stringify({ bundleId: b2.id, status: "applied" });
    const cross = await api(rig.app, "POST", rpath, {
      headers: await machine_headers(m2, k2, "POST", rpath, rcross),
      raw_body: rcross });
    expect(cross.status).toBe(403);
    void machine_id;
  });

  it("uses metadata-only queries on /v1/me, 304 checks, and publish deduplication without reading manifest or R2", async () => {
    const store = new Map<string, Uint8Array>();
    const r2_gets: string[] = [];
    const rig = await setup_rig({
      r2: {
        put: async (key, body) => {
          store.set(key, typeof body === "string" ? new TextEncoder().encode(body) : body);
        },
        get: async (key) => {
          r2_gets.push(key);
          return store.get(key) ?? null;
        },
      },
    });

    const queries: string[] = [];
    const orig_query = rig.db.query.bind(rig.db);
    rig.db.query = ((sql: string, params?: unknown[], options?: unknown) => {
      queries.push(sql);
      return orig_query(sql, params as never, options as never);
    }) as typeof rig.db.query;

    const selects_manifest = (list: string[]) =>
      list.filter((q) => /\bconfig_bundles\b/i.test(q) && /\bselect\b[\s\S]*\bmanifest\b[\s\S]*\bfrom\s+config_bundles\b/i.test(q));
    const queries_config_bundles = (list: string[]) =>
      list.filter((q) => /\bfrom\s+config_bundles\b/i.test(q));

    const acct = await signup(rig, "fastpath@example.com");
    const cookie = { cookie: acct.cookie, ...ORIGIN };
    const { machine_id, keys } = await enroll_machine(rig, { cookie: acct.cookie }, "forge-fast");

    // Publish a bundle with an embedded skill payload large enough to distinguish from auth hashes.
    const skill_body = `# Large Skill\n${"x".repeat(4096)}\n`;
    const skill_bytes = new TextEncoder().encode(skill_body);
    const big_manifest = {
      ...manifest,
      skills: [
        {
          name: "big-skill",
          source: "builtin",
          bundle: {
            files: [{ path: "SKILL.md", contentBase64: b64url(skill_bytes), sha256: sha256_hex_str(skill_bytes) }],
          },
        },
      ],
    };

    const p1 = await api(rig.app, "POST", "/v1/config/bundles", { headers: cookie, body: { manifest: big_manifest } });
    expect(p1.status).toBe(201);
    const b1 = p1.json as { id: string; version: number; content_hash: string; r2_key: string };

    const hash_spy = vi.spyOn(cryptoMod, "sha256_hex");
    const large_hashes = () =>
      hash_spy.mock.calls.filter(([arg]) => (typeof arg === "string" ? arg.length : arg.byteLength) > 512);

    try {
      // 1. GET /v1/me reads only scalar metadata (zero manifest reads, zero R2 gets, zero manifest hashes).
      queries.length = 0;
      r2_gets.length = 0;
      hash_spy.mockClear();
      const me = await api(rig.app, "GET", "/v1/me", { headers: bearer(acct.token) });
      expect(me.status).toBe(200);
      expect((me.json as { latest_config_version: number | null }).latest_config_version).toBe(1);
      expect(queries_config_bundles(queries).length).toBeGreaterThan(0);
      expect(selects_manifest(queries)).toEqual([]);
      expect(r2_gets).toEqual([]);
      expect(large_hashes()).toEqual([]);

      // 2. GET /v1/config/bundles/latest 304 short-circuits before reading manifest, decoding, or hashing.
      queries.length = 0;
      r2_gets.length = 0;
      hash_spy.mockClear();
      const latest_path = "/v1/config/bundles/latest";
      const latest_304 = await api(rig.app, "GET", latest_path, {
        headers: {
          ...(await machine_headers(machine_id, keys, "GET", latest_path, "")),
          "if-none-match": `"${b1.content_hash}"`,
        },
      });
      expect(latest_304.status).toBe(304);
      expect(latest_304.headers.get("etag")).toBe(`"${b1.content_hash}"`);
      expect(latest_304.headers.get("cache-control")).toBe("private, max-age=0, must-revalidate");
      expect(latest_304.text).toBe("");
      expect(queries_config_bundles(queries).length).toBeGreaterThan(0);
      expect(selects_manifest(queries)).toEqual([]);
      expect(r2_gets).toEqual([]);
      expect(large_hashes()).toEqual([]);

      // 3. GET /v1/config/bundles/:version/manifest 304 performs zero manifest reads, zero R2 gets, zero manifest hashes.
      queries.length = 0;
      r2_gets.length = 0;
      hash_spy.mockClear();
      const manifest_path = "/v1/config/bundles/1/manifest";
      const manifest_304 = await api(rig.app, "GET", manifest_path, {
        headers: {
          ...(await machine_headers(machine_id, keys, "GET", manifest_path, "")),
          "if-none-match": `"${b1.content_hash}"`,
        },
      });
      expect(manifest_304.status).toBe(304);
      expect(manifest_304.headers.get("etag")).toBe(`"${b1.content_hash}"`);
      expect(manifest_304.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
      expect(manifest_304.text).toBe("");
      expect(queries_config_bundles(queries).length).toBeGreaterThan(0);
      expect(selects_manifest(queries)).toEqual([]);
      expect(r2_gets).toEqual([]);
      expect(large_hashes()).toEqual([]);

      // 4. Unauthenticated / invalid requests with matching If-None-Match always return 401 (never 304).
      const unauth_latest = await api(rig.app, "GET", latest_path, {
        headers: { authorization: "Bearer ast_sess_invalid", "if-none-match": `"${b1.content_hash}"` },
      });
      expect(unauth_latest.status).toBe(401);
      const unauth_manifest = await api(rig.app, "GET", manifest_path, {
        headers: {
          "x-ast-machine": machine_id,
          "x-ast-timestamp": String(Math.floor(Date.now() / 1000)),
          "x-ast-nonce": "badnonce",
          authorization: "AST-Machine invalid-sig",
          "if-none-match": `"${b1.content_hash}"`,
        },
      });
      expect(unauth_manifest.status).toBe(401);

      // 5. POST /v1/config/bundles deduplication reads zero manifest JSONB blobs.
      queries.length = 0;
      r2_gets.length = 0;
      const dedup = await api(rig.app, "POST", "/v1/config/bundles", {
        headers: cookie,
        body: { manifest: big_manifest },
      });
      expect(dedup.status).toBe(201);
      expect((dedup.json as { version: number; id: string }).version).toBe(1);
      expect((dedup.json as { version: number; id: string }).id).toBe(b1.id);
      expect(selects_manifest(queries)).toEqual([]);
      expect(r2_gets).toEqual([]);

      // 6. 200 on canonical latest avoids re-hashing manifest; 200 on canonical manifest verifies R2 once without reading DB manifest.
      queries.length = 0;
      r2_gets.length = 0;
      hash_spy.mockClear();
      const latest_200 = await api(rig.app, "GET", latest_path, {
        headers: await machine_headers(machine_id, keys, "GET", latest_path, ""),
      });
      expect(latest_200.status).toBe(200);
      expect(latest_200.headers.get("etag")).toBe(`"${b1.content_hash}"`);
      expect(large_hashes()).toEqual([]);

      queries.length = 0;
      r2_gets.length = 0;
      hash_spy.mockClear();
      const manifest_200 = await api(rig.app, "GET", manifest_path, {
        headers: await machine_headers(machine_id, keys, "GET", manifest_path, ""),
      });
      expect(manifest_200.status).toBe(200);
      expect(manifest_200.headers.get("etag")).toBe(`"${b1.content_hash}"`);
      expect(manifest_200.headers.get("x-content-sha256")).toBe(b1.content_hash);
      expect(selects_manifest(queries)).toEqual([]);
      expect(r2_gets).toEqual([b1.r2_key]);
      expect(large_hashes().length).toBe(1);

      // 7. R2 missing falls back to Postgres manifest column; tampered R2 fails with 403.
      const saved_blob = store.get(b1.r2_key)!;
      store.delete(b1.r2_key);
      const fallback_200 = await api(rig.app, "GET", manifest_path, {
        headers: await machine_headers(machine_id, keys, "GET", manifest_path, ""),
      });
      expect(fallback_200.status).toBe(200);
      expect(fallback_200.headers.get("x-content-sha256")).toBe(b1.content_hash);
      expect(sha256_hex_str(fallback_200.text)).toBe(b1.content_hash);

      store.set(b1.r2_key, new TextEncoder().encode("{\"tampered\":true}"));
      const tampered = await api(rig.app, "GET", manifest_path, {
        headers: await machine_headers(machine_id, keys, "GET", manifest_path, ""),
      });
      expect(tampered.status).toBe(403);
      store.set(b1.r2_key, saved_blob);
    } finally {
      hash_spy.mockRestore();
    }
  });

  it("preserves snake-case ETag equivalence for legacy camelCase rows without false 304 responses", async () => {
    const store = new Map<string, Uint8Array>();
    const rig = await setup_rig({
      r2: {
        put: async (key, body) => {
          store.set(key, typeof body === "string" ? new TextEncoder().encode(body) : body);
        },
        get: async (key) => store.get(key) ?? null,
      },
    });

    const acct = await signup(rig, "legacy@example.com");
    const { machine_id, keys } = await enroll_machine(rig, { cookie: acct.cookie }, "forge-legacy");

    // Seed a legacy camelCase row (canonical defaults to false) with camelCase content_hash + R2 object.
    const legacy_json = JSON.stringify({
      format: "ast-editor-config/1",
      globalPrompt: "legacy prompt",
      mcpServers: [{ command: "x", name: "x" }],
      skills: [{ name: "s", source: "local" }],
    });
    const legacy_hash = sha256_hex_str(legacy_json);
    const r2_key = `config/${acct.account_id}/${legacy_hash}.json`;
    store.set(r2_key, new TextEncoder().encode(legacy_json));
    await rig.db.query(
      `insert into config_bundles (id, account_id, version, content_hash, r2_key, manifest)
       values ($1, $2, $3, $4, $5, $6::jsonb)`,
      ["bundle_01AAAAAAAAAAAAAAAAAAAAAAAA", acct.account_id, 1, legacy_hash, r2_key, legacy_json],
    );

    const expected_snake = JSON.stringify({
      format: "ast-editor-config/1",
      global_prompt: "legacy prompt",
      mcp_servers: [{ command: "x", name: "x" }],
      skills: [{ name: "s", source: "local" }],
    });
    const expected_snake_hash = sha256_hex_str(expected_snake);
    expect(expected_snake_hash).not.toBe(legacy_hash);

    // Sending the legacy camelCase hash must NOT produce a false 304 on /latest or /manifest.
    const latest_path = "/v1/config/bundles/latest";
    const latest_200 = await api(rig.app, "GET", latest_path, {
      headers: {
        ...(await machine_headers(machine_id, keys, "GET", latest_path, "")),
        "if-none-match": `"${legacy_hash}"`,
      },
    });
    expect(latest_200.status).toBe(200);
    expect(latest_200.headers.get("etag")).toBe(`"${expected_snake_hash}"`);
    expect((latest_200.json as { manifest: { mcp_servers: unknown[]; global_prompt: string } }).manifest.global_prompt).toBe("legacy prompt");
    expect((latest_200.json as { manifest: { mcp_servers: unknown[] } }).manifest.mcp_servers).toHaveLength(1);

    // Sending the canonical snake-case ETag returns 304.
    const latest_304 = await api(rig.app, "GET", latest_path, {
      headers: {
        ...(await machine_headers(machine_id, keys, "GET", latest_path, "")),
        "if-none-match": `"${expected_snake_hash}"`,
      },
    });
    expect(latest_304.status).toBe(304);
    expect(latest_304.headers.get("etag")).toBe(`"${expected_snake_hash}"`);

    const manifest_path = "/v1/config/bundles/1/manifest";
    const manifest_200 = await api(rig.app, "GET", manifest_path, {
      headers: {
        ...(await machine_headers(machine_id, keys, "GET", manifest_path, "")),
        "if-none-match": `"${legacy_hash}"`,
      },
    });
    expect(manifest_200.status).toBe(200);
    expect(manifest_200.headers.get("etag")).toBe(`"${expected_snake_hash}"`);
    expect(manifest_200.headers.get("x-content-sha256")).toBe(expected_snake_hash);
    expect(manifest_200.text).toBe(expected_snake);

    const manifest_304 = await api(rig.app, "GET", manifest_path, {
      headers: {
        ...(await machine_headers(machine_id, keys, "GET", manifest_path, "")),
        "if-none-match": `"${expected_snake_hash}"`,
      },
    });
    expect(manifest_304.status).toBe(304);
    expect(manifest_304.headers.get("etag")).toBe(`"${expected_snake_hash}"`);
  });
});
