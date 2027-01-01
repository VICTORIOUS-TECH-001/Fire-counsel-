// Finds mistakes that "node --check" cannot see, above all names that do not
// exist. It has no opinion on formatting.
import js from "@eslint/js";
import globals from "globals";

export default [
  { ignores: ["**/node_modules/", "test-results/", "playwright-report/", "_site/", "dist-library/", "_imported/", "google_drive/", "assets/student-workspace/bundle/", "assets/student-workspace/src/assets/vendor/", "student-workspace/src/assets/vendor/", "student-workspace/dist/", "cases/", "case-portal/dist/", "publications/", "publications-app/dist/"] },
  js.configs.recommended,
  {
    rules: {
      "no-unused-vars": ["error", { args: "none", caughtErrors: "none", ignoreRestSiblings: true, varsIgnorePattern: "^_" }],
      "no-empty": ["error", { allowEmptyCatch: true }],
      // Matters of taste here, or deliberate: text is cleaned of control
      // characters, and errors are replaced by messages for students.
      "no-control-regex": "off",
      "no-useless-escape": "off",
      "no-useless-assignment": "off",
      "preserve-caught-error": "off"
    }
  },
  // The website: browser files in the root and the shared client in firebase/.
  { files: ["*.js", "*.mjs", "firebase/*.mjs", "case-portal/public/*.mjs"], languageOptions: { globals: globals.browser } },
  { files: ["sw.js", "case-portal/public/sw.js"], languageOptions: { globals: globals.serviceworker } },
  { files: ["*.config.mjs", "backend/**", "tools/**", "tests/**", "firebase/tests/**"], languageOptions: { globals: globals.node } },
  // Browser tests also contain functions that run in the page.
  { files: ["tests/browser/**"], languageOptions: { globals: globals.browser } }
];
