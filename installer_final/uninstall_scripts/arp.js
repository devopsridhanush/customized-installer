const path = require('path');

// Create Apps & Features entry pointing to <InstallDir>\Uninstall\Uninstall.exe
async function writeARPEntry({ installDir, uninstallGuid, iconPath, runAsAdmin }) {
  const uninstallExe = path.join(installDir, 'Uninstall', 'Uninstall.exe');
  const key = `HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${uninstallGuid}`;
  const ps = `
New-Item -Path '${key}' -Force | Out-Null
New-ItemProperty -Path '${key}' -Name DisplayName -Value 'BEZ Excel-addin' -PropertyType String -Force | Out-Null
New-ItemProperty -Path '${key}' -Name DisplayVersion -Value '1.0.0' -PropertyType String -Force | Out-Null
New-ItemProperty -Path '${key}' -Name Publisher -Value 'BEZ' -PropertyType String -Force | Out-Null
New-ItemProperty -Path '${key}' -Name InstallLocation -Value '${installDir.replace(/\\/g,'\\\\')}' -PropertyType String -Force | Out-Null
New-ItemProperty -Path '${key}' -Name UninstallString -Value '"${uninstallExe.replace(/\\/g,'\\\\')}" --uninstall' -PropertyType String -Force | Out-Null
New-ItemProperty -Path '${key}' -Name DisplayIcon -Value '${iconPath.replace(/\\/g,'\\\\')}' -PropertyType String -Force | Out-Null
New-ItemProperty -Path '${key}' -Name NoModify -Value 1 -PropertyType DWord -Force | Out-Null
New-ItemProperty -Path '${key}' -Name NoRepair -Value 1 -PropertyType DWord -Force | Out-Null
`.trim();

  await runAsAdmin(`powershell -NoProfile -ExecutionPolicy Bypass -Command "${ps.replace(/"/g,'\\"')}"`, 'Write ARP entry');

  // Return the ARP key path so caller can add it to state.registryKeys[]
  return `HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${uninstallGuid}`;
}

module.exports = { writeARPEntry };
