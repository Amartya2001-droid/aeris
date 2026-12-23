import { expect, test } from "vitest";
import { ReplayGuard } from "./replay";

test("only a single concurrent consumer may claim a synthetic signature", async () => {
  const guard = new ReplayGuard();
  const results = await Promise.all(Array.from({ length: 10 }, async () => guard.claim("synthetic")));
  expect(results.filter(Boolean)).toHaveLength(1);
  expect(guard.size).toBe(1);
});
