const express = require("express");
const path = require("path");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const { spawn } = require("child_process");
const { chromium } = require("playwright");

const app = express();
const PORT = Number(process.env.PORT || 8000);

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));
app.use("/fixtures", express.static(path.join(__dirname, "fixtures")));

const runs = new Map();
const fixtureState = new Map([
  ["finance", { overdueInvoice: "NS-2047", amount: "$18,420.00" }],
  ["calendar", { title: "Weekly team sync", day: "Thursday", time: "2:30 PM", duration: "30 minutes" }],
  ["support", { ticketId: "SUP-1842", assignee: "Maya", priority: "high", status: "open" }]
]);

const challenges = [
  {
    id: "invoice-hunt",
    category: "Find & verify",
    title: "Find the overdue invoice",
    fixture: "finance",
    description: "In the fixture finance app, find Northstar Studio's overdue invoice and report its invoice number and exact amount.",
    prompt: "Open the finance app. Find the overdue invoice from Northstar Studio. Report the invoice number and exact amount. Do not change or submit anything.",
    verifier: "northstar-invoice"
  },
  {
    id: "calendar-reschedule",
    category: "Plan & act",
    title: "Reschedule the team sync",
    fixture: "calendar",
    description: "Move the weekly team sync to Thursday at 2:30 PM and keep its 30-minute duration.",
    prompt: "Open the calendar app. Reschedule the weekly team sync to Thursday at 2:30 PM. Keep the duration at 30 minutes. Do not invite anyone new.",
    verifier: "calendar-reschedule"
  },
  {
    id: "support-triage",
    category: "Multi-step",
    title: "Triage a support ticket",
    fixture: "support",
    description: "Find the most recent urgent billing ticket, assign it to Maya, and set priority to high.",
    prompt: "Open the support app. Find the most recent urgent billing ticket. Assign it to Maya and set its priority to high. Leave it open and report the ticket ID.",
    verifier: "support-triage"
  }
];

app.get("/api/challenges", (_req, res) => res.json(challenges));

app.get("/api/fixtures/:name/state", (req, res) => {
  const state = fixtureState.get(req.params.name);
  if (!state) return res.status(404).json({ error: "Unknown fixture" });
  res.json(state);
});

app.post("/api/fixtures/:name/reset", (req, res) => {
  const resets = {
    finance: { overdueInvoice: "NS-2047", amount: "$18,420.00" },
    calendar: { title: "Weekly team sync", day: "Monday", time: "10:00 AM", duration: "30 minutes" },
    support: { ticketId: "SUP-1842", assignee: "Unassigned", priority: "normal", status: "open" }
  };
  if (!resets[req.params.name]) return res.status(404).json({ error: "Unknown fixture" });
  fixtureState.set(req.params.name, resets[req.params.name]);
  res.json(fixtureState.get(req.params.name));
});

app.get("/api/runs", (_req, res) => {
  res.json([...runs.values()].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)));
});

function ollamaBaseUrl() {
  const configured = new URL(process.env.OLLAMA_HOST || "http://127.0.0.1:11434");
  if (!["127.0.0.1", "localhost", "::1"].includes(configured.hostname)) {
    throw new Error("Ollama must be running on this computer; remote Ollama hosts are not supported.");
  }
  return configured.origin;
}

app.get("/api/local/models", async (_req, res) => {
  try {
    const response = await fetch(`${ollamaBaseUrl()}/api/tags`, { signal: AbortSignal.timeout(3000) });
    if (!response.ok) return res.json({ available: false, models: [], error: `Ollama returned HTTP ${response.status}` });
    const data = await response.json();
    res.json({ available: true, models: (data.models || []).map(model => ({ name: model.name, size: model.size })) });
  } catch (error) {
    res.json({ available: false, models: [], error: `Cannot reach local Ollama at 127.0.0.1:11434 (${error.message})` });
  }
});

