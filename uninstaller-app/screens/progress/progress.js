window.addEventListener('DOMContentLoaded', () => {
  const progressBar   = document.getElementById('progressBar');
  const progressLabel = document.getElementById('progressLabel');
  const installStatus = document.getElementById('installStatus');
  const installText   = document.getElementById('installText');
  const hourglassGif  = document.getElementById('hourglassGif');
  const cancelBtn     = document.getElementById('cancelBtn');
  const closeBtn      = document.getElementById('closeBtn');
  const minBtn        = document.getElementById('minBtn');

  // Update progress bar + % label
  const updateProgress = (p) => {
    const clamped = Math.max(0, Math.min(100, p|0));
    progressBar.style.width = `${clamped}%`;
    progressLabel.innerText = `${clamped}%`;
  };

  // 95% rotating messages (long tail)
  let loop95Started = false;
  let loop95Timer = null;
  let loop95DelayTimer = null;
  const LOOP_INTERVAL_MS = 4000;
  const loop95Messages = [
    "Stopping Excel and related processes…",
    "Removing files and folders…",
    "Cleaning registry entries…",
    "Finalizing uninstall…"
  ];

  function showHourglass(show) {
    if (!hourglassGif) return;
    if (show) hourglassGif.classList.remove('hidden');
    else      hourglassGif.classList.add('hidden');
  }

  function start95Loop() {
    if (loop95Started) return;
    loop95Started = true;
    showHourglass(true);
    installStatus?.classList.add('pulse');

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
    showHourglass(false);
  }

  // ====== IPC wiring (real events if main process sends them) ======
  // Expect: ipcMain to emit 'uninstall-progress' with { percent, message }
  if (window.electronAPI?.onUninstallProgress) {
    window.electronAPI.onUninstallProgress((_evt, payload) => {
      const percent = typeof payload === 'number' ? payload : (payload?.percent ?? 0);
      const message = (typeof payload === 'object') ? payload?.message : undefined;

      updateProgress(percent);

      if (percent < 95) {
        if (message && installText) installText.textContent = message;
        showHourglass(false);
      } else if (percent >= 95 && percent < 100) {
        if (!loop95Started) {
          if (installText) installText.textContent = "Uninstall is taking longer than usual. Please wait…";
          start95Loop();
        }
      } else if (percent >= 100) {
        stop95Loop();
        setTimeout(() => window.electronAPI.goToScreen('finish'), 400);
      }
    });
  }

  // Error channel
  if (window.electronAPI?.onUninstallError) {
    window.electronAPI.onUninstallError((_evt, msg) => {
      stop95Loop();
      if (installText) installText.textContent = msg || '❌ An error occurred during uninstall.';
    });
  }

  // Start uninstall (main should implement start-uninstall IPC)
  if (window.electronAPI?.startUninstall) {
    window.electronAPI.startUninstall();
  } else {
    // ====== Fallback simulator (helps you test the EXE right now) ======
    let p = 0;
    const steps = [
      [10, "Preparing…"],
      [25, "Stopping Excel…"],
      [45, "Removing shortcuts…"],
      [70, "Deleting files…"],
      [92, "Cleaning registry…"],
      [95, "Finalizing…"]
    ];
    const tick = () => {
      const next = steps.find(s => s[0] > p);
      if (next) {
        p = next[0];
        updateProgress(p);
        if (installText) installText.textContent = next[1];
        if (p >= 95 && p < 100) start95Loop();
        setTimeout(tick, 900);
      } else {
        stop95Loop();
        updateProgress(100);
        if (installText) installText.textContent = 'Completed.';
        setTimeout(() => window.electronAPI.goToScreen('finish'), 500);
      }
    };
    tick();
  }

  // Cancel → signal main if available; otherwise just close
  if (cancelBtn) {
    cancelBtn.addEventListener('click', () => {
      if (window.electronAPI?.cancelUninstall) window.electronAPI.cancelUninstall();
      window.electronAPI?.close?.();
    });
  }

  // Window controls
  if (closeBtn && window.electronAPI) closeBtn.addEventListener('click', () => window.electronAPI.close());
  if (minBtn   && window.electronAPI) minBtn.addEventListener('click', () => window.electronAPI.minimize());
});
