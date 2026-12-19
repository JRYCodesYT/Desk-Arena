# DeskArena

**Can your agent use a desktop?** DeskArena is a local-first scorecard for comparing computer-use agents on the same real-world tasks.

DeskArena now includes reproducible browser fixtures, automated provider adapters, and server-side result verification.

## Unique mode: prove the cheapest route

DeskArena treats a task as a routing problem, not a vanity benchmark:

- Try the lowest-cost eligible provider first.
- Stop at the first verified pass unless thorough mode is selected.
- Reorder providers using success history from the same app host and task.
- Never claim an outcome without a pass/fail verdict and a proof receipt.
- Keep task/provider evidence available in the local run ledger.

## Run locally

```sh
npm install
npx playwright install chromium
npm start
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000).

## Windows desktop app

```powershell
npm install
npx playwright install chromium
npm run desktop
```

To build an installer:

```powershell
npm run package:win
```

The installer is written to `dist/DeskArena-Setup-*.exe`. On Windows, API keys are entered in the app and remain in memory for the current session; they are not written to project files or Git.

## Automated agents

### Claude computer use

Set `ANTHROPIC_API_KEY`. Optionally set `ANTHROPIC_MODEL`.

```sh
ANTHROPIC_API_KEY=... npm start
```

### OpenAI computer use

Set `OPENAI_API_KEY`. Optionally set `OPENAI_MODEL`.

```sh
OPENAI_API_KEY=... npm start
```

### Browser-agent executable

Set `BROWSER_AGENT_COMMAND` to a command that controls a browser. DeskArena provides:

- `DESKARENA_URL`
- `DESKARENA_PROMPT`
- `DESKARENA_ANSWER_FILE`

The command must write its final answer to `DESKARENA_ANSWER_FILE`.

```sh
BROWSER_AGENT_COMMAND="node /path/to/my-agent.js" npm start
```

## What works

- Three repeatable browser challenge fixtures.
- Automated Claude, OpenAI, and external browser-agent adapters.
- Server-side fixture verification for pass/fail results.
- Local run history and pass-rate / agent counts.
- Per-run share links. A link contains only the selected run; it does not expose your local history or notes.
- JSON export of all locally stored runs.
- Responsive layout; no account or server required.

## Next up

- Cost reporting and usage accounting.
- Screenshot and action trace storage.
- Persistent database and optional public leaderboard.
- Optional public, opt-in leaderboard with benchmark versioning.

## Project files

- `server.js` — benchmark API and agent runners
- `public/` — benchmark interface
- `fixtures/` — reproducible desktop task pages

## License

MIT. See [LICENSE](LICENSE).
