let win;
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const fetch = require('node-fetch');
const { spawn } = require('child_process');
const createShortcuts = require('create-desktop-shortcuts');
const sudoPrompt = require('sudo-prompt');

const IS_PACKAGED = app.isPackaged;
const BASE_PATH = IS_PACKAGED ? process.resourcesPath : __dirname;
const LOG_DIR = path.join(process.env.LOCALAPPDATA, 'BEZ-Excel-Logs');
const LOG_FILE = path.join(LOG_DIR, 'log.txt');

const DOWNLOAD_URL = '<Zip File s3 url paste here>';
const ZIP_DEST = path.join(app.getPath('userData'), 'bez_exceladdin_frontend.zip');
const EXTRACT_DIR = path.join(app.getPath('userData'), 'bez_exceladdin_frontend');
const PACKAGE_DIR = path.join(EXTRACT_DIR, 'bez_exceladdin_frontend');

const NODE_MSI_PATH = path.join(BASE_PATH, 'assets', 'node-v22.17.1-x64.msi');
const VBS_PATH = path.join(BASE_PATH, 'create-desktop-shortcuts', 'src', 'windows.vbs');

if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });

function log(message, type = 'INFO') {
  const line = `[${new Date().toISOString()}] [${type}] ${message}\n`;
  fs.appendFileSync(LOG_FILE, line);
  console.log(line.trim());

  // Stream logs to renderer if window is ready
  if (win && win.webContents) {
    win.webContents.send('log', line);
  }
}


function runCommandWithShell(command, args, cwd, name, envOverrides = {}) {
  return new Promise((resolve, reject) => {
    const cmdLine = `"${command}" ${args.map(a => `"${a}"`).join(' ')}`;
    log(`Running ${name} in: ${cwd}`);
    log(`Command: ${cmdLine}`);

    const proc = spawn('powershell.exe', ['-Command', cmdLine], {
      cwd,
      shell: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, ...envOverrides }
    });

    proc.stdout.on('data', (data) => log(data.toString(), name));
    proc.stderr.on('data', (data) => log(data.toString(), `${name} ERR`));

    proc.on('exit', (code) => {
      if (code === 0) {
        log(`${name} completed with exit code 0`, name);
        resolve();
      } else {
        log(`${name} exited with code ${code}`, 'ERROR');
        reject(new Error(`${name} failed`));
      }
    });
  });
}

function installNode() {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(NODE_MSI_PATH)) {
      log(`Node MSI not found at ${NODE_MSI_PATH}`, 'ERROR');
      return reject(new Error('Node MSI not found'));
    }

    const cmd = `msiexec.exe /i "${NODE_MSI_PATH}" /qn /norestart`;
    log(`Installing Node.js using: ${cmd}`);

    sudoPrompt.exec(cmd, { name: 'BEZ Excel Installer' }, (err) => {
      if (err) {
        log(`Node installation error: ${err}`, 'ERROR');
        return reject(err);
      }
      log(`Node installed successfully`);
      resolve();
    });
  });
}

function downloadZip() {
  return fetch(DOWNLOAD_URL).then((res) => {
    if (!res.ok) throw new Error('Failed to download zip');
    return new Promise((resolve, reject) => {
      const fileStream = fs.createWriteStream(ZIP_DEST);
      res.body.pipe(fileStream);
      res.body.on('error', reject);
      fileStream.on('finish', () => {
        log(`Downloaded zip to: ${ZIP_DEST}`);
        resolve();
      });
    });
  });
}

function extractZip() {
  return new Promise((resolve, reject) => {
    const cmd = `& { Expand-Archive -Path '${ZIP_DEST}' -DestinationPath '${EXTRACT_DIR}' -Force }`;

    log(`Extracting ZIP with PowerShell: ${cmd}`);

    const proc = spawn('powershell.exe', [
      '-NoProfile',
      '-ExecutionPolicy', 'Bypass',
      '-Command', `"${cmd}"`
    ], {
      shell: true
    });

    proc.stdout.on('data', data => log(data.toString(), 'extractZip'));
    proc.stderr.on('data', data => log(data.toString(), 'extractZip ERR'));

    proc.on('exit', code => {
      if (code === 0) {
        log(`✅ Extracted zip to: ${EXTRACT_DIR}`);
        resolve();
      } else {
        log(`❌ ZIP extraction failed with code ${code}`, 'ERROR');
        reject(new Error('Expand-Archive failed'));
      }
    });
  });
}



function runNpmInstall() {
  return new Promise((resolve, reject) => {
    const cmd = 'cmd.exe';
    const args = ['/c', 'npm install --force'];
    log(`Running npm install in: ${PACKAGE_DIR}`);
    log(`Command: ${cmd} ${args.join(' ')}`);

    const proc = spawn(cmd, args, {
      cwd: PACKAGE_DIR,
      env: process.env,
      stdio: ['pipe', 'pipe', 'pipe']
    });

    proc.stdout.on('data', data => log(data.toString(), 'npm install'));
    proc.stderr.on('data', data => log(data.toString(), 'npm install ERR'));

    proc.on('exit', code => {
      if (code === 0) {
        log(`npm install completed with exit code 0`, 'npm install');
        resolve();
      } else {
        log(`npm install exited with code ${code}`, 'ERROR');
        reject(new Error('npm install failed'));
      }
    });
  });
}


