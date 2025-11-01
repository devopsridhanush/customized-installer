const { app, BrowserWindow, ipcMain, Menu, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { execSync } = require('child_process');
const sudoPrompt = require('sudo-prompt');

// === Logging setup (for uninstaller) ===
const LOG_DIR  = path.join(process.env.LOCALAPPDATA || '', 'BEZ-Excel-Logs');
const LOG_FILE = path.join(LOG_DIR, 'uninstall-log.txt'); // distinct log for uninstaller
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });
let gInstallDir = null;  // <- capture from state so we still know it on Finish

function escPS(s) {
  // escape single quotes for PowerShell -LiteralPath '...'
  return String(s).replace(/'/g, "''");
}

function isDevRun() {
  // When running `npm start`, Electron binary is inside node_modules\electron\dist\electron.exe
  const p = process.execPath.toLowerCase();
  return p.includes(`${path.sep}node_modules${path.sep}electron${path.sep}dist${path.sep}electron.exe`);
}

function isPortablePacked() {
  // For your packaged portable EXE, Electron runs from the EXE itself
  return app.isPackaged && !isDevRun();
}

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
    const out = execSync(
      `powershell -NoProfile -Command "[Environment]::GetFolderPath('Desktop')"`,
      { encoding: 'utf8' }
    ).trim();
    if (out) return out;
  } catch {}
  return path.join(process.env.USERPROFILE || '', 'Desktop');
}


// --- Helpers to accept either strings or objects in state.json ---
function pick(obj, keys) {
  if (!obj || typeof obj !== 'object') return null;
  for (const k of keys) {
    if (typeof obj[k] === 'string' && obj[k].trim()) return obj[k].trim();
  }
  return null;
}
function toShortcutPath(entry) {
  // Accept: "C:\...\file.lnk" OR { pathAbs | path | shortcut | lnk | target | targetPath | abs | absolute }
  if (typeof entry === 'string') return entry;
  return pick(entry, ['pathAbs', 'path', 'shortcut', 'lnk', 'target', 'targetPath', 'abs', 'absolute']);
}
function toRelPath(entry) {
  // Accept: "rel\path\file.ext" OR { pathRel | rel | path | file | target | relative | relPath }
  if (typeof entry === 'string') return entry;
  return pick(entry, ['pathRel', 'rel', 'path', 'file', 'target', 'relative', 'relPath']);
}

let mainWindow;

function sendUninstallProgress(percent, message) {
  mainWindow?.webContents?.send('uninstall-progress', { percent, message });
}

function runAsAdmin(command, tag) {
  return new Promise((resolve, reject) => {
    log(`Running with elevated permissions: ${command}  [${tag || 'ADMIN'}]`);
    sudoPrompt.exec(command, { name: 'BEZ Uninstaller' }, (error, stdout, stderr) => {
      if (error) {
        log(`[${tag || 'ADMIN'} ERR] ${error.message}`);
        return reject(error);
      }
      if (stdout?.trim()) log(`[${tag || 'ADMIN'}] ${stdout.trim()}`);
      if (stderr?.trim()) log(`[${tag || 'ADMIN'} ERR] ${stderr.trim()}`);
      resolve();
    });
  });
}

// reg.exe (64-bit view)
function regQueryValue64(keyPath, valueName) {
  try {
    const out = execSync(`reg query "${keyPath}" /v ${valueName} /reg:64`, { encoding: 'utf8' });
    const m = out.match(/\s+REG_\w+\s+(.*)$/m);
    return m ? m[1].trim() : null;
  } catch {
    return null;
  }
}
async function regDeleteKey64(keyPath, tag) {
  await runAsAdmin(`reg delete "${keyPath}" /f /reg:64`, tag || 'REG-DEL');
}

// Find first product GUID under HKLM\Software\BEZ\ExcelAddin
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

