/**
 * Which library passages the AI may use for one student. The AI has always
 * drawn on course material without asking for an enrolment, so this checks
 * institution scope only: where memberships are recorded, an institution-only
 * passage reaches that institution's members and nobody else. An installation
 * that records no memberships has no way to tell members apart, so its course
 * library stays available to every student with AI access.
 * `uidParam` is the SQL placeholder holding the student's Firebase UID.
 */
export function aiLibraryScopeSql(uidParam, materialAlias = "m") {
  return `(
    ${materialAlias}.access_scope = 'platform'
    OR (${materialAlias}.access_scope = 'institution' AND (
      EXISTS (
        SELECT 1 FROM institution_memberships own JOIN app_users viewer ON viewer.id = own.user_id
         WHERE viewer.firebase_uid = ${uidParam} AND own.membership_status = 'active' AND own.university_id = ${materialAlias}.university_id
      )
      OR NOT EXISTS (
        SELECT 1 FROM institution_memberships recorded LEFT JOIN app_users viewer ON viewer.id = recorded.user_id
         WHERE recorded.membership_status = 'active'
           AND (recorded.university_id = ${materialAlias}.university_id OR ${materialAlias}.university_id IS NULL OR viewer.firebase_uid = ${uidParam})
      )
    ))
  )`;
}

/** True for a passage only recorded members may read, so an answer built on it is never shared. */
export function membersOnlySql(materialAlias = "m") {
  return `(${materialAlias}.access_scope = 'institution' AND EXISTS (SELECT 1 FROM institution_memberships member WHERE member.membership_status = 'active'))`;
}

// Call only with static SQL aliases owned by this server; user input never enters SQL identifiers.
export function materialAccessSql(materialAlias = "m", accountAlias = "account") {
  return `
    ${materialAlias}.approval_status = 'approved'
    AND ${materialAlias}.publication_status = 'published'
    AND COALESCE(${materialAlias}.source_category, '') <> 'student_upload'
    AND (
      ${materialAlias}.access_scope = 'platform'
      OR (${materialAlias}.access_scope = 'private' AND ${materialAlias}.uploaded_by = ${accountAlias}.id)
      OR (
        ${materialAlias}.access_scope = 'institution'
        AND ${materialAlias}.university_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM institution_memberships membership
          WHERE membership.user_id = ${accountAlias}.id
            AND membership.university_id = ${materialAlias}.university_id
            AND membership.membership_status = 'active'
        )
      )
    )
    AND (
      ${materialAlias}.course_id IS NULL
      OR ${materialAlias}.access_scope = 'platform'
      OR ${materialAlias}.access_scope = 'institution'
      OR EXISTS (
        SELECT 1 FROM course_enrollments enrollment
        WHERE enrollment.user_id = ${accountAlias}.id
          AND enrollment.course_id = ${materialAlias}.course_id
          AND enrollment.enrollment_status IN ('active', 'completed')
      )
    )
  `;
}
