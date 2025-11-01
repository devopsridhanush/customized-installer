window.addEventListener('DOMContentLoaded', () => {
  const progressBar = document.getElementById('progressBar');
  const progressLabel = document.getElementById('progressLabel');
  const installStatus = document.getElementById('installStatus');
  const installText = document.getElementById('installText');
  const hourglassGif  = document.getElementById('hourglassGif');
  const cancelBtn = document.getElementById('cancelBtn');
  const closeBtn = document.getElementById('closeBtn');
  const minBtn = document.getElementById('minBtn');
  const dlg   = document.getElementById('installErrorDialog');
  const msgEl = document.getElementById('installErrorMsg');
  const btn   = document.getElementById('installErrorClose');

  // Update progress bar and percentage
  const updateProgress = (p) => {
    progressBar.style.width = `${p}%`;
    progressLabel.innerText = `${p}%`;
  };
  let errored = false;
  let showed95Note = false; 
  // ---- 95% rotating text (now with an animated GIF) ----
  let loop95Started = false;
  let loop95Timer = null;
  let loop95DelayTimer = null;

  const LOOP_INTERVAL_MS = 4000; // rotate message every 4s
  const loop95Messages = [
    "Copying packages…",
    "Optimizing and linking…",
    "Finalizing installation…",
  ];

  // ADD: small helper to show the error modal and stop animations
  function showInstallError(msg) {
    stop95Loop();
    if (installText) installText.textContent = '❌ Installation failed.';
    if (msgEl) msgEl.textContent = msg || 'An unknown error occurred during installation.';
    if (dlg)   dlg.classList.add('show');
  }

  function showHourglass(show) {
    if (!hourglassGif) return;
    if (show) hourglassGif.classList.remove('hidden');
    else      hourglassGif.classList.add('hidden');
  }

  function start95Loop() {
    if (loop95Started) return;
    loop95Started = true;
    showHourglass(true);                // 👈 show animated GIF
    installStatus?.classList.add('pulse');

    // Keep the “taking longer than usual” line visible for 4s, then rotate
    loop95DelayTimer = setTimeout(() => {
      let i = 0;
      if (installText) installText.textContent = loop95Messages[i % loop95Messages.length];
      i++;

      loop95Timer = setInterval(() => {
        if (installText) installText.textContent = loop95Messages[i % loop95Messages.length];
        i++;
      }, LOOP_INTERVAL_MS);
    }, 4000);
  }

  function stop95Loop() {
    loop95Started = false;
    if (loop95DelayTimer) { clearTimeout(loop95DelayTimer); loop95DelayTimer = null; }
    if (loop95Timer)      { clearInterval(loop95Timer);     loop95Timer = null; }
    installStatus?.classList.remove('pulse');
    showHourglass(false);              // 👈 hide animated GIF
  }

  // // Listen for progress updates
  // if (window.electronAPI && window.electronAPI.onInstallProgress) {
  //   window.electronAPI.onInstallProgress((event, percent) => {
  //     updateProgress(percent);
  //     if (percent >= 100) {
  //       setTimeout(() => {
  //         window.electronAPI.goToScreen('finish');
  //       }, 500); // short pause for UX polish
  //     }
  //   });
  // }

  // Listen for progress updates (now supports { percent, message })
  if (window.electronAPI?.onInstallProgress) {
    window.electronAPI.onInstallProgress((_evt, payload) => {
      if (errored) return;
      const percent = typeof payload === 'number' ? payload : payload?.percent ?? 0;
      const message = typeof payload === 'object' ? payload?.message : undefined;

      const clamped = Math.max(0, Math.min(100, percent));
      updateProgress(clamped);

      if (clamped < 95) {
        // normal messages from main before 95%
        if (message && installText) installText.textContent = message;
        showHourglass(false);
      }

      if (clamped >= 95 && clamped < 100) {
        if (!loop95Started) {
          if (installText) {
            installText.textContent = "Office Add-In Debugging installation is taking longer than usual. Please wait…";
          }
          start95Loop(); // after 4s, rotates messages while GIF keeps animating
        }
      }

      if (clamped >= 100) {
        stop95Loop();
        setTimeout(() => window.electronAPI.goToScreen('finish'), 400);
      }
    });
  }

  // Listen for installation error
  // if (window.electronAPI && window.electronAPI.onInstallError) {
  //   window.electronAPI.onInstallError((event, error) => {
  //     alert('❌ Installation failed: ' + error);
  //   });
  // }
  // if (window.electronAPI && window.electronAPI.onInstallError) {
  //   window.electronAPI.onInstallError((_evt, msg) => {
  //     installStatus.textContent = msg || 'An error occurred.';
  //   });
  // }
  if (window.electronAPI?.onInstallError) {
    window.electronAPI.onInstallError((_evt, msg) => {
      errored = true;
      showInstallError(msg);
    });
  }

  // ADD: close button inside the error dialog
  if (btn) {
    btn.addEventListener('click', () => {
      // Close the installer window. If you prefer to go back to detect screen, swap the next line.
      window.electronAPI?.close?.();
      // or: window.electronAPI?.goToScreen?.('detect_install');
    });
  }

  // Start installation with path from localStorage
  const installPath = localStorage.getItem('selectedInstallPath');
  if (installPath && window.electronAPI && window.electronAPI.startInstall) {
    window.electronAPI.startInstall(installPath);
  } else {
    showInstallError('Installation path not set.');
  }

  // Cancel button logic
  if (cancelBtn) {
    cancelBtn.addEventListener('click', () => {
      if (window.electronAPI && window.electronAPI.cancelInstall) {
        window.electronAPI.cancelInstall();
      }
      alert('⚠️ Installation canceled.');
      window.close();
    });
  }

  // Window controls
  if (closeBtn && window.electronAPI) {
    closeBtn.addEventListener('click', () => {
      window.electronAPI.close();
    });
  }
  if (minBtn && window.electronAPI) {
    minBtn.addEventListener('click', () => {
      window.electronAPI.minimize();
    });
  }
});
