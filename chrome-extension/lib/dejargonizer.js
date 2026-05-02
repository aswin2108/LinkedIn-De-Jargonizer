/**
 * LinkedIn De-Jargonizer — Core Summarization Pipeline
 * All processing is done locally; no data leaves the device.
 */
const Dejargonizer = (function () {
  'use strict';

  const MIN_POST_LENGTH = 40;
  const MAX_SUMMARY_LENGTH = 180;
  const COMPANY_BLACKLIST = new Set([
    'LinkedIn', 'I', 'We', 'They', 'He', 'She', 'This', 'That',
    'My', 'Our', 'Your', 'The', 'A', 'An', 'It', 'You', 'Me', 'Us',
    'Him', 'Her', 'Them', 'Google', 'Microsoft', 'Amazon', 'Apple',
    'Meta', 'Netflix', 'Twitter', 'Tesla', 'Spotify', 'Uber'
  ]);
  const ROLE_INDICATORS = [
    'engineer', 'developer', 'manager', 'director', 'analyst', 'designer',
    'scientist', 'lead', 'head', 'VP', 'SDE', 'CEO', 'CTO', 'CFO', 'COO',
    'intern', 'associate', 'consultant', 'architect', 'specialist',
    'administrator', 'president', 'founder', 'researcher', 'professor',
    'marketing', 'sales', 'product', 'program', 'senior', 'junior', 'staff',
    'principal', 'fellow', 'recruiter', 'strategist', 'advisor', 'counsel'
  ];

  // ─── Entity extraction ────────────────────────────────────

  function extractPersonFromDOM(el) {
    // Try known LinkedIn name selectors
    const selectors = [
      '.feed-shared-actor__name',
      '.update-components-actor__name',
      'a[href*="/in/"] span[aria-hidden="true"]',
      'a[href*="/in/"]'
    ];
    for (const s of selectors) {
      try {
        const e = el.querySelector(s);
        if (e) {
          const v = e.textContent.trim().split('·')[0].trim();
          if (v.length > 1 && v.length < 60) return v;
        }
      } catch (_) {}
    }
    // Any /in/ link text
    try {
      for (const a of el.querySelectorAll('a[href*="/in/"]')) {
        const t = a.textContent.trim();
        if (t.length > 1 && t.length < 60 && !t.includes('/in/')) return t;
      }
    } catch (_) {}
    return null;
  }

  function extractOrg(text) {
    const pats = [
      /\b(?:at|joining|join)\s+([A-Z][A-Za-z0-9&.\- ]{2,40}?)(?:\s+(?:as|for|\.|,|!|\n|$))/i,
      /@\s*([A-Z][A-Za-z0-9&.\-]{2,40}?)(?:\s|,|\.|!|$)/,
      /(?:moving|move|headed|going)\s+(?:to|over to)\s+([A-Z][A-Za-z0-9&.\- ]{2,40}?)(?:\s+(?:as|for|\.|,|!|\n|$))/i,
      /#([A-Z][A-Za-z0-9]{2,30})(?:\s|,|\.|!|$)/,
    ];
    for (const p of pats) {
      const m = text.match(p);
      if (m && m[1].trim().length >= 2 && !COMPANY_BLACKLIST.has(m[1].trim())) {
        return m[1].trim();
      }
    }
    return null;
  }

  function extractRole(text, org) {
    const pats = [
      /\b(?:as|for the role of)\s+(?:a|an)?\s*"?([\w\s\-+&/#]{3,50}?)"?\s*(?:\s+(?:at|in|\.|,|!|\n|$|and))/i,
      /(?:position|role|job)\s+(?:as|of)\s+(?:a|an)?\s*([\w\s\-+&/#]{3,50}?)(?:\s+(?:at|in|with|\.|,|!|\n|$))/i,
      /(?:hired|brought on)\s+(?:as)\s+(?:a|an)?\s*([\w\s\-+&/#]{3,50}?)(?:\s+(?:at|in|with|\.|,|!|\n|$))/i,
      /(?:starting|begin(?:ning)?)\s+(?:as|my|a|an)\s+(?:new\s+)?(?:role\s+)?(?:as|of)?\s*(?:a|an)?\s*([\w\s\-+&/#]{3,50}?)(?:\s+(?:at|in|with|\.|,|!|\n|$))/i,
    ];
    for (const p of pats) {
      const m = text.match(p);
      if (m) {
        const role = m[1].trim();
        if (role.length >= 2 && role.length <= 60) return cleanRole(role);
      }
    }
    for (const ind of ROLE_INDICATORS) {
      const re = new RegExp(`([\\w\\-+&/#]*\\s?${ind}\\s?[\\w\\-+&/#]*)`, 'i');
      const m = text.match(re);
      if (m) {
        const role = m[1].trim();
        if (role.length >= 2 && role.length <= 60) return cleanRole(role);
      }
    }
    return null;
  }

  function cleanRole(role) {
    return role
      .replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '')
      .replace(/\b\w/g, c => c.toUpperCase())
      .replace(/\b(And|The|In|Of|For|At|A|An|To)\b/g, m => m.toLowerCase())
      .trim();
  }

  // ─── Post classification ──────────────────────────────────

  function classifyPost(text) {
    const lower = text.toLowerCase();
    const tpls = Dejargonizer.templates || [];
    if (!tpls.length) return { id: 'general_summary', conf: 'low' };
    let best = null, bestScore = 0;
    for (const t of tpls) {
      if (t.id === 'general_summary') continue;
      let score = 0;
      for (const kw of (t.keywords || [])) {
        if (lower.includes(kw.toLowerCase())) score += 2;
      }
      for (const aw of (t.actionWords || [])) {
        if (lower.includes(aw.toLowerCase())) score += 2;
      }
      if (score > bestScore) { bestScore = score; best = t; }
    }
    if (best && bestScore >= 2) {
      return { id: best.id, conf: best.confidence, tpl: best.template };
    }
    return { id: 'general_summary', conf: 'low', tpl: null };
  }

  // ─── Template filling ─────────────────────────────────────

  function fillTemplate(tpl, entities) {
    let r = tpl
      .replace('{PERSON}', entities.person || 'Someone')
      .replace('{ORG}', entities.org || 'a company')
      .replace('{ROLE}', entities.role || 'a new role');
    return r.replace(/\s{2,}/g, ' ').trim();
  }

  function makeCasual(s) {
    return s
      .replace(/\bI am\b/gi, 'is')
      .replace(/\bhas been\b/gi, 'was')
      .replace(/\bI'm\b/gi, 'is')
      .replace(/\bI've\b/gi, 'has');
  }

  // ─── Extractive fallback ──────────────────────────────────

  function extractiveSummary(text) {
    const sentences = text
      .split(/(?<=[.!?])\s+/)
      .map(s => s.trim())
      .filter(s => s.length > 20 && s.length < 200);
    if (!sentences.length) {
      return text.substring(0, MAX_SUMMARY_LENGTH).trim()
        + (text.length > MAX_SUMMARY_LENGTH ? '...' : '');
    }
    const fluff = ['thank', 'grateful', 'blessed', 'humbled', 'excited',
      'honored', 'would like', 'want to', 'dream', 'journey'];
    const scored = sentences.map((s, i) => {
      let sc = 0;
      if (i < 3) sc += (3 - i) * 2;
      const sl = s.toLowerCase();
      for (const f of fluff) { if (sl.includes(f)) sc -= 3; }
      if (s.length >= 50 && s.length <= 150) sc += 2;
      if (/\bI\b/.test(s) || /\bmy\b/i.test(s)) sc -= 1;
      return { s, sc };
    });
    scored.sort((a, b) => b.sc - a.sc);
    let sum = scored.slice(0, 2).map(x => x.s).join(' ').trim();
    if (sum.length > MAX_SUMMARY_LENGTH) {
      sum = sum.substring(0, MAX_SUMMARY_LENGTH - 3).trim() + '...';
    }
    return sum;
  }

  // ─── Main pipeline ────────────────────────────────────────

  function processPost(postEl, postText) {
    if (!postText || postText.length < MIN_POST_LENGTH) {
      return { summary: null, conf: 'none', entities: null };
    }
    const person = extractPersonFromDOM(postEl);
    const org = extractOrg(postText);
    const role = extractRole(postText, org);
    const entities = { person, org, role };
    const cls = classifyPost(postText);
    let summary, conf = cls.conf;
    if (cls.tpl && (entities.person || entities.org || entities.role)) {
      summary = makeCasual(fillTemplate(cls.tpl, entities));
      const ec = [entities.person, entities.org, entities.role].filter(Boolean).length;
      if (ec >= 2 && cls.conf === 'low') conf = 'medium';
    } else {
      summary = extractiveSummary(postText);
      conf = 'low';
    }
    if (summary && summary.length > MAX_SUMMARY_LENGTH) {
      summary = summary.substring(0, MAX_SUMMARY_LENGTH - 3).trim() + '...';
    }
    return { summary, conf, entities };
  }

  // ─── Template setter ──────────────────────────────────────

  function setTemplates(templates) {
    Dejargonizer.templates = templates;
  }

  // ─── Public API ───────────────────────────────────────────

  return {
    processPost,
    setTemplates,
    extractPersonFromDOM,
    extractOrg,
    extractRole,
    classifyPost,
    extractiveSummary
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = Dejargonizer;
}