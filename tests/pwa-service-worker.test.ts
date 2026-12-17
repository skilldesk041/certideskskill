import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const worker = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
const origin = "https://example.test";

function loadWorker() {
  const handlers = new Map<string, (event: unknown) => void>();
  const deleteCache = vi.fn().mockResolvedValue(true);
  const fetch = vi.fn().mockRejectedValue(new Error("Offline"));
  const cached = new Response("Offline page");
  const match = vi.fn(async (request: string | Request) =>
    request === "/offline" ? cached : undefined
  );
  runInNewContext(worker, {
    URL,
    Response,
    fetch,
    caches: {
      keys: async () => ["certidesk-pwa-v1", "certidesk-pwa-v2", "another-app"],
      delete: deleteCache,
      match,
    },
    self: {
      location: { origin },
      clients: { claim: vi.fn().mockResolvedValue(undefined) },
      addEventListener: (type: string, handler: (event: unknown) => void) => {
        handlers.set(type, handler);
      },
    },
  });
  return { handlers, deleteCache, fetch, match, cached };
}

describe("CertiDesk service worker", () => {
  it.each([
    "/_next/static/chunks/firebase-auth.js",
    "/_next/static/chunks/app.css",
    "/_next/data/build/portal.json",
  ])("lets Next.js load %s without consulting Cache Storage", (path) => {
    const { handlers, match, fetch } = loadWorker();
    const respondWith = vi.fn();
    handlers.get("fetch")?.({ request: new Request(origin + path), respondWith });
    expect(respondWith).not.toHaveBeenCalled();
    expect(match).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("removes previous CertiDesk caches on activation", async () => {
    const { handlers, deleteCache } = loadWorker();
    const waitUntil = vi.fn();
    handlers.get("activate")?.({ waitUntil });
    await waitUntil.mock.calls[0]![0];
    expect(deleteCache.mock.calls).toEqual([["certidesk-pwa-v1"]]);
  });

  it("still shows the offline page for a public navigation", async () => {
    const { handlers, cached } = loadWorker();
    const respondWith = vi.fn();
    handlers.get("fetch")?.({
      request: { url: origin + "/download", method: "GET", mode: "navigate" },
      respondWith,
    });
    expect(await respondWith.mock.calls[0]![0]).toBe(cached);
  });
});
