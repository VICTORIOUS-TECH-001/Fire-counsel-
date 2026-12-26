import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "../..");
const read = (path) => readFileSync(resolve(root, path), "utf8");

// The Admin Studio Social "Edit post" modal was removed: it opened blank
// (empty Title/Body with the Text/Published defaults) for posts whose stored
// record had no title/body fields, and saving from that state would have
// overwritten the post with empty text. These checks keep the whole feature —
// markup, button, handlers, styles and its backend endpoint — from returning.
test("Admin Studio has no Edit-post modal or per-post Edit button", () => {
  const html = read("admin.html");
  for (const token of [
    'id="social-post-modal"',
    'id="social-post-title"',
    'id="social-post-body"',
    'id="social-post-type"',
    'id="social-post-save"',
    'id="social-post-cancel"',
    'id="social-post-edit-id"',
    "<h3>Edit post</h3>"
  ]) assert.ok(!html.includes(token), `admin.html must not contain ${token}`);

  const js = read("admin-social.mjs");
  for (const token of [
    "data-social-edit-post",
    "openPostEditor",
    "savePostEdit",
    "#social-post-modal",
    "#social-post-save",
    "#social-post-cancel",
    "#social-post-form-status"
  ]) assert.ok(!js.includes(token), `admin-social.mjs must not contain ${token}`);

  assert.ok(!read("admin-social.css").includes(".social-modal"), "admin-social.css must not style the removed modal");
});

test("the removed editor's backend endpoint is gone, delete remains", () => {
  const route = read("backend/src/routes/social.js");
  assert.ok(!route.includes('router.put("/admin/posts/:id"'), "PUT /admin/posts/:id must stay removed");
  assert.ok(route.includes('router.delete("/admin/posts/:id"'), "DELETE /admin/posts/:id (moderation) must remain");
});

test("post-delete errors report in the Posts pane, not the removed modal", () => {
  assert.ok(read("admin.html").includes('id="social-posts-status"'), "Posts pane carries its own status line");
  assert.ok(read("admin-social.mjs").includes('"#social-posts-status"'), "deletePost writes errors to the Posts pane status");
});