async function resolveStateInfo() {
  const productGuid = findProductGuidUnderHKLM();
  if (!productGuid) throw new Error('Could not locate BEZ product key under HKLM\\Software\\BEZ\\ExcelAddin');

  const prodKey = `HKLM\\Software\\BEZ\\ExcelAddin\\${productGuid}`;
  const stateFile = regQueryValue64(prodKey, 'StateFile');
  if (!stateFile || !fs.existsSync(stateFile)) {
    throw new Error(`State file not found: ${stateFile || '(missing reg value)'}`);
  }

  let state;
  try {
    state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  } catch (e) {
    throw new Error(`Failed to parse state file: ${e.message}`);
  }

  return { productGuid, prodKey, stateFile, state };
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 800,
    height: 600,
    icon: path.join(__dirname, 'assets', 'logo.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload_uninstall.js'),
      contextIsolation: true,
      nodeIntegration: false
    },
    frame: false,
    resizable: false
  });

  Menu.setApplicationMenu(null);
  // Uninstaller screens live under ./screens/<name>/
  mainWindow.loadFile(path.join(__dirname, 'screens', 'welcome', 'welcome.html'));
}

// simple router: welcome -> progress (later you can add finish)
ipcMain.on('go-to-screen', (_event, screenName) => {
  if (!mainWindow) return;
  const screenMap = {
    welcome: 'welcome.html',
    progress: 'progress.html',
    finish: 'finish.html'
  };
  const file = screenMap[screenName];
  if (file) {
    const filePath = path.join(__dirname, 'screens', screenName, file);
    mainWindow.loadFile(filePath);
  }
});

ipcMain.handle('get-state-info', async () => {
  return resolveStateInfo();
});

// in uninstall_main.js
ipcMain.handle('finish-and-cleanup', async () => {
  try {
    const installDir = gInstallDir;
    if (!installDir) {
      log('finish-and-cleanup: installDir is unknown; skipping.');
      return { success: true };
    }

    const bn = path.basename(installDir).toLowerCase();
    if (!(bn.includes('bez') && bn.includes('excel'))) {
      log(`finish-and-cleanup: safety refused to delete "${installDir}"`);
      return { success: true };
    }

    // Build background cleanup batch
    const d = installDir;
    const cmd =
      'cmd.exe /c start "" /min powershell -NoProfile -WindowStyle Hidden -Command ' +
      `"for ($i=0; $i -lt 10; $i++) { ` +
      `  try { ` +
      `    if (Test-Path -LiteralPath '${d}') { ` +
      `      Remove-Item -LiteralPath '${d}' -Recurse -Force -ErrorAction Stop; ` +
      `    } ` +
      `    break; ` +
      `  } catch { Start-Sleep -Milliseconds 800 } ` +
      `}"`;

    log(`finish-and-cleanup: queueing deferred removal of "${installDir}"`);
    runAsAdmin(cmd, 'FINISH-CLEAN').catch(() => {});

    return { success: true };
  } catch (e) {
    log(`finish-and-cleanup error: ${e.message}`);
    return { success: false, error: e.message };
  }
});

