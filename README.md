# DeskArena

**Compare local AI plans without API keys or per-request charges.** DeskArena is a Windows desktop app that runs models through Ollama on your own computer, then highlights the strongest plan, the best balance, and the lowest-token option.

> DeskArena compares generated plans. It does not execute tasks on your desktop, and its plan-fit score is a simple heuristic—not proof that a task was completed.

## Screenshots

**Task setup** — enter a task, choose a response budget, and add local models to compare.

![DeskArena task setup with local model comparisons](screenshots/task-setup.png)

**Recommendation cards** — example UI showing plan-fit, balanced, and lower-token recommendations.

![Illustrative sample recommendation cards; scores and plans are sample data](screenshots/sample-recommendations.png)

The recommendation screenshot uses illustrative sample data to show the results layout; it is not a recorded model run.

## Download for Windows

Get the latest release from [GitHub Releases](https://github.com/JRYCodesYT/desk-arena/releases/latest). Download `DeskArena-Setup-1.0.0.exe`, run it, and follow the installer.

## Get started — no API keys needed

1. Install and open [Ollama for Windows](https://ollama.com/download).
2. Launch DeskArena.
3. In **Install a free local model**, keep `qwen3:4b` or enter another Ollama library model, then select **Download model**. Model files can take several gigabytes.
4. Enter a task, choose a response budget, and use **+ Add comparison** to include more installed models (up to eight).
5. Select **Compare local models**. DeskArena shows:
   - **Highest plan fit** — the strongest score from its local keyword/structure heuristic.
   - **Balanced pick** — plan fit weighed against response time and generated tokens.
   - **Lowest compute** — fewest generated tokens among plans close to the top score.

All comparisons run on the computer through Ollama and have **$0 API cost**. These options are not different paid price tiers; local models still use disk space, CPU/GPU, memory, and electricity. Start with a small model if your computer has limited memory.

## What DeskArena sends

Task text and model prompts are sent to the local Ollama service on your computer. The local model comparison feature does not call OpenAI, Anthropic, or xAI. Results are saved in the app's local browser storage unless you export them.

## Development

Requirements: Node.js 20+ and Ollama.

```sh
npm ci
npm start
```

For the Electron desktop app during development:

```sh
npm run desktop
```

Run the API test suite:

```sh
npm test
```

Create a Windows installer from Windows:

```powershell
npm ci
npm run package:win
```

## License

MIT. See [LICENSE](LICENSE).
