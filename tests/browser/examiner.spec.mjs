// FIRE COUNSEL Ai EXAMINER — the voice-guided exam hall end to end:
// waiting state, briefing voice, Start, countdown, answers, time-up,
// AI marking of the script, and closing the section back to the AI.
import { test, expect, expectNoHorizontalOverflow, stubAuth, student, json } from "./fixtures.mjs";

async function seedVoice(page) {
  // Headless Chromium has no speech voices; the Examiner must still run.
  await page.addInitScript(() => {
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        getVoices: () => [{ lang: "en-GB", name: "Test" }],
        speak: utterance => {
          window.__spoken = window.__spoken || [];
          window.__spoken.push(utterance.text);
          setTimeout(() => utterance.onend?.(), 0);
        },
        cancel: () => {},
        resume: () => {},
        speaking: false
      }
    });
    window.SpeechSynthesisUtterance = function (text) { this.text = text; };
  });
}

const spoken = page => page.evaluate(() => (window.__spoken || []).join(" "));

test("without a paper the Examiner shows the Fire Counsel Ai waiting hall", async ({ page }) => {
  await stubAuth(page, { user: student });
  await seedVoice(page);
  await page.goto("/examiner.html");
  await expect(page.locator("#ex-waiting")).toBeVisible();
  await expect(page.locator("#ex-waiting-note")).toContainText("Upload questions");
  const banner = page.getByRole("banner");
  await expect(banner.locator(".ex-brand .fc-brand-copy strong")).toHaveText("FIRE COUNSEL Ai");
  await expect(banner.locator(".ex-brand .fc-brand-copy small")).toHaveText("Examiner");
  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoHorizontalOverflow(page);
});

test("voice settings offer the free device voice and on-device Kokoro with fallback", async ({ page }) => {
  await stubAuth(page, { user: student });
  await seedVoice(page);
  await page.goto("/examiner.html");
  // The voice engine controls live in the menu drawer on the redesigned home.
  await page.locator("#ex-home-menu").click();
  await page.locator("#ex-voice-open").click();
  await expect(page.locator("#ex-voice-sheet")).toBeVisible();
  await expect(page.locator("#ex-engine-web")).toBeChecked();
  await expect(page.locator("#ex-voice-status")).toContainText("ready");
  // The Kokoro CDN is blocked in regression runs; selection must survive
  // with a clear status while every utterance falls back to the device voice.
  await page.locator("#ex-engine-kokoro").check();
  await expect(page.locator("#ex-voice-engine-label")).toHaveText("Kokoro voice");
  await expect(page.locator("#ex-voice-status")).toContainText(/Kokoro/i);
  await page.locator("#ex-voice-test").click();
  await expect.poll(() => spoken(page)).toContain("Examiner speaking");
  await page.locator("#ex-voice-mute").check();
  await page.locator("#ex-voice-close").click();
  await expect(page.locator("#ex-voice-engine-label")).toHaveText("Voice muted");
});

