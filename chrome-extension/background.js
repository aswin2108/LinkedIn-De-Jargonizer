/**
 * Background service worker for LinkedIn De-Jargonizer.
 * Handles template loading, settings persistence, and message routing.
 */

// Default settings
const DEFAULT_SETTINGS = {
  enabled: true,
  showConfidence: false,   // show confidence badge on summaries
  minPostLength: 40,       // minimum post length to process
  maxPostLength: 8000      // maximum post length to process
};

// Cache for templates
let cachedTemplates = null;

/**
 * Load templates from shared/templates.json and cache them.
 */
async function loadTemplates() {
  if (cachedTemplates) return cachedTemplates;
  try {
    const url = chrome.runtime.getURL('lib/dejargonizer.js');
    // Templates are embedded via content script; we load them from storage
    const stored = await chrome.storage.local.get('templates');
    if (stored.templates) {
      cachedTemplates = stored.templates;
      return cachedTemplates;
    }
    return [];
  } catch (e) {
    console.error('[DeJargonizer] Failed to load templates:', e);
    return [];
  }
}

/**
 * Initialize settings on install.
 */
chrome.runtime.onInstalled.addListener(async () => {
  const stored = await chrome.storage.local.get('settings');
  if (!stored.settings) {
    await chrome.storage.local.set({ settings: DEFAULT_SETTINGS });
  }
  // Load templates from the bundled JSON
  await seedTemplates();
  console.log('[DeJargonizer] Extension installed and initialized.');
});

/**
 * Seed templates into storage from the bundled templates file.
 */
async function seedTemplates() {
  try {
    const response = await fetch(chrome.runtime.getURL('lib/../shared/templates.json'));
    // Adjust path — since background.js can't access shared/ directly,
    // templates are loaded via the content script's injection mechanism
  } catch (e) {
    // Templates will be injected by the content script using inline data
  }
}

/**
 * Handle messages from content scripts and popup.
 */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    switch (message.type) {
      case 'SETTINGS_GET':
        const stored = await chrome.storage.local.get('settings');
        sendResponse({ settings: stored.settings || DEFAULT_SETTINGS });
        break;

      case 'SETTINGS_SET':
        const current = await chrome.storage.local.get('settings');
        const updated = { ...(current.settings || DEFAULT_SETTINGS), ...message.settings };
        await chrome.storage.local.set({ settings: updated });
        // Notify all active LinkedIn tabs
        const tabs = await chrome.tabs.query({
          url: ['https://www.linkedin.com/*', 'https://linkedin.com/*']
        });
        for (const tab of tabs) {
          chrome.tabs.sendMessage(tab.id, { type: 'SETTINGS_UPDATED', settings: updated })
            .catch(() => {}); // Ignore tabs without content script loaded
        }
        sendResponse({ success: true });
        break;

      case 'TEMPLATES_GET':
        const tpls = await loadTemplates();
        sendResponse({ templates: tpls });
        break;

      case 'PROCESSED_POST_COUNT':
        // Optional: track stats
        sendResponse({});
        break;

      default:
        sendResponse({ error: 'Unknown message type' });
    }
  })();
  return true; // Keep message channel open for async response
});

console.log('[DeJargonizer] Background service worker ready.');