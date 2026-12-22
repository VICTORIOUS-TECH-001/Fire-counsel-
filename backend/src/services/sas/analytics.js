// SAS analytics: real aggregates straight from the database. Every figure has
// a definition; empty datasets return zeros, never invented numbers. Institution
// administrators only ever see their own institution's slice.

export async function overviewMetrics(db, { timezone = "Africa/Lagos", universityId = null } = {}) {
  const scope = universityId ? "WHERE m.university_id = $1" : "";
  const scopeValues = universityId ? [universityId] : [];
  const since = "NOW() - INTERVAL '30 days'";

  const students = await db.query(
    `SELECT
       COUNT(DISTINCT u.id) AS total_students,
       COUNT(DISTINCT u.id) FILTER (WHERE u.profile_completed) AS completed_profiles,
       COUNT(DISTINCT u.id) FILTER (WHERE NOT u.profile_completed) AS incomplete_profiles,
       COUNT(DISTINCT u.id) FILTER (WHERE u.last_login_at IS NOT NULL AND u.last_login_at >= ${since}) AS active_students,
       COUNT(DISTINCT u.id) FILTER (WHERE u.account_status = 'suspended') AS suspended_accounts,
       COUNT(DISTINCT u.id) FILTER (WHERE u.created_at AT TIME ZONE $${scopeValues.length + 1} >= date_trunc('day', NOW() AT TIME ZONE $${scopeValues.length + 1})) AS new_today,
       COUNT(DISTINCT u.id) FILTER (WHERE u.created_at >= date_trunc('month', NOW())) AS new_this_month
     FROM app_users u
     LEFT JOIN institution_memberships m ON m.user_id = u.id
     ${scope}`, [...scopeValues, timezone]);

  const plans = await db.query(
    `SELECT
       COUNT(DISTINCT u.id) FILTER (WHERE l.premium = true AND (l.premium_until IS NULL OR l.premium_until > NOW())) AS active_premium,
       COUNT(DISTINCT u.id) FILTER (WHERE l.premium = true AND l.premium_until IS NOT NULL AND l.premium_until <= NOW()) AS expired_premium
     FROM app_users u
     LEFT JOIN institution_memberships m ON m.user_id = u.id
     LEFT JOIN ai_user_limits l ON l.firebase_uid = u.firebase_uid
     ${scope}`, scopeValues);

  const growth = await db.query(
    `SELECT to_char(date_trunc('month', u.created_at), 'YYYY-MM') AS month, COUNT(DISTINCT u.id) AS students
       FROM app_users u
       LEFT JOIN institution_memberships m ON m.user_id = u.id
       ${scope}
      GROUP BY 1 ORDER BY 1 DESC LIMIT 12`, scopeValues);

  const byLevel = await db.query(
    `SELECT COALESCE(m.academic_level, 'Not set') AS level, COUNT(DISTINCT u.id) AS students
       FROM app_users u
       LEFT JOIN institution_memberships m ON m.user_id = u.id
       ${scope}
      GROUP BY 1 ORDER BY students DESC`, scopeValues);

  const byInstitution = await db.query(
    `SELECT w.id, COALESCE(w.abbreviation, w.name) AS institution, COUNT(DISTINCT u.id) AS students
       FROM app_users u
       JOIN institution_memberships m ON m.user_id = u.id
       JOIN universities w ON w.id = m.university_id
       ${scope}
      GROUP BY 1, 2 ORDER BY students DESC LIMIT 10`, scopeValues);

  const s = students.rows[0];
  const p = plans.rows[0];
  const total = Number(s.total_students);
  return {
    students: {
      total,
      completed_profiles: Number(s.completed_profiles),
      incomplete_profiles: Number(s.incomplete_profiles),
      profile_completion_rate: total ? Math.round((Number(s.completed_profiles) / total) * 1000) / 10 : 0,
      active_students: Number(s.active_students),
      suspended_accounts: Number(s.suspended_accounts),
      new_today: Number(s.new_today),
      new_this_month: Number(s.new_this_month)
    },
    plans: {
      active_premium: Number(p.active_premium),
      expired_premium: Number(p.expired_premium),
      free: total - Number(p.active_premium)
    },
    registration_growth: growth.rows.map((row) => ({ month: row.month, students: Number(row.students) })).reverse(),
    by_level: byLevel.rows.map((row) => ({ level: row.level, students: Number(row.students) })),
    by_institution: byInstitution.rows.map((row) => ({ id: row.id, institution: row.institution, students: Number(row.students) }))
  };
}

export async function registrationTrends(db, { timezone = "Africa/Lagos", universityId = null, days = 30 } = {}) {
  const scope = universityId ? "AND m.university_id = $3" : "";
  const values = [timezone, Math.min(Math.max(Number(days) || 30, 1), 365)];
  if (universityId) values.push(universityId);
  const rows = await db.query(
    `SELECT to_char(date_trunc('day', u.created_at AT TIME ZONE $1), 'YYYY-MM-DD') AS day, COUNT(DISTINCT u.id) AS students
       FROM app_users u
       LEFT JOIN institution_memberships m ON m.user_id = u.id
      WHERE u.created_at >= NOW() - ($2 || ' days')::interval ${scope}
      GROUP BY 1 ORDER BY 1`, values);
  return rows.rows.map((row) => ({ day: row.day, students: Number(row.students) }));
}
