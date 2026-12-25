import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { aiLibraryScopeSql, membersOnlySql, materialAccessSql } from "../src/services/materialAccess.js";

describe("materialAccess", () => {
  describe("aiLibraryScopeSql", () => {
    it("returns a SQL fragment that always allows platform-scoped materials", () => {
      const sql = aiLibraryScopeSql("$1");
      assert.ok(sql.includes("m.access_scope = 'platform'"));
    });

    it("uses the provided uid parameter", () => {
      const sql = aiLibraryScopeSql("$2");
      assert.ok(sql.includes("$2"));
    });

    it("uses the provided material alias", () => {
      const sql = aiLibraryScopeSql("$1", "mat");
      assert.ok(sql.includes("mat.access_scope"));
      assert.ok(sql.includes("mat.university_id"));
    });

    it("checks institution membership for institution-scoped materials", () => {
      const sql = aiLibraryScopeSql("$1");
      assert.ok(sql.includes("institution_memberships"));
      assert.ok(sql.includes("membership_status = 'active'"));
    });

    it("allows institution-scoped materials when no memberships exist at all", () => {
      const sql = aiLibraryScopeSql("$1");
      // The NOT EXISTS clause allows access when the system has no membership records
      assert.ok(sql.includes("NOT EXISTS"));
    });
  });

  describe("membersOnlySql", () => {
    it("returns true only for institution-scoped materials", () => {
      const sql = membersOnlySql();
      assert.ok(sql.includes("m.access_scope = 'institution'"));
    });

    it("requires active memberships to exist", () => {
      const sql = membersOnlySql();
      assert.ok(sql.includes("EXISTS"));
      assert.ok(sql.includes("membership_status = 'active'"));
    });

    it("uses the provided material alias", () => {
      const sql = membersOnlySql("material");
      assert.ok(sql.includes("material.access_scope"));
    });
  });

  describe("materialAccessSql", () => {
    it("requires materials to be approved and published", () => {
      const sql = materialAccessSql();
      assert.ok(sql.includes("m.approval_status = 'approved'"));
      assert.ok(sql.includes("m.publication_status = 'published'"));
    });

    it("excludes student uploads", () => {
      const sql = materialAccessSql();
      assert.ok(sql.includes("source_category"));
      assert.ok(sql.includes("student_upload"));
    });

    it("allows platform-scoped materials to everyone", () => {
      const sql = materialAccessSql();
      assert.ok(sql.includes("m.access_scope = 'platform'"));
    });

    it("allows private materials only to the uploader", () => {
      const sql = materialAccessSql();
      assert.ok(sql.includes("m.access_scope = 'private'"));
      assert.ok(sql.includes("m.uploaded_by = account.id"));
    });

    it("allows institution-scoped materials to active members", () => {
      const sql = materialAccessSql();
      assert.ok(sql.includes("m.access_scope = 'institution'"));
      assert.ok(sql.includes("institution_memberships"));
      assert.ok(sql.includes("membership_status = 'active'"));
    });

    it("uses the provided aliases", () => {
      const sql = materialAccessSql("mat", "acc");
      assert.ok(sql.includes("mat.approval_status"));
      assert.ok(sql.includes("mat.uploaded_by = acc.id"));
      assert.ok(sql.includes("membership.user_id = acc.id"));
    });

    it("checks course enrollment for course-scoped private materials", () => {
      const sql = materialAccessSql();
      assert.ok(sql.includes("course_enrollments"));
      assert.ok(sql.includes("enrollment_status"));
    });
  });
});
