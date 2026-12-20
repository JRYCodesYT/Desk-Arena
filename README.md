# DeskArena

Give two Ollama models the same desktop task and compare their plans side by side. DeskArena shows how long each model took and how many tokens it generated. It doesn't click anything or run the plans.

![DeskArena model selection and task setup](screenshots/task-setup.png)

## One real run

Two small Ollama models got the same task: sort PDFs and photos **without deleting anything**. The faster one, SmolLM2 135M, took 1.6 seconds and suggested a folder for each file. Qwen2.5 0.5B took 3.2 seconds and scored higher, but one of its steps was to click Delete. Nothing was executed. That’s why the score is a rough comparison, not a verdict.

![DeskArena results from the real SmolLM2 and Qwen comparison](screenshots/real-run.png)

The screenshots show the current DeskArena UI with the plans and timings from that recorded CPU run. Your timings will vary.

## Try it on Windows

1. Install and open [Ollama](https://ollama.com/download).
2. Download the Windows setup file from [Releases](https://github.com/JRYCodesYT/desk-arena/releases/latest) and install DeskArena.
3. Download a model from DeskArena or pick one you already have. Model downloads can be several gigabytes.
4. Enter one task, select **Add model** to compare more than one, and click **Compare models**. You can compare up to eight.

Ollama runs on your computer. There's no API key or per-request fee. The plans are scored using keyword overlap, the number of steps, and whether they include checks. The score is a quick comparison, not a measure of whether a plan works. Run results stay in the app's local browser storage unless you export or share them.

## Run from source

Requires Node.js 20+ and Ollama.

```sh
npm ci
npm start
npm test
```

Use `npm run desktop` for the Electron window, or `npm run package:win` on Windows to build the installer.

## License

[MIT](LICENSE)
