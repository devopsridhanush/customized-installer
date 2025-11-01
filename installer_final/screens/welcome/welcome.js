window.addEventListener('DOMContentLoaded', () => {
  const nextBtn = document.getElementById('nextButton');
  const minBtn = document.getElementById('minBtn');
  const closeBtn = document.getElementById('closeBtn');

  if (nextBtn && window.electronAPI) {
    nextBtn.addEventListener('click', () => {
      window.electronAPI.goToScreen('terms');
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
});
