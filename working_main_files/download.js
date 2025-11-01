const https = require('https');
const fs = require('fs');
const sudoPrompt = require('sudo-prompt');  // Import sudo-prompt

// Folder creation function (to be executed with elevated privileges)
function createDefaultFolderWithAdmin() {
  const folderPath = 'C:\\Program Files\\BEZ Excel-addin';

  // Request admin privileges to create the folder
  return new Promise((resolve, reject) => {
    sudoPrompt.exec(`mkdir "${folderPath}"`, { name: 'BEZ Excel Installer' }, (error, stdout, stderr) => {
      if (error) {
        console.log(`❌ Failed to create folder: ${stderr || error.message}`);
        return reject(new Error(`Failed to create folder: ${folderPath}`));
      }
      console.log(`✅ Created folder: ${folderPath}`);
      resolve();  // Folder created successfully
    });
  });
}

// Download file function (no changes needed here)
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

// Function to run a task with elevated privileges
function requestAdminRightsAndExecute(taskFunction) {
  return new Promise((resolve, reject) => {
    sudoPrompt.exec('echo Requesting Admin Privileges...', { name: 'BEZ Excel Installer' }, async (error, stdout, stderr) => {
      if (error) {
        console.error('Admin privileges not granted. Error:', stderr || error.message);
        return reject(new Error('Admin privileges are required'));
      }
      console.log('Admin privileges granted');

      // Execute the task with admin rights (e.g., create folder and download file)
      try {
        await taskFunction();  // This will run folder creation and file download
        resolve();
      } catch (err) {
        reject(err);
      }
    });
  });
}

// Task to be executed with admin rights
async function executeTaskWithAdminRights() {
  try {
    // Proceed with folder creation with admin rights
    await createDefaultFolderWithAdmin();

    const url = 'https://bez.futureviewsystems.com/bez_excel/manifest.xml';  // Your URL here
    const destPath = 'F:\\sample excel add in\\manifest.xml';  // Destination file path

    await downloadFile(url, destPath);
    console.log('File downloaded and saved successfully.');
  } catch (err) {
    console.error('Error:', err);
  }
}

// Run the process with admin rights
async function runProcess() {
  try {
    await requestAdminRightsAndExecute(executeTaskWithAdminRights);
  } catch (err) {
    console.error('Error:', err);
  }
}

// Execute the process
runProcess();
