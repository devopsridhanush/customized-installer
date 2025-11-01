window.addEventListener('DOMContentLoaded', () => {
  const nextBtn   = document.getElementById('nextBtn');
  const cancelBtn = document.getElementById('cancelBtn');
  const closeBtn  = document.getElementById('closeBtn');
  const minBtn    = document.getElementById('minBtn');

  if (nextBtn && window.electronAPI) {
    nextBtn.addEventListener('click', () => {
      // go straight to the progress screen for uninstall
      window.electronAPI.goToScreen('progress');
      // window.electronAPI.goToScreen('finish');
    });
  }
  if (cancelBtn && window.electronAPI) {
    cancelBtn.addEventListener('click', () => window.electronAPI.close());
  }
  if (closeBtn && window.electronAPI) {
    closeBtn.addEventListener('click', () => window.electronAPI.close());
  }
  if (minBtn && window.electronAPI) {
    minBtn.addEventListener('click', () => window.electronAPI.minimize());
  }
});
