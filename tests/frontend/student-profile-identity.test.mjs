import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "../..");
const read = (p) => readFileSync(resolve(root, p), "utf8");

// One Fire Counsel identity for the signed-in student: the profile they set wins
// over Google, Google stands in until they set one, and that same profile has to
// reach the dashboard, the shell and Fire Counsel Social.

test("the student profile overrides Google and Google stands in when it is unset", () => {
  const api = read("student-workspace/src/lib/api.ts");

  // The mapping takes the Google account as a fallback, never as the primary name.
  assert.match(api, /export function mapUnifiedUserToProfile\(payload: UnifiedProfileResponse, google: GoogleAccountIdentity = \{\}\)/);
  assert.match(api, /const storedName = cleanName\(p\.preferred_name\) \|\| cleanName\(p\.full_name\)/);
  assert.match(api, /\/\/ Everything the profile holds, in the order the student set it\./);
  assert.match(api, /storedName && storedName !== 'New Fire Counsel student'[\s\S]*?\? storedName[\s\S]*?: \(googleName \|\| cleanName\(emailUsername\)/);
  // A photo the student set wins; otherwise their Google photo is kept.
  assert.match(api, /avatarUrl: storedAvatar \|\| safeGooglePhotoUrl\(google\.photoURL\) \|\| null/);
  assert.match(api, /url\.hostname\.endsWith\('\.googleusercontent\.com'\)/);
  assert.doesNotMatch(api, /\|\| 'Law Student'\)/, "no placeholder person shadows the owner's name");

  // Both boot paths resolve the identity the same way, from the live session.
  const googleReads = api.match(/mapUnifiedUserToProfile\(payload, googleIdentityFor\(currentFirebaseUser\(\)\)\)/g) || [];
  assert.equal(googleReads.length, 2, "profile load and profile save share one identity rule");
});

test("the Google account read covers the session user and its linked provider", () => {
  const fb = read("student-workspace/src/lib/firebase.ts");
  assert.match(fb, /export function googleIdentityFor\(user: FirebaseUser \| null\): GoogleAccountIdentity/);
  assert.match(fb, /providerId === 'google\.com'/);
  assert.match(fb, /user\?\.displayName \|\| linked\?\.displayName/);
  assert.match(fb, /user\?\.photoURL \|\| linked\?\.photoURL/);
});

test("no dashboard, shell or social surface carries a fixed demo student", () => {
  const files = [
    "student-workspace/src/components/OverviewPage.tsx",
    "student-workspace/src/components/WorkspaceShell.tsx",
    "student-workspace/src/components/SettingsPage.tsx",
    "student-workspace/src/components/social/SocialPage.tsx",
    "student-workspace/src/lib/api.ts",
  ];
  for (const file of files) {
    const source = read(file);
    // An image filename is not an identity. The shipped Settings page imports a
    // bundled avatar file as its empty-photo fallback; what must never appear is
    // a student's name rendered as text or used as a stand-in for the profile.
    const identityText = source
      .replace(/['"][^'"]*\.(?:jpg|jpeg|png|webp|svg|gif)['"]/gi, "")
      .replace(/\bdefaultAvatar\b/g, "");
    assert.doesNotMatch(identityText, /Hillary|Chioma|Ada Nwosu/, `${file} names no seeded student`);
  }

  const overview = read("student-workspace/src/components/OverviewPage.tsx");
  assert.match(overview, /const displayName = \(user\.fullName \|\| user\.username \|\| user\.email\?\.split\('@'\)\[0\] \|\| 'Student'\)\.trim\(\)/);
  assert.match(overview, /\{copy\.overviewGreetingPrefix\} <span className="text-\[#FF8C1A\]">\{displayName\}<\/span>/);
});

