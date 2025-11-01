window.addEventListener('DOMContentLoaded', () => {
  const minBtn = document.getElementById('minBtn');
  const closeBtn = document.getElementById('closeBtn');
  const cancelBtn = document.getElementById('cancelBtn');
  const agreeBtn = document.getElementById('agreeBtn');
  const confirmDialog = document.getElementById('confirmDialog');
  const noCancelBtn = document.getElementById('noCancelBtn');
  const yesCancelBtn = document.getElementById('yesCancelBtn');
  const backBtn     = document.getElementById('backBtn');

  // NEW: Back button → previous screen (adjust 'terms' if your previous differs)
  if (backBtn) {
    backBtn.addEventListener('click', () => {
      window.electronAPI.goToScreen('welcome'); // change to your actual previous route if needed
    });
  }

  if (minBtn && window.electronAPI) {
    minBtn.addEventListener('click', () => {
      window.electronAPI.minimize();
    });
  }
  if (closeBtn && window.electronAPI) {
    closeBtn.addEventListener('click', () => {
      window.electronAPI.close();
    });
  }
  if (cancelBtn) {
    cancelBtn.addEventListener('click', () => {
      confirmDialog.classList.add('show');
    });
  }
      if (noCancelBtn) {
    noCancelBtn.addEventListener('click', () => {
      confirmDialog.classList.remove('show');
    });
  }
  if (yesCancelBtn) {
    yesCancelBtn.addEventListener('click', () => {
      window.electronAPI.close();
    });
  }
  if (agreeBtn) {
    agreeBtn.addEventListener('click', () => {
      window.electronAPI.goToScreen('detect_install');
    });
  }
});
