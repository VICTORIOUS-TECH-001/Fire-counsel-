import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { resolve } from "node:path";
import test from "node:test";
import vm from "node:vm";

const root = resolve(import.meta.dirname, "../..");

/** Load the real TypeScript client with its browser/API imports replaced by stubs. */
function loadClient(fetchImpl = async () => { throw new Error("unexpected fetch"); }, googleUser = null) {
  let source = readFileSync(resolve(root, "student-workspace/src/lib/api.ts"), "utf8");
  source = stripTypeScriptTypes(source, { mode: "strip" });
  source = source.replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, "");
  source = source.replace(/^export\s+/gm, "");
  source += "\nglobalThis.client = { mapUnifiedUserToProfile, loadCurrentStudentProfile, safeGooglePhotoUrl };";
  const context = {
    console,
    Headers,
    FormData,
    Response,
    URL,
    URLSearchParams,
    fetch: fetchImpl,
    currentIdToken: async () => "test-token",
    currentFirebaseUser: () => googleUser,
    googleIdentityFor: (user) => ({
      displayName: String(user?.displayName || user?.providerData?.find((p) => p.providerId === "google.com")?.displayName || "").trim(),
      photoURL: String(user?.photoURL || user?.providerData?.find((p) => p.providerId === "google.com")?.photoURL || "").trim()
    }),
    FIRE_COUNSEL_URL: "",
    fireCounselSignInUrl: () => "",
    signOutOfGoogle: async () => {},
    window: {}
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  return context.client;
}

test("the dashboard maps the legacy raw Neon profile without reading a missing user", () => {
  const { mapUnifiedUserToProfile } = loadClient();
  const profile = mapUnifiedUserToProfile({
    uid: "student-1",
    profile: {
      firebase_uid: "student-1",
      email: "ada@example.invalid",
      full_name: "Ada Nwosu",
      preferred_name: "Ada",
      username: "adanwosu",
      academic_level: "300 Level",
      institution_name: "Delta Test University",
      fire_counsel_student_id: "FC-2026-AB12CD34"
    },
    registration: { completed: false }
  });
  assert.equal(profile.id, "student-1");
  assert.equal(profile.fullName, "Ada");
  assert.equal(profile.username, "adanwosu");
  assert.equal(profile.role, "student");
  assert.equal(profile.academicLevel, "300 Level");
  assert.equal(profile.institution, "Delta Test University");
  assert.equal(profile.studentNumber, "FC-2026-AB12CD34");
});

test("the dashboard maps the normalized user returned by the repaired Neon route", () => {
  const { mapUnifiedUserToProfile } = loadClient();
  const profile = mapUnifiedUserToProfile({
    user: {
      id: "student-1",
      firebaseUid: "student-1",
      email: "ada@example.invalid",
      fullName: "Ada Nwosu",
      username: "adanwosu",
      role: "admin",
      academicLevel: "400 Level",
      institution: "Delta Test University",
      bio: "Contract law student"
    },
    profile: { full_name: "Ada Nwosu" },
    registration: { completed: true, fireCounselStudentId: "FC-2026-AB12CD34" }
  });
  assert.equal(profile.role, "admin");
  assert.equal(profile.academicLevel, "400 Level");
  assert.equal(profile.bio, "Contract law student");
  assert.equal(profile.studentNumber, "FC-2026-AB12CD34");
});

test("a completion flag with missing required fields never opens the dashboard", async () => {
  const payload = {
    user: {
      id: "student-1", firebaseUid: "student-1", email: "ada@example.invalid",
      fullName: "Ada Nwosu", username: "adanwosu", role: "student",
      academicLevel: "300 Level", bio: "", avatarUrl: null
    },
    profile: { full_name: "Ada Nwosu" },
    registration: { completed: true, missing: ["faculty"] }
  };
  const client = loadClient(async () => new Response(JSON.stringify({ data: payload }), {
    status: 200, headers: { "Content-Type": "application/json" }
  }));
  const result = await client.loadCurrentStudentProfile();
  assert.equal(result.registrationCompleted, false);

  payload.registration.missing = [];
  const complete = await client.loadCurrentStudentProfile();
  assert.equal(complete.registrationCompleted, true);
});

test("the student profile overrides Google, and Google stands in when nothing was set", async () => {
  const google = {
    displayName: "Google Owner Name",
    photoURL: "https://lh3.googleusercontent.com/a/ACg8ocTestPhoto"
  };

  // A name set in Fire Counsel wins over the Google account, and so does a photo.
  const withProfile = loadClient(async () => new Response(JSON.stringify({ data: {
    user: { id: "s1", firebaseUid: "s1", email: "owner@example.invalid", fullName: "Mmaka Hillary", username: "hillary", role: "student", avatarUrl: "https://cdn.example.invalid/me.png" },
    profile: { full_name: "Mmaka Hillary", preferred_name: "Hillary" },
    registration: { completed: true, missing: [] }
  } }), { status: 200, headers: { "Content-Type": "application/json" } }), google);
  const owner = await withProfile.loadCurrentStudentProfile();
  assert.equal(owner.user.fullName, "Hillary", "the profile the student set is the identity shown");
  assert.equal(owner.user.avatarUrl, "https://cdn.example.invalid/me.png");

  // No profile name yet: the Google account is the profile, name and photo both.
  const bare = loadClient(async () => new Response(JSON.stringify({ data: {
    uid: "s2",
    profile: { email: "owner@example.invalid" },
    registration: { completed: false }
  } }), { status: 200, headers: { "Content-Type": "application/json" } }), google);
  const fromGoogle = await bare.loadCurrentStudentProfile();
  assert.equal(fromGoogle.user.fullName, "Google Owner Name");
  assert.equal(fromGoogle.user.avatarUrl, "https://lh3.googleusercontent.com/a/ACg8ocTestPhoto");

  // Without either, the account email identifies the owner — never a demo name.
  const anonymous = loadClient(async () => new Response(JSON.stringify({ data: {
    uid: "s3", profile: { email: "ada.nwosu@example.invalid" }, registration: { completed: false }
  } }), { status: 200, headers: { "Content-Type": "application/json" } }), null);
  const fallback = await anonymous.loadCurrentStudentProfile();
  assert.equal(fallback.user.fullName, "adanwosu");
  assert.equal(fallback.user.avatarUrl, null);

  // A client-supplied photo is never accepted: only real https Google photos are.
  assert.equal(loadClient().safeGooglePhotoUrl("https://evil.example.invalid/me.png"), null);
  assert.equal(loadClient().safeGooglePhotoUrl("http://lh3.googleusercontent.com/a/x"), null);
  assert.equal(loadClient().safeGooglePhotoUrl("https://lh3.googleusercontent.com/a/x"), "https://lh3.googleusercontent.com/a/x");
});