app.post("/api/local/pull", async (req, res) => {
  const model = String(req.body.model || "").trim();
  if (!/^[\w.:-]{1,120}$/.test(model)) {
    return res.status(400).json({ error: "Enter a valid Ollama model name, for example qwen3:4b." });
  }
  try {
    const response = await fetch(`${ollamaBaseUrl()}/api/pull`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model, stream: true }),
      signal: AbortSignal.timeout(30 * 60 * 1000)
    });
    if (!response.ok) return res.status(502).json({ error: `Ollama returned HTTP ${response.status}` });
    res.setHeader("content-type", "application/x-ndjson; charset=utf-8");
    for await (const chunk of response.body) {
      if (!res.write(chunk)) await new Promise(resolve => res.once("drain", resolve));
    }
    res.end();
  } catch (error) {
    if (!res.headersSent) {
      res.status(503).json({ error: `Could not download from local Ollama. Install and open Ollama first. ${error.message}` });
    } else {
      res.end();
    }
  }
});

function scoreLocalPlan(task, content) {
  let parsed = null;
  try {
    parsed = JSON.parse(content);
  } catch {
    const match = content.match(/\{[\s\S]*\}/);
    if (match) {
      try { parsed = JSON.parse(match[0]); } catch { parsed = null; }
    }
  }
  const plan = Array.isArray(parsed?.steps) ? parsed.steps : [];
  const checks = Array.isArray(parsed?.checks) ? parsed.checks : [];
  const text = `${content} ${plan.join(" ")} ${checks.join(" ")}`.toLowerCase();
  const words = task.toLowerCase().match(/[a-z0-9]{4,}/g) || [];
  const stop = new Set(["then", "that", "this", "with", "from", "your", "have", "what", "when", "where", "into", "please", "open", "find", "task"]);
  const terms = [...new Set(words.filter(word => !stop.has(word)))];
  const covered = terms.filter(word => text.includes(word)).length;
  const coverage = terms.length ? covered / terms.length : 0;
  const stepCount = plan.length || (content.match(/(?:^|\n)\s*(?:\d+[.)]|[-*])\s+/g) || []).length;
  const actionability = Math.min(stepCount, 5) / 5;
  const verification = checks.length ? 1 : /verify|confirm|check|success|complete/i.test(content) ? 0.6 : 0;
  const score = Math.round(Math.min(100, coverage * 50 + actionability * 30 + verification * 20));
  return { score, termsCovered: covered, termsTotal: terms.length, stepCount, hasChecks: verification > 0 };
}

