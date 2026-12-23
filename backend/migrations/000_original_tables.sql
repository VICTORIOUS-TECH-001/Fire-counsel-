-- FIRE COUNSEL Ai: the 27 tables of the original Neon schema. They were made by
-- hand before this folder existed, so no migration created them and a new
-- installation could not be built from this repository. Taken from a structure
-- export of the live database of 22 December 2026 (no rows).
--
-- On a database that already has these tables every statement does nothing. The
-- five search indexes on them come with 003 and 010.
BEGIN;

-- The runner records this file before 002 would create the table.
CREATE TABLE IF NOT EXISTS schema_migrations (
  name text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT NOW()
);

-- pgvector, for material_chunks.embedding. Nothing fills that column yet.
CREATE EXTENSION IF NOT EXISTS vector;

-- Institutions and accounts ---------------------------------------------------

CREATE TABLE IF NOT EXISTS universities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(255) NOT NULL,
  short_name varchar(100),
  slug varchar(150) NOT NULL UNIQUE,
  country varchar(100) DEFAULT 'Nigeria',
  website text,
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT NOW(),
  updated_at timestamptz DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS faculties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  university_id uuid NOT NULL REFERENCES universities(id) ON DELETE CASCADE,
  name varchar(255) NOT NULL,
  created_at timestamptz DEFAULT NOW(),
  UNIQUE (university_id, name)
);

CREATE TABLE IF NOT EXISTS departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  faculty_id uuid NOT NULL REFERENCES faculties(id) ON DELETE CASCADE,
  name varchar(255) NOT NULL,
  created_at timestamptz DEFAULT NOW(),
  UNIQUE (faculty_id, name)
);

-- One row per Firebase account; passwords stay in Firebase.
CREATE TABLE IF NOT EXISTS app_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid varchar(255) NOT NULL UNIQUE,
  email varchar(255) NOT NULL UNIQUE,
  full_name varchar(255) NOT NULL,
  profile_photo_url text,
  phone_number varchar(50),
  account_status varchar(30) DEFAULT 'active' CHECK (account_status IN ('active', 'suspended', 'pending', 'disabled')),
  created_at timestamptz DEFAULT NOW(),
  updated_at timestamptz DEFAULT NOW(),
  last_login_at timestamptz
);

CREATE TABLE IF NOT EXISTS institution_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  university_id uuid NOT NULL REFERENCES universities(id) ON DELETE CASCADE,
  faculty_id uuid REFERENCES faculties(id) ON DELETE SET NULL,
  department_id uuid REFERENCES departments(id) ON DELETE SET NULL,
  student_number varchar(100),
  academic_level varchar(50),
  membership_status varchar(30) DEFAULT 'active' CHECK (membership_status IN ('active', 'pending', 'suspended', 'graduated')),
  joined_at timestamptz DEFAULT NOW(),
  UNIQUE (user_id, university_id)
);

-- Roles. The API does not read these four tables: administrators are recognised
-- by the Firebase claim admin: true.
CREATE TABLE IF NOT EXISTS roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(100) NOT NULL UNIQUE,
  description text,
  created_at timestamptz DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  permission_key varchar(150) NOT NULL UNIQUE,
  description text
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id uuid NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  university_id uuid REFERENCES universities(id) ON DELETE CASCADE,
  assigned_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  assigned_at timestamptz DEFAULT NOW(),
  UNIQUE (user_id, role_id, university_id)
);

-- Courses ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  university_id uuid NOT NULL REFERENCES universities(id) ON DELETE CASCADE,
  faculty_id uuid REFERENCES faculties(id) ON DELETE SET NULL,
  department_id uuid REFERENCES departments(id) ON DELETE SET NULL,
  course_code varchar(50),
  title varchar(255) NOT NULL,
  description text,
  academic_level varchar(50),
  semester varchar(50),
  academic_session varchar(50),
  is_published boolean DEFAULT false,
  created_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz DEFAULT NOW(),
  updated_at timestamptz DEFAULT NOW(),
  UNIQUE (university_id, course_code, academic_session)
);

