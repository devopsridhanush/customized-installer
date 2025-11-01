const { app, BrowserWindow, ipcMain, Menu, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { execSync, spawn } = require('child_process');
const https = require('https');
const sudoPrompt = require('sudo-prompt');
const URL = 'Insert URL here where your manifest xml exists';
const { performUninstall, finishAndCleanup } = require(path.join(__dirname, 'installer_final', 'inproc_uninstall'));
// ==== TEMP: force-install-failure for testing ====
const TEST_FAIL_INSTALL = false;           // set to false or delete when done
const TEST_FAIL_AT = 'after-admin';       // you can change to other tags later
// ================================================


const {
  PRODUCT_GUID, UNINSTALL_GUID,
  PROGRAM_DATA, STATE_DIR, STATE_FILE,
  ensureDirSync, atomicWrite,
  makeState, addFileRel, addDirRel, addShortcutAbs, addRegKey,
  writeHKLMStatePointerReg,
  writeARPEntryReg
} = require(path.join(__dirname, 'installer_final', 'uninstall_scripts'));
let currentFlow = null; // 'install' | 'uninstall' | null
let mainWindow;

let installInProgress = false;

function beginOpOrFail() {
  if (installInProgress) return false;
  installInProgress = true;
  return true;
}
function endOp() {
  installInProgress = false;
}


const LOG_DIR = path.join(process.env.LOCALAPPDATA, 'BEZ-Excel-Logs');
const LOG_FILE = path.join(LOG_DIR, 'log.txt');
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  fs.appendFileSync(LOG_FILE, line);
  console.log(line.trim());
  if (mainWindow?.webContents) {
    mainWindow.webContents.send('log', line);
  }
}

function getDesktopPath() {
  try {
    // Ask Windows for the *real* Desktop (handles OneDrive redirection)
    const out = execSync(
      `powershell -NoProfile -Command "[Environment]::GetFolderPath('Desktop')"`,
      { encoding: 'utf8' }
    ).trim();
    if (out) return out;
  } catch {}
  // Fallback
  return path.join(process.env.USERPROFILE || '', 'Desktop');
}

// **Ask for Admin Rights Before Anything Else**
function requestAdminRights() {
  return new Promise((resolve, reject) => {
    // Ask for admin rights at the very beginning
    sudoPrompt.exec('echo Requesting Admin Privileges...', { name: 'BEZ Excel Installer' }, (error, stdout, stderr) => {
      if (error) {
        console.error('Admin privileges not granted. Error:', stderr || error.message);
        return reject(new Error('Admin privileges are required to proceed.'));
      }
      console.log('Admin privileges granted');
      resolve();  // Admin rights granted
    });
  });
}

// === Detect existing install via HKLM pointer -> ProgramData state ===
function regQueryValue64(keyPath, valueName) {
  try {
    const out = execSync(`reg query "${keyPath}" /v ${valueName} /reg:64`, { encoding: 'utf8' });
    const m = out.match(/\s+REG_\w+\s+(.*)$/m);
    return m ? m[1].trim() : null;
  } catch {
    return null;
  }
}