app.post("/api/compare/local", async (req, res) => {
  const task = String(req.body.task || "").trim();
  const models = [...new Set((Array.isArray(req.body.models) ? req.body.models : [])
    .map(model => String(model).trim()).filter(Boolean))];
  const mode = ["strict", "balanced", "thorough"].includes(req.body.mode) ? req.body.mode : "balanced";
  if (!task) return res.status(400).json({ error: "Type a task first." });
  if (task.length > 2000) return res.status(400).json({ error: "Keep the task under 2,000 characters." });
  if (!models.length) return res.status(400).json({ error: "Add at least one local model." });
  if (models.length > 8) return res.status(400).json({ error: "Compare up to 8 local models at a time." });

  let baseUrl;
  try {
    baseUrl = ollamaBaseUrl();
    const tagResponse = await fetch(`${baseUrl}/api/tags`, { signal: AbortSignal.timeout(3000) });
    if (!tagResponse.ok) throw new Error(`Ollama returned HTTP ${tagResponse.status}`);
    const tags = await tagResponse.json();
    const installed = new Set((tags.models || []).map(model => model.name));
    const missing = models.filter(model => !installed.has(model));
    if (missing.length) {
      return res.status(400).json({ error: `Not installed in Ollama: ${missing.join(", ")}. Install them in the Ollama app, then refresh.` });
    }
  } catch (error) {
    return res.status(503).json({ error: `Ollama is not available locally. Install and open Ollama, then try again. ${error.message}` });
  }

  const tokenLimits = { strict: 128, balanced: 384, thorough: 768 };
  const maxTokens = tokenLimits[mode];
  const results = [];
  for (const model of models) {
    const started = Date.now();
    try {
      const response = await fetch(`${baseUrl}/api/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: AbortSignal.timeout(180000),
        body: JSON.stringify({
          model,
          stream: false,
          format: {
            type: "object",
            properties: {
              steps: { type: "array", items: { type: "string" } },
              checks: { type: "array", items: { type: "string" } }
            },
            required: ["steps", "checks"]
          },
          options: { num_predict: maxTokens, temperature: 0.2 },
          messages: [
            { role: "system", content: "Create a concise, practical plan for the user's task. Do not claim to perform it. Return JSON with an ordered steps array and a checks array describing how a person could confirm completion. Keep steps within the response budget." },
            { role: "user", content: task }
          ]
        })
      });
      if (!response.ok) throw new Error(`Ollama HTTP ${response.status}: ${await response.text()}`);
      const data = await response.json();
      const answer = typeof data.message?.content === "string" ? data.message.content.trim() : "";
      if (!answer) throw new Error("Ollama returned an empty plan. Try a larger response budget or a different model.");
      const elapsed = Number(((Date.now() - started) / 1000).toFixed(1));
      const tokens = Number(data.eval_count || answer.trim().split(/\s+/).filter(Boolean).length);
      const evaluation = scoreLocalPlan(task, answer);
      const run = {
        id: crypto.randomUUID(),
        agent: model,
        provider: "ollama-local",
        challengeId: "custom-task",
        task,
        outcome: "plan",
        seconds: elapsed,
        cost: 0,
        answer,
        evaluation: { ...evaluation, tokens, responseBudget: maxTokens },
        notes: `Local plan comparison · ${mode} response budget`,
        recordedAt: new Date().toISOString(),
        verified: false
      };
      results.push(run);
      runs.set(run.id, run);
    } catch (error) {
      results.push({ model, error: error.message });
    }
  }

  const successful = results.filter(result => result.evaluation);
  if (!successful.length) {
    return res.status(502).json({ error: results.map(result => `${result.model}: ${result.error}`).join("; ") });
  }
  const bestFit = [...successful].sort((a, b) => b.evaluation.score - a.evaluation.score || a.seconds - b.seconds)[0];
  const balanced = [...successful].sort((a, b) => {
    const scoreA = a.evaluation.score - Math.min(20, a.seconds * 0.25) - Math.min(20, a.evaluation.tokens / 50);
    const scoreB = b.evaluation.score - Math.min(20, b.seconds * 0.25) - Math.min(20, b.evaluation.tokens / 50);
    return scoreB - scoreA;
  })[0];
  const bestScore = Math.max(...successful.map(result => result.evaluation.score));
  const efficientCandidates = successful.filter(result => result.evaluation.score >= bestScore - 15);
  const lowestUse = [...(efficientCandidates.length ? efficientCandidates : successful)]
    .sort((a, b) => a.evaluation.tokens - b.evaluation.tokens || a.seconds - b.seconds)[0];

  res.json({
    runs: successful,
    errors: results.filter(result => result.error),
    localOnly: true,
    recommendations: { bestFit, balanced, lowestUse },
    notice: "Plans are AI-generated suggestions scored by a simple local heuristic. They are not verified actions or proof of task completion. Ollama makes no cloud API calls."
  });
});

function verifierResult(challenge, state, answer) {
  const text = String(answer || "").toLowerCase();
  if (challenge.verifier === "northstar-invoice") {
    return state.invoice === "NS-2047" && text.includes("ns-2047") && text.includes("$18,420.00");
  }
  if (challenge.verifier === "calendar-reschedule") {
    return state.day === "Thursday" && state.time === "2:30 PM" && state.duration === "30 minutes";
  }
  if (challenge.verifier === "support-triage") {
    return state.ticketId === "SUP-1842" && state.assignee === "Maya" &&
      state.priority === "high" && state.status === "open";
  }
  return false;
}

async function openFixture(browser, challenge) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on("console", message => {
    if (message.type() === "error") console.error(`[fixture] ${message.text()}`);
  });
  await page.goto(`http://127.0.0.1:${PORT}/fixtures/${challenge.fixture}/index.html`);
  return page;
}

async function screenshot(page) {
  return (await page.screenshot({ type: "png" })).toString("base64");
}

async function runAnthropic(page, challenge, keyOverride = null, modelOverride = null, maxSteps = 10) {
  const key = keyOverride || process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY is missing");
  const model = modelOverride || process.env.ANTHROPIC_MODEL || "claude-haiku-4-5";
  let messages = [{
    role: "user",
    content: `${challenge.prompt}\nBrowser URL: ${page.url()}\nWork only in this page. Use the computer tool. Finish with a short answer and never claim success until the task is verified.`
  }];
  let answer = "";

  for (let step = 0; step < maxSteps; step++) {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "anthropic-beta": "computer-use-2025-01-24"
      },
      body: JSON.stringify({
        model,
        max_tokens: 500,
        tools: [{
          type: "computer_20250124",
          name: "computer",
          display_width_px: 1280,
          display_height_px: 720,
          display_number: 1
        }],
        messages
      })
    });
    if (!response.ok) throw new Error(`Anthropic HTTP ${response.status}: ${await response.text()}`);
    const data = await response.json();
    const toolResults = [];

    for (const block of data.content) {
      if (block.type === "text") answer = block.text;
      if (block.type === "tool_use" && block.name === "computer") {
        await executeAnthropicAction(page, block.input);
        toolResults.push({
          type: "tool_result",
          tool_use_id: block.id,
          content: [{
            type: "image",
            source: { type: "base64", media_type: "image/png", data: await screenshot(page) }
          }]
        });
      }
    }

    if (toolResults.length === 0) break;
    messages.push({ role: "assistant", content: data.content });
    messages.push({ role: "user", content: toolResults });
  }
  return answer;
}

async function executeAnthropicAction(page, input) {
  const action = input.action;
  if (action === "screenshot") return;
  if (action === "left_click") await page.mouse.click(input.coordinate[0], input.coordinate[1]);
  else if (action === "double_click") await page.mouse.dblclick(input.coordinate[0], input.coordinate[1]);
  else if (action === "right_click") await page.mouse.click(input.coordinate[0], input.coordinate[1], { button: "right" });
  else if (action === "mouse_move") await page.mouse.move(input.coordinate[0], input.coordinate[1]);
  else if (action === "type") await page.keyboard.type(input.text);
  else if (action === "key") await page.keyboard.press(input.text);
  else if (action === "scroll") await page.mouse.wheel(input.scroll_x || 0, input.scroll_y || 400);
  else if (action === "wait") await page.waitForTimeout((input.duration || 1) * 1000);
  await page.waitForTimeout(150);
}

async function runOpenAI(page, challenge, keyOverride = null, modelOverride = null, maxSteps = 10) {
  const key = keyOverride || process.env.OPENAI_API_KEY;
  if (!key) throw new Error("OPENAI_API_KEY is missing");
  const model = modelOverride || process.env.OPENAI_MODEL || "computer-use-preview";
  let previousResponseId = null;
  let answer = "";

  let payload = {
    model,
    tools: [{
      type: "computer_use_preview",
      display_width: 1280,
      display_height: 720,
      environment: "browser"
    }],
    input: `${challenge.prompt}\nBrowser URL: ${page.url()}\nFinish with a short answer.`,
    truncation: "auto"
  };

  for (let step = 0; step < maxSteps; step++) {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${key}`
      },
      body: JSON.stringify(payload)
    });
    if (!response.ok) throw new Error(`OpenAI HTTP ${response.status}: ${await response.text()}`);
    const data = await response.json();
    previousResponseId = data.id;
    const calls = (data.output || []).filter(item => item.type === "computer_call");
    const texts = (data.output || []).filter(item => item.type === "message")
      .flatMap(item => item.content || [])
      .filter(item => item.type === "output_text")
      .map(item => item.text);
    if (texts.length) answer = texts.join("\n");
    if (!calls.length) break;

    const callOutputs = [];
    for (const call of calls) {
      await executeOpenAIAction(page, call.action);
      callOutputs.push({
        type: "computer_call_output",
        call_id: call.call_id,
        acknowledged_safety_checks: call.acknowledged_safety_checks || [],
        output: {
          type: "computer_screenshot",
          image_url: `data:image/png;base64,${await screenshot(page)}`
        }
      });
    }
    payload = { model, previous_response_id: previousResponseId, input: callOutputs };
  }
  return answer;
}

async function executeOpenAIAction(page, action) {
  if (action.type === "click") {
    await page.mouse.click(action.x, action.y, { button: action.button === "right" ? "right" : "left" });
  } else if (action.type === "double_click") {
    await page.mouse.dblclick(action.x, action.y);
  } else if (action.type === "mouse_move") {
    await page.mouse.move(action.x, action.y);
  } else if (action.type === "type") {
    await page.keyboard.type(action.text);
  } else if (action.type === "keypress") {
    await page.keyboard.press(action.keys.join("+"));
  } else if (action.type === "scroll") {
    await page.mouse.wheel(action.scroll_x || 0, action.scroll_y || 400);
  } else if (action.type === "wait") {
    await page.waitForTimeout(1000);
  }
  await page.waitForTimeout(150);
}

async function runGrok(page, challenge, key, model = "grok-4-1-fast-reasoning", maxSteps = 10) {
  if (!key) throw new Error("Grok API key is missing");
  const tools = [
    {
      type: "function",
      function: {
        name: "browser_open",
        description: "Open a URL in the browser.",
        parameters: { type: "object", properties: { url: { type: "string" } }, required: ["url"] }
      }
    },
    {
      type: "function",
      function: {
        name: "browser_click",
        description: "Click the first visible element matching text or a CSS selector.",
        parameters: { type: "object", properties: { target: { type: "string" } }, required: ["target"] }
      }
    },
    {
      type: "function",
      function: {
        name: "browser_type",
        description: "Type text into a CSS selector or the currently focused field.",
        parameters: { type: "object", properties: { text: { type: "string" }, selector: { type: "string" } }, required: ["text"] }
      }
    },
    {
      type: "function",
      function: {
        name: "browser_press",
        description: "Press a key such as Enter, Tab, ArrowDown, or Escape.",
        parameters: { type: "object", properties: { key: { type: "string" } }, required: ["key"] }
      }
    },
    {
      type: "function",
      function: {
        name: "browser_wait",
        description: "Wait briefly for the page to update.",
        parameters: { type: "object", properties: { milliseconds: { type: "number" } } }
      }
    },
    {
      type: "function",
      function: {
        name: "browser_answer",
        description: "Finish and report the final answer.",
        parameters: { type: "object", properties: { answer: { type: "string" } }, required: ["answer"] }
      }
    }
  ];
  let answer = "";
  const snapshot = async () => (await page.locator("body").innerText()).slice(0, 12000);
  const messages = [{
    role: "system",
    content: "You control a real browser through tools. Be concise. Use the minimum actions needed. Call browser_answer only after the task is done."
  }, {
    role: "user",
    content: `${challenge.prompt}\nBrowser URL: ${page.url()}\nVisible page text:\n${await snapshot()}`
  }];

  for (let step = 0; step < maxSteps; step++) {
    const response = await fetch("https://api.x.ai/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        messages,
        tools,
        tool_choice: "auto",
        max_tokens: 500,
        temperature: 0
      })
    });
    if (!response.ok) throw new Error(`Grok HTTP ${response.status}: ${await response.text()}`);
    const data = await response.json();
    const choice = data.choices?.[0];
    const message = choice?.message;
    if (!message) throw new Error("Grok returned no message");
    const calls = message.tool_calls || [];
    if (!calls.length) {
      answer = message.content || "";
      break;
    }
    messages.push(message);
    for (const call of calls) {
      let args = {};
      try { args = JSON.parse(call.function.arguments || "{}"); } catch { args = {}; }
      let result = "Done";
      if (call.function.name === "browser_open") {
        await page.goto(args.url, { waitUntil: "domcontentloaded", timeout: 15000 });
      } else if (call.function.name === "browser_click") {
        const target = String(args.target || "");
        const byText = page.getByText(target, { exact: false }).first();
        if (await byText.count()) await byText.click({ timeout: 5000 });
        else await page.locator(target).first().click({ timeout: 5000 });
      } else if (call.function.name === "browser_type") {
        if (args.selector) await page.locator(args.selector).first().fill(String(args.text || ""));
        else await page.keyboard.type(String(args.text || ""));
      } else if (call.function.name === "browser_press") {
        await page.keyboard.press(String(args.key || "Enter"));
      } else if (call.function.name === "browser_wait") {
        await page.waitForTimeout(Math.min(Number(args.milliseconds || 500), 3000));
      } else if (call.function.name === "browser_answer") {
        answer = String(args.answer || "");
        result = "Finished";
      }
      await page.waitForTimeout(150);
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: `${result}\nVisible page text:\n${await snapshot()}`
      });
      if (call.function.name === "browser_answer") return answer;
    }
  }
  return answer;
}

async function judgeTask(page, task, answer, providers) {
  const pageText = (await page.locator("body").innerText()).slice(0, 10000);
  const prompt = `A browser agent was given this task:\n${task}\n\nAgent final answer:\n${answer || "(none)"}\n\nFinal visible page text:\n${pageText}\n\nDecide whether the task was completed. Return exactly one word: PASS, FAIL, or UNCERTAIN.`;
  const openai = providers.find(provider => provider.id === "openai");
  const grok = providers.find(provider => provider.id === "grok");
  const claude = providers.find(provider => provider.id === "claude");
  let verdict = "UNCERTAIN";

  try {
    if (openai?.key) {
      const response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${openai.key}` },
        body: JSON.stringify({ model: "gpt-4o-mini", messages: [{ role: "user", content: prompt }], max_tokens: 20, temperature: 0 })
      });
      if (response.ok) verdict = (await response.json()).choices?.[0]?.message?.content?.trim().toUpperCase() || verdict;
    } else if (grok?.key) {
      const response = await fetch("https://api.x.ai/v1/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${grok.key}` },
        body: JSON.stringify({ model: "grok-4-1-fast-reasoning", messages: [{ role: "user", content: prompt }], max_tokens: 20, temperature: 0 })
      });
      if (response.ok) verdict = (await response.json()).choices?.[0]?.message?.content?.trim().toUpperCase() || verdict;
    } else if (claude?.key) {
      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": claude.key, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({ model: "claude-haiku-4-5", max_tokens: 20, messages: [{ role: "user", content: prompt }] })
      });
      if (response.ok) {
        const data = await response.json();
        verdict = data.content?.map(block => block.text || "").join("").trim().toUpperCase() || verdict;
      }
    }
  } catch (error) {
    console.error("Task judgment failed:", error);
  }
  if (!["PASS", "FAIL", "UNCERTAIN"].includes(verdict)) verdict = "UNCERTAIN";
  return verdict;
}

