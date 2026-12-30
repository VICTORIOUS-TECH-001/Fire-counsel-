#!/usr/bin/env node
// Destructive, admin-preserving cleanup of older Fire Counsel accounts.
//
// Deletes every non-admin account and everything attached to it in Neon
// (app_users, exam records, AI memories/conversations, avatars, owned
// student-workspace rows, fc_social rows/posts, storage metadata, etc.)
// and the matching Firebase Auth users. Platform content (universities,
// faculties, departments, courses, materials, publications, cases, site
// content) is preserved: nullable audit columns are set to NULL and
// required audit/upload columns are reassigned to a preserved admin.
//
// Safety:
//   * Dry-run by default. Nothing is deleted unless --execute is passed
//     AND CONFIRM_PURGE="DELETE ALL STUDENTS" is set in the environment.
//   * Admins are resolved from Firebase custom claims, the ADMIN_EMAILS
//     allowlist and the roles table. The script fails closed when no
//     admin can be confirmed, or when a NOT NULL audit column would need
//     an admin to reassign to but none exists.
//   * All Neon changes run in ONE transaction; Firebase Auth deletions
//     only happen after that transaction commits, and each UID's admin
//     claim/email is re-checked immediately before deletion.
//   * R2 binaries are kept unless --delete-r2 is passed (metadata rows in
//     storage_objects are always removed with their student owners).
//
// Usage:
//   node backend/scripts/purge-student-accounts.js                (dry run)
//   node backend/scripts/purge-student-accounts.js --skip-firebase
//   CONFIRM_PURGE="DELETE ALL STUDENTS" node backend/scripts/purge-student-accounts.js --execute
//   CONFIRM_PURGE="DELETE ALL STUDENTS" node backend/scripts/purge-student-accounts.js --execute --delete-r2

import "dotenv/config";
import { getPool } from "../src/config/database.js";
import { getFirebaseAuth } from "../src/config/firebaseAdmin.js";

const CONFIRMATION = "DELETE ALL STUDENTS";
const AUDIT_COLUMNS = new Set(["created_by", "uploaded_by", "updated_by", "approved_by", "reviewed_by", "deleted_by"]);
const OWNED_UID_COLUMNS = new Set(["firebase_uid", "owner_id", "user_id", "owner_user_id"]);

function parseArgs(argv) {
  const args = { execute: false, skipFirebase: false, skipR2: true };
  for (const token of argv) {
    if (token === "--execute") args.execute = true;
    else if (token === "--skip-firebase") args.skipFirebase = true;
    else if (token === "--delete-r2") args.skipR2 = false;
    else if (token === "--dry-run") args.execute = false;
    else if (token === "--help" || token === "-h") {
      console.log('Usage: node backend/scripts/purge-student-accounts.js [--dry-run|--execute] [--skip-firebase] [--delete-r2]');
      console.log(`Executing requires CONFIRM_PURGE="${CONFIRMATION}" in the environment.`);
      process.exit(0);
    }
  }
  return args;
}

function quoteIdent(value) {
  return `"${String(value).replace(/"/g, '""')}"`;
}

function tableRef(schema, table) {
  return `${quoteIdent(schema)}.${quoteIdent(table)}`;
}

function adminEmailsFromEnv(env = process.env) {
  return String(env.ADMIN_EMAILS || "")
    .split(/[\s,;]+/).map((v) => v.trim().toLowerCase()).filter(Boolean);
}

