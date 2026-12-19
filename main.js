const { app, BrowserWindow, shell } = require("electron");
const path = require("path");
const { spawn } = require("child_process");

let serverProcess;
let mainWindow;
const serverUrl = "http://127.0.0.1:8000";

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 780,
    minHeight: 620,
    title: "DeskArena",
    backgroundColor: "#10130f",
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true
    }
  });
  mainWindow.loadURL(serverUrl);
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://") || url.startsWith("https://")) shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.on("closed", () => { mainWindow = null; });
}

async function waitForServer() {
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      const response = await fetch(`${serverUrl}/api/challenges`);
      if (response.ok) return true;
    } catch {
      await new Promise(resolve => setTimeout(resolve, 250));
    }
  }
  return false;
}

app.whenReady().then(async () => {
  serverProcess = spawn(process.execPath, [path.join(__dirname, "server.js")], {
    cwd: __dirname,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    stdio: "ignore"
  });
  const ready = await waitForServer();
  if (ready) createWindow();
  else {
    const { dialog } = require("electron");
    dialog.showErrorBox("DeskArena", "The local benchmark server could not start.");
    app.quit();
  }
});

app.on("window-all-closed", () => app.quit());
app.on("before-quit", () => {
  if (serverProcess && !serverProcess.killed) serverProcess.kill();
});