function findProductGuidUnderHKLM() {
  const base = 'HKLM\\Software\\BEZ\\ExcelAddin';
  try {
    const out = execSync(`reg query "${base}" /s /reg:64`, { encoding: 'utf8' });
    const m = out.match(/\\ExcelAddin\\(\{[A-F0-9\-]+\})/i);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

function readExistingState() {
  const productGuid = findProductGuidUnderHKLM();
  if (!productGuid) return null;

  const prodKey   = `HKLM\\Software\\BEZ\\ExcelAddin\\${productGuid}`;
  const statePath = regQueryValue64(prodKey, 'StateFile');
  if (!statePath || !fs.existsSync(statePath)) return null;

  try {
    const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    const installDir = state?.installDir && fs.existsSync(state.installDir) ? state.installDir : null;
    if (!installDir) return null;
    return { productGuid, prodKey, statePath, state, installDir };
  } catch {
    return null;
  }
}

// ---- Copy Uninstaller.exe into <installDir>\Uninstall ----
function resolveUninstallerSource() {
  // Accept a few common filenames so you don’t have to rename your asset
  const candidates = [
    'Uninstall.exe',
    'Uninstall-BEZ-Excel-Addin.exe',
    'uninstall.exe',
  ];
  const base = app.isPackaged ? process.resourcesPath : __dirname;   // packaged vs dev
  const assetsDir = path.join(base, 'assets');

  for (const name of candidates) {
    const p = path.join(assetsDir, name);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function copyUninstallerToInstallDir(installDir) {
  const src = resolveUninstallerSource();
  if (!src) {
    log('❌ Uninstaller asset not found in assets/. Expected one of: Uninstall.exe, Uninstall-BEZ-Excel-Addin.exe');
    return null;
  }
  const uninstallDir = path.join(installDir, 'Uninstall');
  try { fs.mkdirSync(uninstallDir, { recursive: true }); } catch {}

  const dest = path.join(uninstallDir, 'Uninstall.exe'); // normalize the name at destination
  try {
    fs.copyFileSync(src, dest);
    log(`🧹 Copied Uninstaller → ${dest}`);
    return dest;
  } catch (e) {
    log(`❌ Failed to copy Uninstaller: ${e.message}`);
    return null;
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 800,
    height: 600,
    show: true,                                  // show immediately
    icon: path.join(__dirname, 'assets', 'logo.png'),
    webPreferences: {
      preload: path.join(__dirname, 'installer_final', 'index.js'),
      contextIsolation: true,
      nodeIntegration: false
    },
    frame: false,
    resizable: false
  });

  Menu.setApplicationMenu(null);

  // Go straight to the welcome screen
  mainWindow.loadFile(
    path.join(__dirname, 'installer_final', 'screens', 'welcome', 'welcome.html')
  );
}

// Uncomment this function if you want to wait for npm to be available after Node.js installation
// This is useful if you need to ensure npm is ready before proceeding with the installation
// function waitForNpmAvailable(timeoutMs = 20000, intervalMs = 1000) {
//   return new Promise((resolve, reject) => {
//     const start = Date.now();
//     function check() {
//       try {
//         // Try running "npm --version"
//         execSync('npm --version', { stdio: 'ignore' });
//         return resolve();
//       } catch (e) {
//         if (Date.now() - start > timeoutMs) {
//           return reject(new Error('npm is still not available after Node.js installation!'));
//         }
//         setTimeout(check, intervalMs);
//       }
//     }
//     check();
//   });
// }


function runAsAdmin(command, tag) {
  return new Promise((resolve, reject) => {
    log(`Running with elevated permissions: ${command}`, tag);
    sudoPrompt.exec(command, { name: 'BEZ Excel Installer' }, (error, stdout, stderr) => {
      if (error) {
        log(`[${tag} ERR] ${error.message}`);
        return reject(error);
      }
      if (stdout) log(`[${tag}] ${stdout}`);
      if (stderr) log(`[${tag} ERR] ${stderr}`);
      resolve();
    });
  });
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.on('go-to-screen', (_evt, screenName) => {
  if (!mainWindow) return;

  const uninstallerFile = (subpath) =>
    path.join(__dirname, 'uninstaller-app', 'screens', subpath);

  // ----- installer screens -----
  switch (screenName) {
    case 'welcome': {
      const fullPath = path.join(__dirname, 'installer_final', 'screens', 'welcome', 'welcome.html');
      mainWindow.loadFile(fullPath);
      return;
    }
    case 'terms':
    case 'detect_install':
    case 'choose_path':
    case 'install_progress':
    case 'finish': {
      if (screenName === 'install_progress') currentFlow = 'install';

      // If we're in uninstall flow and a page asks for "finish",
      // route to the uninstaller finish page instead.
      if (screenName === 'finish' && currentFlow === 'uninstall') {
        currentFlow = null;
        mainWindow.loadFile(uninstallerFile('finish/finish.html'));
        return;
      }

      // 👇 folder is the screenName; file is a simple filename
      const fileMap = {
        terms:            'terms.html',
        detect_install:   'detect.html',
        choose_path:      'path.html',
        install_progress: 'install.html',
        finish:           'finish.html',
      };

      const fullPath = path.join(
        __dirname,
        'installer_final',
        'screens',
        screenName,                // <-- correct folder name (e.g. detect_install)
        fileMap[screenName]        // <-- correct file name inside that folder
      );
      mainWindow.loadFile(fullPath);
      return;
    }

    // ----- uninstaller screens -----
    case 'uninstall_progress': {
      currentFlow = 'uninstall';
      mainWindow.loadFile(uninstallerFile('progress/progress.html'));
      return;
    }
    case 'uninstall_finish': {
      currentFlow = null;
      mainWindow.loadFile(uninstallerFile('finish/finish.html'));
      return;
    }
    default:
      return;
  }
});

ipcMain.on('minimize-window', () => mainWindow?.minimize());
ipcMain.on('close-window', () => mainWindow?.close());

ipcMain.handle('choose-directory', async () => {
  const result = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory'] });
  return result.canceled ? null : result.filePaths[0];
});

ipcMain.handle('get-disk-free-space', async (_, folderPath) => {
  try {
    const drive = folderPath.split(':')[0] + ':\\';
    const cmd = `cmd.exe /c dir /-C "${drive}"`;
    const out = execSync(cmd, { encoding: 'utf8' });
    const match = out.match(/([0-9,\.]+)\s+bytes free/i);
    if (!match) return null;
    const bytesFree = parseInt(match[1].replace(/[,\.]/g, ''));
    const gb = bytesFree / (1024 * 1024 * 1024);
    return gb.toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' GB';
  } catch {
    return null;
  }
});

ipcMain.handle('check-installed', async () => {
  const info = readExistingState();
  if (!info) return { installed: false };
  return {
    installed: true,
    installDir: info.installDir,
    productGuid: info.productGuid,
    statePath: info.statePath,
    user: process.env.USERNAME || process.env.USER || null,
  };
});

// Handling the runOfficeSideload event triggered on the finish screen
ipcMain.handle('runOfficeSideload', async (_evt, p) => {
  try {
    // p can be:
    //  - the parent folder (e.g., "F:\sample excel add in")
    //  - the install dir (e.g., "F:\sample excel add in\BEZ Excel-addin")
    //  - the full manifest path (e.g., "...\BEZ Excel-addin\manifest.xml")

    let manifestPath = p || '';
    log(`runOfficeSideload: input path = ${manifestPath}`);

    // If they passed a directory, try common spots
    if (!/manifest\.xml$/i.test(manifestPath)) {
      const try1 = path.join(manifestPath, 'manifest.xml');                     // installDir\manifest.xml
      const try2 = path.join(manifestPath, 'BEZ Excel-addin', 'manifest.xml');  // parent\BEZ Excel-addin\manifest.xml

      if (fs.existsSync(try1)) {
        manifestPath = try1;
        log(`Resolved manifest path using try1 = ${manifestPath}`);
      } else if (fs.existsSync(try2)) {
        manifestPath = try2;
        log(`Resolved manifest path using try2 = ${manifestPath}`);
      } else {
        manifestPath = try1; // fallback guess
        log(`Manifest not found at try1 or try2, falling back to ${manifestPath}`);
      }
    } else {
      log(`Manifest path already looks like a file = ${manifestPath}`);
    }

    // PATH patching
    const nodeInstallPath = 'C:\\Program Files\\nodejs';
    process.env.PATH = `${nodeInstallPath};${process.env.PATH}`;
    log(`Patched PATH with Node.js folder: ${nodeInstallPath}`);

    const officeAddinPath = path.join(process.env.APPDATA, 'npm');
    process.env.PATH = `${officeAddinPath};${process.env.PATH}`;
    log(`Patched PATH with npm global folder: ${officeAddinPath}`);

    // Run the office add-in command with dynamic 'yes' response
    const cmd = `echo y | office-addin-debugging start --app excel "${manifestPath}"`;
    log(`Executing sideload command: ${cmd}`);

    await runAsAdmin(cmd, 'Run Office Add-in');
    log('✅ Sideload command executed successfully');
    return { success: true };
  } catch (err) {
    log(`❌ Sideload failed: ${err.message}`);
    return { success: false, error: err.message };
  }
});

function installNode() {
  return new Promise((resolve, reject) => {
    try{
      execSync('node -v', { stdio: 'ignore' });
      log('✅ Node.js is already installed, skipping installation.');
      return resolve(); // Node.js is already installed, no need to install again
    } catch (e) {
      log('⚠️ Node.js not found, proceeding with installation.');
    }
    const msiPath = app.isPackaged
      ? path.join(process.resourcesPath, 'assets', 'node-v22.17.1-x64.msi')
      : path.join(__dirname, 'assets', 'node-v22.17.1-x64.msi');
    if (!fs.existsSync(msiPath)) {
      log(`❌ Node MSI not found at ${msiPath}`);
      return reject(new Error('Node MSI missing'));
    }

    const cmd = `msiexec /i "${msiPath}" /qn /norestart`;
    log(`Installing Node.js using: ${cmd}`);

    sudoPrompt.exec(cmd, { name: 'BEZ Excel Installer' }, (error) => {
      if (error) {
        log(`❌ Node.js installation failed: ${error.message}`);
        return reject(error);
      }
      log('✅ Node.js installed successfully.');
      resolve();
    });
  });
}

function createDefaultFolder() {
  const folderPath = 'C:\\Program Files\\BEZ Excel-addin';

  // Check if the folder exists
  if (!fs.existsSync(folderPath)) {
    try {
      fs.mkdirSync(folderPath, { recursive: true }); // Create the folder
      console.log(`✅ Created folder: ${folderPath}`);
    } catch (error) {
      console.log(`❌ Failed to create folder: ${error.message}`);
      throw new Error(`Failed to create folder: ${folderPath}`);
    }
  } else {
    console.log(`Folder already exists: ${folderPath}`);
  }
}

function createInstallFolder(installDir) {
  if (!installDir) throw new Error('installDir not provided');
  if (!fs.existsSync(installDir)) {
    fs.mkdirSync(installDir, { recursive: true });
    console.log(`✅ Created folder: ${installDir}`);
  } else {
    console.log(`Folder already exists: ${installDir}`);
  }
}

function sendUninstallProgress(percent, message) {
  if (mainWindow?.webContents) {
    mainWindow.webContents.send('uninstall-progress', { percent, message });
  }
}

// === helpers at top-level in main.js ===
function sendProgress(percent, message) {
  if (mainWindow?.webContents) {
    mainWindow.webContents.send('install-progress', { percent, message });
  }
}

// Smoothly increment progress while a long task runs
function startProgressPump({ from = 50, to = 95, everyMs = 1200, message = '', step } = {}) {
  let current = from;
  const autoStep = Math.max(1, Math.round((to - from) / 20)); // default ~20 ticks
  const tick = (typeof step === 'number' && step > 0) ? step : autoStep;

  const timer = setInterval(() => {
    current = Math.min(to, current + tick);
    sendProgress(current, message);
  }, everyMs);

  return {
    stop(finalPercent, finalMessage) {
      clearInterval(timer);
      if (typeof finalPercent === 'number') {
        sendProgress(finalPercent, finalMessage || message);
      }
    }
  };
}

function downloadFile(url, destPath) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(destPath);
    
    // Set headers, including User-Agent to mimic browser request
    const options = {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
      }
    };
    
    https.get(url, options, res => {
      if (res.statusCode !== 200) {
        return reject(new Error(`Download failed: ${res.statusCode}`));
      }

      res.pipe(file);

      file.on('finish', () => {
        file.close();
        console.log(`✅ Downloaded content to ${destPath}`);
        resolve();
      });
    }).on('error', err => {
      fs.unlink(destPath, () => {});
      reject(err);
    });
  });
}

