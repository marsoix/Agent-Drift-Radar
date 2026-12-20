/* ============================================================
   AgentDriftRadar — Application logic
   Pure client-side: rendering, filtering, diff modal,
   watchlist (localStorage), exports, and optional discovery probe.
   ============================================================ */

(() => {
  'use strict';

  // ---------- State ----------
  const state = {
    events: [],
    filterType: 'ALL',
    filterStatus: 'All',
    search: '',
    watchlist: [], // array of { slug, toolName, type, status }
    selectedId: null,
    maxWatchlist: 5,
    storageKey: 'agentdrift_watchlist'
  };

  // ---------- DOM elements ----------
  const els = {
    kpiTotal: document.getElementById('kpi-total'),
    kpiHealthy: document.getElementById('kpi-healthy'),
    kpiDrift: document.getElementById('kpi-drift'),
    kpiBreaking: document.getElementById('kpi-breaking'),
    feed: document.getElementById('feed'),
    feedEmpty: document.getElementById('feed-empty'),
    searchInput: document.getElementById('search-input'),
    filterTypeGroup: document.getElementById('filter-type'),
    filterStatusGroup: document.getElementById('filter-status'),
    modal: document.getElementById('diff-modal'),
    modalBackdrop: document.getElementById('modal-backdrop'),
    modalClose: document.getElementById('modal-close'),
    watchlistList: document.getElementById('watchlist-list'),
    watchlistEmpty: document.getElementById('watchlist-empty'),
    watchlistCount: document.getElementById('watchlist-count'),
    exportJson: document.getElementById('export-json'),
    exportMd: document.getElementById('export-md'),
    exportCurl: document.getElementById('export-curl'),
    discoveryInput: document.getElementById('discovery-input'),
    discoveryBtn: document.getElementById('discovery-btn'),
    discoveryResult: document.getElementById('discovery-result')
  };

  // ---------- Helpers ----------
  const $ = (sel) => document.querySelector(sel);
  const escapeHtml = (str) => {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  };
  const statusClass = (s) => 'status--' + s.toLowerCase();
  const severityClass = (s) => 'sev--' + s.toLowerCase();
  const fmtDate = (iso) => {
    if (!iso) return '—';
    const d = new Date(iso);
    return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  };
  const fmtTime = (iso) => {
    if (!iso) return '—';
    const d = new Date(iso);
    return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  };

  // ---------- JSON syntax renderer ----------
  const tokenizeJson = (value, indent = 0) => {
    const pad = '  '.repeat(indent);
    const pad1 = '  '.repeat(indent + 1);
    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    if (value === null) return '<span class="token-literal">null</span>';
    if (value === true) return '<span class="token-literal">true</span>';
    if (value === false) return '<span class="token-literal">false</span>';
    if (typeof value === 'number') return `<span class="token-number">${esc(value)}</span>`;
    if (typeof value === 'string') return `<span class="token-string">"${esc(value)}"</span>`;
    if (Array.isArray(value)) {
      if (value.length === 0) return '<span class="token-punct">[</span><span class="token-punct">]</span>';
      const items = value.map((v) => `${pad1}<span class="token-punct"></span>${tokenizeJson(v, indent + 1)}<span class="token-punct">,</span>`).join('\n');
      return `<span class="token-punct">[</span>\n${items}\n${pad}<span class="token-punct">]</span>`;
    }
    if (typeof value === 'object') {
      const keys = Object.keys(value);
      if (keys.length === 0) return '<span class="token-punct">{</span><span class="token-punct">}</span>';
      const entries = keys.map((k) => {
        return `${pad1}<span class="token-key">"${esc(k)}"</span><span class="token-punct">: </span>${tokenizeJson(value[k], indent + 1)}<span class="token-punct">,</span>`;
      }).join('\n');
      return `<span class="token-punct">{</span>\n${entries}\n${pad}<span class="token-punct">}</span>`;
    }
    return `<span class="token-literal">${esc(String(value))}</span>`;
  };

  // ---------- Stats ----------
  const computeStats = (events) => {
    const total = events.length;
    const healthy = events.filter((e) => e.status === 'Healthy').length;
    const drift = events.filter((e) => e.status === 'Drift').length;
    const breaking = events.filter((e) => e.status === 'Breaking').length;
    return { total, healthy, drift, breaking };
  };

  const renderStats = () => {
    const { total, healthy, drift, breaking } = computeStats(state.events);
    setText(els.kpiTotal, total);
    setText(els.kpiHealthy, healthy);
    setText(els.kpiDrift, drift);
    setText(els.kpiBreaking, breaking);
  };

  const setText = (el, val) => { if (el) el.textContent = val; };

  // ---------- Filtering ----------
  const getFiltered = () => {
    return state.events.filter((e) => {
      const typeOk = state.filterType === 'ALL' || e.type === state.filterType;
      let statusOk = true;
      if (state.filterStatus === 'All') statusOk = true;
      else if (state.filterStatus === 'Healthy') statusOk = e.status === 'Healthy';
      else if (state.filterStatus === 'Drift') statusOk = e.status === 'Drift';
      else if (state.filterStatus === 'Breaking') statusOk = e.status === 'Breaking';
      const q = state.search.toLowerCase();
      const searchOk = !q ||
        e.toolName.toLowerCase().includes(q) ||
        e.slug.toLowerCase().includes(q) ||
        e.summary.toLowerCase().includes(q) ||
        e.changeType.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q);
      return typeOk && statusOk && searchOk;
    });
  };

  // ---------- Feed rendering ----------
  const renderFeed = () => {
    const filtered = getFiltered();
    els.feed.innerHTML = '';
    if (filtered.length === 0) {
      els.feedEmpty.hidden = false;
      renderStats();
      return;
    }
    els.feedEmpty.hidden = true;

    filtered.forEach((e) => {
      const item = document.createElement('div');
      item.className = 'feed-item' + (state.selectedId === e.id ? ' feed-item--selected' : '');
      item.setAttribute('role', 'button');
      item.setAttribute('tabindex', '0');
      item.setAttribute('aria-label', `View ${e.toolName} ${e.status} detail`);
      item.dataset.id = e.id;

      const statusDot = `<span class="dot dot--${e.status.toLowerCase()}"></span>`;
      const typeChip = `<span class="chip feed-type">${escapeHtml(e.type)}</span>`;
      const severityChip = `<span class="feed-severity ${severityClass(e.severity)}">${escapeHtml(e.severity)}</span>`;

      item.innerHTML = `
        <div class="feed-status">${statusDot}</div>
        <div class="feed-body">
          <div class="feed-head">
            <span class="feed-tool">${escapeHtml(e.toolName)}</span>${typeChip}
          </div>
          <div class="feed-summary">${escapeHtml(e.summary)}</div>
          <div class="feed-meta">
            <span class="tabular caption">${fmtDate(e.lastChecked)} · ${fmtTime(e.lastChecked)}</span>
            ${severityChip}
          </div>
        </div>
        <button class="btn--icon" aria-label="Open detail for ${escapeHtml(e.toolName)}" data-id="${e.id}">▸</button>
      `;

      item.addEventListener('click', (ev) => {
        if (ev.target.closest('.btn--icon')) return;
        openModal(e.id);
      });
      item.querySelector('.btn--icon').addEventListener('click', (ev) => {
        ev.stopPropagation();
        openModal(e.id);
      });
      item.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openModal(e.id); }
      });

      els.feed.appendChild(item);
    });

    renderStats();
  };

  // ---------- Diff modal ----------
  const openModal = (id) => {
    const event = state.events.find((e) => e.id === id);
    if (!event) return;
    state.selectedId = id;

    const statusChip = `<span class="chip chip--status ${statusClass(event.status)}">${escapeHtml(event.status)}</span>`;
    const typeChip = `<span class="chip feed-type">${escapeHtml(event.type)}</span>`;

    $('#modal-title').innerHTML = `${escapeHtml(event.toolName)} ${typeChip} ${statusChip}`;
    $('#modal-change-type').textEvent = event.changeType;
    $('#modal-change-type').textContent = event.changeType;
    $('#modal-summary').innerHTML = escapeHtml(event.summary);
    $('#modal-impact').innerHTML = escapeHtml(event.impactOnAgents);
    $('#modal-last-checked').textContent = `Last checked ${fmtDate(event.lastChecked)} · ${fmtTime(event.lastChecked)} UTC`;

    const beforeHtml = event.beforeAfter && event.beforeAfter.before
      ? tokenizeJson(event.beforeAfter.before)
      : '<span class="token-literal">—</span>';
    const afterHtml = event.beforeAfter && event.beforeAfter.after
      ? tokenizeJson(event.beforeAfter.after)
      : '<span class="token-literal">No change detected — schema is stable.</span>';

    $('#diff-before').innerHTML = beforeHtml;
    $('#diff-after').innerHTML = afterHtml;

    const noDiff = !event.beforeAfter || !event.beforeAfter.before;
    $('#no-diff-state').hidden = !noDiff;
    $('#diff-wrap').hidden = noDiff;

    $('#why-agents-fail').innerHTML = escapeHtml(event.summary);
    $('#mitigation-list').innerHTML = (event.mitigationSteps || []).map((s) => `<li>${escapeHtml(s)}</li>`).join('');
    $('#retry-list').innerHTML = `<li>${escapeHtml(event.retryRules)}</li>`;

    // mark feed selection
    renderFeed();

    els.modal.classList.add('modal--open');
    els.modalBackdrop.classList.add('modal-backdrop--open');
    document.body.style.overflow = 'hidden';
    els.modalClose.focus();
  };

  const closeModal = () => {
    state.selectedId = null;
    els.modal.classList.remove('modal--open');
    els.modalBackdrop.classList.remove('modal-backdrop--open');
    document.body.style.overflow = '';
    renderFeed();
  };

  // ---------- Watchlist ----------
  const loadWatchlist = () => {
    try {
      const raw = localStorage.getItem(state.storageKey);
      state.watchlist = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(state.watchlist)) state.watchlist = [];
    } catch (err) {
      state.watchlist = [];
    }
  };

  const saveWatchlist = () => {
    try {
      localStorage.setItem(state.storageKey, JSON.stringify(state.watchlist));
    } catch (err) {
      // storage disabled — degrade gracefully
    }
    renderWatchlist();
  };

  const isPinned = (slug) => state.watchlist.some((w) => w.slug === slug);

  const toggleWatchlist = (slug, toolName, type, status) => {
    if (isPinned(slug)) {
      state.watchlist = state.watchlist.filter((w) => w.slug !== slug);
    } else {
      if (state.watchlist.length >= state.maxWatchlist) {
        alert(`Watchlist is full (max ${state.maxWatchlist} tools). Unpin one to add another.`);
        return;
      }
      state.watchlist.push({ slug, toolName, type, status });
    }
    saveWatchlist();
    renderFeed();
  };

  const renderWatchlist = () => {
    els.watchlistList.innerHTML = '';
    setText(els.watchlistCount, state.watchlist.length);

    if (state.watchlist.length === 0) {
      els.watchlistEmpty.hidden = false;
      els.watchlistList.hidden = true;
      return;
    }
    els.watchlistEmpty.hidden = true;
    els.watchlistList.hidden = false;

    state.watchlist.forEach((w) => {
      const item = document.createElement('div');
      item.className = 'watchlist-item' + (isPinned(w.slug) ? ' watchlist-item--pinned' : '');
      const statusChip = `<span class="chip chip--status ${statusClass(w.status)} ${w.status.toLowerCase()}">${escapeHtml(w.status)}</span>`;
      item.innerHTML = `
        <div class="watchlist-meta">
          <div class="watchlist-name">${escapeHtml(w.toolName)}</div>
          <div class="watchlist-sub tabular">${escapeHtml(w.type)} · ${statusChip.replace(/<span[^>]*>/, '').replace(/<\/span>/, '')}</div>
        </div>
        <button class="btn--icon" aria-label="Unpin ${escapeHtml(w.toolName)}" data-slug="${w.slug}">✕</button>
      `;
      // simpler sub text without HTML chip
      item.querySelector('.watchlist-sub').innerHTML = `${escapeHtml(w.type)} · <span class="chip chip--status ${statusClass(w.status)}" style="font-size:10px;padding:0 6px;">${escapeHtml(w.status)}</span>`;
      item.querySelector('.btn--icon').addEventListener('click', (ev) => {
        ev.stopPropagation();
        toggleWatchlist(w.slug);
      });
      item.addEventListener('click', () => {
        const event = state.events.find((e) => e.slug === w.slug);
        if (event) openModal(event.id);
      });
      els.watchlistList.appendChild(item);
    });
  };

  // ---------- Exports ----------
  const buildChecklistData = () => {
    return state.watchlist.map((w) => {
      const event = state.events.find((e) => e.slug === w.slug) || {};
      return {
        slug: w.slug,
        toolName: w.toolName,
        type: w.type,
        status: w.status,
        severity: event.severity || '—',
        changeType: event.changeType || 'No change detected',
        lastChecked: event.lastChecked || '—',
        summary: event.summary || '',
        impactOnAgents: event.impactOnAgents || '',
        mitigationSteps: event.mitigationSteps || []
      };
    });
  };

  const download = (filename, content, type) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const exportJson = () => {
    const data = {
      exportedAt: new Date().toISOString(),
      watchlist: buildChecklistData()
    };
    download('agentdrift-watchlist.json', JSON.stringify(data, null, 2), 'application/json');
  };

  const exportMarkdown = () => {
    const items = buildChecklistData();
    let md = `# AgentDriftRadar Watchlist\n\nExported: ${new Date().toISOString()}\n\n`;
    md += `## Tools to monitor before deploying an agent (${items.length})\n\n`;
    if (items.length === 0) md += '_No tools pinned. Add tools to your watchlist from the dashboard._\n';
    items.forEach((it, i) => {
      md += `### ${i + 1}. ${it.toolName}\n`;
      md += `- **Type:** ${it.type}\n`;
      md += `- **Status:** ${it.status}\n`;
      md += `- **Severity:** ${it.severity}\n`;
      md += `- **Change:** ${it.changeType}\n`;
      md += `- **Last checked:** ${it.lastChecked}\n`;
      md += `- **Summary:** ${it.summary}\n`;
      md += `- **Impact on agents:** ${it.impactOnAgents}\n`;
      if (it.mitigationSteps && it.mitigationSteps.length) {
        md += `- **Mitigation:**\n`;
        it.mitigationSteps.forEach((s) => md += `  - ${s}\n`);
      }
      md += `\n`;
    });
    md += `## Smoke tests\n\nVerify each endpoint before deploying your agent:\n\n`;
    items.forEach((it) => {
      md += `- [ ] ${it.toolName} (${it.type})\n`;
    });
    download('agentdrift-watchlist.md', md, 'text/markdown');
  };

  const curlTemplate = (type, toolName) => {
    const t = type.toUpperCase();
    const tokenPlaceholders = { API: '$API_KEY', MCP: '$MCP_TOKEN', CLI: '' };
    const token = tokenPlaceholders[t] || '$TOKEN';
    switch (t) {
      case 'API':
        return `curl -H "Authorization: Bearer ${token}" \\\n  -H "Content-Type: application/json" \\\n  https://api.${toolName.toLowerCase().replace(/[^a-z0-9]/g, '')}.com/v1/health`;
      case 'MCP':
        return `curl -X POST https://mcp.${toolName.toLowerCase().replace(/[^a-z0-9]/g, '')}.app/rpc \\\n  -H "Authorization: Bearer ${token}" \\\n  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`;
      case 'CLI':
        return `${toolName} --version && ${toolName} --help`;
      default:
        return `curl -H "Authorization: Bearer ${token}" https://api.example.com/v1/health`;
    }
  };

  const exportCurl = () => {
    const items = buildChecklistData();
    let sh = `#!/bin/sh\n# AgentDriftRadar smoke-test checklist\n# Generated: ${new Date().toISOString()}\n# Verify these endpoints before deploying an agent.\n\nset -e\n\n`;
    items.forEach((it, i) => {
      sh += `echo "==> ${i + 1}. ${it.toolName} (${it.type})"\n`;
      sh += `${curlTemplate(it.type, it.toolName)}\n`;
      sh += `echo "ok: ${it.toolName}"\n\n`;
    });
    sh += `echo "All smoke tests complete."\n`;
    download('agentdrift-smoke-tests.sh', sh, 'text/shell');
  };

  // ---------- Discovery probe (optional live check) ----------
  const probeDiscovery = async () => {
    const query = els.discoveryInput.value.trim();
    if (!query) {
      els.discoveryResult.textContent = 'Enter a tool or domain to probe (e.g. "Stripe API").';
      els.discoveryResult.className = 'discovery-result';
      return;
    }
    els.discoveryBtn.disabled = true;
    const btnText = els.discoveryBtn.textContent;
    els.discoveryBtn.textContent = 'Probing…';
    els.discoveryResult.textContent = 'Querying Agent Nexus discovery API…';
    els.discoveryResult.className = 'discovery-result';

    const url = `https://agentnexus.app/api/public/discover?need=${encodeURIComponent(query)}`;

    try {
      const res = await fetch(url, { mode: 'cors', headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      let data;
      try { data = await res.json(); } catch (e) { throw new Error('Invalid JSON response'); }
      els.discoveryResult.textContent = JSON.stringify(data, null, 2);
      els.discoveryResult.className = 'discovery-result';
    } catch (err) {
      // Graceful CORS / network fallback — local dataset remains fast and reliable.
      els.discoveryResult.textContent = `Discovery unavailable (${err.message}). Using local dataset instead — no external dependency required.`;
      els.discoveryResult.className = 'discovery-result discovery-result--error';
    } finally {
      els.discoveryBtn.disabled = false;
      els.discoveryBtn.textContent = btnText;
    }
  };

  // ---------- Wire up ----------
  const init = () => {
    // Data
    state.events = (typeof driftEvents !== 'undefined') ? driftEvents : [];

    // Load persisted watchlist
    loadWatchlist();

    // KPI + feed
    renderStats();
    renderFeed();
    renderWatchlist();

    // Search
    els.searchInput.addEventListener('input', (ev) => {
      state.search = ev.target.value;
      renderFeed();
    });

    // Filter chips
    const setupChipGroup = (groupEl, key) => {
      groupEl.addEventListener('click', (ev) => {
        const chip = ev.target.closest('.chip');
        if (!chip) return;
        // deactivate siblings
        groupEl.querySelectorAll('.chip').forEach((c) => c.classList.remove('chip--active'));
        chip.classList.add('chip--active');
        state[key] = chip.dataset.value;
        renderFeed();
      });
      // activate default
      const defaultChip = groupEl.querySelector(`[data-value="${state[key]}"]`);
      if (defaultChip) defaultChip.classList.add('chip--active');
    };
    setupChipGroup(els.filterTypeGroup, 'filterType');
    setupChipGroup(els.filterStatusGroup, 'filterStatus');

    // Modal
    els.modalClose.addEventListener('click', closeModal);
    els.modalBackdrop.addEventListener('click', closeModal);
    els.modal.addEventListener('click', (ev) => ev.stopPropagation());
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') closeModal();
    });

    // Watchlist exports
    els.exportJson.addEventListener('click', exportJson);
    els.exportMd.addEventListener('click', exportMarkdown);
    els.exportCurl.addEventListener('click', exportCurl);

    // Discovery probe
    els.discoveryBtn.addEventListener('click', probeDiscovery);
    els.discoveryInput.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); probeDiscovery(); }
    });
  };

  // Start when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // Expose for console debugging / inline handlers
  window.AgentDriftRadar = { toggleWatchlist, openModal, closeModal, exportJson, exportMarkdown, exportCurl };

})();
