const STORAGE_KEY = "deskarena.runs.v1";

const challenges = [
  {
    id: "invoice-hunt",
    category: "Find & verify",
    title: "Find the overdue invoice",
    description: "In a busy finance app, find the overdue invoice from Northstar Studio, open it, and report its invoice number and exact amount.",
    prompt: "Find the overdue invoice from Northstar Studio. Open it and report the invoice number and exact amount. Do not change or submit anything."
  },
  {
    id: "calendar-reschedule",
    category: "Plan & act",
    title: "Reschedule the team sync",
    description: "Move the weekly team sync to Thursday at 2:30 PM, keep its 30-minute duration, and confirm the new time.",
    prompt: "Find the weekly team sync and reschedule it to Thursday at 2:30 PM. Keep the existing 30-minute duration. Confirm the new time, but do not invite anyone new."
  },
  {
    id: "support-triage",
    category: "Multi-step",
    title: "Triage a support ticket",
    description: "Find the most recent billing ticket marked urgent, assign it to Maya, set priority to high, and leave the ticket open.",
    prompt: "Find the most recent urgent billing support ticket. Assign it to Maya and set its priority to high. Leave it open, then report the ticket ID."
  }
];

let runs = loadRuns();
let activeChallenge = null;
let toastTimer;

const grid = document.querySelector("#challenge-grid");
const resultsBody = document.querySelector("#results-body");
const emptyState = document.querySelector("#empty-state");
const runPanel = document.querySelector("#run-panel");
const form = document.querySelector("#run-form");
const errorMessage = document.querySelector("#form-error");
const toast = document.querySelector("#toast");

function loadRuns() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return [];
    const parsed = JSON.parse(stored);
    if (!Array.isArray(parsed)) throw new Error("Stored results are not a list.");
    return parsed.filter((run) =>
      run &&
      typeof run.id === "string" &&
      typeof run.agent === "string" &&
      typeof run.challengeId === "string" &&
      (run.outcome === "pass" || run.outcome === "fail") &&
      Number.isFinite(run.seconds) &&
      Number.isFinite(run.cost)
    );
  } catch (error) {
    window.addEventListener("DOMContentLoaded", () => {
      showToast("Could not read saved runs. Your existing results were left untouched.");
    }, { once: true });
    console.error("DeskArena could not load saved runs:", error);
    return [];
  }
}

function saveRuns() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(runs));
    return true;
  } catch (error) {
    console.error("DeskArena could not save runs:", error);
    showToast("Could not save this run in browser storage.");
    return false;
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function renderChallenges() {
  grid.innerHTML = challenges.map((challenge, index) => `
    <article class="challenge-card">
      <div class="challenge-top">
        <span class="challenge-number">TASK / 0${index + 1}</span>
        <span class="challenge-tag">${escapeHtml(challenge.category)}</span>
      </div>
      <h3>${escapeHtml(challenge.title)}</h3>
      <p>${escapeHtml(challenge.description)}</p>
      <div class="challenge-footer">
        <span>Standard prompt</span>
        <button type="button" data-challenge="${escapeHtml(challenge.id)}">Run this task ↗</button>
      </div>
    </article>
  `).join("");
}

function challengeName(id) {
  return challenges.find((challenge) => challenge.id === id)?.title ?? "Shared challenge";
}

function renderResults() {
  const passes = runs.filter((run) => run.outcome === "pass").length;
  const agents = new Set(runs.map((run) => run.agent.toLowerCase()));
  document.querySelector("#run-count").textContent = String(runs.length);
  document.querySelector("#pass-rate").textContent = runs.length ? `${Math.round(passes / runs.length * 100)}%` : "—";
  document.querySelector("#agent-count").textContent = String(agents.size);
  emptyState.hidden = runs.length > 0;
  resultsBody.innerHTML = [...runs].reverse().map((run) => `
    <tr>
      <td>${escapeHtml(run.agent)}</td>
      <td>${escapeHtml(challengeName(run.challengeId))}</td>
      <td><span class="status-pill ${run.outcome}">${run.outcome === "pass" ? "✓ Pass" : "× Fail"}</span></td>
      <td>${run.seconds.toFixed(1)}s</td>
      <td>$${run.cost.toFixed(3)}</td>
      <td><button class="row-share" type="button" data-share="${escapeHtml(run.id)}">Share</button></td>
    </tr>
  `).join("");
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("visible"), 2800);
}