const os = require('os');

function createDesktopShortcut(installPath) {
  const batchPath = path.join(installPath, 'launch_addin.bat');
  const iconPath  = path.join(installPath, 'icon.ico');

  // Write the temporary VBS to the system temp folder, not Program Files
  const vbsPath = path.join(
    os.tmpdir(),
    `bez_create_shortcut_${Date.now()}_${process.pid}.vbs`
  );

  const vbsScript = `
Set oWS = CreateObject("WScript.Shell")
sLinkFile = oWS.SpecialFolders("Desktop") & "\\\\BEZ Excel Add-in.lnk"
Set oLink = oWS.CreateShortcut(sLinkFile)
oLink.TargetPath = "${batchPath.replace(/\\/g, '\\\\')}"
oLink.IconLocation = "${iconPath.replace(/\\/g, '\\\\')}"
oLink.WindowStyle = 1
oLink.Save
`.trim();

  fs.writeFileSync(vbsPath, vbsScript, 'utf8');

  return new Promise((resolve, reject) => {
    // Use full path to 64-bit wscript to avoid WOW64 surprises
    const systemRoot = process.env.SystemRoot || 'C:\\Windows';
    const wscriptExe = path.join(systemRoot, 'System32', 'wscript.exe');
    const cmd = `"${wscriptExe}" "${vbsPath}"`;

    sudoPrompt.exec(cmd, { name: 'BEZ Excel Installer' }, (error) => {
      // best-effort cleanup
      try { if (fs.existsSync(vbsPath)) fs.unlinkSync(vbsPath); } catch {}

      if (error) {
        log(`❌ Failed to create shortcut: ${error.message}`);
        return reject(error);          // <-- IMPORTANT: return so we don't log success
      }

      log('✅ Desktop shortcut created successfully.');
      resolve({ success: true });
    });
  });
}

