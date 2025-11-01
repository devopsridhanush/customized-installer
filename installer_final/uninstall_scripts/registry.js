// HKLM pointer writer
async function writeHKLMStatePointer(PRODUCT_GUID, stateFilePath, runAsAdmin) {
  const ps = `
New-Item -Path 'HKLM:\\Software\\BEZ\\ExcelAddin\\${PRODUCT_GUID}' -Force | Out-Null
New-ItemProperty -Path 'HKLM:\\Software\\BEZ\\ExcelAddin\\${PRODUCT_GUID}' -Name StateFile -Value '${stateFilePath.replace(/'/g,"''")}' -PropertyType String -Force | Out-Null
`.trim();
  await runAsAdmin(`powershell -NoProfile -ExecutionPolicy Bypass -Command "${ps.replace(/"/g,'\\"')}"`, 'Write HKLM StateFile');
}

module.exports = { writeHKLMStatePointer };
