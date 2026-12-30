import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { purgeStudentAccounts } from "../scripts/purge-student-accounts.js";

const ADMIN = { id: "00000000-0000-0000-0000-0000000000a1", firebase_uid: "admin-uid", email: "admin@firecounsel.example" };
const STUDENTS = [
  { id: "00000000-0000-0000-0000-0000000000b1", firebase_uid: "student-1", email: "one@law.example" },
  { id: "00000000-0000-0000-0000-0000000000b2", firebase_uid: "student_2", email: "two@law.example" }
];
const ALL_USERS = [ADMIN, ...STUDENTS];

let savedAdminEmails;

beforeEach(() => {
  savedAdminEmails = process.env.ADMIN_EMAILS;
  process.env.ADMIN_EMAILS = ADMIN.email;
});

afterEach(() => {
  if (savedAdminEmails === undefined) delete process.env.ADMIN_EMAILS;
  else process.env.ADMIN_EMAILS = savedAdminEmails;
});

function makeFakeDb(executed) {
  const query = async (sql, params = []) => {
    if (sql.includes("referential_constraints")) {
      return { rows: [
        // Required upload FK -> must be reassigned to the admin.
        { table_schema: "public", table_name: "materials", column_name: "uploaded_by", delete_rule: "NO ACTION", is_nullable: "NO" },
        // Owned junction rows cascade with the user -> no statement needed.
        { table_schema: "public", table_name: "user_roles", column_name: "user_id", delete_rule: "CASCADE", is_nullable: "NO" },
        // Nullable non-audit FK -> set NULL.
        { table_schema: "public", table_name: "exam_reviews", column_name: "examiner_id", delete_rule: "NO ACTION", is_nullable: "YES" }
      ] };
    }
    if (sql.includes("'firebase_uid', 'owner_id'")) {
      return { rows: [
        { table_schema: "public", table_name: "app_users", column_name: "firebase_uid", is_nullable: "NO" },
        { table_schema: "public", table_name: "ai_learner_memory", column_name: "firebase_uid", is_nullable: "NO" },
        { table_schema: "student_workspace", table_name: "exams", column_name: "owner_id", is_nullable: "NO" },
        { table_schema: "public", table_name: "publications", column_name: "created_by", is_nullable: "YES" },
        { table_schema: "public", table_name: "storage_objects", column_name: "owner_user_id", is_nullable: "YES" }
      ] };
    }
    if (sql.includes("table_schema = 'fc_social'")) {
      return { rows: [{ table_schema: "fc_social", table_name: "posts" }] };
    }
    if (sql.includes("JOIN user_roles") && sql.includes("JOIN roles")) return { rows: [] };
    if (sql.includes("lower(email) = ANY")) {
      return { rows: ALL_USERS.filter((u) => params[0].includes(u.email.toLowerCase())) };
    }
    if (sql.includes("SELECT id, firebase_uid, email FROM app_users")) {
      const [uids, ids] = params;
      return { rows: ALL_USERS.filter((u) =>
        !(uids && uids.includes(u.firebase_uid)) && !(ids && ids.includes(u.id))) };
    }
    if (sql.includes("FROM storage_objects WHERE owner_user_id")) {
      return { rows: [{ id: "obj-1", object_key: "students/x/avatar.jpg", bucket_name: "fire-counsel-prod" }] };
    }
    if (sql.includes("COUNT(*)")) return { rows: [{ count: 1 }] };
    throw new Error(`Unexpected query in fake db: ${sql.slice(0, 80)}`);
  };
  return {
    query,
    connect: async () => ({
      query: async (sql, params = []) => { executed.push({ sql, params }); return { rows: [] }; },
      release() {}
    })
  };
}

function makeFakeAuth(deleted) {
  const users = [
    { uid: ADMIN.firebase_uid, email: ADMIN.email, customClaims: { admin: true } },
    { uid: "student-1", email: "one@law.example", customClaims: {} },
    { uid: "student_2", email: "two@law.example", customClaims: {} },
    // Firebase-only account with no Neon row: still a student to purge.
    { uid: "ghost-9", email: "ghost@law.example", customClaims: {} }
  ];
  return {
    listUsers: async () => ({ users, pageToken: undefined }),
    getUser: async (uid) => users.find((u) => u.uid === uid) || null,
    deleteUser: async (uid) => { deleted.push(uid); }
  };
}

test("dry run reports the purge scope and executes nothing", async () => {
  const executed = [];
  const deleted = [];
  const result = await purgeStudentAccounts({
    db: makeFakeDb(executed), auth: makeFakeAuth(deleted), execute: false, log: () => {}
  });
  assert.equal(result.dryRun, true);
  assert.equal(result.students, 2);
  assert.equal(result.firebaseDeletes, 3);
  assert.equal(result.storageObjects, 1);
  assert.equal(executed.length, 0);
  assert.equal(deleted.length, 0);
  // Required FK is reassigned, cascade FK needs no statement.
  assert.ok(result.plan.some((label) => label.includes("reassign audit fk \"public\".\"materials\"")));
  assert.ok(!result.plan.some((label) => label.includes("user_roles")));
});

test("execute deletes students in Neon, spares the admin, then deletes Firebase users", async () => {
  const executed = [];
  const deleted = [];
  const result = await purgeStudentAccounts({
    db: makeFakeDb(executed), auth: makeFakeAuth(deleted), execute: true, log: () => {}
  });
  assert.equal(result.dryRun, false);
  assert.equal(deleted.join(","), "student-1,student_2,ghost-9");

  const writes = executed.filter((e) => !["BEGIN", "COMMIT", "ROLLBACK"].includes(e.sql));
  const appUserDelete = writes.find((e) => e.sql === "DELETE FROM app_users WHERE id = ANY($1::uuid[])");
  assert.ok(appUserDelete);
  assert.deepEqual(appUserDelete.params[0], STUDENTS.map((s) => s.id));
  // The app_users delete is the final Neon statement.
  assert.equal(writes[writes.length - 1], appUserDelete);

  const reassign = writes.find((e) => e.sql.includes("\"materials\" SET \"uploaded_by\" = $2"));
  assert.ok(reassign, "materials.uploaded_by reassigned to admin");
  assert.equal(reassign.params[1], ADMIN.id);

  const memoryDelete = writes.find((e) => e.sql.includes("\"ai_learner_memory\""));
  assert.ok(memoryDelete.sql.startsWith("DELETE FROM"));
  assert.deepEqual(memoryDelete.params[0], ["student-1", "student_2"]);

  const socialDelete = writes.find((e) => e.sql.startsWith("DELETE FROM \"fc_social\".\"posts\""));
  assert.ok(socialDelete);
  // Underscore in the UID is escaped for LIKE.
  assert.ok(socialDelete.params[0].includes("%student\\_2%"));

  assert.ok(!writes.some((e) => e.sql.includes("\"user_roles\"")), "cascade-owned rows left to ON DELETE CASCADE");
  assert.ok(!writes.some((e) => e.sql.includes("\"app_users\" SET")), "app_users.firebase_uid never nulled");
});

test("refuses to run when no administrator can be confirmed", async () => {
  delete process.env.ADMIN_EMAILS;
  const executed = [];
  const auth = {
    listUsers: async () => ({ users: [{ uid: "student-1", email: "one@law.example", customClaims: {} }], pageToken: undefined })
  };
  await assert.rejects(
    purgeStudentAccounts({ db: makeFakeDb(executed), auth, execute: true, log: () => {} }),
    /No administrator account could be confirmed/
  );
  assert.equal(executed.length, 0);
});
