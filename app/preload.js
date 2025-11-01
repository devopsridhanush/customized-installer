const fs = require('fs');
const path = require('path');
const os = require('os');
const https = require('https');
const unzipper = require('unzipper');
const { exec } = require('child_process');

// === CONFIG ===
const zipUrl = 'https://excel-addin-dhanush.s3.us-east-1.amazonaws.com/fvsaddinv0.zip'; // ✅ PUBLIC ZIP URL
const zipName = 'fvsaddinv0.zip';
const downloadPath = path.join(os.homedir(), 'Desktop', zipName);
const extractTo = path.join(os.homedir(), 'Desktop', 'fvsaddinv0');
const projectPath = path.join(extractTo, 'fvsaddinv0'); // ➜ unzip results in fvsaddinv0/fvsaddinv0

// === LOGGING ===
const logDir = path.join(process.env.LOCALAPPDATA, 'BEZ-Excel-Logs');
const logFile = path.join(logDir, 'log.txt');

function log(msg) {
  const timestamp = new Date().toISOString();
  if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });
  fs.appendFileSync(logFile, `[${timestamp}] ${msg}\n`);
}

// === DOWNLOAD ZIP ===
function downloadZip() {
  return new Promise((resolve, reject) => {
    log(`Starting download from ${zipUrl}`);
    const file = fs.createWriteStream(downloadPath);
    https.get(zipUrl, response => {
      if (response.statusCode !== 200) {
        log(`Failed to download. Status Code: ${response.statusCode}`);
        return reject(new Error(`Download failed: ${response.statusCode}`));
      }
      response.pipe(file);
      file.on('finish', () => {
        file.close();
        log(`Downloaded zip to ${downloadPath}`);
        resolve();
      });
    }).on('error', err => {
      log(`Download error: ${err.message}`);
      reject(err);
    });
  });
}

// === UNZIP ===
function unzipFile() {
  return new Promise((resolve, reject) => {
    log(`Unzipping ${downloadPath} to ${extractTo}`);
    fs.createReadStream(downloadPath)
      .pipe(unzipper.Extract({ path: extractTo }))
      .on('close', () => {
        log('Unzipping completed.');
        resolve();
      })
      .on('error', err => {
        log(`Unzipping error: ${err.message}`);
        reject(err);
      });
  });
}

// === INSTALL & START APP ===
function installAndRunApp() {
  return new Promise((resolve, reject) => {
    log(`Running npm install in ${projectPath}`);

    const npmInstall = exec('npm install', { cwd: projectPath });

    npmInstall.stdout.on('data', data => log(`[npm install]: ${data}`));
    npmInstall.stderr.on('data', data => log(`[npm install ERROR]: ${data}`));

    npmInstall.on('exit', code => {
      log(`npm install exited with code ${code}`);
      if (code !== 0) return reject(new Error('npm install failed'));

      log('Starting application with npm start...');
      const npmStart = exec('npm start', { cwd: projectPath });

      npmStart.stdout.on('data', data => log(`[npm start]: ${data}`));
      npmStart.stderr.on('data', data => log(`[npm start ERROR]: ${data}`));

      npmStart.on('exit', code => {
        log(`npm start exited with code ${code}`);
        resolve();
      });
    });
  });
}

// === RUN FULL FLOW ===
(async () => {
  try {
    log('========= BEZ INSTALL STARTED =========');
    await downloadZip();
    await unzipFile();
    await installAndRunApp();
    log('========= INSTALLATION COMPLETE =========');
  } catch (error) {
    log(`❌ ERROR: ${error.message}`);
  }
})();
