function makeState({ installDir, version = '1.0.0', productGuid, uninstallGuid }) {
  return {
    productGuid,
    uninstallGuid,
    version,
    installDir,
    createdAt: new Date().toISOString(),
    processesToStop: ['EXCEL.EXE'],
    files: [],        // { pathRel } or { pathAbs }
    dirs: [],         // { pathRel } or { pathAbs }
    shortcuts: [],    // { pathAbs }
    registryKeys: [], // absolute paths like HKLM\...
    extras: {}        // e.g., { officeManifestAbs: 'C:\\...' }
  };
}

const addFileRel     = (st, rel) => st.files.push({ pathRel: rel });
const addDirRel      = (st, rel) => st.dirs.push({ pathRel: rel });
const addShortcutAbs = (st, abs) => st.shortcuts.push({ pathAbs: abs });
const addRegKey      = (st, k)   => st.registryKeys.push(k);

module.exports = {
  makeState,
  addFileRel,
  addDirRel,
  addShortcutAbs,
  addRegKey
};
