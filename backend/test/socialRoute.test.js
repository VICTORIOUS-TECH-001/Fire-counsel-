import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SOCIAL_SETTINGS, createSocialRouter } from "../src/routes/social.js";

describe("social route", () => {
  describe("DEFAULT_SOCIAL_SETTINGS", () => {
    it("has the expected page title", () => {
      assert.equal(DEFAULT_SOCIAL_SETTINGS.pageTitle, "Fire Counsel Social");
    });

    it("has guidelines array with at least 4 items", () => {
      assert.ok(Array.isArray(DEFAULT_SOCIAL_SETTINGS.guidelines));
      assert.ok(DEFAULT_SOCIAL_SETTINGS.guidelines.length >= 4);
    });

    it("allows student posts by default", () => {
      assert.equal(DEFAULT_SOCIAL_SETTINGS.allowStudentPosts, true);
    });

    it("allows circle creation by default", () => {
      assert.equal(DEFAULT_SOCIAL_SETTINGS.allowCircleCreation, true);
    });

    it("allows direct messages by default", () => {
      assert.equal(DEFAULT_SOCIAL_SETTINGS.allowDirectMessages, true);
    });

    it("starts with explicitly marked demo students for testing", () => {
      assert.equal(DEFAULT_SOCIAL_SETTINGS.feedMode, "public_with_demo");
    });

    it("is frozen and cannot be modified", () => {
      assert.throws(() => {
        DEFAULT_SOCIAL_SETTINGS.pageTitle = "Changed";
      });
    });

    it("guidelines include rule about citing verified authorities", () => {
      assert.ok(DEFAULT_SOCIAL_SETTINGS.guidelines.some(g => g.includes("verified") && g.includes("authorities")));
    });

    it("guidelines include rule about not uploading confidential content", () => {
      assert.ok(DEFAULT_SOCIAL_SETTINGS.guidelines.some(g => g.includes("confidential") || g.includes("copyrighted")));
    });
  });

  describe("createSocialRouter", () => {
    it("returns an Express router", () => {
      const mockPool = { query: async () => ({ rows: [] }), connect: async () => ({ query: async () => ({ rows: [] }), release: () => {} }) };
      const router = createSocialRouter({
        poolProvider: () => mockPool,
        verifyToken: (req, res, next) => next(),
        adminGate: (req, res, next) => next(),
        requestGate: (req, res, next) => next(),
        configured: () => true
      });
      // Express routers have a stack property
      assert.ok(router.stack);
    });

    it("accepts custom environment", () => {
      const mockPool = { query: async () => ({ rows: [] }), connect: async () => ({ query: async () => ({ rows: [] }), release: () => {} }) };
      const env = { DATABASE_URL: "postgres://test" };
      const router = createSocialRouter({
        env,
        poolProvider: () => mockPool,
        verifyToken: (req, res, next) => next(),
        adminGate: (req, res, next) => next(),
        requestGate: (req, res, next) => next(),
        configured: () => true
      });
      assert.ok(router);
    });
  });
});
