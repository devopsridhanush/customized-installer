window.addEventListener('DOMContentLoaded', () => {
  const minBtn = document.getElementById('minBtn');
  const closeBtn = document.getElementById('closeBtn');
  const cancelBtn = document.getElementById('cancelBtn');
  const installBtn = document.getElementById('installBtn');
  const browseBtn = document.getElementById('browseBtn');
  const pathInput = document.getElementById('pathInput');
  const spaceAvail = document.getElementById('spaceAvail');
  const confirmDialog = document.getElementById('confirmDialog');
  const noCancelBtn = document.getElementById('noCancelBtn');
  const yesCancelBtn = document.getElementById('yesCancelBtn');
    const backBtn     = document.getElementById('backBtn');

  // NEW: Back button → previous screen (adjust 'terms' if your previous differs)
  if (backBtn) {
    backBtn.addEventListener('click', () => {
      window.electronAPI.goToScreen('detect_install'); // change to your actual previous route if needed
    });
  }

  // Window controls
  if (minBtn && window.electronAPI) minBtn.addEventListener('click', () => window.electronAPI.minimize());
  if (closeBtn && window.electronAPI) closeBtn.addEventListener('click', () => window.electronAPI.close());
  if (cancelBtn) cancelBtn.addEventListener('click', () => confirmDialog.classList.add('show'));
  if (noCancelBtn) noCancelBtn.addEventListener('click', () => confirmDialog.classList.remove('show'));
  if (yesCancelBtn) yesCancelBtn.addEventListener('click', () => window.electronAPI.close());

  if (installBtn) {
    installBtn.addEventListener('click', () => {
      const chosenPath = pathInput.value;
      if (!chosenPath) {
        alert('Please select an installation path.');
        return;
      }
      localStorage.setItem('selectedInstallPath', chosenPath);
      window.electronAPI.goToScreen('install_progress');
    });
  }
  


  // Browse for folder
  if (browseBtn && window.electronAPI) {
    browseBtn.addEventListener('click', async () => {
      const folderPath = await window.electronAPI.chooseDirectory();
      if (folderPath) {
        pathInput.value = folderPath;
        const freeSpace = await window.electronAPI.getDiskFreeSpace(folderPath);
        if (freeSpace) spaceAvail.innerText = freeSpace;
      }
    });
  }

  // On load: Show space for default path
  if (window.electronAPI && pathInput) {
    window.electronAPI.getDiskFreeSpace(pathInput.value).then(freeSpace => {
      if (freeSpace) spaceAvail.innerText = freeSpace;
    });
  }
});
