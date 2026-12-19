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

async function runAnthropic(page, challenge) {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is missing");
  const model = process.env.ANTHROPIC_MODEL || "claude-sonnet-4-5";
  let messages = [{
    role: "user",
    content: `${challenge.prompt}\nBrowser URL: ${page.url()}\nWork only in this page. Use the computer tool. Finish with a short answer and never claim success until the task is verified.`
  }];
  let answer = "";

  for (let step = 0; step < 30; step++) {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
        "anthropic-beta": "computer-use-2025-01-24"
      },
      body: JSON.stringify({
        model,
        max_tokens: 1200,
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

async function runOpenAI(page, challenge) {
  if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is missing");
  const model = process.env.OPENAI_MODEL || "computer-use-preview";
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

  for (let step = 0; step < 30; step++) {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${process.env.OPENAI_API_KEY}`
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

app.listen(PORT, "127.0.0.1", () => {
  console.log(`DeskArena running at http://127.0.0.1:${PORT}`);
});
