import assert from "node:assert/strict";
import { test } from "node:test";

process.env.TRACKR_TIMEZONE = "America/Denver";
process.env.TIER_IN_TRANSIT_DAY_START_HOUR = "5";
const { nextPollAt } = await import("../dist/scheduler/tiers.js");

test("night polling jitter never schedules before the daytime window starts", () => {
  const originalRandom = Math.random;
  Math.random = () => 0;

  try {
    const now = Date.parse("2026-10-05T10:55:00.000Z");
    const next = nextPollAt("IN_TRANSIT", now);
    const hour = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Denver",
      hour: "2-digit",
      hour12: false,
    }).format(new Date(next));

    assert.ok(next > now);
    assert.equal(hour, "05");
  } finally {
    Math.random = originalRandom;
  }
});
