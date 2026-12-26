import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "../..");
const read = path => readFileSync(resolve(root, path), "utf8");

const settings = read("student-workspace/src/components/SettingsPage.tsx");
const photos = read("student-workspace/src/lib/profilePhoto.ts");
const api = read("student-workspace/src/lib/api.ts");
const backend = read("backend/src/routes/unifiedStudent.js");

test("the dashboard Profile tab is the Student Profile card page with the mockup layout", () => {
  assert.match(settings, /Student Profile/, "the page heading matches the mockup");
  assert.match(settings, /Manage your student information and profile picture\./);
  assert.match(settings, /Edit Your Information/, "the edit card matches the mockup");
  assert.match(settings, /Account Security/, "the account security row matches the mockup");
  assert.match(settings, /Keep your account safe/);
  assert.match(settings, /Change Photo/, "the summary card carries the Change Photo button");
  assert.match(settings, /Change Password/, "the account security row carries the Change Password button");
  assert.match(settings, /Full Name/);
  assert.match(settings, /Academic Level/);
  assert.match(settings, /Institution/);
  assert.match(settings, /Phone Number/);
  assert.match(settings, /Local Government/);
  assert.match(settings, /State of Origin/);
  assert.match(settings, /Faculty \/ Department/);
  assert.match(settings, /JusticeSigil/, "the heading carries the orange scales-of-justice ornament");
});

test("the profile card ships the bundled student avatar as the empty-photo fallback", () => {
  assert.ok(existsSync(resolve(root, "student-workspace/src/assets/images/avatar_student_hillary.jpg")), "the avatar asset exists");
  assert.match(settings, /avatar_student_hillary\.jpg/, "SettingsPage imports the bundled avatar");
  assert.match(settings, /user\.avatarUrl \|\| defaultAvatar/, "a stored photo wins over the bundled fallback");
});

