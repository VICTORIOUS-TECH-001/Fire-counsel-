// Original files are kept in Neon, whose free plan is small. Every place that
// checks the budget must count the same tables, including the scripts students
// upload during an examination (up to 18 MB for each attempt).
export const DEFAULT_STORAGE_LIMIT_MB = 350;

export function storageBudgetBytes(env = process.env) {
  return Math.max(Number(env.FILE_STORAGE_LIMIT_MB) || DEFAULT_STORAGE_LIMIT_MB, 1) * 1024 * 1024;
}

const STORED_FILES = {
  uploaded_files: "SELECT COALESCE(SUM(size_bytes), 0)::bigint FROM uploaded_files WHERE data IS NOT NULL",
  site_images: "SELECT COALESCE(SUM(size_bytes), 0)::bigint FROM site_images",
  exam_uploads: "SELECT COALESCE(SUM(size_bytes), 0)::bigint FROM exam_uploads"
};

/** Bytes used by stored files. A table that is not installed yet counts as empty. */
export async function storageUsedBytes(db) {
  const names = Object.keys(STORED_FILES);
  const present = await db.query(`SELECT ${names.map(name => `to_regclass('${name}') IS NOT NULL AS ${name}`).join(", ")}`);
  const installed = names.filter(name => present.rows[0]?.[name]);
  if (!installed.length) return 0;
  const { rows } = await db.query(`SELECT ${installed.map(name => `(${STORED_FILES[name]})`).join(" + ")} AS used`);
  return Number(rows[0]?.used || 0);
}
