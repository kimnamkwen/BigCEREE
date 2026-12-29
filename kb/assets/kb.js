// 수업 자료집 화면: 입장 설정, 목차 시트, 지금 읽는 절 표시, 검색, 실습 거르기.
// 입장은 수업 페이지와 같은 classes/access.json을 따릅니다. ?preview=1이면 모두 열립니다.
// 공개 저장소의 정적 사이트이므로 완전한 접근 차단은 아닙니다(access.js와 같음).
(function () {
  var script = document.currentScript;
  var root = new URL('../../', script ? script.src : location.href);
  var preview = /[?&]preview=1\b/.test(location.search);
  var gate = document.body ? document.body.dataset.gate : undefined;
  if (!preview) document.documentElement.classList.add('kb-pending');

  function isOpen(cfg, course, week) {
    var list = (cfg && cfg.open && cfg.open[course]) || [];
    return list.indexOf(week) !== -1;
  }

  // ?preview=1 follows internal links.
  function keepPreview() {
    if (!preview) return;
    document.querySelectorAll('a[href]').forEach(function (link) {
      var url = new URL(link.getAttribute('href'), location.href);
      if (url.origin !== location.origin || link.hasAttribute('download') || /\.(pdf|R|csv|webp)$/.test(url.pathname)) return;
      url.searchParams.set('preview', '1');
      link.href = url.href;
    });
  }

  function courseOf(link) {
    var holder = link.closest('[data-course]');
    if (holder) return holder.dataset.course;
    return gate ? gate.split('/')[0] : '';
  }

  function applyAccess(cfg) {
    document.body.classList.toggle('kb-preview', preview);
    if (!preview) {
      // Links to chapters and practices that are not open yet.
      document.querySelectorAll('a[data-week]').forEach(function (link) {
        var course = courseOf(link);
        if (!course || isOpen(cfg, course, link.dataset.week) || link.getAttribute('aria-current')) return;
        var span = document.createElement('span');
        span.className = 'kb-closed';
        span.textContent = link.textContent;
        var small = document.createElement('small');
        small.textContent = '닫힘';
        span.appendChild(small);
        link.replaceWith(span);
      });
      if (gate) {
        var parts = gate.split('/');
        if (!isOpen(cfg, parts[0], parts[1])) {
          var main = document.querySelector('.kb-gated');
          var box = document.createElement('div');
          box.className = 'kb-closed-box';
          box.innerHTML = '<h1>지금은 열려 있지 않은 장입니다</h1><p>이 장은 해당 주차 수업이 열리면 읽을 수 있습니다.</p><p><a class="kb-btn" href="' + new URL('kb/' + parts[0] + '/index.html', root).href + '">목차로</a></p>';
          if (main) main.replaceWith(box);
          var data = document.getElementById('kb-practice-data');
          if (data) data.remove();
          document.querySelectorAll('.kb-aside').forEach(function (aside) { aside.remove(); });
        }
      }
    }
    window.KB_ACCESS = { cfg: cfg, preview: preview, isOpen: function (course, week) { return preview || isOpen(cfg, course, week); } };
    document.documentElement.classList.remove('kb-pending');
    document.dispatchEvent(new CustomEvent('kb:access'));
  }

  function setupToc() {
    var button = document.querySelector('.kb-toc-toggle');
    if (!button) return;
    button.addEventListener('click', function () {
      var open = document.body.classList.toggle('kb-toc-open');
      button.setAttribute('aria-expanded', String(open));
    });
    document.querySelectorAll('.kb-toc a').forEach(function (link) {
      link.addEventListener('click', function () {
        document.body.classList.remove('kb-toc-open');
        button.setAttribute('aria-expanded', 'false');
      });
    });
  }

  // Marks the section being read in "이 페이지" and the book contents.
  function setupScrollSpy() {
    var links = [].slice.call(document.querySelectorAll('.kb-aside a[href^="#"], .kb-toc-list ol a[href^="#"]'));
    if (!links.length || !('IntersectionObserver' in window)) return;
    var targets = [];
    links.forEach(function (link) {
      var target = document.getElementById(decodeURIComponent(link.getAttribute('href').slice(1)));
      if (target && targets.indexOf(target) === -1) targets.push(target);
    });
    var visible = new Set();
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) { if (entry.isIntersecting) visible.add(entry.target); else visible.delete(entry.target); });
      var current = targets.filter(function (target) { return visible.has(target); })[0];
      if (!current) return;
      links.forEach(function (link) { link.classList.toggle('is-active', link.getAttribute('href') === '#' + current.id); });
    }, { rootMargin: '-60px 0px -65% 0px' });
    targets.forEach(function (target) { observer.observe(target); });
  }

  // ---------- search: pairs of letters, so Korean matches without word breaks ----------
  var index;
  function pairs(text) {
    var clean = text.toLowerCase().replace(/\s+/g, '');
    var out = [];
    for (var i = 0; i < clean.length - 1; i++) out.push(clean.slice(i, i + 2));
    if (clean.length === 1) out.push(clean);
    return out;
  }
  function escapeHtml(text) {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function snippet(text, query) {
    var at = text.toLowerCase().indexOf(query.toLowerCase());
    if (at < 0) return escapeHtml(text.slice(0, 90));
    var start = Math.max(0, at - 30);
    return (start ? '…' : '') + escapeHtml(text.slice(start, at)) + '<mark>' + escapeHtml(text.slice(at, at + query.length)) + '</mark>' + escapeHtml(text.slice(at + query.length, at + query.length + 60));
  }
  function search(query) {
    var wanted = pairs(query);
    if (!wanted.length) return [];
    var access = window.KB_ACCESS;
    return index.map(function (entry) {
      if (access && !access.isOpen(entry.c, entry.w)) return null;
      var title = entry.t.toLowerCase().replace(/\s+/g, '');
      var body = entry.x.toLowerCase().replace(/\s+/g, '');
      var hits = 0;
      var titleHits = 0;
      wanted.forEach(function (pair) {
        if (title.indexOf(pair) !== -1) { titleHits++; hits++; } else if (body.indexOf(pair) !== -1) hits++;
      });
      var score = hits / wanted.length;
      if (score < 0.75) return null;
      var exact = (entry.t + ' ' + entry.x).toLowerCase().indexOf(query.toLowerCase()) !== -1;
      return { entry: entry, score: score + titleHits / wanted.length + (exact ? 1 : 0) };
    }).filter(Boolean).sort(function (a, b) { return b.score - a.score; }).slice(0, 12);
  }
  function setupSearch() {
    var input = document.getElementById('kb-search-input');
    var panel = document.getElementById('kb-search-results');
    if (!input || !panel) return;
    var timer;
    function show() {
      var query = input.value.trim();
      if (!query) { panel.hidden = true; return; }
      var load = index ? Promise.resolve() : fetch(new URL('api/v1/search-index.json', root)).then(function (r) { return r.json(); }).then(function (data) { index = data; });
      load.then(function () {
        var results = search(query);
        panel.innerHTML = results.length ? results.map(function (result) {
          var url = new URL(result.entry.u, root);
          if (preview) url.searchParams.set('preview', '1');
          return '<a href="' + url.href + '"><strong>' + escapeHtml(result.entry.t) + '</strong><small>' + escapeHtml(result.entry.p) + '</small><span class="kb-snippet">' + snippet(result.entry.x, query) + '</span></a>';
        }).join('') : '<p>찾은 결과가 없습니다' + (preview ? '' : ' (열린 장에서만 찾습니다)') + '.</p>';
        panel.hidden = false;
      }).catch(function () { panel.innerHTML = '<p>검색 색인을 읽지 못했습니다.</p>'; panel.hidden = false; });
    }
    input.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(show, 120); });
    input.addEventListener('focus', function () { if (input.value.trim()) show(); });
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') { panel.hidden = true; input.blur(); }
      if (event.key === 'Enter') { var first = panel.querySelector('a'); if (first) location.href = first.href; }
    });
    document.addEventListener('click', function (event) { if (!event.target.closest('.kb-search')) panel.hidden = true; });
  }

  function setupPracticeFilter() {
    var input = document.getElementById('kb-practice-filter');
    if (!input) return;
    input.addEventListener('input', function () {
      var words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      document.querySelectorAll('[data-search]').forEach(function (item) {
        item.hidden = !words.every(function (word) { return item.dataset.search.indexOf(word) !== -1; });
      });
      document.querySelectorAll('.kb-practice-group').forEach(function (group) {
        group.hidden = !group.querySelector('[data-search]:not([hidden])');
      });
    });
  }

  function start() {
    setupToc();
    setupScrollSpy();
    setupSearch();
    setupPracticeFilter();
    fetch(new URL('classes/access.json?ts=' + Date.now(), root).href, { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : {}; })
      .catch(function () { return {}; })
      .then(function (cfg) { applyAccess(cfg); keepPreview(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