function likePatternFor(uid) {
  return `%${String(uid).replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

/** Discover all text columns that store a Firebase UID directly. */
async function discoverUidColumns(db) {
  const { rows } = await db.query(`
    SELECT table_schema, table_name, column_name, is_nullable
      FROM information_schema.columns
     WHERE column_name IN ('firebase_uid', 'owner_id', 'created_by', 'uploaded_by', 'owner_user_id', 'user_id')
       AND data_type IN ('text', 'character varying', 'citext')
       AND table_schema NOT IN ('pg_catalog', 'information_schema')
     ORDER BY table_schema, table_name, column_name
  `);
  return rows;
}

/** Discover columns (any type) with a foreign key to app_users(id). */
async function discoverUserFkColumns(db) {
  const { rows } = await db.query(`
    SELECT tc.table_schema, tc.table_name, kcu.column_name, rc.delete_rule, cols.is_nullable
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu
        ON kcu.constraint_catalog = tc.constraint_catalog
       AND kcu.constraint_schema = tc.constraint_schema
       AND kcu.constraint_name = tc.constraint_name
      JOIN information_schema.constraint_column_usage ccu
        ON ccu.constraint_catalog = tc.constraint_catalog
       AND ccu.constraint_schema = tc.constraint_schema
       AND ccu.constraint_name = tc.constraint_name
      JOIN information_schema.referential_constraints rc
        ON rc.constraint_catalog = tc.constraint_catalog
       AND rc.constraint_schema = tc.constraint_schema
       AND rc.constraint_name = tc.constraint_name
      JOIN information_schema.columns cols
        ON cols.table_schema = tc.table_schema
       AND cols.table_name = tc.table_name
       AND cols.column_name = kcu.column_name
     WHERE tc.constraint_type = 'FOREIGN KEY'
       AND ccu.table_schema = 'public'
       AND ccu.table_name = 'app_users'
       AND ccu.column_name = 'id'
     ORDER BY tc.table_schema, tc.table_name, kcu.column_name
  `);
  return rows;
}

/** fc_social legacy tables keep the whole record in a `data` jsonb column. */
async function discoverSocialDataTables(db) {
  const { rows } = await db.query(`
    SELECT table_schema, table_name
      FROM information_schema.columns
     WHERE table_schema = 'fc_social' AND column_name = 'data' AND data_type = 'jsonb'
     ORDER BY table_name
  `);
  return rows;
}

async function resolveAdmins(db, auth) {
  const emails = adminEmailsFromEnv();
  const adminUids = new Set();
  const adminIds = new Set();
  const add = (uid, id) => {
    if (uid) adminUids.add(uid);
    if (id) adminIds.add(id);
  };

  if (emails.length) {
    const byEmail = await db.query(
      "SELECT id, firebase_uid FROM app_users WHERE lower(email) = ANY($1::text[])",
      [emails]
    );
    for (const row of byEmail.rows) add(row.firebase_uid, row.id);
  }

  try {
    const byRole = await db.query(`
      SELECT DISTINCT u.id, u.firebase_uid
        FROM app_users u
        JOIN user_roles ur ON ur.user_id = u.id
        JOIN roles r ON r.id = ur.role_id
       WHERE lower(r.name) LIKE '%admin%'
    `);
    for (const row of byRole.rows) add(row.firebase_uid, row.id);
  } catch (err) {
    if (!["42P01", "42703"].includes(err?.code)) throw err;
  }

  if (auth) {
    let pageToken;
    do {
      const page = await auth.listUsers(1000, pageToken);
      for (const user of page.users) {
        if (user.customClaims?.admin === true || emails.includes(String(user.email || "").toLowerCase())) {
          add(user.uid, null);
        }
      }
      pageToken = page.pageToken;
    } while (pageToken);
  }

  return { adminUids: [...adminUids], adminIds: [...adminIds], emails };
}

/**
 * Build the ordered Neon statement plan. Each entry is
 * { phase, label, sql, kind } where kind selects the bound parameters:
 *   "uids"        -> [studentUids]
 *   "uids+admin"  -> [studentUids, adminUids[0]]
 *   "ids"         -> [studentIds]
 *   "ids+admin"   -> [studentIds, adminIds[0]]
 *   "patterns"    -> [likePatterns]
 * Phases: 1 detach audits, 2 delete UID-owned rows, 3 social data rows,
 * 4 delete FK-owned rows, 5 delete the app_users rows themselves.
 */
function buildPlan({ uidColumns, fkColumns, socialTables, hasStudentUids, hasStudentIds, admins }) {
  const plan = [];
  const skipped = [];

  for (const col of uidColumns) {
    // app_users rows are deleted last, by id, in phase 5.
    if (col.table_schema === "public" && col.table_name === "app_users") continue;
    if (!hasStudentUids) continue;
    const table = tableRef(col.table_schema, col.table_name);
    const column = quoteIdent(col.column_name);
    if (AUDIT_COLUMNS.has(col.column_name)) {
      if (col.is_nullable === "YES") {
        plan.push({ phase: 1, label: `null audit ${table}.${col.column_name}`, kind: "uids", sql: `UPDATE ${table} SET ${column} = NULL WHERE ${column} = ANY($1::text[])` });
      } else if (admins.adminUids.length) {
        plan.push({ phase: 1, label: `reassign audit ${table}.${col.column_name}`, kind: "uids+admin", sql: `UPDATE ${table} SET ${column} = $2::text WHERE ${column} = ANY($1::text[])` });
      } else {
        throw new Error(`Required audit column ${table}.${column} has no preserved admin UID to reassign to; aborting.`);
      }
    } else if (OWNED_UID_COLUMNS.has(col.column_name)) {
      plan.push({ phase: 2, label: `delete owned ${table}`, kind: "uids", sql: `DELETE FROM ${table} WHERE ${column} = ANY($1::text[])` });
    }
  }

  for (const col of socialTables) {
    if (!hasStudentUids) continue;
    const table = tableRef(col.table_schema, col.table_name);
    plan.push({ phase: 3, label: `delete social data ${table}`, kind: "patterns", sql: `DELETE FROM ${table} WHERE data::text LIKE ANY($1::text[]) ESCAPE '\\'` });
  }

  for (const col of fkColumns) {
    if (!hasStudentIds) continue;
    const table = tableRef(col.table_schema, col.table_name);
    const column = quoteIdent(col.column_name);
    const isAudit = AUDIT_COLUMNS.has(col.column_name) || col.column_name.endsWith("_by");
    if (col.delete_rule === "CASCADE") {
      // Rows disappear with their app_users row; nothing to do (and
      // reassigning e.g. user_roles rows to the admin would corrupt them).
      skipped.push(`${table}.${col.column_name} (ON DELETE CASCADE)`);
      continue;
    }
    if (isAudit) {
      if (col.is_nullable === "YES" || col.delete_rule === "SET NULL") {
        plan.push({ phase: 1, label: `null audit fk ${table}.${col.column_name}`, kind: "ids", sql: `UPDATE ${table} SET ${column} = NULL WHERE ${column} = ANY($1::uuid[])` });
      } else if (admins.adminIds.length) {
        plan.push({ phase: 1, label: `reassign audit fk ${table}.${col.column_name}`, kind: "ids+admin", sql: `UPDATE ${table} SET ${column} = $2::uuid WHERE ${column} = ANY($1::uuid[])` });
      } else {
        throw new Error(`Required FK ${table}.${column} has no preserved admin to reassign to; aborting.`);
      }
    } else if (col.is_nullable === "YES" || col.delete_rule === "SET NULL") {
      plan.push({ phase: 1, label: `null fk ${table}.${col.column_name}`, kind: "ids", sql: `UPDATE ${table} SET ${column} = NULL WHERE ${column} = ANY($1::uuid[])` });
    } else {
      plan.push({ phase: 4, label: `delete fk-owned ${table}`, kind: "ids", sql: `DELETE FROM ${table} WHERE ${column} = ANY($1::uuid[])` });
    }
  }

  plan.push({ phase: 5, label: "delete app_users students", kind: "ids", sql: "DELETE FROM app_users WHERE id = ANY($1::uuid[])" });
  plan.sort((a, b) => a.phase - b.phase);
  return { plan, skipped };
}

export async function purgeStudentAccounts({ db, auth, execute = false, skipR2 = true, skipFirebase = false, log = console.log } = {}) {
  const admins = await resolveAdmins(db, auth);
  if (!admins.adminUids.length && !admins.adminIds.length) {
    throw new Error("No administrator account could be confirmed. Refusing to run a purge that might delete admins.");
  }

  const students = await db.query(`
    SELECT id, firebase_uid, email FROM app_users
     WHERE ($1::text[] IS NULL OR NOT (firebase_uid = ANY($1::text[])))
       AND ($2::uuid[] IS NULL OR NOT (id = ANY($2::uuid[])))
  `, [admins.adminUids.length ? admins.adminUids : null, admins.adminIds.length ? admins.adminIds : null]);

  const studentUids = students.rows.map((r) => r.firebase_uid).filter(Boolean);
  const studentIds = students.rows.map((r) => r.id).filter(Boolean);
  const uidColumns = await discoverUidColumns(db);
  const fkColumns = await discoverUserFkColumns(db);
  const socialTables = await discoverSocialDataTables(db);
  const { plan, skipped } = buildPlan({
    uidColumns, fkColumns, socialTables,
    hasStudentUids: studentUids.length > 0,
    hasStudentIds: studentIds.length > 0,
    admins
  });

  const firebaseDeletes = [];
  if (auth && !skipFirebase) {
    let pageToken;
    do {
      const page = await auth.listUsers(1000, pageToken);
      for (const user of page.users) {
        if (!admins.adminUids.includes(user.uid) && !admins.emails.includes(String(user.email || "").toLowerCase())) {
          firebaseDeletes.push(user.uid);
        }
      }
      pageToken = page.pageToken;
    } while (pageToken);
  }

  let storageRows = [];
  if (studentUids.length) {
    try {
      const res = await db.query(
        "SELECT id, object_key, bucket_name FROM storage_objects WHERE owner_user_id = ANY($1::text[])",
        [studentUids]
      );
      storageRows = res.rows;
    } catch (err) {
      if (!["42P01", "42703"].includes(err?.code)) throw err;
    }
  }

  log(`PRESERVED ADMINS: ${admins.adminUids.length} UID(s), ${admins.adminIds.length} app_users row(s)`);
  log(`STUDENTS TO DELETE: ${students.rows.length} app_users row(s), ${studentUids.length} Firebase UID(s)`);
  log(`NEON STATEMENTS: ${plan.length} (${skipped.length} cascade FK(s) left to ON DELETE CASCADE); Firebase Auth users: ${firebaseDeletes.length}; R2 objects owned: ${storageRows.length}`);
  if (!execute) {
    log(`DRY RUN — no changes made. Re-run with --execute and CONFIRM_PURGE="${CONFIRMATION}" to apply.`);
    return { dryRun: true, students: students.rows.length, firebaseDeletes: firebaseDeletes.length, storageObjects: storageRows.length, plan: plan.map((p) => p.label) };
  }

  const paramSets = {
    uids: [studentUids],
    "uids+admin": [studentUids, admins.adminUids[0]],
    ids: [studentIds],
    "ids+admin": [studentIds, admins.adminIds[0]],
    patterns: [studentUids.map(likePatternFor)]
  };

  const client = await db.connect();
  try {
    await client.query("BEGIN");
    for (const step of plan) {
      await client.query(step.sql, paramSets[step.kind]);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }

  // Firebase Auth lives outside the Neon transaction; delete only after Neon
  // succeeded and re-check the admin claim immediately before each deletion.
  let deletedFirebase = 0;
  if (auth && !skipFirebase) {
    for (const uid of firebaseDeletes) {
      const user = await auth.getUser(uid).catch(() => null);
      if (!user || user.customClaims?.admin === true || admins.emails.includes(String(user.email || "").toLowerCase())) continue;
      await auth.deleteUser(uid);
      deletedFirebase += 1;
    }
  }

  // Optional R2 binary deletion is opt-in (--delete-r2) so objects are only
  // removed once the custom media domain is verified in production.
  let deletedR2 = 0;
  if (!skipR2 && storageRows.length) {
    const { createStorageService } = await import("../src/services/storage/index.js");
    const storage = createStorageService(process.env);
    for (const row of storageRows) {
      try {
        await storage.delete(row.object_key);
        deletedR2 += 1;
      } catch (err) {
        log(`Could not delete R2 object ${row.object_key}: ${err.message}`);
      }
    }
  }

  const remaining = await db.query("SELECT COUNT(*)::int AS count FROM app_users");
  log(`PURGE COMPLETE: ${students.rows.length} Neon user(s), ${deletedFirebase} Firebase user(s), ${deletedR2} R2 object(s) deleted. ${remaining.rows[0].count} app_users row(s) remain.`);
  return { dryRun: false, students: students.rows.length, firebaseDeletes: deletedFirebase, storageObjects: deletedR2, remaining: remaining.rows[0].count };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.execute && process.env.CONFIRM_PURGE !== CONFIRMATION) {
    throw new Error(`Refusing to execute without CONFIRM_PURGE="${CONFIRMATION}".`);
  }
  const pool = getPool();
  const auth = args.skipFirebase ? null : getFirebaseAuth();
  try {
    await purgeStudentAccounts({ db: pool, auth, execute: args.execute, skipR2: args.skipR2, skipFirebase: args.skipFirebase });
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
