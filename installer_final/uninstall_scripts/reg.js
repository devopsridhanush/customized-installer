// installer_final/uninstall_scripts/reg.js
const path = require('path');

function makeTag(s) { return s.replace(/\W+/g, '-'); }

async function regAdd64(runAsAdmin, keyPath, valueName, type, valueData, tag) {
  const cmd = `reg add "${keyPath}" /v ${valueName} /t ${type} /d ${valueData} /f /reg:64`;
  await runAsAdmin(cmd, tag || `REG-ADD-${makeTag(valueName)}`);
}

async function regDeleteKey64(runAsAdmin, keyPath, tag) {
  const cmd = `reg delete "${keyPath}" /f /reg:64`;
  await runAsAdmin(cmd, tag || 'REG-DEL');
}

const ARP_BASE = 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall';

// Apps & Features entry
async function writeARPEntryReg({ runAsAdmin, installDir, uninstallGuid, iconPath }) {
  const uninstallExe = path.join(installDir, 'Uninstall', 'Uninstall.exe');
  const k = `${ARP_BASE}\\${uninstallGuid}`;

  // ensure key exists
  await runAsAdmin(`reg add "${k}" /f /reg:64`, 'ARP-CreateKey');

  await regAdd64(runAsAdmin, k, 'DisplayName',     'REG_SZ',    '"BEZ Excel-addin"',                  'ARP-DisplayName');
  await regAdd64(runAsAdmin, k, 'DisplayVersion',  'REG_SZ',    '"1.0.0"',                            'ARP-DisplayVersion');
  await regAdd64(runAsAdmin, k, 'Publisher',       'REG_SZ',    '"BEZ"',                              'ARP-Publisher');
  await regAdd64(runAsAdmin, k, 'InstallLocation', 'REG_SZ',    `"${installDir}"`,                    'ARP-InstallLocation');
  // Build caret-escaped string so reg.exe accepts embedded quotes
  const uninstallStr = `"\\"${uninstallExe}\\" --uninstall"`;  // JS -> outputs "\"C:\...\Uninstall.exe\" --uninstall"
  await regAdd64(runAsAdmin, k, 'UninstallString', 'REG_SZ',    uninstallStr,                         'ARP-UninstallString');
  await regAdd64(runAsAdmin, k, 'DisplayIcon',     'REG_SZ',    `"${iconPath}"`,                      'ARP-DisplayIcon');
  await regAdd64(runAsAdmin, k, 'NoModify',        'REG_DWORD', '1',                                  'ARP-NoModify');
  await regAdd64(runAsAdmin, k, 'NoRepair',        'REG_DWORD', '1',                                  'ARP-NoRepair');

  return `HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${uninstallGuid}`;
}

// HKLM pointer to ProgramData state file
async function writeHKLMStatePointerReg({ runAsAdmin, productGuid, stateFilePath }) {
  const k = `HKLM\\Software\\BEZ\\ExcelAddin\\${productGuid}`;
  await runAsAdmin(`reg add "${k}" /f /reg:64`, 'StateKey-Create');
  await regAdd64(runAsAdmin, k, 'StateFile', 'REG_SZ', `"${stateFilePath}"`, 'StateKey-StateFile');
  return k;
}

module.exports = {
  regAdd64,
  regDeleteKey64,
  writeARPEntryReg,
  writeHKLMStatePointerReg,
};
