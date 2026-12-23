// The Results Centre asks for feedback after a marked paper and sends it to the
// administrator inbox endpoint. No feedback is invented or shown twice.
import { test, expect, expectNoHorizontalOverflow, stubAuth, student, json } from "./fixtures.mjs";

const ATTEMPT = "aa3e4567-e89b-42d3-a456-426614174000";
const EXAM = "bb3e4567-e89b-42d3-a456-426614174000";

test("a marked result asks for feedback and records it for the administrator", async ({ page }) => {
  await stubAuth(page, { user: student });
  const posts = [];
  const result = {
    attempt_id: ATTEMPT, exam_id: EXAM, exam_title: "Constitutional Law — Theory Examination",
    course_name: "LAW 271 — Constitutional Law", submitted_at: "2026-12-20T10:00:00.000Z",
    marked_at: "2026-12-20T10:01:00.000Z", receipt_code: "FC-TEST-001", status: "marked",
    score: 58, total_marks: 70, report_text: "Score: 58 / 70\n\nA strong answer. Cite more Nigerian authorities.",
    answers: [], uploads: []
  };
  await page.route("**/api/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === `/api/v1/exam-results/${ATTEMPT}`) return json(route, { data: result });
    if (path === "/api/v1/feedback" && request.method() === "GET") return json(route, { data: { feedback: null } });
    if (path === "/api/v1/feedback" && request.method() === "POST") {
      const body = request.postDataJSON();
      posts.push(body);
      return json(route, { data: { feedback: { id: "feedback-1", exam_id: body.exam_id, source: "exam_result", rating: body.rating, comment: body.comment, status: "new", admin_note: "", created_at: new Date().toISOString() } } }, 201);
    }
    return json(route, { error: "Not part of this fixture" }, 404);
  });

  await page.goto(`/exam-results.html?attempt=${ATTEMPT}`);
  const card = page.locator("#exam-feedback");
  await expect(card).toBeVisible();
  await expect(card).toContainText("How did this exam feel?");
  await expect(card).toContainText("privately to the Fire Counsel Ai administrator");
  await expect(page.locator('input[name="exam-feedback-rating"]:checked')).toHaveCount(0);
  await page.locator('input[name="exam-feedback-rating"][value="4"]').check();
  await page.locator("#exam-feedback-comment").fill("The countdown was clear, but the upload button needs a bigger hint.");
  await page.locator("#exam-feedback-submit").click();
  await expect(page.locator("#exam-feedback")).toContainText("Thank you — feedback received");
  await expect(page.locator("#exam-feedback")).toContainText("You rated this exam 4 / 5");
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toMatchObject({
    exam_id: EXAM, source: "exam_result", rating: 4,
    comment: "The countdown was clear, but the upload button needs a bigger hint."
  });
  await expect(page.locator("#exam-feedback-form")).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoHorizontalOverflow(page);
});

test("an existing feedback note is shown instead of asking again", async ({ page }) => {
  await stubAuth(page, { user: student });
  const result = {
    attempt_id: ATTEMPT, exam_id: EXAM, exam_title: "Tort Law — Mock", course_name: "LAW 203 — Law of Torts",
    submitted_at: "2026-12-20T10:00:00.000Z", marked_at: "2026-12-20T10:01:00.000Z", receipt_code: "FC-TEST-002",
    status: "marked", score: 40, total_marks: 70, report_text: "Score: 40 / 70", answers: [], uploads: []
  };
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === `/api/v1/exam-results/${ATTEMPT}`) return json(route, { data: result });
    if (path === "/api/v1/feedback") return json(route, { data: { feedback: { id: "feedback-2", exam_id: EXAM, rating: 3, comment: "More time on the upload step.", status: "reviewing", created_at: "2026-12-20T10:02:00.000Z" } } });
    return json(route, { error: "Not part of this fixture" }, 404);
  });
  await page.goto(`/exam-results.html?attempt=${ATTEMPT}`);
  await expect(page.locator("#exam-feedback")).toContainText("Thank you — feedback received");
  await expect(page.locator("#exam-feedback")).toContainText("More time on the upload step.");
  await expect(page.locator("#exam-feedback-form")).toHaveCount(0);
});
