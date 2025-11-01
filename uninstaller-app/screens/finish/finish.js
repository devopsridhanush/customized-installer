// screens/finish/finish.js
window.addEventListener('DOMContentLoaded', () => {
  const finishBtn = document.getElementById('finishBtn');
  const cancelBtn = document.getElementById('cancelBtn');
  const closeBtn  = document.getElementById('closeBtn');
  const minBtn    = document.getElementById('minBtn');
  const runExcelCheckbox = document.getElementById('runAddin');

  const closeWin = () => window.electronAPI?.close?.();

  if (minBtn)   minBtn.addEventListener('click', () => window.electronAPI?.minimize?.());
  if (closeBtn) closeBtn.addEventListener('click', closeWin);
  if (cancelBtn) cancelBtn.addEventListener('click', closeWin);

  if (finishBtn) {
    finishBtn.addEventListener('click', async () => {
      try {
        // (Optional) your sideload flow first…
        if (runExcelCheckbox?.checked) {
          const installPath = localStorage.getItem('selectedInstallPath');
          if (installPath) {
            await window.electronAPI.runOfficeSideload?.(installPath);
          }
        }

        // Now trigger background cleanup of the install dir
        await window.electronAPI.finishAndCleanup();

      } catch (e) {
        // swallow – we’re closing anyway
        console.error(e);
      } finally {
        // Close the uninstaller window immediately; cleanup runs in background
        closeWin();
      }
    });
  }
});
