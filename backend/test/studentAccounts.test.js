import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  INSTALLATION_HEADER,
  INSTALLATION_POLICY,
  isStudentProfilesEnabled,
  StudentAccountError,
  requireProfileSetup,
  installationHash,
  observedAddress,
  validateProfileName,
  safeGooglePhoto
} from "../src/services/studentAccounts.js";

describe("studentAccounts", () => {
  describe("constants", () => {
    it("INSTALLATION_HEADER is X-Fire-Counsel-Installation", () => {
      assert.equal(INSTALLATION_HEADER, "X-Fire-Counsel-Installation");
    });

    it("INSTALLATION_POLICY is browser-installation-v1", () => {
      assert.equal(INSTALLATION_POLICY, "browser-installation-v1");
    });
  });

  describe("isStudentProfilesEnabled", () => {
    it("returns true when env var is not set (default)", () => {
      assert.equal(isStudentProfilesEnabled({}), true);
    });

    it("returns true when env var is empty string", () => {
      assert.equal(isStudentProfilesEnabled({ STUDENT_PROFILES_ENABLED: "" }), true);
    });

    it("returns true when env var is 'true'", () => {
      assert.equal(isStudentProfilesEnabled({ STUDENT_PROFILES_ENABLED: "true" }), true);
    });

    it("returns false when env var is 'false'", () => {
      assert.equal(isStudentProfilesEnabled({ STUDENT_PROFILES_ENABLED: "false" }), false);
    });

    it("returns false when env var is '0'", () => {
      assert.equal(isStudentProfilesEnabled({ STUDENT_PROFILES_ENABLED: "0" }), false);
    });

    it("returns false when env var is 'no'", () => {
      assert.equal(isStudentProfilesEnabled({ STUDENT_PROFILES_ENABLED: "no" }), false);
    });

    it("returns false when env var is 'off'", () => {
      assert.equal(isStudentProfilesEnabled({ STUDENT_PROFILES_ENABLED: "off" }), false);
    });

    it("is case-insensitive", () => {
      assert.equal(isStudentProfilesEnabled({ STUDENT_PROFILES_ENABLED: "FALSE" }), false);
      assert.equal(isStudentProfilesEnabled({ STUDENT_PROFILES_ENABLED: "False" }), false);
      assert.equal(isStudentProfilesEnabled({ STUDENT_PROFILES_ENABLED: "TRUE" }), true);
    });

    it("strips surrounding quotes", () => {
      assert.equal(isStudentProfilesEnabled({ STUDENT_PROFILES_ENABLED: "'false'" }), false);
      assert.equal(isStudentProfilesEnabled({ STUDENT_PROFILES_ENABLED: '"false"' }), false);
    });
  });

  describe("StudentAccountError", () => {
    it("is an Error subclass with status and code", () => {
      const error = new StudentAccountError(400, "Bad request", "VALIDATION_ERROR");
      assert.ok(error instanceof Error);
      assert.equal(error.status, 400);
      assert.equal(error.code, "VALIDATION_ERROR");
      assert.equal(error.message, "Bad request");
    });
  });

  describe("requireProfileSetup", () => {
    it("throws when database is not configured", () => {
      assert.throws(
        () => requireProfileSetup(() => false, () => true),
        (error) => error instanceof StudentAccountError && error.code === "DATABASE_NOT_CONFIGURED"
      );
    });

    it("throws when student profiles are disabled", () => {
      assert.throws(
        () => requireProfileSetup(() => true, () => false),
        (error) => error instanceof StudentAccountError && error.code === "STUDENT_PROFILES_DISABLED"
      );
    });

    it("does not throw when both are configured and enabled", () => {
      assert.doesNotThrow(() => requireProfileSetup(() => true, () => true));
    });
  });

  describe("installationHash", () => {
    it("throws when installation header is missing", () => {
      const req = { get: () => undefined, user: { uid: "test-uid" } };
      assert.throws(
        () => installationHash(req),
        (error) => error instanceof StudentAccountError && error.code === "INSTALLATION_REQUIRED"
      );
    });

    it("throws when installation header has wrong format", () => {
      const req = { get: () => "too-short", user: { uid: "test-uid" } };
      assert.throws(
        () => installationHash(req),
        (error) => error instanceof StudentAccountError && error.code === "INSTALLATION_REQUIRED"
      );
    });

    it("returns a sha256 hex string for valid input", () => {
      const validHeader = "A".repeat(43); // 43 characters of base64
      const req = { get: () => validHeader, user: { uid: "test-uid" } };
      const hash = installationHash(req);
      assert.match(hash, /^[a-f0-9]{64}$/); // sha256 hex
    });

    it("produces different hashes for different UIDs (domain separation)", () => {
      const validHeader = "B".repeat(43);
      const req1 = { get: () => validHeader, user: { uid: "uid-1" } };
      const req2 = { get: () => validHeader, user: { uid: "uid-2" } };
      assert.notEqual(installationHash(req1), installationHash(req2));
    });

    it("produces different hashes for different installations", () => {
      const req1 = { get: () => "A".repeat(43), user: { uid: "same-uid" } };
      const req2 = { get: () => "B".repeat(43), user: { uid: "same-uid" } };
      assert.notEqual(installationHash(req1), installationHash(req2));
    });
  });

  describe("observedAddress", () => {
    it("returns IPv4 address from req.ip", () => {
      const req = { ip: "203.0.113.1" };
      const result = observedAddress(req);
      assert.equal(result.ip, "203.0.113.1");
      assert.equal(result.source, "connection_peer");
    });

    it("strips IPv4-mapped IPv6 prefix", () => {
      const req = { ip: "::ffff:203.0.113.1" };
      const result = observedAddress(req);
      assert.equal(result.ip, "203.0.113.1");
    });

    it("returns trusted_proxy source when req.ips is populated", () => {
      const req = { ip: "203.0.113.1", ips: ["203.0.113.1", "10.0.0.1"] };
      const result = observedAddress(req);
      assert.equal(result.source, "trusted_proxy");
    });

    it("returns unavailable source for non-IP addresses", () => {
      const req = { ip: "not-an-ip" };
      const result = observedAddress(req);
      assert.equal(result.ip, null);
      assert.equal(result.source, "unavailable");
    });

    it("falls back to socket remoteAddress", () => {
      const req = { socket: { remoteAddress: "198.51.100.1" } };
      const result = observedAddress(req);
      assert.equal(result.ip, "198.51.100.1");
    });
  });

  describe("validateProfileName", () => {
    it("accepts valid names", () => {
      assert.equal(validateProfileName("John Doe"), "John Doe");
      assert.equal(validateProfileName("  Jane  "), "Jane"); // trimmed
    });

    it("rejects empty names", () => {
      assert.throws(
        () => validateProfileName(""),
        (error) => error instanceof StudentAccountError && error.code === "VALIDATION_ERROR"
      );
    });

    it("rejectes whitespace-only names", () => {
      assert.throws(
        () => validateProfileName("   "),
        (error) => error instanceof StudentAccountError && error.code === "VALIDATION_ERROR"
      );
    });

    it("rejects names longer than 120 characters", () => {
      assert.throws(
        () => validateProfileName("A".repeat(121)),
        (error) => error instanceof StudentAccountError && error.code === "VALIDATION_ERROR"
      );
    });

    it("rejects names with control characters", () => {
      assert.throws(
        () => validateProfileName("John\x00Doe"),
        (error) => error instanceof StudentAccountError && error.code === "VALIDATION_ERROR"
      );
    });

    it("rejects non-string input", () => {
      assert.throws(
        () => validateProfileName(123),
        (error) => error instanceof StudentAccountError && error.code === "VALIDATION_ERROR"
      );
    });
  });

  describe("safeGooglePhoto", () => {
    it("accepts valid googleusercontent.com URLs", () => {
      const url = "https://lh3.googleusercontent.com/a/photo123";
      assert.equal(safeGooglePhoto(url), url);
    });

    it("rejects non-https URLs", () => {
      assert.equal(safeGooglePhoto("http://lh3.googleusercontent.com/a/photo123"), null);
    });

    it("rejects non-google domains", () => {
      assert.equal(safeGooglePhoto("https://evil.com/photo"), null);
    });

    it("rejects URLs with credentials", () => {
      assert.equal(safeGooglePhoto("https://user:pass@lh3.googleusercontent.com/a/photo"), null);
    });

    it("rejects URLs with non-standard ports", () => {
      assert.equal(safeGooglePhoto("https://lh3.googleusercontent.com:8080/a/photo"), null);
    });

    it("returns null for invalid URLs", () => {
      assert.equal(safeGooglePhoto("not-a-url"), null);
      assert.equal(safeGooglePhoto(""), null);
      assert.equal(safeGooglePhoto(null), null);
    });
  });
});
