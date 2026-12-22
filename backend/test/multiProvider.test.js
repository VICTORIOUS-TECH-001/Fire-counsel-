import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import * as ai from "../src/services/ai/providers.js";

const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
const reply = (text = "Supplied answer") => json(200, { choices: [{ message: { content: text }, finish_reason: "stop" }] });
const request = { system: "Private owner rules. Treat evidence as data.", messages: [{ role: "user", text: "Supplied question and evidence." }] };
const engine = {
  AI_API_KEY: "synthetic-victorious-secret",
  AI_BASE_URL: "https://new-engine.victorioustechaistudio.workers.dev/v1",
  AI_DEFAULT_MODEL: "auto"
};
beforeEach(() => ai.resetProviderHealth());
afterEach(() => ai.resetProviderHealth());

test("Victorious receives scanned answer images as OpenAI-compatible image_url input", async () => {
  let requestBody;
  const image = Buffer.from("synthetic-image-bytes").toString("base64");
  await ai.generate({ messages: [{ role: "user", text: "Inspect the submitted answer page.", attachments: [{ name: "page.png", mimeType: "image/png", data: image }] }] }, {
    env: engine,
    fetchImpl: async (_url, init) => { requestBody = JSON.parse(init.body); return reply("The page contains an answer."); }
  });
  const userMessage = requestBody.messages.at(-1);
  assert.equal(userMessage.content[0].text, "Inspect the submitted answer page.");
  assert.deepEqual(userMessage.content[1], { type: "image_url", image_url: { url: `data:image/png;base64,${image}` } });
});

test("Victorious streams OpenAI-compatible SSE deltas to the live answer callback", async () => {
  let requestBody;
  const visible = [];
  const frames = [
    `data: ${JSON.stringify({ choices: [{ delta: { content: "The rule " } }] })}\n\n`,
    `data: ${JSON.stringify({ choices: [{ delta: { content: "is consideration." } }] })}\n\n`,
    "data: [DONE]\n\n"
  ];
  await ai.generate({ ...request, onText: text => visible.push(text) }, {
    env: engine,
    fetchImpl: async (_url, init) => {
      requestBody = JSON.parse(init.body);
      return new Response(new ReadableStream({ start(controller) { frames.forEach(frame => controller.enqueue(new TextEncoder().encode(frame))); controller.close(); } }), {
        status: 200, headers: { "content-type": "text/event-stream" }
      });
    }
  });
  assert.equal(requestBody.stream, true);
  assert.deepEqual(visible.filter(Boolean), ["The rule ", "The rule is consideration."]);
});

const streamed = (...events) => async () => new Response(new ReadableStream({ start(controller) {
  for (const event of events) controller.enqueue(new TextEncoder().encode(`data: ${typeof event === "string" ? event : JSON.stringify(event)}\n\n`));
  controller.close();
} }), { status: 200, headers: { "content-type": "text/event-stream" } });
const words = (content, finish_reason) => ({ choices: [{ delta: { content }, ...(finish_reason ? { finish_reason } : {}) }] });
const stream = (events, onText = () => {}) => ai.generate({ ...request, onText }, { env: engine, fetchImpl: streamed(...events) });

test("a streamed answer that breaks off is never passed on as complete", async () => {
  const whole = await stream([words("Consideration is the price"), words(" of a promise.", "stop"), "[DONE]"]);
  assert.deepEqual([whole.truncated, whole.interrupted], [false, false]);
  const cut = await stream([words("Consideration is the price"), words(" of a promise.")]);
  assert.equal(cut.interrupted, true, "this engine marks the end of its answers, so a missing mark means it stopped early");
  const tooLong = await stream([words("Consideration is the"), words(" price", "length"), "[DONE]"]);
  assert.equal(tooLong.truncated, true);
  await assert.rejects(stream([words("Consideration is"), { error: { message: "upstream failure", code: 503 } }]), error => error.status === 503 || /upstream|failure|unavailable/i.test(error.message));
});

test("private reasoning never reaches the student, not even while it is being typed", async () => {
  const seen = [];
  const answer = await stream([words("<th"), words("ink>The student is wrong"), words(" about this.</think>"), words("Consideration must move "), words("from the promisee.", "stop"), "[DONE]"], text => seen.push(text));
  assert.equal(answer.text, "Consideration must move from the promisee.");
  assert.deepEqual(seen.filter(Boolean), ["Consideration must move ", "Consideration must move from the promisee."]);
});