CREATE TABLE IF NOT EXISTS course_enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  enrolled_at timestamptz DEFAULT NOW(),
  enrollment_status varchar(30) DEFAULT 'active' CHECK (enrollment_status IN ('active', 'completed', 'withdrawn')),
  UNIQUE (user_id, course_id)
);

CREATE TABLE IF NOT EXISTS course_topics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  parent_topic_id uuid REFERENCES course_topics(id) ON DELETE SET NULL,
  title varchar(255) NOT NULL,
  description text,
  topic_order integer DEFAULT 0,
  importance varchar(30) DEFAULT 'standard' CHECK (importance IN ('essential', 'supporting', 'advanced', 'standard')),
  is_published boolean DEFAULT false,
  created_at timestamptz DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS topic_learning_objectives (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  topic_id uuid NOT NULL REFERENCES course_topics(id) ON DELETE CASCADE,
  objective text NOT NULL,
  objective_order integer DEFAULT 0
);

-- Learning materials: one row per document, its text versions, and the passages
-- the search and the AI read. An uploader with materials cannot be deleted.
CREATE TABLE IF NOT EXISTS materials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  university_id uuid REFERENCES universities(id) ON DELETE CASCADE,
  course_id uuid REFERENCES courses(id) ON DELETE SET NULL,
  topic_id uuid REFERENCES course_topics(id) ON DELETE SET NULL,
  uploaded_by uuid NOT NULL REFERENCES app_users(id),
  title varchar(500) NOT NULL,
  description text,
  material_type varchar(50) NOT NULL CHECK (material_type IN ('lecture_note', 'textbook', 'handout', 'case_material', 'statute', 'past_question', 'marking_scheme', 'course_outline', 'model_answer', 'other')),
  source_category varchar(50) DEFAULT 'lecturer_material' CHECK (source_category IN ('lecturer_material', 'legal_authority', 'external_research', 'student_upload', 'platform_resource')),
  original_file_name text,
  file_storage_path text,
  file_mime_type varchar(150),
  file_size_bytes bigint,
  access_scope varchar(30) DEFAULT 'institution' CHECK (access_scope IN ('institution', 'platform', 'private')),
  approval_status varchar(30) DEFAULT 'pending' CHECK (approval_status IN ('pending', 'approved', 'rejected', 'archived')),
  publication_status varchar(30) DEFAULT 'draft' CHECK (publication_status IN ('draft', 'published', 'unpublished')),
  approved_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  published_at timestamptz,
  created_at timestamptz DEFAULT NOW(),
  updated_at timestamptz DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS material_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  material_id uuid NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
  version_number integer NOT NULL,
  file_storage_path text,
  extracted_text text,
  extraction_status varchar(30) DEFAULT 'pending' CHECK (extraction_status IN ('pending', 'processing', 'completed', 'failed')),
  uploaded_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz DEFAULT NOW(),
  UNIQUE (material_id, version_number)
);

CREATE TABLE IF NOT EXISTS material_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  material_id uuid NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
  version_id uuid REFERENCES material_versions(id) ON DELETE CASCADE,
  chunk_number integer NOT NULL,
  content text NOT NULL,
  page_number integer,
  section_heading text,
  token_count integer,
  embedding vector,
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT NOW(),
  UNIQUE (version_id, chunk_number)
);

-- Cases, statutes and past questions -------------------------------------------

