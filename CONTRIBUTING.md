# Contributing to FIRE COUNSEL Ai

Welcome! This guide helps you set up the project, understand the architecture, and contribute effectively.

## 🚀 Quick Start

### Prerequisites
- **Node.js 22.22.3+** (see `.nvmrc`; 22.22.1 cannot load the API's ESM-only `jose` dependency)
- **Python 3.12+** (for dev server and tests)
- **Firebase CLI** (for Firestore rules testing)
- **Neon PostgreSQL** (for database migrations)

### Local Setup

```bash
# Install dependencies
npm ci
npm --prefix backend ci
npm --prefix firebase ci

# Run all tests
npm test

# Start the local dev server (serves website + API)
npm run dev

# Start the admin preview server
npm run dev:admin
```

### Environment Configuration

Copy `backend/.env.example` to `backend/.env` and fill in:
- **DATABASE_URL**: Neon PostgreSQL connection string
- **FIREBASE_SERVICE_ACCOUNT_JSON**: Firebase Admin SDK key (full JSON file content)
- **AI_API_KEY** or **VICTORIOUS_API_KEY**: Victorious Tech AI engine key
- **ADMIN_EMAILS**: Comma-separated list of emails allowed to claim admin access

See `backend/.env.example` for all supported variables.

---

## 🏗️ Project Structure

```
Fire-counsel-/
├── backend/                    # Express.js API server
│   ├── src/
│   │   ├── routes/             # API route handlers
│   │   ├── services/           # Business logic (AI, exams, learning, etc.)
│   │   ├── middleware/         # Auth, rate limiting, validation
│   │   └── config/             # Database, Firebase, schema config
│   ├── migrations/             # Neon PostgreSQL migrations (numbered, idempotent)
│   ├── test/                   # Backend unit/integration tests
│   └── scripts/                # Migration runner, health checks
├── student-workspace/          # React/TypeScript student PWA
│   └── src/
│       ├── components/         # React components (Exam Centre, Library, etc.)
│       ├── lib/                # API client, auth, utilities
│       └── shared/             # Shared types, config, social logic
├── tests/
│   ├── frontend/               # Frontend (vanilla JS) unit tests
│   └── browser/                # Playwright end-to-end tests
├── firebase/                   # Firestore rules and tests
├── admin-*.mjs                 # Admin UI modules (import escapeHTML from admin-escape.mjs)
├── *.mjs                       # Public-facing frontend modules
└── *.html                      # Static pages (index, ai, examiner, library, etc.)
```

---

## 🧪 Testing

### Run Tests

```bash
# All tests (frontend, backend, proxy, browser)
npm test

# Specific suites
npm run test:frontend          # Vanilla JS frontend tests
npm run test:proxy             # Python dev server tests
npm --prefix backend test      # Backend unit/integration tests
npm run test:browser           # Playwright E2E tests
npm --prefix firebase run test:rules  # Firestore rules tests
```

### Writing Tests

- **Backend**: Add tests to `backend/test/`. Use Node's built-in `node:test` runner.
- **Frontend**: Add tests to `tests/frontend/`. Use Node's built-in `node:test` runner.
- **Browser**: Add specs to `tests/browser/`. Use Playwright.
- **Firestore rules**: Add tests to `firebase/tests/`. Use `@firebase/rules-unit-testing`.

**Priority**: Write tests for:
1. Business logic in `backend/src/services/` (quota, scoring, linkCheck, studentAccounts)
2. API routes in `backend/src/routes/` (exams, studentWorkspace, social)
3. Critical user flows (exam lifecycle: create → invite → submit → mark → results)

---

## 🗄️ Database Migrations

Migrations live in `backend/migrations/` and are applied by `backend/scripts/migrate.js`.

### Rules

1. **Idempotent**: Use `CREATE TABLE IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`.
2. **Additive**: Never drop columns or tables in a migration. Use soft deletes.
3. **Numbered sequentially**: Each migration has a unique number prefix (e.g., `026_unified_student_social_workspace.sql`).
4. **Listed in migrate.js**: Add your filename to the `APPLY` array in `backend/scripts/migrate.js`.

### Apply Migrations

```bash
# Local (uses DATABASE_URL from backend/.env)
npm --prefix backend run db:migrate

# Production (via GitHub Actions)
# Trigger the "Neon database migration" workflow on the main branch.
```

---

## 🔒 Security

### Frontend XSS Prevention

- **Never use raw `innerHTML`** with user-controlled data. Always escape with `escapeHTML()`.
- Import `escapeHTML` from `admin-escape.mjs` (shared across all admin and frontend modules).
- For Markdown rendering, use `ai-markdown.mjs` (escapes all text before rendering).

### Backend Auth

- **Firebase ID tokens**: All `/api/v1/*` routes require a valid Firebase ID token in the `Authorization: Bearer <token>` header.
- **Admin routes**: `/api/v1/admin/*` routes additionally require the Firebase custom claim `admin: true`.
- **Never trust client-supplied roles**. The admin claim is set server-side via Firebase Admin SDK.

### Database SQL Injection

- Use parameterized queries (`$1`, `$2`, ...) for all user-supplied values.
- For dynamic table/column names (e.g., in `adminDatabase.js`), validate against a frozen allowlist (`IDENTIFIER_RE = /^[a-z_][a-z0-9_]*$/`).

### SSRF Protection

- The `linkCheck.js` service validates all URLs before fetching (blocks private IPs, localhost, internal hostnames).
- DNS rebinding is prevented by pinning the resolved IP to the socket.

---

## 📝 Code Style

- **ES modules**: Use `import`/`export`, not `require()`.
- **No semicolons**: Optional, but be consistent within a file.
- **Quotes**: Double quotes for strings, single quotes for JSX attributes.
- **Indentation**: 2 spaces.
- **Line length**: Aim for <120 characters; wrap longer lines.
- **Comments**: Explain *why*, not *what*. Reference the file/function's purpose.

### Shared Utilities

- **escapeHTML**: Import from `admin-escape.mjs` (centralized HTML escaping).
- **Firebase config**: `firebase/firebase-config.mjs` (public web config; never put secrets here).
- **Database pool**: `backend/src/config/database.js` (use `getPool()` for queries).

---

## 🔄 Pull Request Process

1. **Branch**: Create a feature branch from `main`.
2. **Commit**: Write clear, atomic commits. Reference issues if applicable.
3. **Test**: Ensure `npm test` passes locally.
4. **Push**: Push your branch and open a pull request against `main`.
5. **CI**: GitHub Actions runs all tests (frontend, backend, browser, Firestore rules). Fix any failures.
6. **Review**: Request review from a maintainer. Address feedback.
7. **Merge**: Squash-merge into `main` after approval.

---

## 📚 Documentation

- **README.md**: Project overview, features, deployment guide.
- **DEPLOYMENT.md**: Render deployment, environment variables, database setup.
- **STATUS.md**: Current status, known issues, recent changes.
- **backend/README.md**: Backend-specific setup and API documentation.
- **backend/DATABASE_SCHEMA.md**: Neon database schema reference.

If you add a new feature, update the relevant docs. If you fix a bug, add a test to prevent regression.

---

## 🆘 Getting Help

- **GitHub Issues**: Report bugs or request features.
- **Firebase Console**: Check Firestore data, Auth users, and logs.
- **Render Dashboard**: Check API logs, environment variables, and deployments.
- **Neon Console**: Check database queries, migrations, and branch status.

---

Thank you for contributing to FIRE COUNSEL Ai! 🎓⚖️