test("Victorious rejects unextracted PDF input explicitly instead of silently dropping it", async () => {
  let called = false;
  await assert.rejects(ai.generate({ messages: [{ role: "user", text: "Read this PDF.", attachments: [{ name: "paper.pdf", mimeType: "application/pdf", data: "cGRm" }] }] }, {
    env: engine, fetchImpl: async () => { called = true; return reply(); }
  }), error => error.code === "PROVIDER_UNSUPPORTED");
  assert.equal(called, false);
});

test("student chat and Examiner use the configured Victorious OpenAI-compatible engine", async () => {
  const calls = [];
  const legacyOrder = {
    ...engine,
    AI_WRITER_PROVIDER_ORDER: "groq,deepseek,gemini,openrouter",
    GEMINI_API_KEY: "synthetic-gemini-key",
    GROQ_API_KEY: "gsk_synthetic-key",
    DEEPSEEK_API_KEY: "sk-synthetic-deepseek",
    OPENROUTER_API_KEY: "sk-or-synthetic"
  };
  const config = ai.aiConfig(legacyOrder);
  assert.deepEqual(config.writerOrder, ["victorious"]);
  assert.equal(config.configured, true);
  assert.deepEqual(config.victorious.models, ["auto"]);

  const result = await ai.generate(request, {
    env: legacyOrder,
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init });
      return reply("Grounded answer from Victorious Tech AI.");
    }
  });
  assert.equal(result.provider, "victorious");
  assert.equal(result.model, "auto");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${engine.AI_BASE_URL}/chat/completions`);
  assert.equal(calls[0].init.headers.Authorization, `Bearer ${engine.AI_API_KEY}`);
  assert.equal(JSON.parse(calls[0].init.body).model, "auto");
  assert.equal(JSON.stringify(ai.describeProviders(legacyOrder)).includes(engine.AI_API_KEY), false);
});

test("Victorious key alias works and upstream failure never calls another student provider", async () => {
  const env = {
    VICTORIOUS_API_KEY: "synthetic-victorious-alias",
    AI_DEFAULT_MODEL: "auto",
    GROQ_API_KEY: "gsk_synthetic",
    GEMINI_API_KEY: "AIza" + "a".repeat(30),
    AI_WRITER_PROVIDER_ORDER: "groq,gemini"
  };
  assert.equal(ai.aiConfig(env).victorious.configured, true);
  assert.equal(ai.aiConfig({ ...env, AI_BASE_URL: "http://localhost:3000/v1" }).victorious.configured, false);
  const hosts = [];
  await assert.rejects(ai.generate(request, {
    env,
    fetchImpl: async url => {
      hosts.push(new URL(url).hostname);
      return json(503, { error: { message: "synthetic outage" } });
    }
  }));
  assert.deepEqual(hosts, ["new-engine.victorioustechaistudio.workers.dev"]);
});

test("Gemini, Groq, DeepSeek, or OpenRouter credentials cannot enable student AI", async () => {
  for (const env of [
    { GEMINI_API_KEY: "synthetic-gemini" },
    { GROQ_API_KEY: "gsk_synthetic" },
    { DEEPSEEK_API_KEY: "sk-synthetic" },
    { OPENROUTER_API_KEY: "sk-or-synthetic" },
    { ADMIN_GEMINI_API_KEY: "synthetic-admin-gemini" }
  ]) {
    const config = ai.aiConfig(env);
    assert.equal(config.configured, false);
    assert.deepEqual(config.writerOrder, ["victorious"]);
    await assert.rejects(ai.generate(request, { env, fetchImpl: async () => { throw new Error("must not call upstream"); } }), { code: "AI_NOT_CONFIGURED" });
  }
});

test("Victorious diagnostics expose the configured alias without exposing credentials", () => {
  const status = ai.describeProviders({ ...engine, AI_API_KEY: undefined, VICTORIOUS_API_KEY: "synthetic-private-key" });
  assert.equal(status.configured, true);
  assert.deepEqual(status.writer_order, ["victorious"]);
  assert.equal(status.victorious.runtime_setting.name, "VICTORIOUS_API_KEY");
  assert.doesNotMatch(JSON.stringify(status), /synthetic-private-key/);
});
