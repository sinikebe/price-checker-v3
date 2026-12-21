import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

describe("API", () => {
  it("answers the health check", async () => {
    const response = await SELF.fetch("https://example.com/api/health");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
  });

  it("refuses anything but GET on the health check", async () => {
    const response = await SELF.fetch("https://example.com/api/health", { method: "POST" });
    expect(response.status).toBe(404);
  });

  it("answers 404 in JSON for an unknown path", async () => {
    const response = await SELF.fetch("https://example.com/api/unknown");
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "not_found" });
  });
});
