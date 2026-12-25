import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { FEATURES, STALE_JOB_MINUTES, MAX_JOB_DEADLINE_MS, timezone, getDefaultLimits, getAllowance, reserveUsage, finishUsage } from "../src/services/ai/quota.js";

describe("quota", () => {
  describe("FEATURES", () => {
    it("defines the four student AI features with correct columns and defaults", () => {
      assert.ok(FEATURES.chat);
      assert.ok(FEATURES.case);
      assert.ok(FEATURES.notes);
      assert.ok(FEATURES.questions);
      assert.equal(FEATURES.chat.column, "chat_daily");
      assert.equal(FEATURES.chat.default, 20);
      assert.equal(FEATURES.case.default, 3);
      assert.equal(FEATURES.notes.default, 3);
      assert.equal(FEATURES.questions.default, 5);
    });

    it("is frozen and cannot be modified", () => {
      assert.equal(Object.isFrozen(FEATURES), true);
    });
  });

  describe("STALE_JOB_MINUTES and MAX_JOB_DEADLINE_MS", () => {
    it("STALE_JOB_MINUTES is 35 minutes (above the 30 min max per-request deadline)", () => {
      assert.equal(STALE_JOB_MINUTES, 35);
    });

    it("MAX_JOB_DEADLINE_MS is 30 minutes in milliseconds", () => {
      assert.equal(MAX_JOB_DEADLINE_MS, 30 * 60 * 1000);
    });
  });

  describe("timezone", () => {
    it("returns Africa/Lagos when AI_TIMEZONE is not set", () => {
      const env = {};
      assert.equal(timezone(env), "Africa/Lagos");
    });

    it("returns a valid IANA timezone when AI_TIMEZONE is set", () => {
      const env = { AI_TIMEZONE: "America/New_York" };
      assert.equal(timezone(env), "America/New_York");
    });

    it("falls back to Africa/Lagos for invalid timezone", () => {
      const env = { AI_TIMEZONE: "Invalid/Timezone" };
      assert.equal(timezone(env), "Africa/Lagos");
    });

    it("rejects timezone strings longer than 64 characters", () => {
      const env = { AI_TIMEZONE: "A".repeat(65) };
      assert.equal(timezone(env), "Africa/Lagos");
    });

    it("rejects timezone strings with disallowed characters", () => {
      const env = { AI_TIMEZONE: "America/New_York<script>" };
      assert.equal(timezone(env), "Africa/Lagos");
    });
  });

  describe("getDefaultLimits", () => {
    it("returns feature defaults when ai_settings table is empty", async () => {
      const db = {
        query: async () => ({ rows: [] })
      };
      const limits = await getDefaultLimits(db);
      assert.equal(limits.chat, 20);
      assert.equal(limits.case, 3);
      assert.equal(limits.notes, 3);
      assert.equal(limits.questions, 5);
    });

    it("overrides defaults with saved values from ai_settings", async () => {
      const db = {
        query: async () => ({ rows: [{ value: { chat: 50, case: 10 } }] })
      };
      const limits = await getDefaultLimits(db);
      assert.equal(limits.chat, 50);
      assert.equal(limits.case, 10);
      assert.equal(limits.notes, 3);
      assert.equal(limits.questions, 5);
    });
  });

  describe("getAllowance", () => {
    it("returns unlimited for admin accounts", async () => {
      const db = {
        query: async (sql) => {
          if (sql.includes("ai_settings")) return { rows: [] };
          if (sql.includes("ai_user_limits")) return { rows: [] };
          if (sql.includes("ai_usage")) return { rows: [] };
          return { rows: [] };
        }
      };
      const allowance = await getAllowance(db, "admin-uid", { env: {}, isAdmin: true });
      assert.equal(allowance.unlimited, true);
      assert.equal(allowance.premium, true);
      assert.equal(allowance.paused, false);
      for (const feature of Object.values(allowance.features)) {
        assert.equal(feature.limit, null); // unlimited
      }
    });

    it("returns paused status when user has paused=true", async () => {
      const db = {
        query: async (sql) => {
          if (sql.includes("ai_settings")) return { rows: [] };
          if (sql.includes("ai_user_limits")) return { rows: [{ paused: true }] };
          if (sql.includes("ai_usage")) return { rows: [] };
          return { rows: [] };
        }
      };
      const allowance = await getAllowance(db, "student-uid", { env: {} });
      assert.equal(allowance.paused, true);
    });

    it("returns premium status when user has premium=true", async () => {
      const db = {
        query: async (sql) => {
          if (sql.includes("ai_settings")) return { rows: [] };
          if (sql.includes("ai_user_limits")) return { rows: [{ premium: true }] };
          if (sql.includes("ai_usage")) return { rows: [] };
          return { rows: [] };
        }
      };
      const allowance = await getAllowance(db, "student-uid", { env: {} });
      assert.equal(allowance.premium, true);
    });

    it("respects premium expiry", async () => {
      const expiredDate = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(); // yesterday
      const db = {
        query: async (sql) => {
          if (sql.includes("ai_settings")) return { rows: [] };
          if (sql.includes("ai_user_limits")) return { rows: [{ premium: true, premium_until: expiredDate }] };
          if (sql.includes("ai_usage")) return { rows: [] };
          return { rows: [] };
        }
      };
      const allowance = await getAllowance(db, "student-uid", { env: {} });
      assert.equal(allowance.premium, false);
    });

    it("calculates remaining usage correctly", async () => {
      const db = {
        query: async (sql) => {
          if (sql.includes("ai_settings")) return { rows: [{ value: { chat_daily: 20 } }] };
          if (sql.includes("ai_user_limits")) return { rows: [] };
          if (sql.includes("ai_usage")) return { rows: [{ feature: "chat", used: 15 }] };
          return { rows: [] };
        }
      };
      const allowance = await getAllowance(db, "student-uid", { env: {} });
      assert.equal(allowance.features.chat.limit, 20);
      assert.equal(allowance.features.chat.used, 15);
      assert.equal(allowance.features.chat.remaining, 5);
    });
  });

  describe("reserveUsage", () => {
    it("throws AiError for unknown feature", async () => {
      const pool = { connect: async () => ({ query: async () => ({ rows: [] }), release: () => {} }) };
      await assert.rejects(
        async () => reserveUsage(pool, "uid", "unknown_feature", { env: {} }),
        (error) => error.code === "VALIDATION_ERROR" && /Unknown AI feature/.test(error.message)
      );
    });
  });
});