test("Fire Counsel Social shows the same student profile", () => {
  const logic = read("student-workspace/src/shared/socialLogic.ts");
  assert.match(logic, /export function studentProfileToSocialProfile\(user: \{/);
  assert.match(logic, /displayName: user\.fullName/);
  assert.match(logic, /institution: user\.institution \|\| ''/);
  assert.match(logic, /isPseudo: false/);

  const social = read("student-workspace/src/components/social/SocialPage.tsx");
  assert.match(social, /import \{[^}]*studentProfileToSocialProfile[^}]*\} from '\.\.\/\.\.\/shared\/socialLogic\.ts'/);
  assert.match(social, /const meProfile: SocialProfile = boot\?\.me \?\? boot\?\.profiles\.find\(\(p\) => p\.id === user\.id\) \?\? studentProfileToSocialProfile\(user\);/);

  // Social lives inside the authenticated workspace; the retired /social.html
  // destination must not be linked from the workspace any more.
  for (const file of ["student-workspace/src/components/social/SocialPage.tsx", "student-workspace/src/components/OverviewPage.tsx", "student-workspace/src/components/WorkspaceShell.tsx"]) {
    assert.doesNotMatch(read(file), /social\.html/, `${file} no longer links the retired page`);
  }
});

test("the backend resolves one identity and pushes it into the social row", () => {
  const identity = read("backend/src/services/studentIdentity.js");
  assert.match(identity, /export function hasChosenName\(appUser\)/);
  assert.match(identity, /export function resolveStudentName\(\{ appUser, googleName = "", email = "" \} = \{\}\)/);
  // Student-set name first, live Google name only while none was chosen.
  assert.match(identity, /if \(hasChosenName\(appUser\)\) return storedPreferred \|\| storedFull \|\| liveGoogle \|\| emailLocal;/);
  assert.match(identity, /return liveGoogle \|\| storedPreferred \|\| storedFull \|\| emailLocal;/);
  assert.match(identity, /export function resolveStudentAvatar/);
  assert.match(identity, /row that predates this rule/);

  const unified = read("backend/src/services/unifiedUsers.js");
  assert.match(unified, /nameChosenByUser = false/);
  assert.match(unified, /const displayName = resolveStudentName\(\{ appUser, googleName, email: safeEmail \}\);/);
  // The social row follows the unified profile instead of keeping a stale name.
  assert.match(unified, /display_name = CASE WHEN EXCLUDED\.display_name <> '' THEN EXCLUDED\.display_name ELSE fc_social\.profiles\.display_name END/);
  assert.match(unified, /avatar_url = COALESCE\(EXCLUDED\.avatar_url, fc_social\.profiles\.avatar_url\)/);
  assert.doesNotMatch(unified, /display_name = COALESCE\(NULLIF\(fc_social\.profiles\.display_name, ''\), EXCLUDED\.display_name\)/);
  assert.match(unified, /nameSetByUser: hasChosenName\(appUser\)/);
  assert.match(unified, /Google name copied now keeps following Google later/);

  const accounts = read("backend/src/services/studentAccounts.js");
  assert.match(accounts, /'\{nameSource\}', '"student"'::jsonb/, "completing registration makes the name the student's own");

  const socialRoute = read("backend/src/routes/social.js");
  assert.match(socialRoute, /const renaming = submittedName !== undefined && submittedName !== clean\(current\.fullName, 120\);/);
  assert.match(socialRoute, /if \(effectiveName !== undefined\) \{[\s\S]*?nameChosenByUser: true/);
  const unifiedRoute = read("backend/src/routes/unifiedStudent.js");
  assert.match(unifiedRoute, /const nameChanged = submittedName !== undefined \|\| submittedPreferred !== undefined;/);
  // A name save AND a photo save re-run the unified identity sync, so the social
  // row can never keep a stale name or a stale face.
  assert.match(unifiedRoute, /if \(identityTouched\) \{[\s\S]*?nameChosenByUser: nameChanged/);
  assert.match(unifiedRoute, /avatarUrl !== undefined/, "a photo save counts as an identity change");
  const profileRoute = read("backend/src/routes/studentProfile.js");
  assert.match(profileRoute, /async function pushUnifiedIdentity\(req, identity, name\)/);
  assert.match(profileRoute, /UPDATE app_users SET avatar_url = COALESCE\(NULLIF\(avatar_url, ''\), \$2\) WHERE firebase_uid = \$1/, "the Google photo is adopted until the student sets one");
});
