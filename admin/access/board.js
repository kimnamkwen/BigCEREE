// 수업 입장 관리 보드: 수업 목록 페이지에서 과목과 주차를 읽고, classes/access.json을 불러와
// 주차별로 '지금 열기'와 공개일을 고른 뒤 바뀐 access.json을 복사하거나 내려받습니다.
// 규칙(isOpen, check)은 사이트의 access.js(BigCEREEAccess)와 같습니다.
(function () {
  var rules = window.BigCEREEAccess;
  var site = new URL("../../", location.href);
  var day = rules.today();
  var state = { note: "", open: {}, dates: {} };
  var loaded = "";            // 불러온 파일을 같은 형식으로 다시 쓴 것 (바뀐 곳 비교용)
  var subjects = [];          // [{ id, name, weeks: [{ no, title, ready }] }]

  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };

  function getText(path) {
    return fetch(new URL(path + (path.indexOf("?") < 0 ? "?" : "&") + "ts=" + Date.now(), site).href, { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error(path + " " + r.status); return r.text(); });
  }
  function parse(html) { return new DOMParser().parseFromString(html, "text/html"); }

  // 수업 목록에서 과목, 과목 페이지에서 주차
  function readSubjects() {
    return getText("classes/index.html").then(function (html) {
      var seen = {};
      var links = [].slice.call(parse(html).querySelectorAll("a.nav-link"));
      var list = links.map(function (a) {
        var m = (a.getAttribute("href") || "").match(/classes\/([^\/]+)\/index\.html$/);
        if (!m || seen[m[1]]) return null;
        seen[m[1]] = true;
        return { id: m[1], name: a.textContent.trim(), weeks: [] };
      }).filter(Boolean);
      return Promise.all(list.map(function (subject) {
        return getText("classes/" + subject.id + "/index.html").then(function (page) {
          subject.weeks = [].slice.call(parse(page).querySelectorAll(".week-item")).map(function (li) {
            var no = (li.querySelector(".week-no") || {}).textContent || "";
            var title = (li.querySelector(".week-title") || {}).textContent || "";
            return { no: no.trim(), title: title.trim(), ready: !!li.querySelector("a.enter-btn[href]") };
          }).filter(function (w) { return /^\d{2}$/.test(w.no); });
          return subject;
        });
      }));
    });
  }

  function readAccess() {
    return getText("classes/access.json").then(function (text) {
      var cfg;
      try { cfg = JSON.parse(text); } catch (e) { return { cfg: {}, problems: ["classes/access.json이 올바른 JSON이 아닙니다."] }; }
      return { cfg: cfg, problems: rules.check(cfg) };
    }, function () {
      return { cfg: {}, problems: ["classes/access.json을 읽지 못했습니다. 모든 주차가 닫힌 상태에서 시작합니다."] };
    });
  }

  function output() {
    // 공개일을 쓰면 예전 안내문("open에 적힌 주차만")이 맞지 않으므로 보드의 안내문으로 바꿉니다.
    var standard = "수업 입장 관리 보드에서 만든 설정. open에 적힌 주차는 바로, dates에 적힌 주차는 그날(한국 시간)부터 '입장'이 열립니다.";
    var out = { updated: day, note: state.note || standard, open: {} };
    var ids = Object.keys(state.open);
    subjects.forEach(function (s) { if (ids.indexOf(s.id) < 0) ids.push(s.id); });
    var order = function (list) { return list.slice().sort(); };
    ids.forEach(function (id) { out.open[id] = order(state.open[id] || []); });
    var dates = {};
    ids.forEach(function (id) {
      var d = state.dates[id] || {};
      var weeks = Object.keys(d).filter(function (w) { return d[w]; }).sort();
      if (weeks.length) { dates[id] = {}; weeks.forEach(function (w) { dates[id][w] = d[w]; }); }
    });
    if (Object.keys(dates).length) { out.dates = dates; out.note = standard; }
    return out;
  }
  // 날짜(updated)를 빼고 비교해야 아무것도 안 바꿨을 때 '같음'이 됩니다.
  function comparable(cfg) { var c = JSON.parse(JSON.stringify(cfg)); delete c.updated; return JSON.stringify(c); }

  function stateText(subject, week) {
    var cfg = { open: state.open, dates: state.dates };
    var from = rules.openDate(cfg, subject.id, week.no);
    var now = rules.isOpen(cfg, subject.id, week.no, day);
    if ((state.open[subject.id] || []).indexOf(week.no) >= 0) return "열림";
    if (from && now) return "열림 (" + from + "부터)";
    if (from) return from + "부터 열림";
    return "닫힘";
  }

  function render() {
    var cfg = { open: state.open, dates: state.dates };
    $("board-subjects").innerHTML = subjects.map(function (s) {
      var openNow = s.weeks.filter(function (w) { return rules.isOpen(cfg, s.id, w.no, day); }).map(function (w) { return Number(w.no) + "주차"; });
      return '<section class="board-subject" id="subject-' + esc(s.id) + '" aria-labelledby="subject-' + esc(s.id) + '-title">' +
        '<h4 id="subject-' + esc(s.id) + '-title">' + esc(s.name) + '</h4>' +
        '<p class="board-now" role="status">오늘(' + day + ') 열린 주차: ' + (openNow.length ? "<strong>" + openNow.join(", ") + "</strong>" : "없음") + '</p>' +
        '<ul class="week-list">' + s.weeks.map(function (w) {
          var on = (state.open[s.id] || []).indexOf(w.no) >= 0;
          var date = (state.dates[s.id] || {})[w.no] || "";
          var label = s.name + " " + Number(w.no) + "주차";   // 화면 읽기에서 과목까지 구분되게
          var open = rules.isOpen(cfg, s.id, w.no, day);
          var controls = w.ready
            ? '<div class="board-controls">' +
                '<label class="board-date">공개일 <input type="date" value="' + esc(date) + '" data-subject="' + esc(s.id) + '" data-week="' + w.no + '" aria-label="' + label + ' 공개일"></label>' +
                '<button type="button" class="board-clear" data-subject="' + esc(s.id) + '" data-week="' + w.no + '"' + (date ? "" : " hidden") + ' aria-label="' + label + ' 공개일 지우기">지우기</button>' +
                '<label class="board-switch"><input type="checkbox" role="switch" data-subject="' + esc(s.id) + '" data-week="' + w.no + '"' + (on ? " checked" : "") + ' aria-label="' + label + ' 지금 열기">지금 열기</label>' +
              '</div>'
            : '<span class="enter-btn is-disabled">준비 중</span>';
          return '<li class="week-item' + (open ? " is-open" : "") + '"><span class="week-no">' + w.no + '</span>' +
            '<span class="week-title">' + esc(w.title) + (w.ready ? '<small class="board-state">' + stateText(s, w) + '</small>' : "") + '</span>' + controls + '</li>';
        }).join("") + '</ul></section>';
    }).join("");
    $("board-nav").innerHTML = subjects.map(function (s) { return '<li><a class="nav-link" href="#subject-' + esc(s.id) + '">' + esc(s.name) + '</a></li>'; }).join("");
    preview();
  }

  function preview() {
    var out = output();
    $("board-json").textContent = JSON.stringify(out, null, 2);
    $("board-diff").textContent = !loaded ? "불러온 파일이 없어 새로 만든 설정입니다." : comparable(out) === loaded ? "불러온 파일과 같습니다." : "불러온 파일에서 바뀌었습니다. 복사하거나 내려받아 저장소에 반영하세요.";
  }

  function onChange(event) {
    var el = event.target;
    var id = el.getAttribute("data-subject"); var week = el.getAttribute("data-week");
    if (!id) return;
    if (el.type === "checkbox") {
      var list = state.open[id] = (state.open[id] || []).filter(function (w) { return w !== week; });
      if (el.checked) list.push(week);
    } else if (el.type === "date") {
      state.dates[id] = state.dates[id] || {};
      if (el.value) state.dates[id][week] = el.value; else delete state.dates[id][week];
    }
    keepFocus(el, render);
  }
  function onClick(event) {
    var el = event.target.closest(".board-clear");
    if (!el) return;
    var id = el.getAttribute("data-subject"); var week = el.getAttribute("data-week");
    if (state.dates[id]) delete state.dates[id][week];
    keepFocus(el, render, 'input[type="date"]');
  }
  // 다시 그린 뒤에도 같은 주차의 같은 조작으로 초점을 돌려 둡니다.
  function keepFocus(el, draw, selector) {
    var key = '[data-subject="' + el.getAttribute("data-subject") + '"][data-week="' + el.getAttribute("data-week") + '"]';
    var what = selector || (el.tagName.toLowerCase() + (el.type ? '[type="' + el.type + '"]' : ""));
    draw();
    var again = document.querySelector(what + key);
    if (again) again.focus();
  }

  function flash(button, text) {
    var original = button.textContent;
    button.textContent = text;
    setTimeout(function () { button.textContent = original; }, 1600);
  }
  $("board-copy").addEventListener("click", function () {
    var text = $("board-json").textContent;
    var done = function () { flash($("board-copy"), "✓"); $("board-copy").setAttribute("aria-label", "복사했습니다"); setTimeout(function () { $("board-copy").removeAttribute("aria-label"); }, 1600); };
    var fallback = function () {
      var area = document.createElement("textarea");
      area.value = text; area.setAttribute("readonly", ""); area.style.position = "fixed"; area.style.opacity = "0";
      document.body.appendChild(area); area.select();
      try { document.execCommand("copy"); done(); } catch (e) { flash($("board-copy"), "복사하지 못했습니다"); }
      area.remove();
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
  });
  $("board-download").addEventListener("click", function () {
    var blob = new Blob([$("board-json").textContent + "\n"], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "access.json";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  });
  $("board-subjects").addEventListener("change", onChange);
  $("board-subjects").addEventListener("click", onClick);

  Promise.all([readSubjects(), readAccess()]).then(function (results) {
    subjects = results[0];
    var cfg = results[1].cfg; var problems = results[1].problems;
    state.note = typeof cfg.note === "string" ? cfg.note : "";
    if (cfg.open && typeof cfg.open === "object" && !Array.isArray(cfg.open)) Object.keys(cfg.open).forEach(function (id) {
      if (Array.isArray(cfg.open[id])) state.open[id] = cfg.open[id].filter(function (w, i, all) { return typeof w === "string" && /^\d{2}$/.test(w) && all.indexOf(w) === i; });
    });
    if (cfg.dates && typeof cfg.dates === "object") Object.keys(cfg.dates).forEach(function (id) {
      var d = cfg.dates[id]; state.dates[id] = {};
      if (d && typeof d === "object") Object.keys(d).forEach(function (w) { if (/^\d{2}$/.test(w) && rules.validDay(d[w])) state.dates[id][w] = d[w]; });
    });
    loaded = cfg.open ? comparable(output()) : "";
    if (problems.length) {
      $("board-warning").innerHTML = '<p class="access-warning" role="alert">' + (cfg.open ? "classes/access.json에 맞지 않는 곳이 있어 읽을 수 있는 부분만 불러왔습니다." : esc(problems[0])) +
        (cfg.open ? "<ul>" + problems.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join("") + "</ul>" : "") + "</p>";
      if (cfg.open) loaded = "\u0000";   // 고쳐서 내보내야 하므로 늘 '바뀜'으로
    }
    render();
  }).catch(function (error) {
    $("board-subjects").innerHTML = '<p class="access-warning" role="alert">수업 목록을 불러오지 못했습니다. 사이트를 웹 서버로 열었는지 확인하세요. (' + esc(error.message) + ')</p>';
    preview();
  });
})();