// For running commands with PowerShell, you can use the following function
// Uncomment and use as needed
// function execCmd(cmd, cwd, tag) {
//   return new Promise((resolve, reject) => {
//     const systemRoot = process.env.SystemRoot || 'C:\\Windows';
//     const cmdExe = path.join(systemRoot, 'System32', 'cmd.exe');
//     const proc = spawn(cmdExe, ['/c', cmd], { cwd, env: process.env });
//     proc.stdout.on('data', data => log(`[${tag}] ${data}`));
//     proc.stderr.on('data', data => log(`[${tag} ERR] ${data}`));
//     proc.on('exit', code => {
//       code === 0 ? resolve() : reject(new Error(`${tag} failed with code ${code}`));
//     });
//   });
// }

ipcMain.handle('start-installation-process', async (_evt, installPath) => {
  if (!beginOpOrFail()) return { success: false, error: 'Another operation is already running.' };
  try {
    // // 0 → 5 : Admin rights
    // sendProgress(2, 'Requesting administrator permissions…');
    // await requestAdminRights();
    // log('Admin rights granted, proceeding with installation.');
    // sendProgress(5, 'Administrator permissions granted.');

    // 0 → 5 : Admin rights
    sendProgress(2, 'Requesting administrator permissions…');
    await requestAdminRights();
    log('Admin rights granted, proceeding with installation.');
    sendProgress(5, 'Administrator permissions granted.');

    // ==== TEMP: simulate failure here (safe point, no pumps active) ====
    if (TEST_FAIL_INSTALL && TEST_FAIL_AT === 'after-admin') {
      throw new Error('Simulated test failure (after admin check)');
    }
    // ===================================================================

    // ── Decide final install directory ───────────────────────────────────────────
    // If user picked "X:\SomePath", we install at "X:\SomePath\BEZ Excel-addin".
    // If they picked a path that already ends with "BEZ Excel-addin", use it as-is.
    // If nothing picked, fall back to C:\Program Files\BEZ Excel-addin.
    const DEFAULT_BASE   = 'C:\\Program Files';
    const INSTALL_FOLDER = 'BEZ Excel-addin';
    const baseChosen = (installPath && installPath.trim()) ? installPath.trim() : DEFAULT_BASE;
    const endsWithBez = /(^|\\)BEZ Excel-addin$/i.test(baseChosen);
    const installDir  = endsWithBez ? baseChosen : path.join(baseChosen, INSTALL_FOLDER);
    log(`📁 Resolved installDir: ${installDir}`);

    // 5 → 15 : Ensure install folder (pump while creating)
    const p1 = startProgressPump({ from: 5, to: 15, everyMs: 1500, message: 'Creating installation folder…' });
    createInstallFolder(installDir);
    log(`📁 Verified installDir exists: ${installDir} (created if missing)`);
    p1.stop(15, `Installation folder ready at ${installDir}.`);

    // 15 → 35 : Node.js (pump; fast if already installed)
    sendProgress(15, 'Checking Node.js…');
    const p2 = startProgressPump({ from: 15, to: 35, everyMs: 4000, message: 'Installing Node.js…' });
    await installNode();   // your function already skips if present
    p2.stop(35, 'Node.js ready.');

    // 35 → 40 : PATH patch (quick)
    sendProgress(38, 'Configuring environment…');
    const nodeInstallPath = 'C:\\Program Files\\nodejs';
    process.env.PATH = `${nodeInstallPath};${process.env.PATH}`;
    log(`Manually patched PATH: ${process.env.PATH}`);
    sendProgress(40, 'Environment configured.');
    // 40 → 45 : Download manifest (shorter pump)
    const manifestURL  = URL;
    const manifestDest = path.join(installDir, 'manifest.xml');
    const p3 = startProgressPump({ from: 40, to: 45, everyMs: 1000, message: 'Downloading manifest…' });
    await downloadFile(manifestURL, manifestDest);
    log(`🧩 Wrote manifest.xml → ${manifestDest}`);
    p3.stop(45, 'Manifest downloaded.');
      
    // 45 → 51 : Prepare launcher, copy icon, copy uninstaller, create shortcut (fine-grained)
    const pPrep = startProgressPump({
      from: 45,
      to: 51,
      everyMs: 800,
      message: 'Preparing launcher & shortcuts…',
      step: 1
    });
    
    // Copy icon + create launcher
    const iconSrc = app.isPackaged
      ? path.join(process.resourcesPath, 'assets', 'icon.ico')
      : path.join(__dirname, 'assets', 'icon.ico');
    const iconDest = path.join(installDir, 'icon.ico');
    fs.copyFileSync(iconSrc, iconDest);
    log(`🖼️  Copied icon → ${iconDest}`);
    
    const addinBatchPath = path.join(installDir, 'launch_addin.bat');
    fs.writeFileSync(addinBatchPath, `@echo off\r\noffice-addin-debugging start --app excel "%~dp0manifest.xml"`);
    log(`🚀 Created launcher → ${addinBatchPath}`);
    
    // Copy uninstaller into <installDir>\Uninstall
    const uninstallerPath = copyUninstallerToInstallDir(installDir);
    
    // Desktop shortcut (do it now so we can record it into state)
    let desktopLnk = null;
    const shortcutResult = await createDesktopShortcut(installDir);
    if (shortcutResult?.success) {
      const desktopDir = getDesktopPath();
      desktopLnk = path.join(desktopDir, 'BEZ Excel Add-in.lnk');
      log(`✅ Desktop shortcut created at: ${desktopLnk}`);
    }
    
    pPrep.stop(51, 'Launcher & shortcut ready.');

    // 51 → 65 : Fine-grained pump while saving state/registry
    const pState = startProgressPump({
      from: 51,
      to: 65,
      everyMs: 1300,            // ~0.8s per 1%
      message: 'Saving uninstall metadata…',
      step: 1
    });

    // ====== 📌 Build & save uninstall state + HKLM pointer + ARP ======
    const state = makeState({
      installDir,
      version: '1.0.0',
      productGuid: PRODUCT_GUID,
      uninstallGuid: UNINSTALL_GUID
    });

    // Files (relative to installDir)
    addFileRel(state, 'manifest.xml');
    addFileRel(state, 'icon.ico');
    addFileRel(state, 'launch_addin.bat');

    // If we copied the uninstaller, record it too
    if (uninstallerPath) {
      addDirRel(state, 'Uninstall');
      addFileRel(state, path.join('Uninstall', 'Uninstall.exe'));
    }

    // Shortcut (absolute)
    if (desktopLnk) addShortcutAbs(state, desktopLnk);

    // Create ARP entry
    log('↗️  ARP: creating Apps & Features registry entry…');
    const arpKeyPath = await writeARPEntryReg({
      runAsAdmin,
      installDir,
      uninstallGuid: UNINSTALL_GUID,
      iconPath: iconDest
    });
    log(`✅ ARP entry created at: ${arpKeyPath}`);
    addRegKey(state, arpKeyPath);

    // Persist state file (ProgramData)
    atomicWrite(STATE_FILE, JSON.stringify(state, null, 2));
    log(`📝 State JSON written at: ${STATE_FILE}`);

    // Write HKLM pointer to the state file
    const stateKey = await writeHKLMStatePointerReg({
      runAsAdmin,
      productGuid: PRODUCT_GUID,
      stateFilePath: STATE_FILE
    });
    log(`🗝️  HKLM pointer set at: ${stateKey}\\StateFile`);

    // Done with state/registry → pin to 65%
    pState.stop(65, 'Uninstall metadata saved.');

    // 65 → 95 : Office Add-in Debugging (unchanged)
    sendProgress(65, 'Installing Office Add-in Debugging (this may take a few minutes)…');
    const p6 = startProgressPump({
      from: 65,
      to: 95,
      everyMs: 4000,
      message: 'Installing Office Add-in Debugging…'
    });
    await runAsAdmin(`npm install -g office-addin-debugging`, 'Install Debug Package');
    p6.stop(98, 'Finalizing…');

    // 98 → 100 : Done
    sendProgress(100, 'Installation complete.');
    log('✅ Installation complete. Please proceed to the finish screen to complete the installation.');

    const officeAddinPath = path.join(process.env.APPDATA, 'npm', 'office-addin-debugging');
    mainWindow.webContents.send('set-office-addin-debugger-path', officeAddinPath);
    return { success: true };
  } catch (err) {
    log(`❌ ERROR: ${err.message}`);
    mainWindow.webContents.send('install-error', err.message);
    return { success: false, error: err.message };
  } finally {
    endOp();
  }
});

