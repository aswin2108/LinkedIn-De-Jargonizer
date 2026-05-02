/**
 * LinkedIn Post Detector — finds posts and extracts text from the DOM.
 */
const PostDetector = (function () {
  'use strict';

  const POST_SELECTORS = [
    'article[data-urn]', 'article.feed-shared-update-v2',
    'div[data-id*="urn:li:activity"]', '.occludable-update'
  ];
  const TEXT_SELECTORS = [
    '.feed-shared-text', '.feed-shared-update-v2__description',
    '.feed-shared-inline-show-more-text', '.update-components-text',
    '.attributed-text-segment-list__container', '.break-words'
  ];
  const FEED_SELECTORS = [
    '.scaffold-finite-scroll__content', 'main.scaffold-finite-scroll',
    '[role="main"] .scaffold-finite-scroll__content', '.feed-feed'
  ];

  function findFeedContainer() {
    for (const sel of FEED_SELECTORS) {
      const el = document.querySelector(sel);
      if (el) return el;
    }
    const articles = document.querySelectorAll('article');
    if (articles.length > 0) {
      let parent = articles[0].parentElement;
      while (parent && parent !== document.body) {
        if (parent.querySelectorAll('article').length >= articles.length * 0.8)
          return parent;
        parent = parent.parentElement;
      }
    }
    return document.body;
  }

  function isPostElement(el) {
    if (el.tagName === 'ARTICLE') return true;
    if (el.dataset) {
      const id = el.dataset.urn || el.dataset.activityUrn || el.dataset.id;
      if (id && (id.includes('activity') || id.includes('share') || id.includes('update')))
        return true;
    }
    return POST_SELECTORS.some(s => { try { return el.matches && el.matches(s); } catch (_) { return false; }});
  }

  function findAllPosts(root) {
    root = root || document;
    const posts = [];
    const articles = root.querySelectorAll('article');
    for (const a of articles) {
      if (a.offsetParent !== null && isVisuallyInFeed(a)) posts.push(a);
    }
    if (posts.length === 0) {
      for (const sel of POST_SELECTORS) {
        try {
          for (const el of root.querySelectorAll(sel)) {
            if (el.offsetParent && !posts.includes(el) && isVisuallyInFeed(el)) posts.push(el);
          }
        } catch (_) {}
      }
    }
    return posts;
  }

  function isVisuallyInFeed(el) {
    const r = el.getBoundingClientRect();
    if (r.width < 100 || r.height < 50) return false;
    let p = el.parentElement, d = 0;
    while (p && d < 10) {
      const c = p.className || '';
      if (c.includes('right-rail') || c.includes('left-rail') || c.includes('nav') || c.includes('aside'))
        return false;
      if (p.getAttribute('role') === 'navigation') return false;
      p = p.parentElement; d++;
    }
    return true;
  }

  function extractPostText(postEl) {
    for (const sel of TEXT_SELECTORS) {
      try {
        const e = postEl.querySelector(sel);
        if (e) { const t = e.textContent.trim(); if (t.length > 20) return cleanText(t); }
      } catch (_) {}
    }
    const clone = postEl.cloneNode(true);
    const actor = clone.querySelector('.feed-shared-actor, .update-components-actor');
    if (actor) actor.remove();
    const actions = clone.querySelectorAll('.feed-shared-social-actions, .social-details-social-counts');
    actions.forEach(a => a.remove());
    clone.querySelectorAll('button').forEach(b => {
      if (b.textContent && /see (more|less)/i.test(b.textContent)) b.remove();
    });
    return cleanText(clone.textContent.trim());
  }

  function cleanText(t) {
    return t.replace(/\s{3,}/g, '\n\n').replace(/\n{3,}/g, '\n\n')
      .replace(/…see more|…see less|…more/gi, '').trim();
  }

  function fingerprint(postEl, text) {
    const urn = postEl.dataset?.urn || postEl.dataset?.activityUrn || '';
    if (urn) return urn;
    const s = text.substring(0, 100).trim();
    let h = 0;
    for (let i = 0; i < s.length; i++) { h = ((h << 5) - h) + s.charCodeAt(i); h |= 0; }
    return 'text-' + Math.abs(h).toString(36);
  }

  function getSummaryInjectionPoint(postEl) {
    for (const sel of TEXT_SELECTORS) {
      const e = postEl.querySelector(sel);
      if (e) return e;
    }
    const actor = postEl.querySelector('.feed-shared-actor, .update-components-actor');
    if (actor && actor.nextElementSibling) return actor.nextElementSibling;
    return postEl.firstElementChild || postEl;
  }

  return { findFeedContainer, findAllPosts, isPostElement, extractPostText,
    fingerprint, getSummaryInjectionPoint, POST_SELECTORS, FEED_SELECTORS };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = PostDetector;
}