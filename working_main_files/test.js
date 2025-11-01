const { spawn } = require('child_process');
const sudoPrompt = require('sudo-prompt');

// Function to handle dynamic "Yes" responses
function runAsAdminWithDynamicYes(command, tag) {
  return new Promise((resolve, reject) => {
    console.log(`[${tag}] Starting process: ${command}`);
    
    // Use sudoPrompt to execute the command with admin rights
    sudoPrompt.exec(command, { name: 'Test Installer' }, (error, stdout, stderr) => {
      if (error) {
        console.error(`[${tag} ERR] ${error.message}`);
        return reject(error);
      }

      console.log(`[${tag}] stdout: ${stdout}`);
      if (stderr) {
        console.error(`[${tag} ERR] ${stderr}`);
      }

      resolve();
    });
  });
}

// Isolate echo and timeout
const testCommand = 'echo "Are you sure you want to allow? (y/n)" && timeout /t 2 && echo "y"';
const tag = 'Install Test';

runAsAdminWithDynamicYes(testCommand, tag)
  .then(() => {
    console.log('Test command executed successfully with auto "yes"!');
  })
  .catch((err) => {
    console.error('Error executing command:', err);
  });
