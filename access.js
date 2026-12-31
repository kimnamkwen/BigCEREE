// BigCEREE 수업 입장 관리 (수업 입장 관리 보드에서 만든 classes/access.json을 읽음)
// - 목록 페이지: 열린 주차만 '입장' 버튼을 켜고, 나머지는 비활성화
// - 수업 페이지: 열려 있지 않으면 본문 대신 안내문을 보여 줌
// - access.json이 없거나 읽지 못하면 모두 닫힌 것으로 처리 (?preview=1이면 그 사실을 화면 위에 알림)
// 열린 주차: open 목록에 있는 주차, 또는 dates에 적힌 공개일(한국 시간)이 오늘이거나 지난 주차.
//   { "open": { "economic-evaluation": ["12"] }, "dates": { "economic-evaluation": { "13": "2027-03-09" } } }
// dates는 선택이며, 없으면 예전처럼 open 목록만 봅니다.
// 주의: 공개 저장소의 정적 사이트이므로 완전한 접근 차단은 아닙니다(주소, 원본 파일은 공개).
// 같은 규칙(isOpen, check)을 보드(admin/access)와 테스트(scripts/access.test.mjs)도 씁니다.
(function (root, factory) {
  var rules = factory();
  if (typeof module === "object" && module.exports) { module.exports = rules; return; }
  root.BigCEREEAccess = rules;
  var script = document.currentScript;
  if (script && script.hasAttribute("data-rules-only")) return;
  page(rules, script);
})(this, function () {
  var WEEK = /^\d{2}$/;
  var DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

  // 오늘 날짜 (한국 시간, YYYY-MM-DD)
  function today() {
    try {
      return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    } catch (e) {
      var d = new Date();
      return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
    }
  }

  function validDay(text) {
    var m = DAY.exec(text);
    if (!m) return false;
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
  }

  function openDate(cfg, subject, week) {
    var dates = cfg && cfg.dates && cfg.dates[subject];
    return (dates && typeof dates[week] === "string" && validDay(dates[week])) ? dates[week] : null;
  }

  function isOpen(cfg, subject, week, day) {
    var list = (cfg && cfg.open && cfg.open[subject]) || [];
    if (Array.isArray(list) && list.indexOf(week) !== -1) return true;
    var from = openDate(cfg, subject, week);
    return !!from && (day || today()) >= from;
  }

  // access.json 형식 검사: 문제마다 한 줄씩, 문제가 없으면 빈 목록
  function check(cfg) {
    var errors = [];
    if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return ["최상위가 객체가 아닙니다."];
    if (cfg.updated !== undefined && !(typeof cfg.updated === "string" && validDay(cfg.updated))) errors.push("updated는 YYYY-MM-DD 날짜여야 합니다.");
    if (cfg.note !== undefined && typeof cfg.note !== "string") errors.push("note는 글이어야 합니다.");
    if (!cfg.open || typeof cfg.open !== "object" || Array.isArray(cfg.open)) errors.push("open은 과목별 주차 목록을 담은 객체여야 합니다.");
    else Object.keys(cfg.open).forEach(function (subject) {
      var list = cfg.open[subject];
      if (!Array.isArray(list)) { errors.push("open." + subject + "는 목록이어야 합니다."); return; }
      list.forEach(function (week, i) {
        if (typeof week !== "string" || !WEEK.test(week)) errors.push("open." + subject + "의 " + JSON.stringify(week) + "는 \"01\"처럼 두 자리 글자여야 합니다.");
        else if (list.indexOf(week) !== i) errors.push("open." + subject + "에 " + week + "주차가 두 번 있습니다.");
      });
    });
    if (cfg.dates !== undefined) {
      if (!cfg.dates || typeof cfg.dates !== "object" || Array.isArray(cfg.dates)) errors.push("dates는 과목별 공개일을 담은 객체여야 합니다.");
      else Object.keys(cfg.dates).forEach(function (subject) {
        var days = cfg.dates[subject];
        if (!days || typeof days !== "object" || Array.isArray(days)) { errors.push("dates." + subject + "는 주차별 날짜 객체여야 합니다."); return; }
        Object.keys(days).forEach(function (week) {
          if (!WEEK.test(week)) errors.push("dates." + subject + "의 " + JSON.stringify(week) + "는 \"01\"처럼 두 자리여야 합니다.");
          if (typeof days[week] !== "string" || !validDay(days[week])) errors.push("dates." + subject + "." + week + "는 YYYY-MM-DD 날짜여야 합니다.");
        });
      });
    }
    return errors;
  }

  return { today: today, validDay: validDay, openDate: openDate, isOpen: isOpen, check: check };
});

// 목록 페이지와 수업 페이지에 적용
function page(rules, script) {
  var root = new URL("./", script ? script.src : location.href);   // 사이트 최상위 (style.css와 같은 폴더)
  var LESSON_RE = /\/classes\/([^\/]+)\/(\d{2})-[^\/]+\/present\/(index\.html)?$/;
  var lesson = location.pathname.match(LESSON_RE);
  var preview = /[?&]preview=1\b/.test(location.search);
  if (!preview) document.documentElement.classList.add("access-pending");

  function apply(cfg, problem) {
    // 1) 목록 페이지의 '입장' 버튼
    var links = document.querySelectorAll("a.enter-btn, span.enter-btn[data-href]");
    for (var i = 0; i < links.length; i++) {
      var el = links[i];
      var href = el.getAttribute("href") || el.getAttribute("data-href");
      var m = new URL(href, location.href).pathname.match(LESSON_RE);
      if (!m) continue;
      var open = preview || rules.isOpen(cfg, m[1], m[2]);
      if (!open && el.tagName === "A") {
        var span = document.createElement("span");
        span.className = "enter-btn is-disabled";
        span.title = "수업 시간에 열립니다";
        span.setAttribute("data-href", href);
        span.textContent = el.textContent;
        el.parentNode.replaceChild(span, el);
      }
    }
    // 2) 수업 페이지
    if (lesson && !preview && !rules.isOpen(cfg, lesson[1], lesson[2])) {
      var layout = document.getElementById("lesson-layout");
      if (layout) layout.remove();
      var bar = document.querySelector(".lesson-topbar");
      if (bar) bar.remove();
      var box = document.createElement("div");
      box.className = "access-closed";
      box.innerHTML = "<h1>지금은 열려 있지 않은 수업입니다</h1>" +
        "<p>이 주차 수업 화면은 강의 시간에 열립니다. 안내받은 시간에 다시 접속해 주세요.</p>" +
        '<p><a class="enter-btn" href="../../index.html">수업 목록으로</a></p>';
      document.body.appendChild(box);
    }
    // 3) 미리보기에서는 설정을 읽지 못한 사실을 알림 (평소 화면에서는 모두 닫힘)
    if (preview && problem) {
      var note = document.createElement("p");
      note.className = "access-warning";
      note.setAttribute("role", "status");
      note.textContent = "미리보기: " + problem;
      document.body.insertBefore(note, document.body.firstChild);
    }
    document.documentElement.classList.remove("access-pending");
  }

  function load() {
    fetch(new URL("classes/access.json?ts=" + Date.now(), root).href, { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("status " + r.status); return r.json(); })
      .then(function (cfg) {
        var errors = rules.check(cfg);
        apply(cfg, errors.length ? "classes/access.json 형식에 문제가 있습니다. " + errors[0] + " 읽을 수 있는 부분만 적용합니다." : "");
      })
      .catch(function () { apply({}, "classes/access.json을 읽지 못했습니다. 미리보기가 아닌 화면에서는 모든 주차가 닫힙니다."); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", load);
  else load();
}