ipcMain.handle('start-repair', async () => {
  if (!beginOpOrFail()) return { success: false, error: 'Another operation is already running.' };
  try {
    // 0 → 5 : Admin rights
    sendProgress(2, 'Requesting administrator permissions…');
    await requestAdminRights();
    log('Admin rights granted, proceeding with repair.');
    sendProgress(5, 'Administrator permissions granted.');

    // ── Locate existing install ─────────────────────────────
    const info = readExistingState();
    if (!info) throw new Error('No existing installation found to repair.');
    const installDir = info.installDir;
    log(`🔧 Repairing existing install at: ${installDir}`);

    // 5 → 15 : Ensure install folder (verify or recreate)
    const p1 = startProgressPump({ from: 5, to: 15, everyMs: 1500, message: 'Verifying installation folder…' });
    createInstallFolder(installDir); // same helper, just ensures exists
    log(`📁 Verified installDir exists: ${installDir}`);
    p1.stop(15, `Installation folder ready at ${installDir}.`);

    // 15 → 35 : Node.js
    sendProgress(15, 'Checking Node.js…');
    const p2 = startProgressPump({ from: 15, to: 35, everyMs: 4000, message: 'Installing Node.js…' });
    await installNode();
    p2.stop(35, 'Node.js ready.');

    // 35 → 40 : PATH patch
    sendProgress(38, 'Configuring environment…');
    const nodeInstallPath = 'C:\\Program Files\\nodejs';
    process.env.PATH = `${nodeInstallPath};${process.env.PATH}`;
    log(`Manually patched PATH: ${process.env.PATH}`);
    sendProgress(40, 'Environment configured.');

    // 40 → 45 : Download manifest
    const manifestURL  = URL;
    const manifestDest = path.join(installDir, 'manifest.xml');
    const p3 = startProgressPump({ from: 40, to: 45, everyMs: 1000, message: 'Downloading manifest…' });
    await downloadFile(manifestURL, manifestDest);
    log(`🧩 Wrote manifest.xml → ${manifestDest}`);
    p3.stop(45, 'Manifest downloaded.');

    // 45 → 51 : Prepare launcher, icon, uninstaller, shortcut
    const pPrep = startProgressPump({
      from: 45,
      to: 51,
      everyMs: 800,
      message: 'Preparing launcher & shortcuts…',
      step: 1
    });

    const iconSrc = app.isPackaged
      ? path.join(process.resourcesPath, 'assets', 'icon.ico')
      : path.join(__dirname, 'assets', 'icon.ico');
    const iconDest = path.join(installDir, 'icon.ico');
    fs.copyFileSync(iconSrc, iconDest);
    log(`🖼️  Copied icon → ${iconDest}`);

    const addinBatchPath = path.join(installDir, 'launch_addin.bat');
    fs.writeFileSync(addinBatchPath, `@echo off\r\noffice-addin-debugging start --app excel "%~dp0manifest.xml"`);
    log(`🚀 Created launcher → ${addinBatchPath}`);

    const uninstallerPath = copyUninstallerToInstallDir(installDir);

    let desktopLnk = null;
    const shortcutResult = await createDesktopShortcut(installDir);
    if (shortcutResult?.success) {
      const desktopDir = getDesktopPath();
      desktopLnk = path.join(desktopDir, 'BEZ Excel Add-in.lnk');
      log(`✅ Desktop shortcut created at: ${desktopLnk}`);
    }

    pPrep.stop(51, 'Launcher & shortcut ready.');

    // 51 → 65 : State + registry
    const pState = startProgressPump({
      from: 51,
      to: 65,
      everyMs: 1300,
      message: 'Refreshing uninstall metadata…',
      step: 1
    });

    const state = makeState({
      installDir,
      version: '1.0.0',
      productGuid: PRODUCT_GUID,
      uninstallGuid: UNINSTALL_GUID
    });

    addFileRel(state, 'manifest.xml');
    addFileRel(state, 'icon.ico');
    addFileRel(state, 'launch_addin.bat');
    if (uninstallerPath) {
      addDirRel(state, 'Uninstall');
      addFileRel(state, path.join('Uninstall', 'Uninstall.exe'));
    }
    if (desktopLnk) addShortcutAbs(state, desktopLnk);

    log('↗️  ARP: refreshing Apps & Features entry…');
    const arpKeyPath = await writeARPEntryReg({
      runAsAdmin,
      installDir,
      uninstallGuid: UNINSTALL_GUID,
      iconPath: iconDest
    });
    log(`✅ ARP entry refreshed at: ${arpKeyPath}`);
    addRegKey(state, arpKeyPath);

    atomicWrite(STATE_FILE, JSON.stringify(state, null, 2));
    log(`📝 State JSON written at: ${STATE_FILE}`);

    const stateKey = await writeHKLMStatePointerReg({
      runAsAdmin,
      productGuid: PRODUCT_GUID,
      stateFilePath: STATE_FILE
    });
    log(`🗝️  HKLM pointer set at: ${stateKey}\\StateFile`);

    pState.stop(65, 'Uninstall metadata refreshed.');

    // 65 → 95 : Debugging package
    sendProgress(65, 'Installing Office Add-in Debugging (this may take a few minutes)…');
    const p6 = startProgressPump({
      from: 65,
      to: 95,
      everyMs: 4000,
      message: 'Installing Office Add-in Debugging…'
    });
    await runAsAdmin(`npm install -g office-addin-debugging`, 'Repair Debug Package');
    p6.stop(98, 'Finalizing…');

    // 98 → 100 : Done
    sendProgress(100, 'Repair complete.');
    log('✅ Repair complete. Please proceed to the finish screen.');
    return { success: true, installDir };

  } catch (err) {
    log(`❌ REPAIR ERROR: ${err.message}`);
    mainWindow?.webContents?.send('install-error', err.message);
    return { success: false, error: err.message };
  } finally {
    endOp();
  }
});

ipcMain.handle('start-uninstall', async () => {
  if (!beginOpOrFail()) return { success: false, error: 'Another operation is already running.' };
  try {
    const res = await performUninstall({
      sendProgress: (p, m) => sendUninstallProgress(p, m),
      log,
      runAsAdmin
    });
    return res;
  } catch (e) {
    log(`❌ UNINSTALL ERROR: ${e.message}`);
    mainWindow?.webContents?.send('uninstall-error', e.message);
    return { success: false, error: e.message };
  } finally {
    endOp();
  }
});

ipcMain.handle('finish-and-cleanup', async (_evt, installDir) => {
  try {
    return await finishAndCleanup({ runAsAdmin, log }, installDir);
  } catch (e) {
    log(`finish-and-cleanup failed: ${e.message}`);
    return { success: false, error: e.message };
  }
});