// Admin Studio → Student registrations. Every registration a student completes
// at /complete-profile is stored in Neon on their own account row; this router
// gives the administrator one place to read them back. Administrator access is
// the server-verified Firebase admin claim — never a browser flag — and the
// route is read-only: a student's own record is edited through the Student
// Administration Suite, where every change is audited.
import express from "express";
import { getPool } from "../config/database.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import { createAdminRequestGate } from "../middleware/adminRateLimit.js";
import { verifyFirebaseToken } from "../middleware/verifyFirebaseToken.js";
import { REGISTRATION_FILTERS, listRegistrations, registrationSummary, registrationsCsv } from "../services/studentRegistrations.js";

export function createAdminRegistrationsRouter({
  poolProvider = getPool,
  verifyToken = verifyFirebaseToken,
  requestGate = createAdminRequestGate(),
  configured = () => Boolean(process.env.DATABASE_URL)
} = {}) {
  const router = express.Router();
  router.use(verifyToken, requireAdmin);
  if (requestGate) router.use(requestGate);
  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (configured()) return next();
    return res.status(503).json({ error: "Neon is not configured on this server.", code: "DATABASE_NOT_CONFIGURED" });
  });

  // A database without migration 024 cannot answer for the registration block.
  const schemaError = (res, error) => {
    if (["42703", "42P01"].includes(error?.code)) {
      return res.status(503).json({
        error: "The student registration columns are missing. Apply migration 024_student_profile_completion.sql, then reload.",
        code: "PROFILE_SCHEMA_NOT_READY"
      });
    }
    console.error("Student registration listing failed:", error?.message || error);
    return res.status(503).json({ error: "Student registrations could not be read from the database.", code: "REGISTRATIONS_UNAVAILABLE" });
  };

  const readQuery = (req) => {
    const status = String(req.query.status || "all");
    return {
      q: String(req.query.q || "").trim().slice(0, 120),
      status: REGISTRATION_FILTERS.includes(status) ? status : "all",
      limit: req.query.limit,
      offset: req.query.offset
    };
  };

  router.get("/", async (req, res) => {
    try {
      res.json({ data: await listRegistrations(poolProvider(), readQuery(req)) });
    } catch (error) { schemaError(res, error); }
  });

  router.get("/summary", async (_req, res) => {
    try {
      res.json({ data: await registrationSummary(poolProvider()) });
    } catch (error) { schemaError(res, error); }
  });

  router.get("/export", async (req, res) => {
    try {
      const csv = await registrationsCsv(poolProvider(), readQuery(req));
      res.set("Content-Type", "text/csv; charset=utf-8");
      res.set("Content-Disposition", `attachment; filename="fire-counsel-student-registrations-${new Date().toISOString().slice(0, 10)}.csv"`);
      res.send(csv);
    } catch (error) { schemaError(res, error); }
  });

  return router;
}
