import test from "node:test";
import assert from "node:assert/strict";
import { createFirebaseTokenVerifier } from "../src/middleware/verifyFirebaseToken.js";

function responseMock() {
  return {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}

function requestMock(authorization) {
  return { headers: authorization ? { authorization } : {}, user: undefined };
}

test("rejects missing bearer tokens without initializing Firebase", async () => {
  let providerCalled = false;
  let nextCalled = false;
  const res = responseMock();
  const verify = createFirebaseTokenVerifier(() => { providerCalled = true; });

  await verify(requestMock(undefined), res, () => { nextCalled = true; });

  assert.equal(res.statusCode, 401);
  assert.equal(providerCalled, false);
  assert.equal(nextCalled, false);
});

test("fails closed when Firebase Admin credentials are unavailable", async () => {
  const res = responseMock();
  const verify = createFirebaseTokenVerifier(() => { throw new Error("not configured"); });

  await verify(requestMock("Bearer example-token"), res, () => {});

  assert.equal(res.statusCode, 503);
  assert.match(res.body.error, /unavailable/i);
});

test("trusts the admin claim only from a Firebase-verified decoded token", async () => {
  const res = responseMock();
  let nextCalled = false;
  let checkedRevocation;
  const auth = {
    async verifyIdToken(token, checkRevoked) {
      assert.equal(token, "example-token");
      checkedRevocation = checkRevoked;
      return {
        uid: "test-admin",
        email: "admin@example.invalid",
        email_verified: true,
        firebase: { sign_in_provider: "google.com" },
        admin: true
      };
    }
  };
  const verify = createFirebaseTokenVerifier(() => auth);
  const req = requestMock("Bearer example-token");

  await verify(req, res, () => { nextCalled = true; });

  assert.equal(res.statusCode, null);
  assert.equal(checkedRevocation, true);
  assert.equal(nextCalled, true);
  assert.deepEqual(req.user, {
    uid: "test-admin",
    email: "admin@example.invalid",
    name: null,
    picture: null,
    emailVerified: true,
    authTime: null,
    admin: true
  });
});

test("does not treat a string or request-body admin flag as an admin claim", async () => {
  const res = responseMock();
  const auth = { async verifyIdToken() { return { uid: "test-student", firebase: { sign_in_provider: "google.com" }, admin: "true" }; } };
  const verify = createFirebaseTokenVerifier(() => auth);
  const req = { ...requestMock("Bearer example-token"), body: { admin: true } };

  await verify(req, res, () => {});

  assert.equal(res.statusCode, null);
  assert.equal(req.user.admin, false);
});

test("rejects invalid or revoked Firebase tokens", async () => {
  const res = responseMock();
  const auth = { async verifyIdToken() { throw new Error("invalid token"); } };
  const verify = createFirebaseTokenVerifier(() => auth);

  await verify(requestMock("Bearer invalid-token"), res, () => {});

  assert.equal(res.statusCode, 401);
  assert.match(res.body.error, /invalid/i);
});

test("recent-installation registration time comes only from the verified Firebase auth_time claim", async () => {
  const res = responseMock();
  const auth = { async verifyIdToken() { return { uid: "test-student", firebase: { sign_in_provider: "google.com" }, auth_time: 1_795_000_000 }; } };
  const req = { ...requestMock("Bearer example-token"), body: { auth_time: 9_999_999_999 } };
  await createFirebaseTokenVerifier(() => auth)(req, res, () => {});
  assert.equal(req.user.authTime, 1_795_000_000);
});

test("reports a broken server key as a setup problem, not a bad sign-in", async () => {
  const notReady = responseMock();
  await createFirebaseTokenVerifier(() => { throw Object.assign(new Error("secret detail"), { reason: "private_key_damaged" }); })(requestMock("Bearer t"), notReady, () => {});
  assert.equal(notReady.statusCode, 503);
  assert.equal(notReady.body.code, "FIREBASE_ADMIN_NOT_READY");
  assert.equal(notReady.body.reason, "private_key_damaged");
  assert.doesNotMatch(JSON.stringify(notReady.body), /secret detail/);

  const rejected = responseMock();
  const auth = { async verifyIdToken() { throw Object.assign(new Error("invalid_grant: account not found"), { code: "app/invalid-credential" }); } };
  await createFirebaseTokenVerifier(() => auth)(requestMock("Bearer t"), rejected, () => {});
  assert.equal(rejected.statusCode, 503);
  assert.equal(rejected.body.code, "FIREBASE_ADMIN_KEY_REJECTED");

  const expired = responseMock();
  const userAuth = { async verifyIdToken() { throw Object.assign(new Error("expired"), { code: "auth/id-token-expired" }); } };
  await createFirebaseTokenVerifier(() => userAuth)(requestMock("Bearer t"), expired, () => {});
  assert.equal(expired.statusCode, 401);
});

test("only verified Google or password sessions are accepted, even for admins", async () => {
  // Accepted session providers.
  for (const provider of ["google.com", "password"]) {
    for (const admin of [false, true]) {
      const decoded = { uid: "test-user", admin, email_verified: true, firebase: { sign_in_provider: provider } };
      const auth = { async verifyIdToken() { return decoded; } };
      const req = requestMock("Bearer example-token");
      const res = responseMock();
      let nextCalled = false;
      await createFirebaseTokenVerifier(() => auth)(req, res, () => { nextCalled = true; });
      assert.equal(res.statusCode, null, `${provider}, admin=${admin}`);
      assert.equal(nextCalled, true, `${provider}, admin=${admin}`);
      assert.equal(req.user.uid, "test-user");
    }
  }
  // Everything else stays rejected, including a linked Google identity or a
  // provider claimed in the request body/header.
  for (const provider of ["anonymous", "custom", "google", undefined]) {
    for (const admin of [false, true]) {
      const decoded = { uid: "test-user", admin, firebase: { sign_in_provider: provider, identities: { "google.com": ["linked-google-id"] } } };
      const auth = { async verifyIdToken() { return decoded; } };
      const req = { ...requestMock("Bearer example-token"), body: { firebase: { sign_in_provider: "google.com" } } };
      req.headers["x-sign-in-provider"] = "google.com";
      const res = responseMock();
      let nextCalled = false;
      await createFirebaseTokenVerifier(() => auth)(req, res, () => { nextCalled = true; });
      assert.equal(res.statusCode, 403, `${provider}, admin=${admin}`);
      assert.equal(res.body.code, "SIGN_IN_PROVIDER_NOT_ALLOWED");
      assert.equal(req.user, undefined);
      assert.equal(nextCalled, false);
    }
  }
});
