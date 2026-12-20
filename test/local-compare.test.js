const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { createServer } = require("node:http");
const path = require("node:path");
const { after, before, test } = require("node:test");

const projectRoot = path.resolve(__dirname, "..");
let appProcess;
let ollama;
let appUrl;
let ollamaUrl;

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve(server.address().port);
    });
  });
}

before(async () => {
  ollama = createServer((req, res) => {
    if (req.url === "/api/tags") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({
        models: [{ name: "small:latest", size: 100 }, { name: "medium:latest", size: 200 }, { name: "empty:latest", size: 300 }]
      }));
    }
    if (req.url === "/api/pull") {
      req.resume();
      res.writeHead(200, { "content-type": "application/x-ndjson" });
      return res.end('{"status":"pulling manifest"}\n{"status":"success"}\n');
    }
    if (req.url === "/api/chat") {
      let body = "";
      req.on("data", chunk => { body += chunk; });
      req.on("end", () => {
        const model = JSON.parse(body).model;
        const plan = {
          steps: [`Review task details for ${model}`, "Create an ordered actionable plan", "Verify the result"],
          checks: ["Check that every requested requirement is satisfied"]
        };
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({
          message: { content: model === "empty:latest" ? " \n " : JSON.stringify(plan) },
          eval_count: model.startsWith("small") ? 16 : 34
        }));
      });
      return;
    }
    res.writeHead(404).end();
  });
  const ollamaPort = await listen(ollama);
  ollamaUrl = `http://127.0.0.1:${ollamaPort}`;

  const reservation = createServer();
  const appPort = await listen(reservation);
  await new Promise(resolve => reservation.close(resolve));
  appUrl = `http://127.0.0.1:${appPort}`;
  appProcess = spawn(process.execPath, ["server.js"], {
    cwd: projectRoot,
    env: { ...process.env, PORT: String(appPort), OLLAMA_HOST: ollamaUrl },
    stdio: "ignore"
  });

  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const response = await fetch(`${appUrl}/api/local/models`);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error("DeskArena test server did not start");
});

after(async () => {
  if (appProcess && appProcess.exitCode === null) appProcess.kill();
  if (ollama?.listening) await new Promise(resolve => ollama.close(resolve));
});

test("discovers local models, proxies model downloads, and compares without API keys", async () => {
  const modelsResponse = await fetch(`${appUrl}/api/local/models`);
  const models = await modelsResponse.json();
  assert.equal(models.available, true);
  assert.deepEqual(models.models.map(model => model.name), ["small:latest", "medium:latest", "empty:latest"]);

  const pullResponse = await fetch(`${appUrl}/api/local/pull`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: "small:latest" })
  });
  assert.equal(pullResponse.ok, true);
  assert.match(await pullResponse.text(), /"status":"success"/);

  const compareResponse = await fetch(`${appUrl}/api/compare/local`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      task: "Review task details and verify the result",
      models: ["small:latest", "medium:latest"],
      mode: "balanced"
    })
  });
  const comparison = await compareResponse.json();
  assert.equal(compareResponse.ok, true);
  assert.equal(comparison.localOnly, true);
  assert.equal(comparison.runs.length, 2);
  assert.ok(comparison.runs.every(run => run.cost === 0 && run.verified === false));
  assert.ok(comparison.runs.every(run => run.evaluation.score > 0));
  assert.ok(comparison.recommendations.bestFit);
  assert.ok(comparison.recommendations.balanced);
  assert.ok(comparison.recommendations.lowestUse);
});

test("rejects models that are not installed locally", async () => {
  const response = await fetch(`${appUrl}/api/compare/local`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ task: "Do work", models: ["not-installed:latest"] })
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /Not installed/);
});

test("blank Ollama replies cannot appear in recommendations", async () => {
  async function compare(models) {
    return fetch(`${appUrl}/api/compare/local`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ task: "Sort files", models })
    });
  }
  const failed = await compare(["empty:latest"]);
  assert.equal(failed.status, 502);
  assert.match((await failed.json()).error, /empty plan/);

  const mixed = await compare(["empty:latest", "small:latest"]);
  assert.equal(mixed.status, 200);
  const result = await mixed.json();
  assert.deepEqual(result.runs.map(run => run.agent), ["small:latest"]);
  assert.deepEqual(result.errors.map(error => error.model), ["empty:latest"]);
  assert.ok(Object.values(result.recommendations).every(run => run.agent === "small:latest"));
});