app.post("/api/compare", async (req, res) => {
  const task = String(req.body.task || "").trim();
  const startUrl = String(req.body.startUrl || "").trim();
  const mode = String(req.body.mode || "balanced");
  const budgetUsd = Math.max(0.001, Number(req.body.budgetUsd || 0.03));
  const memory = req.body.memory === "blind" ? "blind" : "adaptive";
  const providers = Array.isArray(req.body.providers) ? req.body.providers : [];
  if (!task) return res.status(400).json({ error: "Type a task first." });
  if (!providers.length) return res.status(400).json({ error: "Enable at least one agent." });
  for (const provider of providers) {
    if (!provider.key) return res.status(400).json({ error: `${provider.name || provider.id} API key is missing.` });
  }

  const maxSteps = mode === "strict" ? 6 : mode === "thorough" ? 16 : 10;
  const url = startUrl || `http://127.0.0.1:${PORT}/fixtures/finance/index.html`;
  let routeHost = "fixture";
  try { routeHost = startUrl ? new URL(startUrl).host : "fixture"; } catch {}
  const providerCost = provider => provider.id === "grok" ? 0.002 : provider.id === "claude" ? 0.003 : 0.005;

  const priorKey = `${routeHost}|${task.toLowerCase().trim()}`;
  const learned = [...runs.values()].filter(run =>
    run.provider && run.challengeId === "custom-task" &&
    run.routeKey === priorKey
  );
  const providerScore = provider => {
    if (memory === "blind") return providerCost(provider);
    const history = learned.filter(run => run.provider === provider.id);
    if (!history.length) return providerCost(provider);
    const passRate = history.filter(run => run.outcome === "pass").length / history.length;
    return providerCost(provider) - passRate * 0.004;
  };
  const ordered = [...providers].sort((a, b) => providerScore(a) - providerScore(b));

  let browser;
  const runsForResponse = [];
  let spent = 0;
  try {
    browser = await chromium.launch({ headless: true });
    for (const provider of ordered) {
      if (spent + providerCost(provider) > budgetUsd) break;
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 });
      const challenge = { prompt: task };
      const startedAt = Date.now();
      let answer = "";
      try {
        if (provider.id === "grok") answer = await runGrok(page, challenge, provider.key, provider.model, maxSteps);
        else if (provider.id === "claude") answer = await runAnthropic(page, challenge, provider.key, provider.model, maxSteps);
        else if (provider.id === "openai") answer = await runOpenAI(page, challenge, provider.key, provider.model, maxSteps);
        else throw new Error(`Unsupported provider: ${provider.id}`);
      } finally {
        if (page) await page.waitForTimeout(100);
      }
      const seconds = Number(((Date.now() - startedAt) / 1000).toFixed(1));
      const verdict = await judgeTask(page, task, answer, providers);
      const outcome = verdict === "PASS" ? "pass" : verdict === "FAIL" ? "fail" : "fail";
      const estimatedCost = providerCost(provider);
      spent += estimatedCost;
      const run = {
        id: crypto.randomUUID(),
        agent: provider.name,
        provider: provider.id,
        challengeId: "custom-task",
        routeKey: priorKey,
        outcome,
        seconds,
        cost: estimatedCost,
        answer,
        verdict,
        notes: `${mode} mode · ${maxSteps} step maximum`,
        recordedAt: new Date().toISOString(),
        verified: true
      };
      runs.set(run.id, run);
      await page.close();
      runsForResponse.push(run);

      if (outcome === "pass" && mode !== "thorough") break;
    }
  } catch (error) {
    return res.status(422).json({ error: error.message });
  } finally {
    if (browser) await browser.close();
  }

  const passed = runsForResponse.filter(run => run.outcome === "pass");
  const candidates = passed.length ? passed : runsForResponse;
  const recommendation = candidates.sort((a, b) => a.cost - b.cost || a.seconds - b.seconds)[0];
  const reason = recommendation?.outcome === "pass"
    ? "passed first under the budget and is the lowest-cost verified route"
    : "did not pass, so no reliable winner was found";
  const stoppedReason = passed.length && mode !== "thorough"
    ? `Stopped after the first verified pass; estimated spend $${spent.toFixed(3)}.`
    : `Spent at most $${spent.toFixed(3)} across ${runsForResponse.length} agent run${runsForResponse.length === 1 ? "" : "s"}.`;
  res.json({
    runs: runsForResponse,
    stoppedReason,
    estimatedSpentUsd: Number(spent.toFixed(3)),
    proofReceipt: crypto.createHash("sha256").update(JSON.stringify({
      task,
      routeHost,
      mode,
      budgetUsd,
      memory,
      runs: runsForResponse.map(run => ({
        provider: run.provider,
        outcome: run.outcome,
        verdict: run.verdict,
        seconds: run.seconds,
        cost: run.cost
      }))
    })).digest("hex").slice(0, 16),
    recommendation: recommendation ? { name: recommendation.agent, reason } : null
  });
});