test("Change Photo posts the cropped photo to the profile API and stores it on the unified profile", () => {
  assert.match(photos, /cropToSquareJpeg/, "photos are center-cropped to a square before upload");
  assert.match(api, /export async function uploadStudentPhoto\(image: Blob\)/, "the photo goes to Fire Counsel's own API");
  assert.match(api, /\/api\/v1\/student\/photo/, "the endpoint is /api/v1/student/photo");
  assert.match(photos, /uploadStudentPhoto\(blob\)/, "the cropped bytes are what is uploaded");
  assert.match(photos, /updateStudentProfile\(\{ avatarUrl: url \}\)/, "the photo URL is saved on the Neon profile row");
  assert.match(photos, /photoRouteMissing/, "an older server without the photo route still saves a photo");
  assert.match(photos, /firebase\/storage/, "the Firebase Storage upload remains as the fallback");
  assert.match(photos, /users\/\$\{fbUser\.uid\}\/profile-photo\.jpg/, "each student owns exactly one photo object");
  const rules = read("firebase/storage.rules");
  assert.match(rules, /match \/users\/\{uid\}\/profile-photo\.jpg/, "Storage rules allow the owner to write only their own photo");
  assert.match(rules, /request\.auth\.uid == uid/, "the upload path is bound to the signed-in uid");
  assert.match(backend, /router\.post\("\/photo"/, "the API stores the photo itself");
  assert.match(backend, /saveStudentAvatar/, "the bytes are sniffed, capped and stored in Neon");
});

test("a photo is served from this origin so nothing depends on a reachable third party", () => {
  const app = read("backend/src/app.js");
  const studentPhotos = read("backend/src/services/studentPhotos.js");
  assert.match(app, /app\.get\("\/media\/avatar\/:file"/, "the avatar is served by Fire Counsel");
  assert.match(studentPhotos, /Cache-Control"?,\s*"public, max-age=31536000, immutable/, "a served photo may be cached for good");
  assert.match(studentPhotos, /MAX_AVATAR_BYTES = 2 \* 1024 \* 1024/, "photos are capped at 2 MB");
  assert.match(studentPhotos, /avatarMimeType/, "the real image type is sniffed from the bytes");
});

test("Change Password reauthenticates the Firebase session instead of a fake button", () => {
  assert.match(settings, /ChangePasswordDialog/, "the dialog is wired to the button");
  const passwordChange = read("student-workspace/src/lib/passwordChange.ts");
  assert.match(passwordChange, /reauthenticateWithCredential/, "the current password is verified first");
  assert.match(passwordChange, /updatePassword/, "Firebase owns the credential change");
  assert.match(passwordChange, /Google manages the password/, "Google-only accounts are told where their password lives");
});

test("the profile card edits phone, origin and faculty through the unified profile API", () => {
  assert.match(api, /phone\?: string \| null/, "the workspace profile type carries the phone");
  assert.match(api, /stateOfOrigin\?: string \| null/, "the workspace profile type carries the state");
  assert.match(api, /localGovernmentArea\?: string \| null/, "the workspace profile type carries the LGA");
  assert.match(api, /\/api\/v1\/profile\/geo/, "states and LGAs come from the server list");
  assert.match(api, /\/api\/v1\/profile\/institutions/, "the institution select uses the searchable directory");
  assert.match(api, /\/api\/v1\/profile\/registration/, "origin and membership go through the validated registration endpoint");
  assert.match(api, /browserInstallation/, "profile endpoints send the browser installation marker");
  assert.match(backend, /resolvePhoneInput/, "the server validates the phone");
  assert.match(backend, /resolveOriginInput/, "the server validates the state + LGA pair");
  assert.match(backend, /resolveAvatarInput/, "the server accepts only https photo URLs");
  assert.match(backend, /avatar_url/, "the photo URL is stored on app_users");
});

test("the profile page is centered and no longer carries the workspace governance card", () => {
  assert.match(settings, /max-w-5xl mx-auto/, "the profile column is centered in the workspace instead of hugging the left edge");
  assert.match(settings, /flex flex-col items-center gap-5 text-center/, "the summary card stacks its photo, name and details centered at every width");
  assert.doesNotMatch(settings, /Workspace Governance/, "the governance card was removed from the profile page");
  assert.doesNotMatch(settings, /Unified Fire Counsel AI/, "the AI/Neon status card was removed with it");
});

test("the Student Profile card saves name, level, institution, state, phone and faculty in one request", () => {
  assert.match(settings, /const patch: StudentProfilePatch/, "the card builds one patch");
  assert.match(settings, /updateStudentProfile\(patch\)/, "the whole card is saved in one request");
  assert.match(settings, /patch\.institutionId = institutionChoice/, "a chosen institution goes to the profile API");
  assert.match(settings, /patch\.institutionRequest = request/, "an institution that is not listed is a request");
  assert.match(settings, /patch\.stateOfOrigin/, "state of origin is saved with the same request");
  assert.match(settings, /describeSaveError\(err, 'Unable to save profile\.'\)/, "a failed save shows the reason");
  assert.doesNotMatch(settings, /saveStudentRegistration/, "the card no longer needs the installation-bound registration call");
  assert.match(api, /institutionId\?: string/, "the profile patch type carries the institution");
  assert.match(api, /stateOfOrigin\?: string/, "the profile patch type carries the state");
  assert.match(backend, /resolveInstitutionInput/, "the server validates the institution");
  assert.match(backend, /applyRegistration\(db, \{ uid: req\.user\.uid, input: registrationPatch \}\)/, "registration fields use the shared validated writer");
  assert.match(backend, /validateFaculty\(body\.faculty\)/, "an empty Faculty box is stored as NULL, not an empty string");
});

test("the social profile editor stores what it shows", () => {
  const view = read("student-workspace/src/components/social/MessagesProfile.tsx");
  const social = read("backend/src/routes/social.js");
  assert.match(view, /onPhotoChange/, "the social profile can change the photo");
  assert.match(view, /Display name/, "the social profile can change the name");
  assert.match(view, /setSaveError\(err instanceof Error/, "a refused save is shown, not swallowed");
  assert.match(view, /nextName !== profile\.displayName/, "only an edited name is sent, so a re-save never rewrites the profile name");
  assert.match(social, /faculty, role_label, website, skills, interests, achievements, privacy/, "every edited field is written");
  assert.match(social, /roleLabel: p\.role_label/, "and returned to the client");
  assert.match(social, /achievements: strList\(p\.achievements\)/);
  assert.match(social, /privacy: normalizePrivacy\(p\.privacy\)/);
  assert.match(social, /createdAt,/, "the profile carries its real joined date");
});

test("the dashboard Firebase app carries the storage bucket so Change Photo can upload", () => {
  const firebase = read("student-workspace/src/lib/firebase.ts");
  assert.match(firebase, /storageBucket:/, "initializeApp names a bucket, so getStorage() finds a default bucket");
  assert.match(firebase, /fire-counsel\.firebasestorage\.app/, "the bucket matches /firebase/firebase-config.mjs");
  assert.match(photos, /getStorage\(undefined, FIREBASE_STORAGE_BUCKET\)/, "the fallback upload names the bucket explicitly");
});