CREATE TABLE IF NOT EXISTS legal_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_name varchar(500) NOT NULL,
  citation text,
  court varchar(255),
  jurisdiction varchar(150) DEFAULT 'Nigeria',
  year integer,
  subject_area varchar(150),
  material_facts text,
  legal_issues text,
  decision text,
  ratio_decidendi text,
  obiter_dicta text,
  full_judgment_url text,
  source_material_id uuid REFERENCES materials(id) ON DELETE SET NULL,
  verification_status varchar(30) DEFAULT 'unverified' CHECK (verification_status IN ('unverified', 'verified', 'disputed')),
  verified_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  verified_at timestamptz,
  created_at timestamptz DEFAULT NOW(),
  updated_at timestamptz DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS case_mnemonics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES legal_cases(id) ON DELETE CASCADE,
  mnemonic text NOT NULL,
  explanation text,
  created_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  is_verified boolean DEFAULT false,
  created_at timestamptz DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS case_memory_summaries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES legal_cases(id) ON DELETE CASCADE,
  full_summary text,
  revision_summary text,
  exam_ready_summary text,
  memory_trigger text,
  key_principle text,
  generated_by varchar(50) DEFAULT 'AI',
  review_status varchar(30) DEFAULT 'pending' CHECK (review_status IN ('pending', 'approved', 'rejected')),
  reviewed_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS statutes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title varchar(500) NOT NULL,
  short_title varchar(255),
  jurisdiction varchar(150) DEFAULT 'Nigeria',
  statute_number varchar(100),
  year integer,
  commencement_date date,
  amendment_status varchar(100),
  source_url text,
  source_material_id uuid REFERENCES materials(id) ON DELETE SET NULL,
  verification_status varchar(30) DEFAULT 'unverified' CHECK (verification_status IN ('unverified', 'verified', 'disputed')),
  created_at timestamptz DEFAULT NOW(),
  updated_at timestamptz DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS statute_sections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  statute_id uuid NOT NULL REFERENCES statutes(id) ON DELETE CASCADE,
  section_number varchar(100) NOT NULL,
  heading text,
  full_text text NOT NULL,
  simplified_explanation text,
  legal_effect text,
  amendment_note text,
  created_at timestamptz DEFAULT NOW(),
  UNIQUE (statute_id, section_number)
);

-- Links a material to one case or to one statute section, never to both.
CREATE TABLE IF NOT EXISTS material_authorities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  material_id uuid NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
  case_id uuid REFERENCES legal_cases(id) ON DELETE CASCADE,
  statute_section_id uuid REFERENCES statute_sections(id) ON DELETE CASCADE,
  reference_note text,
  created_at timestamptz DEFAULT NOW(),
  CHECK ((case_id IS NOT NULL AND statute_section_id IS NULL) OR (case_id IS NULL AND statute_section_id IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS past_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  university_id uuid REFERENCES universities(id) ON DELETE CASCADE,
  course_id uuid REFERENCES courses(id) ON DELETE SET NULL,
  uploaded_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  examination_year integer,
  semester varchar(50),
  question_number varchar(50),
  question_text text NOT NULL,
  marks numeric(7,2),
  examination_duration_minutes integer,
  source_material_id uuid REFERENCES materials(id) ON DELETE SET NULL,
  provenance varchar(30) DEFAULT 'verified_past_question' CHECK (provenance IN ('verified_past_question', 'AI_practice', 'AI_prediction', 'lecturer_created')),
  verification_status varchar(30) DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'rejected')),
  created_at timestamptz DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS question_topic_links (
  question_id uuid NOT NULL REFERENCES past_questions(id) ON DELETE CASCADE,
  topic_id uuid NOT NULL REFERENCES course_topics(id) ON DELETE CASCADE,
  PRIMARY KEY (question_id, topic_id)
);

CREATE TABLE IF NOT EXISTS marking_rubrics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid REFERENCES courses(id) ON DELETE CASCADE,
  question_id uuid REFERENCES past_questions(id) ON DELETE CASCADE,
  title varchar(255) NOT NULL,
  total_marks numeric(7,2),
  instructions text,
  created_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS marking_criteria (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rubric_id uuid NOT NULL REFERENCES marking_rubrics(id) ON DELETE CASCADE,
  criterion varchar(255) NOT NULL,
  description text,
  marks_available numeric(7,2) NOT NULL,
  criterion_order integer DEFAULT 0
);

-- A student's private case cards.
CREATE TABLE IF NOT EXISTS student_flash_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  case_id uuid REFERENCES legal_cases(id) ON DELETE SET NULL,
  custom_case_name varchar(500),
  citation text,
  memory_trigger text,
  facts_summary text,
  legal_principle text,
  exam_ready_statement text,
  personal_notes text,
  mastery_level integer DEFAULT 0 CHECK (mastery_level BETWEEN 0 AND 5),
  next_review_at timestamptz,
  created_at timestamptz DEFAULT NOW(),
  updated_at timestamptz DEFAULT NOW()
);

COMMIT;