ipcMain.handle('start-uninstall', async () => {
  try {
    sendUninstallProgress(2, 'Requesting administrator permissions…');
    await new Promise((res, rej) => {
      sudoPrompt.exec('echo Elevate', { name: 'BEZ Uninstaller' }, (err) => err ? rej(err) : res());
    });
    sendUninstallProgress(5, 'Administrator permissions granted.');

    // Load state
    sendUninstallProgress(8, 'Loading uninstall metadata…');
    const { productGuid, prodKey, stateFile, state } = await resolveStateInfo();
    log(`Uninstalling product GUID: ${productGuid}`);
    // Use the path recorded in state, *not* any temp folder
    const installDir = state?.installDir || path.dirname(stateFile);
    gInstallDir = installDir;                          // <— SAVE FOR FINISH
    log(`Install root from state: ${installDir}`);

    // Shortcuts (absolute)
    sendUninstallProgress(15, 'Removing shortcuts…');
    if (Array.isArray(state.shortcuts)) {
      for (const s of state.shortcuts) {
        const abs = toShortcutPath(s);                // <— use helper
        if (!abs) { log(`Skip shortcut (no path): ${JSON.stringify(s)}`); continue; }
      
        let removed = false;
        try {
          if (fs.existsSync(abs)) {
            fs.unlinkSync(abs);
            log(`Deleted shortcut: ${abs}`);
            removed = true;
          }
        } catch (e) {
          log(`Failed deleting shortcut at recorded path (${abs}): ${e.message}`);
        }
      
        if (!removed) {
          const alt = path.join(getDesktopPath(), path.basename(abs));
          if (alt.toLowerCase() !== abs.toLowerCase() && fs.existsSync(alt)) {
            try { fs.unlinkSync(alt); log(`Deleted shortcut (fallback): ${alt}`); }
            catch (e) { log(`Failed deleting fallback shortcut (${alt}): ${e.message}`); }
          } else {
            log(`Shortcut not found (skip): ${abs}`);
          }
        }
      }
    }

    // Files (relative)
    sendUninstallProgress(30, 'Removing files…');
    if (Array.isArray(state.files)) {
      for (const entry of state.files) {
        const rel = toRelPath(entry);
        if (!rel) { log(`Skip file entry (no rel): ${JSON.stringify(entry)}`); continue; }
        const abs = path.isAbsolute(rel) ? rel : path.join(installDir, rel);
        try {
          if (fs.existsSync(abs)) {
            try {
              try { fs.chmodSync(abs, 0o666); } catch {}
              fs.unlinkSync(abs);
              log(`Deleted file: ${abs}`);
            } catch (e) {
              // Elevate if needed
              await runAsAdmin(`cmd.exe /c del /f /q "${abs}"`, 'DEL-FILE');
              log(`Deleted file (elevated): ${abs}`);
            }
          } else {
            log(`File not found (skip): ${abs}`);
          }
        } catch (e) {
          log(`Skip file: ${abs} (${e.message})`);
        }
      }
    }

    // Dirs (relative) – deepest first
    sendUninstallProgress(45, 'Removing folders…');
    if (Array.isArray(state.dirs)) {
      for (const entry of [...state.dirs].reverse()) {
        const rel = toRelPath(entry);
        if (!rel) { log(`Skip dir entry (no rel): ${JSON.stringify(entry)}`); continue; }
        const abs = path.isAbsolute(rel) ? rel : path.join(installDir, rel);
        try {
          if (fs.existsSync(abs)) {
            try {
              fs.rmSync(abs, { recursive: true, force: true });
              log(`Removed folder: ${abs}`);
            } catch {
              await runAsAdmin(`cmd.exe /c rmdir /s /q "${abs}"`, 'RMDIR');
              log(`Removed folder (elevated): ${abs}`);
            }
          } else {
            log(`Folder not found (skip): ${abs}`);
          }
        } catch (e) {
          log(`Skip folder: ${abs} (${e.message})`);
        }
      }
    }

    // ARP (Apps & Features) entry
    sendUninstallProgress(60, 'Removing Apps & Features entry…');
    if (state?.uninstallGuid) {
      const arpKey = `HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${state.uninstallGuid}`;
      try { await regDeleteKey64(arpKey, 'ARP-DEL'); log(`ARP removed: ${arpKey}`); }
      catch (e) { log(`ARP remove failed: ${e.message}`); }
    }

    // HKLM pointer key
    sendUninstallProgress(70, 'Removing registry pointer…');
    try { await regDeleteKey64(prodKey, 'StateKey-DEL'); log(`HKLM pointer removed: ${prodKey}`); }
    catch (e) { log(`Pointer remove failed: ${e.message}`); }

    // ProgramData state cleanup
    sendUninstallProgress(78, 'Cleaning ProgramData metadata…');
    try {
      if (fs.existsSync(stateFile)) {
        try {
          fs.unlinkSync(stateFile);
          log(`Deleted state file: ${stateFile}`);
        } catch {
          await runAsAdmin(`cmd.exe /c del /f /q "${stateFile}"`, 'DEL-STATE');
          log(`Deleted state file (elevated): ${stateFile}`);
        }
      
        // 👇 Add this block here
        const stateDir = path.dirname(stateFile);
        runAsAdmin(
          `cmd.exe /c timeout /t 2 >nul & rmdir /s /q "${stateDir}"`,
          'RMDIR-STATE'
        ).catch(() => {});
      }
    
      const d1 = path.dirname(stateFile);   // ...\state
      const d0 = path.dirname(d1);          // ...\Excel-Addin
      // try to remove if empty; elevate if needed
      for (const d of [d1, d0]) {
        try {
          if (fs.existsSync(d) && fs.readdirSync(d).length === 0) {
            try { fs.rmdirSync(d); log(`Removed empty folder: ${d}`); }
            catch { await runAsAdmin(`cmd.exe /c rmdir /q "${d}"`, 'RMDIR-EMPTY'); log(`Removed empty folder (elevated): ${d}`); }
          }
        } catch {}
      }
    } catch (e) {
      log(`State cleanup failed: ${e.message}`);
    }

    // Try to remove installDir if empty
    sendUninstallProgress(85, 'Finalizing…');
    try { if (fs.existsSync(installDir) && fs.readdirSync(installDir).length === 0) fs.rmdirSync(installDir); }
    catch (e) { log(`Install folder cleanup skipped: ${e.message}`); }

    // Optional self-delete (if this EXE was inside <installDir>\Uninstall\)
    // ===== Deferred cleanup: temp EXE + real install folder =====
    try {
      const selfPath   = process.execPath;       // portable exe in %TEMP%\...\Uninstall ... .exe
      const selfDir    = path.dirname(selfPath); // that temp extraction dir
      const exeName    = path.basename(selfPath);
    
      // Build safe removal of the *real* install dir captured from state
      const installDirForCleanup = gInstallDir;  // may be null if something went wrong earlier
      const allowRemoveInstallDir = (() => {
        if (!installDirForCleanup) return false;
        const bn = path.basename(installDirForCleanup).toLowerCase();
        // safety heuristic: only remove if the folder name clearly matches our app
        return bn.includes('bez') && bn.includes('excel');
      })();
    
      // Build a single background CMD that:
      // 1) waits a bit so our process fully exits
      // 2) deletes the running EXE and its temp extraction dir
      // 3) tries to remove the real install dir
      const parts = [
        `ping 127.0.0.1 -n 3 > nul`,
        `del /f /q "${selfPath}"`,
        `ping 127.0.0.1 -n 1 > nul`,
        `rmdir /s /q "${selfDir}"`
      ];
    
      if (allowRemoveInstallDir) {
        parts.push(`ping 127.0.0.1 -n 1 > nul`);
        parts.push(`rmdir /s /q "${installDirForCleanup}"`);
      } else {
        log(`Safety: NOT removing install dir "${installDirForCleanup || '(unset)'}"`);
      }
    
      // Run detached so it survives after our app window closes
      const fullCmd = `cmd.exe /c start "" /min cmd.exe /c "${parts.join(' & ')}"`;
    
      // Fire-and-forget (no await); it runs after we exit
      runAsAdmin(fullCmd, 'SELF-CLEANUP').catch(() => {});
      log(`Queued deferred cleanup:
      tempExe=${selfPath}
      tempDir=${selfDir}
      installDir=${installDirForCleanup || '(unset)'}`);
    } catch (e) {
      log(`Deferred cleanup setup failed: ${e.message}`);
    }

    sendUninstallProgress(100, 'Uninstall complete.');
    mainWindow?.webContents?.send('uninstall-done', { success: true });
  } catch (err) {
    log(`ERROR: ${err.message}`);
    mainWindow?.webContents?.send('uninstall-error', err.message);
  }
});

ipcMain.on('minimize-window', () => mainWindow?.minimize());
ipcMain.on('close-window', () => mainWindow?.close());

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());