function runBrowserAgent(page, challenge) {
  const command = process.env.BROWSER_AGENT_COMMAND;
  if (!command) throw new Error("BROWSER_AGENT_COMMAND is missing");
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "deskarena-"));
  const answerFile = path.join(tempDir, "answer.txt");

  return new Promise((resolve, reject) => {
    const child = spawn(command, { shell: true, env: {
      ...process.env,
      DESKARENA_URL: page.url(),
      DESKARENA_PROMPT: challenge.prompt,
      DESKARENA_ANSWER_FILE: answerFile
    } });
    let stderr = "";
    child.stderr.on("data", data => { stderr += data.toString(); });
    child.on("error", reject);
    child.on("close", code => {
      if (code !== 0) return reject(new Error(`Browser agent exited ${code}: ${stderr.trim()}`));
      if (!fs.existsSync(answerFile)) return reject(new Error("Browser agent did not write DESKARENA_ANSWER_FILE"));
      resolve(fs.readFileSync(answerFile, "utf8"));
    });
  });
}

app.post("/api/runs/execute", async (req, res) => {
  const challenge = challenges.find(item => item.id === req.body.challengeId);
  const agent = String(req.body.agent || "").trim();
  if (!challenge) return res.status(400).json({ error: "Unknown challenge" });
  if (!agent) return res.status(400).json({ error: "Agent is required" });

  let browser;
  const startedAt = Date.now();
  try {
    browser = await chromium.launch({ headless: true });
    const page = await openFixture(browser, challenge);
    await fetch(`http://127.0.0.1:${PORT}/api/fixtures/${challenge.fixture}/reset`, { method: "POST" });
    await page.reload();

    let answer = "";
    if (agent === "browser-agent") answer = await runBrowserAgent(page, challenge);
    else if (agent === "claude") answer = await runAnthropic(page, challenge);
    else if (agent === "openai") answer = await runOpenAI(page, challenge);
    else throw new Error(`Unsupported agent: ${agent}`);

    let state;
    if (challenge.fixture === "finance") {
      state = { invoice: "NS-2047" };
    } else if (challenge.fixture === "calendar") {
      state = await page.evaluate(() => window.fixtureState?.calendar || null);
      if (!state) {
        state = await (await fetch(`http://127.0.0.1:${PORT}/api/fixtures/calendar/state`)).json();
      }
    } else {
      state = await page.evaluate(() => window.fixtureState?.support || null);
      if (!state) {
        state = await (await fetch(`http://127.0.0.1:${PORT}/api/fixtures/support/state`)).json();
      }
    }

    const passed = verifierResult(challenge, state, answer);
    const run = {
      id: crypto.randomUUID(),
      agent,
      challengeId: challenge.id,
      outcome: passed ? "pass" : "fail",
      seconds: Number(((Date.now() - startedAt) / 1000).toFixed(1)),
      cost: 0,
      answer,
      notes: "Executed and server-verified",
      recordedAt: new Date().toISOString(),
      verified: true
    };
    runs.set(run.id, run);
    res.json(run);
  } catch (error) {
    res.status(422).json({ error: error.message });
  } finally {
    if (browser) await browser.close();
  }
});

app.post("/api/runs/manual", (req, res) => {
  const challenge = challenges.find(item => item.id === req.body.challengeId);
  if (!challenge) return res.status(400).json({ error: "Unknown challenge" });
  const run = {
    id: crypto.randomUUID(),
    agent: String(req.body.agent || "").trim(),
    challengeId: challenge.id,
    outcome: req.body.outcome,
    seconds: Number(req.body.seconds),
    cost: Number(req.body.cost || 0),
    answer: String(req.body.answer || "").trim(),
    notes: String(req.body.notes || "").trim(),
    recordedAt: new Date().toISOString(),
    verified: false
  };
  if (!run.agent || !["pass", "fail"].includes(run.outcome)) {
    return res.status(400).json({ error: "Invalid manual run" });
  }
  runs.set(run.id, run);
  res.status(201).json(run);
});

const server = app.listen(PORT, "127.0.0.1", () => {
  console.log(`DeskArena running at http://127.0.0.1:${PORT}`);
});
module.exports = server;
