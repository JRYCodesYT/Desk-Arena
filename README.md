# DeskArena

**Can your agent use a desktop?** DeskArena is a local-first scorecard for comparing computer-use agents on the same real-world tasks.

This starter release gives you three standardized challenge prompts. Try the same prompt with different agents, record pass/fail, time, and cost, then share a link containing just that run. Results are stored in your browser and can be exported as JSON.

> **Honest-results note:** this version records self-reported outcomes. It does not control agents, capture screens, or automatically verify task completion. Use the same application state and setup for every run.

## Run locally

No dependencies or build step:

```sh
python3 -m http.server 8000
```

Open [http://localhost:8000](http://localhost:8000).

## What works

- Three repeatable challenge prompts with copy-to-clipboard.
- Local run history and pass-rate / agent counts.
- Per-run share links. A link contains only the selected run; it does not expose your local history or notes.
- JSON export of all locally stored runs.
- Responsive layout; no account or server required.

## Next up

- Automatic task verification and reproducible app fixtures.
- Agent adapters and one-command benchmark runs.
- Optional public, opt-in leaderboard with benchmark versioning.

## Project files

- `index.html` — app structure and starter challenge UI
- `styles.css` — responsive visual design
- `app.js` — challenge catalog, local results, sharing, and export

## License

MIT. See [LICENSE](LICENSE).
