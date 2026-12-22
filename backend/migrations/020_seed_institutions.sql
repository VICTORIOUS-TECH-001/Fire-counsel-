-- 020_seed_institutions.sql — starter institution directory (Phase 3).
-- Curated from real institutions only. Every row records its source in
-- institution_sources; a listing is NOT a partnership or endorsement.
-- verification_status 'verified' is set only where a retrieved source directly
-- confirms the record (the directory list, or an official faculty page); all
-- other rows ship as 'pending' for curator review in the SAS portal. Law
-- programme status is 'confirmed' only where an official page states the exact
-- degree (University of Lagos LL.B.); everything else is 'unconfirmed' — never
-- guessed. ON CONFLICT DO NOTHING keeps this migration idempotent and never
-- overwrites a record an admin has since improved.

BEGIN;

INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'University of Lagos', 'UNILAG', 'UNILAG', 'university', 'federal', 'Lagos', 'Lagos',
       'https://unilag.edu.ng', 'Bachelor of Laws (LL.B.)', 'confirmed', 'https://law.unilag.edu.ng/',
       'verified', 'https://law.unilag.edu.ng/', NOW(),
       lower(btrim(regexp_replace('University of Lagos', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('University of Lagos', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('University of Lagos', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('University of Lagos', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'law_programme', 'https://law.unilag.edu.ng/', NOW(), 'verified',
       'Official Faculty of Law page states the LL.B. degree programme (faculty established 1962).'
  FROM universities u WHERE u.slug = 'university-of-lagos'
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'University of Ibadan', 'UI', 'UI', 'university', 'federal', 'Oyo', 'Ibadan',
       'https://www.ui.edu.ng', NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('University of Ibadan', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('University of Ibadan', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('University of Ibadan', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('University of Ibadan', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'University of Nigeria, Nsukka', 'UNN', 'UNN', 'university', 'federal', 'Enugu', 'Nsukka',
       'https://unn.edu.ng', NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('University of Nigeria, Nsukka', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('University of Nigeria, Nsukka', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('University of Nigeria, Nsukka', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('University of Nigeria, Nsukka', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'Obafemi Awolowo University', 'OAU', 'OAU', 'university', 'federal', 'Osun', 'Ile-Ife',
       'https://oauife.edu.ng', NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('Obafemi Awolowo University', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('Obafemi Awolowo University', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('Obafemi Awolowo University', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('Obafemi Awolowo University', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'Ahmadu Bello University', 'ABU Zaria', 'ABU', 'university', 'federal', 'Kaduna', 'Zaria',
       'https://abu.edu.ng', NULL, 'unconfirmed', NULL,
       'verified', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(),
       lower(btrim(regexp_replace('Ahmadu Bello University', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('Ahmadu Bello University', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('Ahmadu Bello University', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('Ahmadu Bello University', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'University of Benin', 'UNIBEN', 'UNIBEN', 'university', 'federal', 'Edo', 'Benin City',
       'https://www.uniben.edu', NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('University of Benin', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('University of Benin', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('University of Benin', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('University of Benin', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'University of Ilorin', 'UNILORIN', 'UNILORIN', 'university', 'federal', 'Kwara', 'Ilorin',
       'https://www.unilorin.edu.ng', NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('University of Ilorin', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('University of Ilorin', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('University of Ilorin', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('University of Ilorin', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'University of Port Harcourt', 'UNIPORT', 'UNIPORT', 'university', 'federal', 'Rivers', 'Port Harcourt',
       'https://uniport.edu.ng', NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('University of Port Harcourt', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('University of Port Harcourt', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('University of Port Harcourt', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('University of Port Harcourt', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'Nnamdi Azikiwe University', 'UNIZIK', 'UNIZIK', 'university', 'federal', 'Anambra', 'Awka',
       'https://unizik.edu.ng', NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('Nnamdi Azikiwe University', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('Nnamdi Azikiwe University', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('Nnamdi Azikiwe University', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('Nnamdi Azikiwe University', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'University of Jos', 'UNIJOS', 'UNIJOS', 'university', 'federal', 'Plateau', 'Jos',
       'https://www.unijos.edu.ng', NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('University of Jos', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('University of Jos', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('University of Jos', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('University of Jos', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'University of Calabar', 'UNICAL', 'UNICAL', 'university', 'federal', 'Cross River', 'Calabar',
       'https://www.unical.edu.ng', NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('University of Calabar', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('University of Calabar', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('University of Calabar', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('University of Calabar', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'University of Maiduguri', 'UNIMAID', 'UNIMAID', 'university', 'federal', 'Borno', 'Maiduguri',
       'https://www.unimaid.edu.ng', NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('University of Maiduguri', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('University of Maiduguri', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('University of Maiduguri', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('University of Maiduguri', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'Bayero University Kano', 'BUK', 'BUK', 'university', 'federal', 'Kano', 'Kano',
       'https://www.buk.edu.ng', NULL, 'unconfirmed', NULL,
       'verified', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(),
       lower(btrim(regexp_replace('Bayero University Kano', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('Bayero University Kano', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('Bayero University Kano', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('Bayero University Kano', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'Abubakar Tafawa Balewa University', 'ATBU', 'ATBU', 'university', 'federal', 'Bauchi', 'Bauchi',
       NULL, NULL, 'unconfirmed', NULL,
       'verified', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(),
       lower(btrim(regexp_replace('Abubakar Tafawa Balewa University', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('Abubakar Tafawa Balewa University', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('Abubakar Tafawa Balewa University', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('Abubakar Tafawa Balewa University', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'Federal University of Technology, Minna', 'FUTMINNA', 'FUTMINNA', 'university', 'federal', 'Niger', 'Minna',
       'https://futminna.edu.ng', NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('Federal University of Technology, Minna', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('Federal University of Technology, Minna', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('Federal University of Technology, Minna', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('Federal University of Technology, Minna', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'Federal University of Technology, Akure', 'FUTA', 'FUTA', 'university', 'federal', 'Ondo', 'Akure',
       'https://futa.edu.ng', NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('Federal University of Technology, Akure', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('Federal University of Technology, Akure', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('Federal University of Technology, Akure', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('Federal University of Technology, Akure', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'Alex Ekwueme Federal University Ndufu-Alike', 'AE-FUNAI', 'AE-FUNAI', 'university', 'federal', 'Ebonyi', 'Ikwo',
       NULL, NULL, 'unconfirmed', NULL,
       'verified', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(),
       lower(btrim(regexp_replace('Alex Ekwueme Federal University Ndufu-Alike', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('Alex Ekwueme Federal University Ndufu-Alike', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('Alex Ekwueme Federal University Ndufu-Alike', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('Alex Ekwueme Federal University Ndufu-Alike', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'Federal University Dutse', 'FUD Dutse', 'FUD', 'university', 'federal', 'Jigawa', 'Dutse',
       NULL, NULL, 'unconfirmed', NULL,
       'verified', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(),
       lower(btrim(regexp_replace('Federal University Dutse', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('Federal University Dutse', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('Federal University Dutse', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('Federal University Dutse', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'Federal University, Lokoja', 'FULOKOJA', 'FULOKOJA', 'university', 'federal', 'Kogi', 'Lokoja',
       NULL, NULL, 'unconfirmed', NULL,
       'verified', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(),
       lower(btrim(regexp_replace('Federal University, Lokoja', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('Federal University, Lokoja', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('Federal University, Lokoja', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('Federal University, Lokoja', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'University of Abuja', 'UNIABUJA', 'UNIABUJA', 'university', 'federal', 'Federal Capital Territory', 'Abuja',
       'https://uniabuja.edu.ng', NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('University of Abuja', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('University of Abuja', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('University of Abuja', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('University of Abuja', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'Lagos State University', 'LASU', 'LASU', 'university', 'state', 'Lagos', 'Ojo',
       'https://www.lasu.edu.ng', NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('Lagos State University', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('Lagos State University', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('Lagos State University', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('Lagos State University', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'Ambrose Alli University', 'AAU Ekpoma', 'AAU', 'university', 'state', 'Edo', 'Ekpoma',
       NULL, NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('Ambrose Alli University', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('Ambrose Alli University', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('Ambrose Alli University', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('Ambrose Alli University', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'Olabisi Onabanjo University', 'OOU', 'OOU', 'university', 'state', 'Ogun', 'Ago-Iwoye',
       'https://oou.edu.ng', NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('Olabisi Onabanjo University', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('Olabisi Onabanjo University', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('Olabisi Onabanjo University', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('Olabisi Onabanjo University', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'Enugu State University of Science and Technology', 'ESUT', 'ESUT', 'university', 'state', 'Enugu', 'Enugu',
       'https://www.esut.edu.ng', NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('Enugu State University of Science and Technology', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('Enugu State University of Science and Technology', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('Enugu State University of Science and Technology', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('Enugu State University of Science and Technology', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'Rivers State University', 'RSUST', 'RSU', 'university', 'state', 'Rivers', 'Port Harcourt',
       NULL, NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('Rivers State University', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('Rivers State University', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('Rivers State University', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('Rivers State University', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'Chukwuemeka Odumegwu Ojukwu University', 'COOU', 'COOU', 'university', 'state', 'Anambra', 'Igbariam',
       'https://www.coou.edu.ng', NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('Chukwuemeka Odumegwu Ojukwu University', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('Chukwuemeka Odumegwu Ojukwu University', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('Chukwuemeka Odumegwu Ojukwu University', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('Chukwuemeka Odumegwu Ojukwu University', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'Delta State University', 'DELSU', 'DELSU', 'university', 'state', 'Delta', 'Abraka',
       'https://delsu.edu.ng', NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('Delta State University', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('Delta State University', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('Delta State University', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('Delta State University', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'Abia State University', 'ABSU', 'ABSU', 'university', 'state', 'Abia', 'Uturu',
       'https://abiastateuniversity.edu.ng', NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('Abia State University', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('Abia State University', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('Abia State University', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('Abia State University', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'Ebonyi State University', 'EBSU', 'EBSU', 'university', 'state', 'Ebonyi', 'Abakaliki',
       'https://ebsu.edu.ng', NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('Ebonyi State University', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('Ebonyi State University', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('Ebonyi State University', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('Ebonyi State University', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'Kogi State University', 'KSU Anyigba', 'KSU', 'university', 'state', 'Kogi', 'Anyigba',
       NULL, NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('Kogi State University', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('Kogi State University', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('Kogi State University', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('Kogi State University', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'Kaduna State University', 'KASU', 'KASU', 'university', 'state', 'Kaduna', 'Kaduna',
       'https://kasu.edu.ng', NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('Kaduna State University', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('Kaduna State University', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('Kaduna State University', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('Kaduna State University', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'Kano State University of Science and Technology', 'KUST Wudil', 'KUST', 'university', 'state', 'Kano', 'Wudil',
       NULL, NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('Kano State University of Science and Technology', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('Kano State University of Science and Technology', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('Kano State University of Science and Technology', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('Kano State University of Science and Technology', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'Covenant University', 'CU', 'CU', 'university', 'private', 'Ogun', 'Ota',
       'https://covenantuniversity.edu.ng', NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('Covenant University', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('Covenant University', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('Covenant University', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('Covenant University', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'Babcock University', 'BU', 'BU', 'university', 'private', 'Ogun', 'Ilishan-Remo',
       'https://www.babcock.edu.ng', NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('Babcock University', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('Babcock University', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('Babcock University', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('Babcock University', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'Afe Babalola University', 'ABUAD', 'ABUAD', 'university', 'private', 'Ekiti', 'Ado-Ekiti',
       'https://www.abuad.edu.ng', NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('Afe Babalola University', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('Afe Babalola University', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('Afe Babalola University', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('Afe Babalola University', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;
INSERT INTO universities (name, common_name, abbreviation, institution_type, ownership_type, state, city,
                          website, law_programme_name, law_programme_status, law_faculty_url,
                          verification_status, verification_source, last_verified_at, normalised_name, slug, is_active)
SELECT 'Nile University of Nigeria', 'Nile Uni', 'NUN', 'university', 'private', 'Federal Capital Territory', 'Abuja',
       NULL, NULL, 'unconfirmed', NULL,
       'pending', NULL, NULL,
       lower(btrim(regexp_replace('Nile University of Nigeria', '[^a-zA-Z0-9]+', ' ', 'g'))),
       lower(btrim(regexp_replace('Nile University of Nigeria', '[^a-zA-Z0-9]+', '-', 'g'), '-')), true
WHERE NOT EXISTS (SELECT 1 FROM universities u WHERE u.normalised_name = lower(btrim(regexp_replace('Nile University of Nigeria', '[^a-zA-Z0-9]+', ' ', 'g'))))
ON CONFLICT DO NOTHING;
INSERT INTO institution_sources (university_id, claim, source_url, retrieved_at, verification_status, notes)
SELECT u.id, 'name', 'https://en.wikipedia.org/wiki/List_of_universities_in_Nigeria', NOW(), 'verified', 'Starter directory import: official name, state and ownership as listed by the shared list source.'
  FROM universities u
 WHERE u.slug = lower(btrim(regexp_replace('Nile University of Nigeria', '[^a-zA-Z0-9]+', '-', 'g'), '-'))
ON CONFLICT DO NOTHING;

COMMIT;
