/**
 * LinkedIn De-Jargonizer — Content Script
 * Orchestrates post detection, summarization, and card injection.
 * Runs only on linkedin.com/feed
 */
(function () {
  'use strict';

  // ─── State ───────────────────────────────────────────────────

  const state = {
    enabled: true,
    settings: {},
    processedFingerprints: new Set(),
    observer: null,
    scanTimer: null,
    cardCount: 0
  };

  // ─── Built-in templates (embedded so no fetch needed) ──────

  const BUILTIN_TEMPLATES = [
    { id: 'job_new', keywords: ['excited','thrilled','happy','pleased','delighted','proud'],
      actionWords: ['announce','share','say','join','joining','starting','begin'],
      template: '{PERSON} got a job at {ORG} as {ROLE}', confidence: 'high' },
    { id: 'job_started', keywords: ['first day','day one','started','joined','began'],
      actionWords: [], template: '{PERSON} started as {ROLE} at {ORG}', confidence: 'high' },
    { id: 'job_accepted', keywords: ['accepted','offer','signed'],
      actionWords: [], template: '{PERSON} accepted an offer at {ORG} as {ROLE}', confidence: 'high' },
    { id: 'promotion', keywords: ['promoted','promotion','new role','stepping into','moved to'],
      actionWords: [], template: '{PERSON} was promoted to {ROLE} at {ORG}', confidence: 'high' },
    { id: 'internship', keywords: ['intern','internship'],
      actionWords: [], template: '{PERSON} started an internship at {ORG} as {ROLE}', confidence: 'high' },
    { id: 'looking', keywords: ['laid off','looking for','open to work','seeking','searching'],
      actionWords: [], template: '{PERSON} is looking for {ROLE} opportunities', confidence: 'medium' },
    { id: 'launched', keywords: ['founded','launched','started my own','built'],
      actionWords: [], template: '{PERSON} launched {ORG}', confidence: 'medium' },
    { id: 'graduated', keywords: ['graduated','graduation','degree'],
      actionWords: [], template: '{PERSON} graduated from {ORG} with a degree in {ROLE}', confidence: 'medium' },
    { id: 'certification', keywords: ['certified','certification','earned'],
      actionWords: [], template: '{PERSON} earned a certification in {ROLE}', confidence: 'medium' }
  ];

  // ─── Initialization ──────────────────────────────────────────

  function init() {
    // Load settings
    chrome.storage.local.get('settings', result => {
      state.settings = result.settings || {};
      state.enabled = state.settings.enabled !== false;
      if (state.enabled) start();
    });
    // Listen for setting updates from popup
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (msg.type === 'SETTINGS_UPDATED') {
        state.settings = msg.settings || {};
        const wasEnabled = state.enabled;
        state.enabled = state.settings.enabled !== false;
        if (state.enabled && !wasEnabled) start();
        if (!state.enabled && wasEnabled) stop();
      }
      sendResponse({});
    });
    // Initialize Dejargonizer with built-in templates
    if (typeof Dejargonizer !== 'undefined') {
      Dejargonizer.setTemplates(BUILTIN_TEMPLATES);
    }
  }

  // ─── Start / Stop ────────────────────────────────────────────

  function start() {
    console.log('[DeJargonizer] Starting post scanning...');
    // Scan existing posts
    scanPosts();
    // Watch for new posts via MutationObserver
    setupObserver();
  }

  function stop() {
    console.log('[DeJargonizer] Stopping.');
    if (state.observer) { state.observer.disconnect(); state.observer = null; }
    if (state.scanTimer) { clearTimeout(state.scanTimer); state.scanTimer = null; }
  }

  // ─── Observer ────────────────────────────────────────────────

  function setupObserver() {
    // Find the feed container
    const feed = PostDetector.findFeedContainer();
    if (!feed) {
      console.warn('[DeJargonizer] Feed container not found, retrying...');
      setTimeout(setupObserver, 2000);
      return;
    }
    state.observer = new MutationObserver(mutations => {
      let shouldScan = false;
      for (const m of mutations) {
        // Check if new nodes were added
        if (m.addedNodes.length > 0) {
          for (const node of m.addedNodes) {
            if (node.nodeType === Node.ELEMENT_NODE) {
              // Check if this node or its children contain posts
              if (node.querySelectorAll) {
                const articles = node.querySelectorAll('article');
                if (articles.length > 0) { shouldScan = true; break; }
              }
              if (PostDetector.isPostElement(node)) { shouldScan = true; break; }
            }
          }
        }
        if (shouldScan) break;
      }
      if (shouldScan) scheduleScan();
    });
    state.observer.observe(feed, { childList: true, subtree: true });
  }

  function scheduleScan() {
    // Debounce scans to avoid excessive processing
    if (state.scanTimer) clearTimeout(state.scanTimer);
    state.scanTimer = setTimeout(scanPosts, 500);
  }

  // ─── Post Scanning ───────────────────────────────────────────

  function scanPosts() {
    if (!state.enabled) return;
    const posts = PostDetector.findAllPosts();
    let newCount = 0;
    for (const postEl of posts) {
      if (processPostElement(postEl)) newCount++;
    }
    if (newCount > 0) {
      console.log(`[DeJargonizer] Processed ${newCount} new posts (total: ${state.cardCount})`);
    }
  }

  // ─── Post Processing ─────────────────────────────────────────

  function processPostElement(postEl) {
    // Check if already processed
    const text = PostDetector.extractPostText(postEl);
    if (!text || text.length < 40) return false;
    const fp = PostDetector.fingerprint(postEl, text);
    if (state.processedFingerprints.has(fp)) return false;
    // Mark as processed before async to prevent duplicates
    state.processedFingerprints.add(fp);
    // Run summarization
    let result;
    try {
      result = Dejargonizer.processPost(postEl, text);
    } catch (e) {
      console.error('[DeJargonizer] Pipeline error:', e);
      return false;
    }
    if (result.summary && result.conf !== 'none') {
      injectSummaryCard(postEl, result.summary, result.conf);
      return true;
    }
    return false;
  }

  // ─── Card Injection ──────────────────────────────────────────

  function injectSummaryCard(postEl, summary, confidence) {
    const injectionPoint = PostDetector.getSummaryInjectionPoint(postEl);
    if (!injectionPoint) return;

    // Check if a card already exists for this post
    const postContainer = injectionPoint.closest('article') || injectionPoint;
    if (postContainer.querySelector('.dj-summary-card')) return;

    // Create card element
    const card = document.createElement('div');
    card.className = 'dj-summary-card';
    card.setAttribute('data-confidence', confidence);

    // Card content
    const icon = document.createElement('span');
    icon.className = 'dj-icon';
    icon.textContent = '✨';
    icon.setAttribute('aria-hidden', 'true');

    const textSpan = document.createElement('span');
    textSpan.className = 'dj-text';
    textSpan.textContent = summary;

    const dismissBtn = document.createElement('button');
    dismissBtn.className = 'dj-dismiss';
    dismissBtn.textContent = '×';
    dismissBtn.title = 'Dismiss summary';
    dismissBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      card.style.transition = 'opacity 0.2s ease, max-height 0.3s ease';
      card.style.opacity = '0';
      card.style.maxHeight = '0';
      card.style.marginTop = '0';
      card.style.marginBottom = '0';
      card.style.paddingTop = '0';
      card.style.paddingBottom = '0';
      card.style.borderLeftWidth = '0';
      setTimeout(() => {
        if (card.parentNode) card.parentNode.removeChild(card);
        state.cardCount = Math.max(0, state.cardCount - 1);
      }, 300);
    });

    card.appendChild(icon);
    card.appendChild(textSpan);
    card.appendChild(dismissBtn);

    // Insert before the injection point's parent
    if (injectionPoint.parentNode) {
      injectionPoint.parentNode.insertBefore(card, injectionPoint);
    } else {
      injectionPoint.insertAdjacentElement('beforebegin', card);
    }

    state.cardCount++;
  }

  // ─── Visibility handling ─────────────────────────────────────

  // Re-check on visibility change (user switches back to tab)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.enabled) {
      // Clear fingerprints on navigation back to catch re-renders
      state.processedFingerprints.clear();
      setTimeout(scanPosts, 300);
    }
  });

  // Listen for SPA navigation (LinkedIn is a SPA)
  let lastUrl = location.href;
  new MutationObserver(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      if (lastUrl.includes('/feed') && state.enabled) {
        state.processedFingerprints.clear();
        setTimeout(() => { setupObserver(); scanPosts(); }, 1000);
      }
    }
  }).observe(document.body, { childList: true, subtree: true });

  // ─── GO ───────────────────────────────────────────────────────

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();