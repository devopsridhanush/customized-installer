const path = require('path');
const fs   = require('fs');

const PRODUCT_GUID   = '{C32C5B68-2A7C-4B2D-9EDC-9F4F1E1B38D1}';
const UNINSTALL_GUID = '{F59E9D0C-5E83-49C5-9F77-8A3D2A4B0C11}';

const PROGRAM_DATA = process.env.PROGRAMDATA || 'C:\\ProgramData';
const STATE_DIR    = path.join(PROGRAM_DATA, 'BEZ', 'Excel-Addin', 'state');
const STATE_FILE   = path.join(STATE_DIR, `${PRODUCT_GUID}.json`);

function ensureDirSync(p) { fs.mkdirSync(p, { recursive: true }); }
function atomicWrite(fp, str) {
  ensureDirSync(path.dirname(fp));
  const tmp = fp + '.tmp';
  fs.writeFileSync(tmp, str);
  fs.renameSync(tmp, fp);
}

module.exports = {
  PRODUCT_GUID,
  UNINSTALL_GUID,
  PROGRAM_DATA,
  STATE_DIR,
  STATE_FILE,
  ensureDirSync,
  atomicWrite
};
