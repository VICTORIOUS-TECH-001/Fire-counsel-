// The public tables the reviewed migrations create together: 000_original_tables
// (the original 27-table Neon schema), 001_student_profiles.sql (the browser
// installation binding a student registration needs), and 002-025. The migration
// runner reports these as present/missing; the admin AI panel names anything still missing.
export const EXPECTED_TABLES = Object.freeze([
  "universities", "faculties", "departments", "app_users", "institution_memberships",
  "student_account_installations",
  "roles", "permissions", "role_permissions", "user_roles",
  "courses", "course_enrollments", "course_topics", "topic_learning_objectives",
  "materials", "material_versions", "material_chunks",
  "legal_cases", "case_mnemonics", "case_memory_summaries", "case_portal_files", "statutes", "statute_sections",
  "material_authorities", "past_questions", "question_topic_links",
  "marking_rubrics", "marking_criteria", "student_flash_cases",
  "ai_settings", "ai_prompts", "ai_instructions", "ai_user_limits", "ai_usage",
  "user_presence", "ai_conversations", "ai_messages", "schema_migrations",
  "site_content", "site_content_versions", "site_images", "uploaded_files",
  "exam_formats", "exams", "exam_invitations", "exam_questions", "exam_sessions", "exam_selections",
  "exam_answers", "exam_uploads", "exam_submissions", "exam_events", "exam_results", "exam_audit_log",
  "ai_incidents", "ai_answer_cache", "ai_learner_memory", "ai_wisdom", "student_feedback",
  "learning_sessions", "learning_events", "topic_mastery", "skill_mastery",
  "misconceptions", "learner_misconceptions", "review_items", "review_schedule",
  "learning_recommendations", "legal_authorities", "legal_authority_sources",
  "legal_authority_candidates", "authority_verification_history",
  "knowledge_approval_queue", "shared_learning_insights", "learning_audit_log",
  "institution_sources", "premium_admin_actions", "sas_audit_logs", "sas_settings",
  "student_flashcard_decks", "student_flashcards", "site_pages",
  // 028: the student's own profile photo, stored with the rest of the profile.
  "student_avatars",
  // 029: Cloudflare R2 object-storage metadata layer
  "storage_objects", "storage_object_links",
  // 032: browser push subscriptions for exam-invitation phone notifications
  "exam_push_subscriptions",
  // 034: Study Coach / Tutor community (metadata in Neon, media in R2)
  "coach_users", "coach_tutors", "coach_tutor_applications", "coach_questions",
  "coach_answers", "coach_votes", "coach_study_materials", "coach_subscriptions",
  "coach_sessions", "coach_session_messages", "coach_payments", "coach_payouts",
  "coach_checkout_tokens"
]);