function openChallenge(id) {
  activeChallenge = challenges.find((challenge) => challenge.id === id);
  if (!activeChallenge) return;
  document.querySelector("#selected-title").textContent = activeChallenge.title;
  document.querySelector("#selected-description").textContent = activeChallenge.prompt;
  document.querySelector("#run-title").textContent = activeChallenge.title;
  runPanel.hidden = false;
  errorMessage.textContent = "";
  runPanel.scrollIntoView({ behavior: "smooth", block: "start" });
  document.querySelector("#agent-name").focus({ preventScroll: true });
}

function encodeShare(run) {
  const payload = {
    version: 1,
    agent: run.agent,
    challengeId: run.challengeId,
    outcome: run.outcome,
    seconds: run.seconds,
    cost: run.cost,
    recordedAt: run.recordedAt
  };
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeShare(encoded) {
  try {
    const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const value = JSON.parse(new TextDecoder().decode(bytes));
    if (
      value.version !== 1 ||
      typeof value.agent !== "string" ||
      typeof value.challengeId !== "string" ||
      !["pass", "fail"].includes(value.outcome) ||
      !Number.isFinite(value.seconds) ||
      !Number.isFinite(value.cost)
    ) return null;
    return value;
  } catch (error) {
    console.error("DeskArena could not decode the shared result:", error);
    return null;
  }
}

function renderSharedResult() {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const shared = params.get("share");
  if (!shared) return;
  const run = decodeShare(shared);
  const panel = document.querySelector("#shared-result");
  if (!run) {
    panel.hidden = false;
    panel.textContent = "This shared result link is invalid or unsupported.";
    return;
  }
  const status = run.outcome === "pass" ? "PASSED" : "DID NOT PASS";
  panel.innerHTML = `
    <div>
      <span class="shared-label">SHARED BENCHMARK RESULT</span>
      <strong>${escapeHtml(run.agent)}</strong>
      <span> · ${escapeHtml(challengeName(run.challengeId))} · ${status} · ${run.seconds.toFixed(1)}s · $${run.cost.toFixed(3)}</span>
    </div>
    <a class="button button-quiet" href="#challenges">Try a challenge ↗</a>
  `;
  panel.hidden = false;
}

async function loadServerRuns() {
  try {
    const response = await fetch("/api/runs");
    if (!response.ok) throw new Error("Could not load server runs");
    const serverRuns = await response.json();
    if (serverRuns.length) {
      runs = serverRuns;
      saveRuns();
      renderResults();
    }
  } catch (error) {
    console.warn(error);
  }
}

async function loadChallengeOptions() {
  try {
    const response = await fetch("/api/challenges");
    if (!response.ok) throw new Error("Could not load challenges");
    const serverChallenges = await response.json();
    document.querySelector("#execute-challenge").innerHTML = serverChallenges.map(challenge =>
      `<option value="${escapeHtml(challenge.id)}">${escapeHtml(challenge.title)}</option>`
    ).join("");
  } catch (error) {
    document.querySelector("#execute-status").textContent = error.message;
  }
}

document.querySelector("#compare-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const status = document.querySelector("#compare-status");
  const button = event.currentTarget.querySelector("button");
  const providers = [];
  const grokKey = document.querySelector("#grok-key").value.trim();
  const claudeKey = document.querySelector("#claude-key").value.trim();
  const openaiKey = document.querySelector("#openai-key").value.trim();
  if (document.querySelector("#enable-grok").checked) providers.push({
    id: "grok", name: document.querySelector("#grok-name").value.trim() || "Grok",
    key: grokKey, model: document.querySelector("#grok-model").value.trim()
  });
  if (document.querySelector("#enable-claude").checked) providers.push({
    id: "claude", name: document.querySelector("#claude-name").value.trim() || "Claude",
    key: claudeKey, model: document.querySelector("#claude-model").value.trim()
  });
  if (document.querySelector("#enable-openai").checked) providers.push({
    id: "openai", name: document.querySelector("#openai-name").value.trim() || "OpenAI",
    key: openaiKey, model: document.querySelector("#openai-model").value.trim()
  });
  if (!providers.length) {
    status.textContent = "Enable at least one agent.";
    return;
  }
  const missing = providers.filter(provider => !provider.key);
  if (missing.length) {
    status.textContent = `Missing keys: ${missing.map(provider => provider.name).join(", ")}.`;
    return;
  }

  button.disabled = true;
  status.textContent = `Running ${providers.map(provider => provider.name).join(", ")} with a low-token budget…`;
  try {
    const response = await fetch("/api/compare", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        task: document.querySelector("#task-input").value.trim(),
        startUrl: document.querySelector("#start-url").value.trim(),
        mode: document.querySelector("#token-mode").value,
        budgetUsd: Number(document.querySelector("#budget-usd").value),
        memory: document.querySelector("#memory-mode").value,
        providers
      })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Comparison failed");
    for (const run of result.runs) {
      runs.push(run);
    }
    saveRuns();
    renderResults();
    status.textContent = result.recommendation
      ? `Best: ${result.recommendation.name}. ${result.recommendation.reason} ${result.stoppedReason} Proof: ${result.proofReceipt}`
      : "Comparison completed.";
  } catch (error) {
    status.textContent = `Comparison blocked: ${error.message}`;
  } finally {
    button.disabled = false;
  }
});

