const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const fs   = require('fs');
const os   = require('os');
const crypto = require('crypto');
const { analyzeWithMidas } = require('./ai-analyzer');

let mainWindow;

app.on('ready', () => {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'src', 'preload.js')
    }
  });

  mainWindow.loadFile(path.join('src', 'index.html'));
  mainWindow.webContents.openDevTools(); // Remove in production
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('analyze-depth', async (_event, { dataURL }) => {
  return await analyzeWithMidas(dataURL);
});

ipcMain.handle('generate-marigold', async (_event, { dataURL }) => {
  const id         = crypto.randomBytes(8).toString('hex');
  const inputPath  = path.join(os.tmpdir(), `marigold_in_${id}.png`);
  const outputPath = path.join(os.tmpdir(), `marigold_out_${id}.png`);

  // Write the renderer's dataURL as a PNG temp file
  const base64 = dataURL.split(',')[1];
  fs.writeFileSync(inputPath, Buffer.from(base64, 'base64'));

  try {
    await runPython(inputPath, outputPath);
    const outBuffer    = fs.readFileSync(outputPath);
    const normalMapDataURL = 'data:image/png;base64,' + outBuffer.toString('base64');
    return { normalMapDataURL };
  } finally {
    try { fs.unlinkSync(inputPath);  } catch {}
    try { fs.unlinkSync(outputPath); } catch {}
  }
});

function runPython(inputPath, outputPath) {
  return new Promise((resolve, reject) => {
    const scriptPath = path.join(__dirname, 'scripts', 'marigold_infer.py');
    // Use project venv if it exists, otherwise fall back to system python
    const venvPython = process.platform === 'win32'
      ? path.join(__dirname, '.venv', 'Scripts', 'python.exe')
      : path.join(__dirname, '.venv', 'bin', 'python');
    const cmd = fs.existsSync(venvPython) ? venvPython : (process.platform === 'win32' ? 'python' : 'python3');
    const proc = spawn(cmd, [scriptPath, inputPath, outputPath]);

    proc.stderr.on('data', data => {
      console.log('[Marigold]', data.toString().trimEnd());
    });

    proc.on('close', code => {
      if (code === 0) resolve();
      else reject(new Error(`Marigold process exited with code ${code}`));
    });

    proc.on('error', err => {
      reject(new Error(`Failed to start Python: ${err.message}`));
    });
  });
}

module.exports = { mainWindow };
