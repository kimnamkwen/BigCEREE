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
      // Links within the page (#section) stay as they are; the reading marker matches on them.
      if (link.getAttribute('href').charAt(0) === '#') return;
      var url = new URL(link.getAttribute('href'), location.href);
      if (url.origin !== location.origin || link.hasAttribute('download') || /\.(pdf|R|csv|webp)$/.test(url.pathname)) return;
      url.searchParams.set('preview', '1');
      link.href = url.href;
    });
  }

  // "13. 임상연구 병행 경제성평가 닫힘": the last word and the mark stay on one line.
  function closedLabel(text) {
    // One inline label inside, so a flex row (the contents on phones) keeps its spaces.
    var span = document.createElement('span');
    span.className = 'kb-closed';
    var label = document.createElement('span');
    var words = text.trim().split(' ');
    var last = words.pop();
    label.textContent = words.length ? words.join(' ') + ' ' : '';
    var tail = document.createElement('span');
    tail.className = 'kb-nowrap';
    tail.textContent = last;
    var small = document.createElement('small');
    small.textContent = '닫힘';
    tail.appendChild(small);
    label.appendChild(tail);
    span.appendChild(label);
    return span;
  }
  function plainText(text) {
    var span = document.createElement('span');
    span.className = 'kb-closed-text';
    span.textContent = text;
    return span;
  }

  function courseOf(link) {
    var holder = link.closest('[data-course]');
    if (holder) return holder.dataset.course;
    return gate ? gate.split('/')[0] : '';
  }

  function applyAccess(cfg) {
    document.body.classList.toggle('kb-preview', preview);
    if (!preview) {
      // A chapter that is not open shows "닫힘" once; its sections and practices stay as plain text.
      document.querySelectorAll('.kb-chapter-item[data-week], .kb-practice-group[data-week]').forEach(function (row) {
        if (isOpen(cfg, courseOf(row), row.dataset.week)) return;
        row.classList.add('is-closed');
        var sections = row.querySelector('.kb-chapter-sections');
        if (sections) sections.remove();
        row.querySelectorAll('a[data-week]').forEach(function (link, index) {
          link.replaceWith(index === 0 ? closedLabel(link.textContent) : plainText(link.textContent));
        });
      });
      // Book cards on the shelf: the open chapters first, on one line.
      document.querySelectorAll('.kb-book').forEach(function (book) {
        var open = [].slice.call(book.querySelectorAll('.kb-book-chapters a[data-week]')).filter(function (link) { return isOpen(cfg, book.dataset.course, link.dataset.week); });
        var line = document.createElement('p');
        line.className = 'kb-open-line';
        line.textContent = open.length ? '열린 장: ' : '아직 열린 장이 없습니다.';
        open.forEach(function (link, i) {
          if (i) line.appendChild(document.createTextNode(', '));
          var copy = document.createElement('a');
          copy.href = link.getAttribute('href');
          copy.textContent = link.textContent;
          line.appendChild(copy);
        });
        var count = book.querySelector('p');
        if (count) count.after(line);
      });
      // Previous and next chapter: a closed one keeps its card, greyed, with "닫힘".
      document.querySelectorAll('.kb-pager a[data-week]').forEach(function (link) {
        if (isOpen(cfg, courseOf(link), link.dataset.week)) return;
        var card = document.createElement('span');
        card.className = link.className + ' kb-pager-closed';
        card.innerHTML = link.innerHTML;
        var badge = document.createElement('small');
        badge.className = 'kb-badge';
        badge.textContent = '닫힘';
        card.appendChild(badge);
        link.replaceWith(card);
      });
      // Other links to chapters that are not open yet (contents).
      document.querySelectorAll('a[data-week]').forEach(function (link) {
        var course = courseOf(link);
        if (!course || isOpen(cfg, course, link.dataset.week) || link.getAttribute('aria-current')) return;
        link.replaceWith(closedLabel(link.textContent));
      });
      if (gate) {
        var parts = gate.split('/');
        if (!isOpen(cfg, parts[0], parts[1])) {
          var main = document.querySelector('.kb-gated');
          var box = document.createElement('div');
          box.className = 'kb-closed-box';
          box.innerHTML = '<h1>지금은 열려 있지 않은 장입니다</h1><p>이 장은 해당 주차 수업이 열리면 읽을 수 있습니다.</p><p><a class="kb-btn" href="' + new URL('kb/' + parts[0] + '/index.html', root).href + '">목차로</a></p>';
          if (main) main.replaceWith(box);
          // The closed chapter's sections and practices are not offered either.
          document.querySelectorAll('.kb-toc-list li.is-current > ol').forEach(function (list) { list.remove(); });
          document.querySelectorAll('.kb-toc-list li.is-current > a').forEach(function (link) {
            if (link.querySelector('.kb-badge')) return;
            var label = closedLabel(link.textContent).firstChild;
            label.querySelector('small').className = 'kb-badge';
            link.textContent = '';
            link.appendChild(label);
          });
          document.querySelectorAll('a[href="#practice"]').forEach(function (link) {
            link.href = new URL('practice/index.html', root).href;
            link.textContent = '실습';
          });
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

  // Contents sheet on narrow screens: a backdrop, Esc and a tap outside close it, and focus moves into it.
  function setupToc() {
    var button = document.querySelector('.kb-toc-toggle');
    var toc = document.getElementById('kb-toc');
    var backdrop = document.querySelector('.kb-backdrop');
    if (!button || !toc) return;
    function set(open, returnFocus) {
      document.body.classList.toggle('kb-toc-open', open);
      button.setAttribute('aria-expanded', String(open));
      if (backdrop) backdrop.hidden = !open;
      if (open) {
        var target = toc.querySelector('[aria-current]') || toc.querySelector('a');
        if (target) target.focus({ preventScroll: false });
      } else if (returnFocus) {
        button.focus();
      }
    }
    button.addEventListener('click', function () { set(!document.body.classList.contains('kb-toc-open')); });
    if (backdrop) backdrop.addEventListener('click', function () { set(false, true); });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && document.body.classList.contains('kb-toc-open')) set(false, true);
    });
    toc.addEventListener('click', function (event) { if (event.target.closest('a')) set(false); });
  }

  // Marks the section being read in "이 페이지" and the book contents: the last
  // heading above the top of the window, worked out on scroll (a long jump
  // passes headings without an intersection event), and keeps it in view.
  function setupScrollSpy() {
    var links = [].slice.call(document.querySelectorAll('.kb-aside a[href^="#"], .kb-toc-list ol a[href^="#"]'));
    if (!links.length) return;
    var targets = [];
    links.forEach(function (link) {
      var target = document.getElementById(decodeURIComponent(link.getAttribute('href').slice(1)));
      if (target && targets.indexOf(target) === -1) targets.push(target);
    });
    var aside = document.querySelector('.kb-aside') || document.createElement('aside');
    var shown;
    function update() {
      var line = 90;
      var current = targets[0];
      targets.forEach(function (target) { if (target.getBoundingClientRect().top <= line) current = target; });
      if (!current || current === shown) return;
      shown = current;
      // The book contents lists sections only: it marks the section around a subsection.
      var section = current.closest ? current.closest('.kb-section') : null;
      var sectionHeading = section ? section.querySelector('h2') : null;
      links.forEach(function (link) {
        var href = link.getAttribute('href');
        var here = href === '#' + current.id || (!aside.contains(link) && sectionHeading && href === '#' + sectionHeading.id);
        link.classList.toggle('is-active', here);
        if (here) link.setAttribute('aria-current', 'location'); else link.removeAttribute('aria-current');
        if (here && aside.contains(link)) {
          var box = aside.getBoundingClientRect(); var at = link.getBoundingClientRect();
          if (at.top < box.top + 40 || at.bottom > box.bottom - 40) aside.scrollTop += at.top - box.top - box.height / 3;
        }
      });
    }
    var queued = false;
    window.addEventListener('scroll', function () {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () { queued = false; update(); });
    }, { passive: true });
    update();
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
    var opener = document.querySelector('.kb-search-open');
    if (!input || !panel) return;
    var timer;
    var active = -1;
    function close() {
      panel.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
      active = -1;
    }
    function options() { return [].slice.call(panel.querySelectorAll('a')); }
    function highlight(index) {
      var items = options();
      if (!items.length) return;
      active = (index + items.length) % items.length;
      items.forEach(function (item, i) { item.classList.toggle('is-active', i === active); item.setAttribute('aria-selected', String(i === active)); });
      input.setAttribute('aria-activedescendant', items[active].id);
      items[active].scrollIntoView({ block: 'nearest' });
    }
    function show() {
      var query = input.value.trim();
      if (!query) { close(); return; }
      var load = index ? Promise.resolve() : fetch(new URL('api/v1/search-index.json', root)).then(function (r) { return r.json(); }).then(function (data) { index = data; });
      load.then(function () {
        var results = search(query);
        active = -1;
        panel.innerHTML = results.length ? results.map(function (result, i) {
          var url = new URL(result.entry.u, root);
          if (preview) url.searchParams.set('preview', '1');
          return '<a id="kb-result-' + i + '" role="option" aria-selected="false" href="' + url.href + '"><strong>' + escapeHtml(result.entry.t) + '</strong><small>' + escapeHtml(result.entry.p) + '</small><span class="kb-snippet">' + snippet(result.entry.x, query) + '</span></a>';
        }).join('') : '<p>찾은 결과가 없습니다' + (preview ? '' : ' (열린 장에서만 찾습니다)') + '.</p>';
        panel.hidden = false;
        input.setAttribute('aria-expanded', 'true');
      }).catch(function () { panel.innerHTML = '<p>검색 색인을 읽지 못했습니다.</p>'; panel.hidden = false; });
    }
    input.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(show, 120); });
    input.addEventListener('focus', function () { if (input.value.trim()) show(); });
    input.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowDown') { event.preventDefault(); highlight(active + 1); }
      else if (event.key === 'ArrowUp') { event.preventDefault(); highlight(active - 1); }
      else if (event.key === 'Escape') { close(); input.blur(); document.body.classList.remove('kb-search-active'); if (opener) opener.focus(); }
      else if (event.key === 'Enter') {
        var items = options();
        var target = items[active] || items[0];
        if (target) { event.preventDefault(); location.href = target.href; }
      }
    });
    // Phones: the search box opens over the top bar from its button.
    if (opener) {
      opener.addEventListener('click', function () {
        document.body.classList.add('kb-search-active');
        input.focus();
      });
      input.addEventListener('blur', function () {
        setTimeout(function () {
          if (!panel.contains(document.activeElement) && !input.value.trim()) document.body.classList.remove('kb-search-active');
        }, 150);
      });
    }
    document.addEventListener('click', function (event) { if (!event.target.closest('.kb-search, .kb-search-open')) close(); });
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

  // Copy buttons: on each code block in the text, and in the tools of practices
  // and "R로 해보기" (the code as it stands in the box, edits included).
  function copyText(text) {
    // The clipboard API first; a page or browser that refuses it gets the older way.
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).catch(function () { return copyByCommand(text); });
    return copyByCommand(text);
  }
  function copyByCommand(text) {
    var area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    var ok = document.execCommand('copy');
    area.remove();
    return ok ? Promise.resolve() : Promise.reject(new Error('copy'));
  }
  function setupCopy() {
    var live = document.createElement('p');
    live.className = 'kb-visually-hidden';
    live.setAttribute('aria-live', 'polite');
    document.body.appendChild(live);
    function button(label, getText, className) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = className;
      b.textContent = label;
      b.addEventListener('click', function () {
        // A check mark is enough on screen; the live region says it in words. The
        // button keeps its width while the mark shows.
        b.style.minWidth = b.offsetWidth + 'px';
        copyText(getText()).then(function () {
          b.textContent = '✓';
          live.textContent = '코드를 복사했습니다.';
        }, function () {
          b.textContent = '실패';
          live.textContent = '코드를 복사하지 못했습니다.';
        });
        setTimeout(function () { b.textContent = label; live.textContent = ''; }, 1800);
      });
      return b;
    }
    document.querySelectorAll('pre.kb-code').forEach(function (pre) {
      var wrap = document.createElement('div');
      wrap.className = 'kb-code-wrap';
      pre.replaceWith(wrap);
      wrap.appendChild(pre);
      wrap.appendChild(button('복사', function () { return pre.textContent; }, 'kb-btn kb-copy'));
    });
    document.querySelectorAll('.kb-practice').forEach(function (card) {
      var tools = card.querySelector('.kb-practice-tools');
      var area = card.querySelector('textarea');
      if (tools && area) tools.appendChild(button('코드 복사', function () { return area.value; }, 'kb-btn'));
    });
  }

  // The book contents keeps its scroll position from page to page (for this tab,
  // per book), so moving to the next chapter does not jump it back to the top;
  // the current chapter is then brought into view if it is not.
  function rememberToc() {
    var toc = document.getElementById('kb-toc');
    var list = toc && toc.querySelector('.kb-toc-list');
    if (!toc || !list) return;
    var key = 'kb-toc-scroll:' + list.dataset.course;
    try {
      var saved = sessionStorage.getItem(key);
      if (saved !== null) toc.scrollTop = Number(saved);
      window.addEventListener('pagehide', function () { sessionStorage.setItem(key, String(toc.scrollTop)); });
    } catch (error) { /* storage off: the contents starts at the top */ }
    var current = toc.querySelector('[aria-current="page"]');
    if (current) {
      var box = toc.getBoundingClientRect();
      var at = current.getBoundingClientRect();
      if (at.top < box.top || at.bottom > box.bottom) toc.scrollTop += at.top - box.top - box.height / 3;
    }
  }

  // Charts with a model show 직접 조절하기 only when script runs; the controls
  // load on the first press.
  function setupViz() {
    document.querySelectorAll('.kb-viz-open').forEach(function (button) {
      button.hidden = false;
      button.addEventListener('click', function () {
        button.disabled = true;
        button.textContent = '불러오는 중…';
        import(new URL('kb/assets/interactive.js', root).href).then(function (module) {
          module.open(button.closest('.kb-viz'));
        }).catch(function () {
          button.disabled = false;
          button.textContent = '불러오지 못했습니다. 다시 누르기';
        });
      });
    });
  }

  function start() {
    rememberToc();
    setupViz();
    setupToc();
    setupCopy();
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
