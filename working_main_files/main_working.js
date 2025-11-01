const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const unzipper = require('unzipper');
const fetch = require('node-fetch');
const { spawn } = require('child_process');
const createShortcuts = require('create-desktop-shortcuts');
const sudoPrompt = require('sudo-prompt');

const LOG_PATH = path.join(process.env.LOCALAPPDATA, 'BEZ-Excel-Logs', 'log.txt');
const NODE_INSTALLER = path.join(__dirname, 'assets', 'node-v22.17.1-x64.msi');
const ZIP_URL = '<s3 URL paste here>';
const ZIP_DEST = path.join(app.getPath('userData'), 'fvsaddinv0.zip');
const EXTRACT_PATH = path.join(app.getPath('userData'), 'fvsaddinv0');

function log(msg) {
  const logDir = path.dirname(LOG_PATH);
  if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });
  const time = new Date().toISOString();
  fs.appendFileSync(LOG_PATH, `[${time}] ${msg}\n`);
}

function createWindow() {
  const win = new BrowserWindow({
    width: 800,
    height: 600,
    backgroundColor: '#000020',
    webPreferences: { nodeIntegration: true, contextIsolation: false },
    icon: path.join(__dirname, 'assets', 'bez_icon.ico')
  });
  win.loadFile(path.join(__dirname, 'installer', 'index.html'));
}

function installNodeMSI() {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(NODE_INSTALLER)) {
      return reject(new Error('Node.js MSI installer not found.'));
    }

    log('[INFO] Installing Node.js...');
    const psCommand = `Start-Process msiexec.exe -ArgumentList '/i "${NODE_INSTALLER}" /quiet /norestart' -Wait -NoNewWindow`;

    sudoPrompt.exec(`powershell.exe -Command "${psCommand}"`, { name: 'BEZ Installer' }, (err) => {
      if (err) {
        log(`[ERROR] Node.js installation failed: ${err}`);
        return reject(err);
      }

      log('[INFO] Node.js installed successfully.');
      refreshEnvPath();
      resolve();
    });
  });
}

function refreshEnvPath() {
  try {
    const newPath = process.env.PATH + ';C:\\Program Files\\nodejs;C:\\Program Files (x86)\\nodejs';
    process.env.PATH = newPath;
    log(`[DEBUG] PATH updated: ${process.env.PATH}`);
  } catch (err) {
    log(`[WARN] Failed to refresh PATH: ${err}`);
  }
}

function downloadZip() {
  return new Promise((resolve, reject) => {
    log(`[INFO] Downloading zip from ${ZIP_URL}`);
    fetch(ZIP_URL)
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const dest = fs.createWriteStream(ZIP_DEST);
        res.body.pipe(dest);
        res.body.on('error', err => reject(err));
        dest.on('finish', () => {
          log('[INFO] Zip downloaded.');
          resolve();
        });
      })
      .catch(err => {
        log(`[ERROR] Download failed: ${err}`);
        reject(err);
      });
  });
}

function unzipFile() {
  return new Promise((resolve, reject) => {
    log('[INFO] Extracting zip...');
    fs.createReadStream(ZIP_DEST)
      .pipe(unzipper.Extract({ path: EXTRACT_PATH }))
      .on('close', () => {
        log('[INFO] Extraction complete.');
        resolve();
      })
      .on('error', err => {
        log(`[ERROR] Unzip failed: ${err}`);
        reject(err);
      });
  });
}

function findNodeAndNpmPaths() {
  const candidates = [
    'C:\\Program Files\\nodejs',
    'C:\\Program Files (x86)\\nodejs'
  ];

  for (const base of candidates) {
    const nodePath = path.join(base, 'node.exe');
    const npmCmd = path.join(base, 'npm.cmd');

    if (fs.existsSync(nodePath) && fs.existsSync(npmCmd)) {
      log(`[INFO] Found node.exe at ${nodePath}`);
      log(`[INFO] Found npm.cmd at ${npmCmd}`);
      return { nodePath, npmCmd };
    }
  }

  log(`[ERROR] node.exe or npm.cmd not found in: ${candidates.join(', ')}`);
  throw new Error('Node.js not found. Please ensure it was installed correctly.');
}

function runNpmCommands() {
  const { npmCmd } = findNodeAndNpmPaths();
  const appDir = path.join(EXTRACT_PATH, 'fvsaddinv0');
  const options = { cwd: appDir, windowsHide: true, shell: true };

  if (!fs.existsSync(path.join(appDir, 'package.json'))) {
    throw new Error(`package.json not found at ${appDir}`);
  }

  log(`[INFO] Running npm install in: ${appDir}`);

  const install = spawn(`"${npmCmd}"`, ['install'], options);
  install.stdout.on('data', d => log(`[npm install] ${d}`));
  install.stderr.on('data', d => log(`[npm install ERR] ${d}`));

  return new Promise((resolve, reject) => {
    install.on('exit', code => {
      if (code !== 0) {
        log(`[ERROR] npm install exited with code ${code}`);
        return reject(new Error(`npm install failed`));
      }

      log('[INFO] npm install completed.');

      log('[INFO] Running npm start...');
      const start = spawn(`"${npmCmd}"`, ['start'], options);

      start.stdin.write('y\n');
      start.stdin.end();

      start.stdout.on('data', d => log(`[npm start] ${d}`));
      start.stderr.on('data', d => log(`[npm start ERR] ${d}`));

      start.on('exit', code => {
        if (code !== 0) {
          log(`[ERROR] npm start exited with code ${code}`);
          return reject(new Error(`npm start failed`));
        }

        log('[INFO] App started successfully.');
        resolve();
      });
    });
  });
}

function createShortcutsToApp() {
  const { npmCmd } = findNodeAndNpmPaths();
  const appDir = path.join(EXTRACT_PATH, 'fvsaddinv0');

  const result = createShortcuts({
    windows: {
      filePath: npmCmd,
      arguments: 'start',
      workingDirectory: appDir,
      name: 'BEZ Excel Addin',
      comment: 'Launch BEZ Excel Office Add-in',
      icon: path.join(__dirname, 'assets', 'bez_icon.ico'),
      desktop: true,
      startMenu: true
    }
  });

  log(result ? '[INFO] Shortcuts created.' : '[WARN] Shortcut creation failed.');
}

async function performFullSetup() {
  try {
    createWindow();
    await installNodeMSI();
    await downloadZip();
    await unzipFile();
    await runNpmCommands();
    createShortcutsToApp();
    log('[SUCCESS] Installation complete.');
  } catch (err) {
    log(`[FATAL ERROR] ${err.message}`);
  }
}

app.whenReady().then(performFullSetup);
