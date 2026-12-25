import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// db.server.js creates the Prisma client on import, so each test imports it
// afresh. Nothing connects: Prisma only opens a connection on the first query.

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("DATABASE_URL", "postgresql://u:p@localhost:5432/test");
});

afterEach(() => {
  delete global.prismaGlobal;
});

describe("db.server", () => {
  it("reuses one Prisma client across reloads outside production", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const { default: first } = await import("../app/db.server");
    vi.resetModules();
    const { default: second } = await import("../app/db.server");

    expect(first).toBe(second);
    expect(global.prismaGlobal).toBe(first);
  });

  it("does not keep a global client in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { default: client } = await import("../app/db.server");

    expect(client).toBeDefined();
    expect(global.prismaGlobal).toBeUndefined();
  });
});
