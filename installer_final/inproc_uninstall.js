// installer_final/inproc_uninstall.js
const path = require('path');
const fs = require('fs');
const { execSync } = require('child_process');

function escPS(s){ return String(s).replace(/'/g, "''"); }
function pick(obj, keys){ if(!obj||typeof obj!=='object') return null; for(const k of keys){ if(typeof obj[k]==='string'&&obj[k].trim()) return obj[k].trim(); } return null; }
function toShortcutPath(entry){ if(typeof entry==='string') return entry; return pick(entry, ['pathAbs','path','shortcut','lnk','target','targetPath','abs','absolute']); }
function toRelPath(entry){ if(typeof entry==='string') return entry; return pick(entry, ['pathRel','rel','path','file','target','relative','relPath']); }

function getDesktopPath(){
  try {
    const out = execSync(
      `powershell -NoProfile -Command "[Environment]::GetFolderPath('Desktop')"`,
      { encoding: 'utf8' }
    ).trim();
    if (out) return out;
  } catch {}
  return path.join(process.env.USERPROFILE || '', 'Desktop');
}

// reg.exe helpers (64-bit view)
function regQueryValue64(keyPath, valueName){
  try {
    const out = execSync(`reg query "${keyPath}" /v ${valueName} /reg:64`, { encoding: 'utf8' });
    const m = out.match(/\s+REG_\w+\s+(.*)$/m);
    return m ? m[1].trim() : null;
  } catch { return null; }
}
async function regDeleteKey64(runAsAdmin, keyPath, tag){
  await runAsAdmin(`reg delete "${keyPath}" /f /reg:64`, tag || 'REG-DEL');
}
function findProductGuidUnderHKLM(){
  const base = 'HKLM\\Software\\BEZ\\ExcelAddin';
  try {
    const out = execSync(`reg query "${base}" /s /reg:64`, { encoding: 'utf8' });
    const m = out.match(/\\ExcelAddin\\(\{[A-F0-9\-]+\})/i);
    return m ? m[1] : null;
  } catch { return null; }
}

async function resolveStateInfo(){
  const productGuid = findProductGuidUnderHKLM();
  if (!productGuid) throw new Error('Could not locate BEZ product key under HKLM\\Software\\BEZ\\ExcelAddin');
  const prodKey   = `HKLM\\Software\\BEZ\\ExcelAddin\\${productGuid}`;
  const stateFile = regQueryValue64(prodKey, 'StateFile');
  if (!stateFile || !fs.existsSync(stateFile)) throw new Error(`State file not found: ${stateFile || '(missing reg value)'}`);
  const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  return { productGuid, prodKey, stateFile, state };
}

/**
 * Runs the uninstall inline (no EXE).
 * deps: { sendProgress, log, runAsAdmin }
 */
async function performUninstall({ sendProgress, log, runAsAdmin }){
  sendProgress(2, 'Requesting administrator permissions…');
  // do a tiny elevated op to ensure token is cached by your runAsAdmin
  await runAsAdmin('echo Elevate', 'UNINSTALL-ELEVATE');
  sendProgress(5, 'Administrator permissions granted.');

  // Load state
  sendProgress(8, 'Loading uninstall metadata…');
  const { productGuid, prodKey, stateFile, state } = await resolveStateInfo();
  log(`Uninstalling product GUID: ${productGuid}`);
  const installDir = state?.installDir || path.dirname(stateFile);
  log(`Install root from state: ${installDir}`);

  // Shortcuts
  sendProgress(15, 'Removing shortcuts…');
  if (Array.isArray(state.shortcuts)) {
    for (const s of state.shortcuts) {
      const abs = toShortcutPath(s);
      if (!abs) { log(`Skip shortcut (no path): ${JSON.stringify(s)}`); continue; }

      let removed = false;
      try {
        if (fs.existsSync(abs)) { fs.unlinkSync(abs); log(`Deleted shortcut: ${abs}`); removed = true; }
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

  // Files
  sendProgress(30, 'Removing files…');
  if (Array.isArray(state.files)) {
    for (const entry of state.files) {
      const rel = toRelPath(entry);
      if (!rel) { log(`Skip file entry (no rel): ${JSON.stringify(entry)}`); continue; }
      const abs = path.isAbsolute(rel) ? rel : path.join(installDir, rel);
      try {
        if (fs.existsSync(abs)) {
          try { try { fs.chmodSync(abs, 0o666); } catch {} fs.unlinkSync(abs); log(`Deleted file: ${abs}`); }
          catch { await runAsAdmin(`cmd.exe /c del /f /q "${abs}"`, 'DEL-FILE'); log(`Deleted file (elevated): ${abs}`); }
        } else { log(`File not found (skip): ${abs}`); }
      } catch (e) { log(`Skip file: ${abs} (${e.message})`); }
    }
  }

  // Dirs
  sendProgress(45, 'Removing folders…');
  if (Array.isArray(state.dirs)) {
    for (const entry of [...state.dirs].reverse()) {
      const rel = toRelPath(entry);
      if (!rel) { log(`Skip dir entry (no rel): ${JSON.stringify(entry)}`); continue; }
      const abs = path.isAbsolute(rel) ? rel : path.join(installDir, rel);
      try {
        if (fs.existsSync(abs)) {
          try { fs.rmSync(abs, { recursive: true, force: true }); log(`Removed folder: ${abs}`); }
          catch { await runAsAdmin(`cmd.exe /c rmdir /s /q "${abs}"`, 'RMDIR'); log(`Removed folder (elevated): ${abs}`); }
        } else { log(`Folder not found (skip): ${abs}`); }
      } catch (e) { log(`Skip folder: ${abs} (${e.message})`); }
    }
  }

  // ARP entry
  sendProgress(60, 'Removing Apps & Features entry…');
  if (state?.uninstallGuid) {
    const arpKey = `HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${state.uninstallGuid}`;
    try { await regDeleteKey64(runAsAdmin, arpKey, 'ARP-DEL'); log(`ARP removed: ${arpKey}`); }
    catch (e) { log(`ARP remove failed: ${e.message}`); }
  }

  // HKLM pointer
  sendProgress(70, 'Removing registry pointer…');
  try { await regDeleteKey64(runAsAdmin, `HKLM\\Software\\BEZ\\ExcelAddin\\${findProductGuidUnderHKLM()}`, 'StateKey-DEL'); }
  catch (e) { log(`Pointer remove failed: ${e.message}`); }

  // ProgramData state cleanup
  sendProgress(78, 'Cleaning ProgramData metadata…');
  try {
    if (fs.existsSync(stateFile)) {
      try { fs.unlinkSync(stateFile); log(`Deleted state file: ${stateFile}`); }
      catch { await runAsAdmin(`cmd.exe /c del /f /q "${stateFile}"`, 'DEL-STATE'); log(`Deleted state file (elevated): ${stateFile}`); }
      // also try to remove the folder that held it
      const stateDir = path.dirname(stateFile);
      runAsAdmin(`cmd.exe /c timeout /t 2 >nul & rmdir /s /q "${stateDir}"`, 'RMDIR-STATE').catch(()=>{});
    }
  } catch (e) { log(`State cleanup failed: ${e.message}`); }

  // Try clean install dir if empty
  sendProgress(85, 'Finalizing…');
  try { if (fs.existsSync(installDir) && fs.readdirSync(installDir).length === 0) fs.rmdirSync(installDir); } catch {}

  sendProgress(100, 'Uninstall complete.');
  return { success: true, installDir };
}

/** Optional deferred cleanup of installDir after Finish click */
async function finishAndCleanup({ runAsAdmin, log }, installDir){
  if (!installDir) return { success: true };
  const bn = path.basename(installDir).toLowerCase();
  if (!(bn.includes('bez') && bn.includes('excel'))) return { success: true };

  const d = installDir;
  const cmd =
    'cmd.exe /c start "" /min powershell -NoProfile -WindowStyle Hidden -Command ' +
    `"for ($i=0; $i -lt 10; $i++) { try { if (Test-Path -LiteralPath '${escPS(d)}') { Remove-Item -LiteralPath '${escPS(d)}' -Recurse -Force -ErrorAction Stop; } break; } catch { Start-Sleep -Milliseconds 800 } }"`;
  log(`finish-and-cleanup: queueing deferred removal of "${installDir}"`);
  runAsAdmin(cmd, 'FINISH-CLEAN').catch(()=>{});
  return { success: true };
}

module.exports = { performUninstall, finishAndCleanup };
