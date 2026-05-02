/**
 * Popup UI controller for LinkedIn De-Jargonizer.
 */
document.addEventListener('DOMContentLoaded', () => {
  const enableToggle = document.getElementById('enableToggle');
  const processedCount = document.getElementById('processedCount');
  const statsSection = document.getElementById('statsSection');

  // Load current settings
  chrome.storage.local.get('settings', result => {
    const settings = result.settings || {};
    enableToggle.checked = settings.enabled !== false;
  });

  // Handle toggle
  enableToggle.addEventListener('change', () => {
    const enabled = enableToggle.checked;
    chrome.storage.local.set({ settings: { enabled } });
    // Notify background to broadcast
    chrome.runtime.sendMessage({ type: 'SETTINGS_SET', settings: { enabled } });
  });

  // Query active LinkedIn tab for stats
  chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
    const tab = tabs[0];
    if (tab && tab.url && tab.url.includes('linkedin.com')) {
      chrome.tabs.sendMessage(tab.id, { type: 'GET_STATS' }, response => {
        if (response && typeof response.count === 'number') {
          processedCount.textContent = response.count;
          statsSection.style.display = 'block';
        }
      }).catch(() => {
        // Tab may not have content script loaded yet
      });
    }
  });
});