function trustDevCert() {
  return new Promise((resolve, reject) => {
    const cmd = 'cmd.exe';
    const args = ['/c', 'npx office-addin-dev-certs install'];
    log(`Running dev-cert trust in: ${PACKAGE_DIR}`);
    log(`Command: ${cmd} ${args.join(' ')}`);

    const proc = spawn(cmd, args, {
      cwd: PACKAGE_DIR,
      env: process.env,
      stdio: ['pipe', 'pipe', 'pipe']
    });

    proc.stdout.on('data', data => log(data.toString(), 'dev-cert'));
    proc.stderr.on('data', data => log(data.toString(), 'dev-cert ERR'));

    proc.on('exit', code => {
      if (code === 0) {
        log(`dev-cert completed with exit code 0`, 'dev-cert');
        resolve();
      } else {
        log(`dev-cert exited with code ${code}`, 'ERROR');
        reject(new Error('dev-cert failed'));
      }
    });
  });
}
function runWithAutoYes(command, cwd, name) {
  return new Promise((resolve, reject) => {
    const escapedCommand = command.replace(/"/g, '""'); // Escape double quotes for PowerShell

    const psScript = `
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = "cmd.exe"
$psi.Arguments = "/c ${escapedCommand}"
$psi.WorkingDirectory = "${cwd}"
$psi.RedirectStandardInput = $true
$psi.RedirectStandardOutput = $true
$psi.RedirectStandardError = $true
$psi.UseShellExecute = $false
$psi.CreateNoWindow = $true

$process = New-Object System.Diagnostics.Process
$process.StartInfo = $psi
$process.Start() | Out-Null

for ($i = 0; $i -lt 5; $i++) {
  Start-Sleep -Milliseconds 800
  $process.StandardInput.WriteLine('y')
}

$stdout = $process.StandardOutput.ReadToEnd()
$stderr = $process.StandardError.ReadToEnd()
$process.WaitForExit()
exit $process.ExitCode
`.trim();

    const tmpScriptPath = path.join(app.getPath('temp'), `auto-yes-${Date.now()}.ps1`);
    fs.writeFileSync(tmpScriptPath, psScript); // ✅ write to temp file

    const ps = spawn('powershell.exe', [
      '-NoProfile',
      '-ExecutionPolicy', 'Bypass',
      '-File', tmpScriptPath // ✅ run from temp file
    ]);

    ps.stdout.on('data', data => log(data.toString(), name));
    ps.stderr.on('data', data => log(data.toString(), `${name} ERR`));

    ps.on('exit', code => {
      fs.unlink(tmpScriptPath, () => {}); // clean up
      if (code === 0) {
        log(`${name} completed successfully`);
        resolve();
      } else {
        log(`${name} failed with exit code ${code}`, 'ERROR');
        reject(new Error(`${name} failed`));
      }
    });
  });
}

function runNpmStart() {
  return runWithAutoYes('npm start', PACKAGE_DIR, 'npm start');
}

function createAppShortcuts() {
  return new Promise((resolve) => {
    const shortcutOptions = {
      windows: {
        filePath: 'npm',
        outputPath: path.join(process.env.USERPROFILE, 'Desktop'),
        name: 'BEZ Excel Addin',
        arguments: 'start',
        workingDirectory: PACKAGE_DIR,
        scriptPath: VBS_PATH
      }
    };

    const result = createShortcuts(shortcutOptions);
    log(`Shortcut creation result: ${JSON.stringify(result)}`);
    resolve();
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 800,
    height: 600,
    webPreferences: {
      preload: path.join(__dirname, 'installer', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    },
    icon: path.join(BASE_PATH, 'assets', 'bez_icon.ico')
  });

  win.loadFile(path.join(BASE_PATH, 'installer', 'index.html'));
}

const { ipcMain } = require('electron');

ipcMain.handle('start-install', async () => {
  try {
    await installNode();

    const nodeInstallPath = 'C:\\Program Files\\nodejs';
    process.env.PATH = `${nodeInstallPath};${process.env.PATH}`;
    log(`Manually patched PATH: ${process.env.PATH}`);

    await downloadZip();
    await extractZip();
    await runNpmInstall();
    await trustDevCert();
    await runNpmStart();
    await createAppShortcuts();

    log('✅ Installation complete!');
    return { success: true };
  } catch (err) {
    log(`[FATAL ERROR] ${err.message}`, 'FATAL');
    return { success: false, error: err.message };
  }
});



app.whenReady().then(createWindow);