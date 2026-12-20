# DeskArena

**Can your agent use a desktop?** DeskArena is a local-first task router for desktop and browser agents.

## Unique mode: prove the cheapest route

DeskArena treats a task as a routing problem:

- Try the lowest-cost eligible provider first.
- Stop at the first verified pass unless thorough mode is selected.
- Reorder providers using success history from the same app host and task.
- Never claim an outcome without a pass/fail verdict and a proof receipt.
- Keep task/provider evidence in the local run ledger.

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

The installer is written to `dist/DeskArena-Setup-*.exe`. API keys are entered in the app and remain in memory for the current session.

## Provider setup

### Grok

Set `XAI_API_KEY`, or enter the key in the app.

### Claude

Set `ANTHROPIC_API_KEY`, or enter the key in the app.

### OpenAI

Set `OPENAI_API_KEY`, or enter the key in the app.

## What works

- Reproducible browser task fixtures.
- Grok, Claude, OpenAI, and external browser-agent adapters.
- Server-side fixture verification for pass/fail results.
- Budgeted, first-pass routing.
- Local run history and proof receipts.

## Next up

- Exact provider usage and cost accounting.
- Screenshot and action trace storage.
- Persistent database and optional leaderboard.

## Project files

- `server.js` — benchmark API and agent runners
- `main.js` — Windows desktop shell
- `public/` — benchmark interface
- `fixtures/` — reproducible desktop task pages

## License

MIT. See [LICENSE](LICENSE).
