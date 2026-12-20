# DeskArena

**Can your agent use a desktop?** DeskArena is a local-first task router for desktop and browser agents.

## Compare local models for free

DeskArena includes a free, local-only model comparison mode:

- Install and run Ollama locally; no paid API keys are needed.
- Download a model from inside DeskArena, then add multiple installed models to compare.
- Compare highest plan-fit, balanced, and lowest-token-use picks.
- Choose small, medium, or large response budgets.
- Keep comparisons on the device; API cost is $0.

The local mode generates task plans only. It does not operate a user's desktop or prove a real-world task was completed. Its plan-fit score is a lightweight heuristic, not an independent AI judgment. All local models have the same $0 API price; recommendations compare plan-fit and local resource use, not model purchase prices.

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

## Optional cloud provider setup

Cloud API adapters remain available in the server API, but the desktop comparison UI does not require or use them.

Install Ollama from [ollama.com/download](https://ollama.com/download) and open it. Then use **Download model** in DeskArena to download a model and **+ Add comparison** to compare more. Model files may take multiple GB of disk space. Running models uses local CPU/GPU and electricity; there is no API usage fee.

## What works

- Reproducible browser task fixtures.
- Local model discovery and in-app model downloads through Ollama.
- Add and compare up to eight local models per task.
- Three recommendation views: highest plan fit, balanced, and lowest token use.
- Local run history and plan-fit metrics.

## Next up

- Real desktop task execution and independent verification for local models.
- Calibrated task-quality evaluation beyond simple plan-fit heuristics.
- Persistent database and optional leaderboard.

## Project files

- `server.js` — benchmark API and agent runners
- `main.js` — Windows desktop shell
- `public/` — benchmark interface
- `fixtures/` — reproducible desktop task pages

## License

MIT. See [LICENSE](LICENSE).
