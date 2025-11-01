window.addEventListener('DOMContentLoaded', () => {
  const minBtn = document.getElementById('minBtn');
  const closeBtn = document.getElementById('closeBtn');
  const cancelBtn = document.getElementById('cancelBtn');
  const nextBtn = document.getElementById('nextBtn');

  const confirmDialog = document.getElementById('confirmDialog');
  const noCancelBtn = document.getElementById('noCancelBtn');
  const yesCancelBtn = document.getElementById('yesCancelBtn');

  const installInfo = document.getElementById('installStatus');
  const repairBtn   = document.getElementById('repairBtn');
  const backBtn     = document.getElementById('backBtn');

  if (minBtn && window.electronAPI) {
    minBtn.addEventListener('click', () => window.electronAPI.minimize());
  }
  if (closeBtn && window.electronAPI) {
    closeBtn.addEventListener('click', () => window.electronAPI.close());
  }
  if (cancelBtn) {
    cancelBtn.addEventListener('click', () => confirmDialog.classList.add('show'));
  }
  if (noCancelBtn) {
    noCancelBtn.addEventListener('click', () => confirmDialog.classList.remove('show'));
  }
  if (yesCancelBtn) {
    yesCancelBtn.addEventListener('click', () => window.electronAPI.close());
  }

    // NEW: Back button → previous screen (adjust 'terms' if your previous differs)
  if (backBtn) {
    backBtn.addEventListener('click', () => {
      window.electronAPI.goToScreen('terms'); // change to your actual previous route if needed
    });
  }

  const uninstallBtn = document.getElementById('uninstallBtn');

  (async () => {
    try {
      const res = await window.electronAPI.checkInstalled();
      if (installInfo) installInfo.style.display = 'block';

      if (res?.installed) {
        if (installInfo) {
          installInfo.textContent =
            `Existing installation found at: ${res.installDir}` + (res.user ? ` (user: ${res.user})` : '');
        }
        // Enable Repair
        if (repairBtn) {
          repairBtn.disabled = false;
          repairBtn.classList.remove('hidden');
          repairBtn.classList.remove('ghost');
          repairBtn.classList.add('primary');
        }
        // Show Uninstall, hide Next
        if (uninstallBtn) {
          uninstallBtn.style.display = 'inline-flex';
          uninstallBtn.classList.remove('ghost');
          uninstallBtn.classList.add('primary');
        }
        if (nextBtn) nextBtn.style.display = 'none';
      } else {
        if (installInfo) installInfo.textContent = 'No existing installation detected, Please proceed with Next';
        if (repairBtn) { repairBtn.disabled = true; repairBtn.classList.remove('primary'); repairBtn.classList.add('ghost'); repairBtn.classList.add('hidden'); }
        if (uninstallBtn) uninstallBtn.style.display = 'none';
        if (nextBtn) nextBtn.style.display = 'inline-flex';
      }
    } catch {
      if (installInfo) { installInfo.style.display = 'block'; installInfo.textContent = 'Could not check existing installation.'; }
      if (repairBtn)  { repairBtn.disabled = true; repairBtn.classList.remove('primary'); repairBtn.classList.add('ghost'); }
      if (uninstallBtn) uninstallBtn.style.display = 'none';
      if (nextBtn) nextBtn.style.display = 'inline-flex';
    }
  })();

  // Uninstall click → use in-process uninstall flow
  if (uninstallBtn) {
    uninstallBtn.addEventListener('click', async () => {
      try {
        window.electronAPI.goToScreen('uninstall_progress');
        const result = await window.electronAPI.startUninstall();
        // pass installDir for deferred cleanup on Finish
        const dir = result?.installDir || null;
        localStorage.setItem('bez_install_dir', dir || '');
        window.electronAPI.goToScreen('uninstall_finish');
        if (!result?.success) alert('Uninstall failed: ' + (result?.error || 'unknown error'));
      } catch (e) {
        alert('Uninstall failed: ' + e.message);
        window.electronAPI.goToScreen('uninstall_finish');
      }
    });
  }

  // 🛠️ Repair click → go to progress → run repair → then finish
  if (repairBtn) {
    repairBtn.addEventListener('click', async () => {
      try {
        window.electronAPI.goToScreen('install_progress');
        const result = await window.electronAPI.startRepair();
        window.electronAPI.goToScreen('finish');
        if (!result?.success) alert('Repair failed: ' + (result?.error || 'unknown error'));
      } catch (e) {
        alert('Repair failed: ' + e.message);
        window.electronAPI.goToScreen('finish');
      }
    });
  }

  // ➡️ Next = your normal path selection/new install flow
  if (nextBtn) {
    nextBtn.addEventListener('click', () => {
      window.electronAPI.goToScreen('choose_path');
    });
  }
});
