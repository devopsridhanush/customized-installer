window.addEventListener('DOMContentLoaded', () => {
  const finishBtn = document.getElementById('finishBtn');
  const cancelBtn = document.getElementById('cancelBtn');
  const closeBtn = document.getElementById('closeBtn');
  const minBtn = document.getElementById('minBtn');
  const runExcelCheckbox = document.getElementById('runAddin');  // Make sure this ID matches

  // Close button functionality
  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      window.electronAPI.close();
    });
  }

  // Minimize button functionality
  if (minBtn) {
    minBtn.addEventListener('click', () => {
      window.electronAPI.minimize();
    });
  }

  // Cancel button functionality (close the installer)
  if (cancelBtn) {
    cancelBtn.addEventListener('click', () => {
      window.electronAPI.close();
    });
  }

  // Finish button functionality (Start the add-in if checkbox is checked)
 if (finishBtn) {
    finishBtn.addEventListener('click', async () => {
      try {
        if (runExcelCheckbox?.checked) {
          // Only pass the base folder, main process resolver will figure out manifest.xml
          const installPath = localStorage.getItem('selectedInstallPath');
          if (installPath) {
            console.log(`Finish screen: sending installPath = ${installPath}`);
            const result = await window.electronAPI.runOfficeSideload(installPath);
            if (result.success) {
              alert('✅ Excel Add-in started successfully!');
            } else {
              alert('❌ Failed to run the Excel Add-in.');
            }
          } else {
            alert('❌ Installation path not found.');
          }
        }
      } catch (err) {
        alert('❌ Error: ' + err.message);
      } finally {
        // Always close after finish
        window.electronAPI.close();
      }
    });
  }
});