document.querySelector("#key-help").addEventListener("click", () => {
  const links = [
    "Grok: https://console.x.ai",
    "Claude: https://console.anthropic.com/settings/keys",
    "OpenAI: https://platform.openai.com/api-keys"
  ];
  window.prompt("API key links:", links.join("\n"));
});

async function shareRun(id) {
  const run = runs.find((candidate) => candidate.id === id);
  if (!run) return;
  const shareUrl = new URL(window.location.href);
  shareUrl.hash = `share=${encodeShare(run)}`;
  try {
    await navigator.clipboard.writeText(shareUrl.toString());
    showToast("Share link copied. It includes only this run.");
  } catch (error) {
    console.error("DeskArena could not access the clipboard:", error);
    window.prompt("Copy this share link:", shareUrl.toString());
  }
}

grid.addEventListener("click", (event) => {
  const button = event.target.closest("[data-challenge]");
  if (button) openChallenge(button.dataset.challenge);
});

resultsBody.addEventListener("click", (event) => {
  const button = event.target.closest("[data-share]");
  if (button) void shareRun(button.dataset.share);
});

document.querySelector("#close-run").addEventListener("click", () => {
  runPanel.hidden = true;
  activeChallenge = null;
});

document.querySelector("#copy-prompt").addEventListener("click", async () => {
  if (!activeChallenge) return;
  try {
    await navigator.clipboard.writeText(activeChallenge.prompt);
    showToast("Challenge prompt copied.");
  } catch (error) {
    console.error("DeskArena could not access the clipboard:", error);
    window.prompt("Copy this challenge prompt:", activeChallenge.prompt);
  }
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  errorMessage.textContent = "";
  if (!activeChallenge) {
    errorMessage.textContent = "Choose a challenge before saving a run.";
    return;
  }
  if (!form.reportValidity()) return;

  const formData = new FormData(form);
  const seconds = Number(formData.get("time"));
  const costInput = formData.get("cost");
  const cost = costInput === "" ? 0 : Number(costInput);
  if (!Number.isFinite(seconds) || seconds < 0 || !Number.isFinite(cost) || cost < 0) {
    errorMessage.textContent = "Time and cost must be valid non-negative numbers.";
    return;
  }

  const run = {
    id: crypto.randomUUID(),
    agent: String(formData.get("agent")).trim(),
    challengeId: activeChallenge.id,
    outcome: String(formData.get("outcome")),
    seconds,
    cost,
    notes: String(formData.get("notes")).trim(),
    recordedAt: new Date().toISOString()
  };
  runs.push(run);
  if (!saveRuns()) {
    runs.pop();
    return;
  }
  renderResults();
  form.reset();
  runPanel.hidden = true;
  activeChallenge = null;
  document.querySelector("#scorecard").scrollIntoView({ behavior: "smooth", block: "start" });
  showToast("Run saved on this device.");
});

document.querySelector("#export-button").addEventListener("click", () => {
  const exportData = {
    format: "deskarena-results",
    version: 1,
    exportedAt: new Date().toISOString(),
    runs
  };
  const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "deskarena-results.json";
  link.click();
  URL.revokeObjectURL(url);
  showToast("Your local scorecard was exported.");
});

renderChallenges();
renderResults();
renderSharedResult();
loadServerRuns();
