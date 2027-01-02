import { getPool } from "../config/database.js";
import { isStudentProfilesEnabled, readBoundStudent, requireProfileSetup, studentAccountError, StudentAccountError } from "../services/studentAccounts.js";

// Applied after Firebase verification on every student materials/search route.
// The verified Firebase UID and its active cloud profile in Neon are the only
// requirements: no browser-installation marker is needed or compared.
export function createStudentInstallationGate({
  poolProvider = getPool,
  configured = () => Boolean(process.env.DATABASE_URL),
  enabled = () => isStudentProfilesEnabled()
} = {}) {
  return async function requireStudentInstallation(req, res, next) {
    try {
      if (!req.user?.uid) throw new StudentAccountError(401, "Authentication required.", "AUTHENTICATION_REQUIRED");
      requireProfileSetup(configured, enabled);
      await readBoundStudent(poolProvider(), req.user.uid);
      if (!req.user.emailVerified) throw new StudentAccountError(403, "Verify your email and refresh your Firebase session before accessing protected student content.", "EMAIL_VERIFICATION_REQUIRED");
      next();
    } catch (error) {
      return studentAccountError(res, error);
    }
  };
}