test("server-owned Examiner lifecycle: invitation, instructions, full question selection, answer/upload saves, review, receipt and result", async ({ page }) => {
  await stubAuth(page, { user: student });
  await seedVoice(page);
  const examId = "aa3e4567-e89b-42d3-a456-426614174000";
  const sessionId = "cc3e4567-e89b-42d3-a456-426614174000";
  const submittedAttemptId = "ee3e4567-e89b-42d3-a456-426614174000";
  const examQuestions = Array.from({ length: 5 }, (_, index) => ({
    id: `bb3e4567-e89b-42d3-a456-42661417400${index + 1}`,
    number: index + 1,
    text: `Question ${index + 1}: Discuss the complete constitutional law principle, cite the governing Nigerian authorities and apply each rule to the facts in the problem scenario.`,
    marks: index === 0 ? 24 : 23,
    type: "essay", options: [], required: index === 0, selected: false
  }));
  const exam = {
    id: examId, can_invite: false, course_id: null, course: "LAW 271 — Constitutional Law", institution: "University of Nigeria",
    title: "Constitutional Law — Theory Examination", examination_type: "Theory",
    instructions: "Answer Question 1 and any TWO other questions. Cite Nigerian authorities.", status: "instructions",
    format: { format_key: "default", institution_name: "University of Nigeria", question_count: 5, answer_count: 3, duration_seconds: 3600,
      required_question_number: 1, required_question_marks: 24, other_question_marks: 23, total_marks: 70,
      instructions: "Answer Question 1 and any TWO other questions." },
    session: { id: sessionId, status: "instructions", acknowledged: false, started_at: null, deadline_at: null,
      selection_locked: false, submitted_at: null, receipt: null, selected_question_ids: [], answers: [], uploads: [], result: null },
    questions: examQuestions
  };
  const answerSaves = [];
  const uploadSaves = [];
  const callLog = [];
  let uploadNumber = 0;
  const current = () => structuredClone(exam);
  const examResponse = route => json(route, { data: { exam: current(), server_time: new Date().toISOString() } });
  await page.route("**/api/v1/exams/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    const prefix = `/api/v1/exams/${examId}`;
    callLog.push({ method, path, body: request.postDataJSON() });
    if (path === prefix && method === "GET") return examResponse(route);
    if (path === `${prefix}/acknowledge` && method === "POST") {
      exam.session.acknowledged = true;
      return examResponse(route);
    }
    if (path === `${prefix}/launch` && method === "POST") {
      exam.session.status = "selecting";
      exam.session.started_at = new Date().toISOString();
      exam.session.deadline_at = new Date(Date.now() + 60 * 60_000).toISOString();
      exam.status = "selecting";
      return examResponse(route);
    }
    if (path === `${prefix}/selection` && method === "PUT") {
      exam.session.status = "in_progress";
      exam.session.selection_locked = true;
      exam.session.selected_question_ids = request.postDataJSON().question_ids;
      exam.status = "in_progress";
      return examResponse(route);
    }
    const answerMatch = path.match(new RegExp(`^${prefix}/answers/([0-9a-f-]+)$`, "i"));
    if (answerMatch && method === "PUT") {
      answerSaves.push({ questionId: answerMatch[1], ...request.postDataJSON() });
      return json(route, { data: { question_id: answerMatch[1], saved_at: new Date().toISOString() } });
    }
    if (path === `${prefix}/uploads` && method === "POST") {
      const body = request.postDataJSON();
      uploadNumber += 1;
      const upload = { id: `dd3e4567-e89b-42d3-a456-42661417400${uploadNumber}`, file_name: body.file_name, mime_type: body.mime_type,
        question_id: body.question_id, page_number: exam.session.uploads.filter(item => item.question_id === body.question_id).length + 1,
        size_bytes: Math.floor((body.data || "").length * .75) };
      uploadSaves.push(body);
      exam.session.uploads.push(upload);
      return json(route, { data: { upload } }, 201);
    }
    if (path === `${prefix}/uploads/order` && method === "PUT") {
      const body = request.postDataJSON();
      body.upload_ids.forEach((id, index) => {
        const upload = exam.session.uploads.find(item => item.id === id);
        if (upload) upload.page_number = index + 1;
      });
      return json(route, { data: { question_id: body.question_id, upload_ids: body.upload_ids } });
    }
    if (path.endsWith("/uploads/") || path.endsWith("/content")) {
      return route.fulfill({ status: 200, contentType: "image/png", body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWZkAAAAASUVORK5CYII=", "base64") });
    }
    if (path === `${prefix}/submit` && method === "POST") {
      exam.session.status = "marking";
      exam.session.submitted_at = new Date().toISOString();
      exam.session.receipt = { receipt_code: "A1B2C3D4E5F60708", submitted_at: exam.session.submitted_at };
      exam.session.uploads = exam.session.uploads.map(upload => ({ ...upload, ocr_text: "The Constitution is supreme and binds every authority.", ocr_confidence: 96.5, ocr_status: "complete", ocr_provider: "ocr_space" }));
      exam.session.result = { score: 66, total_marks: 70, report: "**Score: 66 / 70**\n\n### What you did well\nClear legal analysis.", status: "marked", result_data: { needs_review: false } };
      exam.status = "marking";
      return json(route, { data: {
        submission: { ...exam.session.receipt, session_id: submittedAttemptId },
        attempt_id: submittedAttemptId, exam_status: "marking", duplicate: false
      } }, 202);
    }
    return json(route, { error: `Unexpected Examiner request: ${method} ${path}` }, 404);
  });
  await page.route("**/api/v1/exam-results/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() !== "GET" || path !== `/api/v1/exam-results/${submittedAttemptId}`) {
      return json(route, { error: `Unexpected Results request: ${request.method()} ${path}` }, 404);
    }
    const answers = exam.session.selected_question_ids.map(questionId => {
      const question = examQuestions.find(item => item.id === questionId);
      const saved = [...answerSaves].reverse().find(item => item.questionId === questionId);
      return { question_id: questionId, answer_text: saved?.answer_text || "", selected_option: null,
        question_number: question.number, question_content: question.text, max_marks: question.marks,
        question_type: question.type, options: question.options, marking_guide: "Apply the governing constitutional rule.",
        answer_key: null, source_references: [] };
    });
    const uploads = exam.session.uploads.map(upload => ({ upload_id: upload.id, question_id: upload.question_id,
      page_number: upload.page_number, file_name: upload.file_name, mime_type: upload.mime_type,
      size_bytes: upload.size_bytes, ocr_text: upload.ocr_text, ocr_confidence: upload.ocr_confidence,
      ocr_status: upload.ocr_status, ocr_provider: upload.ocr_provider }));
    return json(route, { data: { attempt_id: submittedAttemptId, result_id: "ee3e4567-e89b-42d3-a456-426614174001",
      job_id: "ff3e4567-e89b-42d3-a456-426614174001", job_state: "COMPLETED", current_stage: "Report completed",
      attempt_count: 1, safe_error: null, exam_id: examId, submission_id: "dd3e4567-e89b-42d3-a456-426614174099",
      exam_title: exam.title, course_name: exam.course, course_id: null, format_snapshot: exam.format,
      submitted_at: exam.session.submitted_at, receipt_code: exam.session.receipt.receipt_code,
      started_at: exam.session.started_at, deadline_at: exam.session.deadline_at, status: "marked",
      score: exam.session.result.score, total_marks: exam.session.result.total_marks, percentage: 94.29,
      marked_at: new Date().toISOString(), stage_updated_at: new Date().toISOString(),
      report_text: exam.session.result.report, result_data: exam.session.result.result_data,
      provider: "test-provider", model: "test-model", answers, uploads } });
  });

  await page.goto(`/examiner.html?exam_id=${examId}`);
  await expect(page.locator("#ex-invitation")).toBeVisible();
  await expect(page.locator("#ex-invite-title")).toHaveText("Constitutional Law — Theory Examination");
  await expect(page.locator("#ex-invite-facts")).toContainText("70");
  await page.locator("#ex-review-instructions").click();
  await expect(page.locator("#ex-briefing")).toBeVisible();
  await expect(page.locator("#ex-brief-questions")).toContainText("apply each rule to the facts in the problem scenario.");
  expect(await page.locator("#ex-brief-questions .ex-qmarks").first().evaluate(node => getComputedStyle(node).gridColumnStart)).toBe("2");
  for (const width of [360, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await expectNoHorizontalOverflow(page);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("#ex-start").click();
  await expect(page.locator("#ex-launch")).toBeVisible();
  await page.locator("#ex-launch-confirm").click();
  await expect(page.locator("#ex-selection")).toBeVisible();
  await expect(page.locator("#ex-selection-list .ex-selection-card")).toHaveCount(5);
  await expect(page.locator("#ex-selection-list")).toContainText("apply each rule to the facts in the problem scenario");
  await expect(page.locator("#ex-selection-count")).toHaveText("1 of 3 questions selected");
  await page.locator(`#ex-selection-list input[value='${examQuestions[1].id}']`).check();
  await page.locator(`#ex-selection-list input[value='${examQuestions[2].id}']`).check();
  await expect(page.locator("#ex-selection-count")).toHaveText("3 of 3 questions selected");
  await page.locator("#ex-selection-confirm").click();
  await expect(page.locator("#ex-exam")).toBeVisible();
  await expect(page.locator("#ex-badge")).toHaveText("Question 1 of 3");
  for (const width of [360, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await expectNoHorizontalOverflow(page);
  }
  await page.setViewportSize({ width: 390, height: 844 });

  await page.locator("#ex-editor").fill("The Constitution is supreme and binds all authorities; relevant cases include A-G Federation v Abubakar.");
  await expect.poll(() => answerSaves.length).toBeGreaterThan(0);
  const originalScan = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWZkAAAAASUVORK5CYII=";
  await page.locator("#ex-upload-input").setInputFiles({
    name: "handwritten-script.png", mimeType: "image/png",
    buffer: Buffer.from(originalScan, "base64")
  });
  await expect(page.locator("#ex-uploads")).toContainText("handwritten-script.png");
  await page.locator("#ex-upload-input").setInputFiles({
    name: "handwritten-script-page-2.png", mimeType: "image/png",
    buffer: Buffer.from(originalScan, "base64")
  });
  await expect(page.locator("#ex-uploads .ex-upload-chip")).toHaveCount(2);
  expect(uploadSaves).toHaveLength(2);
  expect(uploadSaves.map(upload => upload.question_id)).toEqual([examQuestions[0].id, examQuestions[0].id]);
  expect(uploadSaves.map(upload => upload.mime_type)).toEqual(["image/png", "image/png"]);
  expect(uploadSaves.map(upload => upload.data)).toEqual([originalScan, originalScan], "original scan bytes reach the Examiner API without client-side recompression");
  await expect(page.locator("#ex-uploads")).toContainText("Question 1 · Page 1");
  await expect(page.locator("#ex-uploads")).toContainText("Question 1 · Page 2");
  await page.locator("#ex-uploads [data-move-upload][data-direction='-1']").last().click();
  await expect(page.locator("#ex-uploads .ex-upload-chip").first()).toContainText("handwritten-script-page-2.png");
  expect(callLog.some(call => call.path.endsWith("/uploads/order"))).toBe(true);

  await page.locator("#ex-next").click();
  await page.locator("#ex-editor").fill("The relevant amendment procedure is prescribed by section 9 of the 1999 Constitution.");
  await page.locator("#ex-submit").click();
  await expect(page.locator("#ex-review")).toBeVisible();
  await expect(page.locator("#ex-review-list .ex-selection-card")).toHaveCount(3);
  await expect(page.locator("#ex-review-list")).toContainText("Saved to server");
  await page.locator("#ex-review-submit").click();
  await expect(page.locator("#ex-confirm")).toBeVisible();
  await page.locator("#ex-confirm-go").click();
  await expect(page).toHaveURL(new RegExp(`/exam-results/${submittedAttemptId}$`));
  await expect(page.getByRole("heading", { name: "Constitutional Law — Theory Examination" })).toBeVisible();
  await expect(page.locator(".score").first()).toHaveText("66 / 70");
  await expect(page.locator("body")).toContainText("A1B2C3D4E5F60708");
  await expect(page.locator(".feedback").first()).toContainText("Clear legal analysis");
  await expect(page.locator(".paperlist")).toContainText("handwritten-script-page-2.png");
  await expect(page.getByRole("link", { name: "Exam Centre" })).toHaveAttribute("href", "/examiner");
  expect(callLog.some(call => call.path.endsWith("/acknowledge"))).toBe(true);
  expect(callLog.some(call => call.path.endsWith("/launch"))).toBe(true);
  expect(callLog.some(call => call.path.endsWith("/selection"))).toBe(true);
  expect(callLog.some(call => call.path.endsWith("/submit"))).toBe(true);
  expect(callLog.every(call => !call.path.includes("/api/v1/ai/messages"))).toBe(true);

});
