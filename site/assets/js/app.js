(function () {
  "use strict";

  // สีประจำมาตรฐาน 1–4 (วนซ้ำถ้ามีมากกว่า 4) ใช้กับ CSS [data-sc]
  const scAttr = (s) => `data-sc="${(((parseInt(s.code, 10) || 1) - 1) % 4) + 1}"`;

  const BASE = window.IQA_DATA;
  const M = window.IQAModel;
  const store = window.IQAStore;
  // ค่าตั้งค่าของปีการศึกษาที่กำลังแสดง (โหลดจาก store หรือค่าตั้งต้นใน data.js)
  let D = BASE;
  let CFG = null;
  let AY = BASE.school.academicYear;
  let PY = BASE.school.previousYear;
  let YEARS = { active: AY, years: [{ year: AY }] };
  let issues = [];
  let issueByCode = {};
  let stdOf = {};
  const PHASE_NAME = { P: "วางแผน", D: "ดำเนินการ", C: "ประเมิน", A: "ปรับปรุง" };
  const GATED = new Set(["evidence", "projects", "assessment", "reports"]);

  // ข้อมูลที่โหลดจาก store (Google Sheets หรือ localStorage)
  const S = { evidence: [], results: {}, verdicts: {}, notes: {}, loaded: false };

  // ---------- helpers ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const levelInfo = (n) => D.levels.find((l) => l.level === n);
  // คีย์ผลการประเมิน: รหัสประเด็น + id ของตัวชี้วัด/รายการ (rubric ใช้ id "0")
  const indKey = (issue, item) => `${issue.code}#${item.id}`;
  const RUBRIC = { id: "0" };

  function schoolProfile(si) {
    const o = { "ชื่อสถานศึกษา": si.name, "ชื่อภาษาอังกฤษ": si.nameEn, "ที่ตั้ง": si.address, "โทรศัพท์": si.phone, "โทรสาร": si.fax, "Email": si.email, "เว็บไซต์": si.website, "Facebook": si.facebook };
    return BASE.school.profile.map(([k, v]) => [k, k in o ? o[k] : v]);
  }

  function setModel(cfg) {
    CFG = cfg;
    D = { ...BASE, goals: cfg.goals, strategies: cfg.strategies, standards: cfg.standards, documents: cfg.documents || [], admin: cfg.adminStructure,
      // วิสัยทัศน์ เอกลักษณ์ อัตลักษณ์ พันธกิจ ภารกิจ มาจากหลังบ้าน (cfg.profile) ของปีที่เลือก
      pdca: cfg.pdca, calendar: cfg.calendar, committees: cfg.committees,
      // ชื่อและช่องทางติดต่อจากหลังบ้าน (cfg.schoolInfo) แทนค่าในรายการ profile เดิม ช่องว่าง = ไม่แสดง
      school: { ...BASE.school, name: cfg.schoolInfo.name, nameEn: cfg.schoolInfo.nameEn, profile: schoolProfile(cfg.schoolInfo), schoolIdentity: cfg.profile.schoolIdentity, studentIdentity: cfg.profile.studentIdentity,
        vision: cfg.profile.vision, missions: cfg.profile.missions, tasks: cfg.profile.tasks,
        academicYear: cfg.academicYear, previousYear: cfg.previousYear } };
    AY = cfg.academicYear;
    $$(".school-name").forEach((el) => { el.textContent = D.school.name; });
    if ($("#foot-contact")) renderFooter();
    PY = cfg.previousYear || String(Number(AY) - 1);
    issues = D.standards.flatMap((s) => s.issues.map((i) => ({ ...i, std: s })));
    issueByCode = Object.fromEntries(issues.map((i) => [i.code, i]));
    stdOf = Object.fromEntries(issues.map((i) => [i.code, i.std]));
  }
  const signedIn = () => Boolean(store.user);
  const can = (perm) => store.can(perm);

  let toastTimer;
  // ประเด็นพิจารณาที่เลือกกรอกในหน้าผลการประเมิน (จำไว้ในเครื่อง เปิดครั้งหน้ากลับมาที่เดิม)
  const PICK_KEY = "iqa-as-issue";
  let asPick = (() => { try { return localStorage.getItem(PICK_KEY) || ""; } catch (e) { return ""; } })();
  function setPick(code) {
    asPick = code;
    try { localStorage.setItem(PICK_KEY, code); } catch (e) { /* โหมดส่วนตัว: ไม่จำก็ได้ */ }
  }
  function toast(msg, kind = "") {
    const el = $("#toast");
    el.textContent = msg;
    el.className = `toast show ${kind}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = "toast"; }, kind === "error" ? 6000 : 2500);
  }

  async function run(task, okMsg) {
    try {
      const out = await task();
      if (okMsg) toast(okMsg, "ok");
      return out;
    } catch (e) {
      toast(e.message || String(e), "error");
      throw e;
    }
  }

  async function reload() {
    if (window.IQAProjects) window.IQAProjects.reset();
    if (!signedIn()) {
      Object.assign(S, { evidence: [], results: {}, verdicts: {}, notes: {}, loaded: false });
      return;
    }
    $("#main").setAttribute("aria-busy", "true");
    try {
      const data = await store.load();
      Object.assign(S, { evidence: data.evidence || [], results: data.results || {}, verdicts: data.verdicts || {}, notes: data.notes || {}, loaded: true });
    } catch (e) {
      toast("โหลดข้อมูลไม่สำเร็จ: " + e.message, "error");
    } finally {
      $("#main").removeAttribute("aria-busy");
    }
  }

  // ---------- ระดับคุณภาพ (ตามประกาศค่าเป้าหมายของโรงเรียน) ----------
  const has = (v) => v !== "" && v != null && !isNaN(v);
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const band = (bands, value) => (value == null ? null : (bands.find((b) => value >= b.min) || bands[bands.length - 1]).level);
  const itemsOf = (issue) => issue.indicators || issue.checklist || issue.rubric || [];

  // ร้อยละความสำเร็จเทียบกับค่าเป้าหมาย (ไม่เกิน 100) — ใช้กับมาตรฐานแบบ achievement
  function achievement(ind, v) {
    if (!has(v) || !ind.target) return null;
    v = Number(v);
    if (ind.dir === "min") return v <= ind.target ? 100 : (ind.target / v) * 100;
    return Math.min(100, (v / ind.target) * 100);
  }
  const metTarget = (ind, v) => (has(v) ? (ind.dir === "min" ? Number(v) <= ind.target : Number(v) >= ind.target) : null);

  // ผลรายประเด็น: { value, label, level }
  function issueScore(issue, results = S.results) {
    const std = stdOf[issue.code];
    if (issue.checklist) {
      const vals = issue.checklist.map((it) => results[indKey(issue, it)]);
      if (!vals.some(has)) return { value: null, level: null };
      const count = vals.filter((v) => Number(v) === 1).length;
      return { value: count, label: `${count}/${issue.checklist.length} ข้อ`, level: Math.max(1, count) };
    }
    if (issue.rubric) {
      const v = results[indKey(issue, RUBRIC)];
      return has(v) ? { value: Number(v), label: `ระดับ ${v}`, level: Number(v) } : { value: null, level: null };
    }
    if (std.method === "achievement") {
      const value = mean(issue.indicators.map((ind) => achievement(ind, results[indKey(issue, ind)])).filter((x) => x != null));
      return { value, label: value == null ? "" : `สำเร็จ ${fmt(value)}%`, level: band(std.bands, value) };
    }
    const value = mean(issue.indicators.map((ind) => results[indKey(issue, ind)]).filter(has).map(Number));
    return { value, label: value == null ? "" : `ร้อยละ ${fmt(value)}`, level: band(std.bands, value) };
  }
  const issueSuggested = (issue) => issueScore(issue).level;
  function issueLevel(issue, verdicts = S.verdicts) {
    const v = verdicts[issue.code];
    return v ? Number(v) : issueSuggested(issue);
  }
  // ผลรายมาตรฐาน: { label, level }
  function standardScore(std) {
    if (std.method === "checklist") {
      const lv = std.issues.map(issueLevel).filter((x) => x != null);
      if (!lv.length) return { label: "", level: null };
      const total = lv.reduce((a, b) => a + b, 0);
      return { label: `คะแนน ${total}/${std.issues.length * 5}`, level: band(std.scoreBands, total) };
    }
    const value = mean(std.issues.map((i) => issueScore(i).value).filter((x) => x != null));
    if (value == null) return { label: "", level: null };
    return { label: std.method === "achievement" ? `สำเร็จ ${fmt(value)}%` : `ร้อยละ ${fmt(value)}`, level: band(std.bands, value) };
  }
  const standardLevel = (std) => standardScore(std).level;
  const issueTarget = (issue) => (issue.indicators && stdOf[issue.code].method === "percent" ? mean(issue.indicators.map((x) => x.target)) : null);

  function fmt(v) { return v === "" || v == null ? "—" : Number(v).toLocaleString("th-TH", { maximumFractionDigits: 2 }); }
  const fmtInd = (ind, v) => (v === "" || v == null ? "—" : ind.unit && ind.unit !== "%" ? `${fmt(v)} ${ind.unit}` : fmt(v));
  const fmtTarget = (ind) => (ind.dir === "min" ? `≤ ${fmtInd(ind, ind.target)}` : fmtInd(ind, ind.target));

  function levelBadge(n) {
    if (!n) return `<span class="badge lv0">ยังไม่ประเมิน</span>`;
    return `<span class="badge lv${n}"><b>${n}</b>${esc(levelInfo(n).name)}</span>`;
  }

  function download(name, text, type) {
    const blob = new Blob([text], { type });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
  }

  // เมนูข้างบนมือถือ
  function setDrawer(open) {
    $("#nav").classList.toggle("open", open);
    $(".nav-backdrop").hidden = !open;
    $(".nav-toggle").setAttribute("aria-expanded", String(open));
    if (open) $(".nav-close").focus();
  }

  // ---------- auth UI ----------
  function renderAuth() {
    const area = $("#auth-area");
    const u = store.user;
    if (store.mode === "local") {
      area.innerHTML = `<span class="mode-chip" title="ยังไม่ได้เชื่อม Google Sheets — ข้อมูลอยู่ในเบราว์เซอร์นี้เท่านั้น">โหมดทดลอง</span>`;
      return;
    }
    if (u) {
      const initial = esc((u.name || u.email || "?").trim().charAt(0));
      area.innerHTML = `<details class="profile">
        <summary aria-label="บัญชีผู้ใช้ ${esc(u.name)}">
          ${u.picture ? `<img class="avatar" src="${esc(u.picture)}" alt="" referrerpolicy="no-referrer">` : `<span class="avatar" aria-hidden="true">${initial}</span>`}
          <span class="profile-name"><strong>${esc(u.name)}</strong><small>${esc(store.roleName(u.role))}</small></span>
          <svg class="icon" aria-hidden="true"><use href="#i-chevron-down"/></svg>
        </summary>
        <div class="profile-menu">
          <p class="who"><strong>${esc(u.name)}</strong>${u.email && u.email !== u.name ? `<br>${esc(u.email)}` : ""}<br>${esc(store.roleName(u.role))}</p>
          <button id="sign-out" type="button"><svg class="icon" aria-hidden="true"><use href="#i-log-out"/></svg>ออกจากระบบ</button>
        </div></details>`;
      $("#sign-out").addEventListener("click", () => store.signOut());
    } else {
      area.innerHTML = `<div id="gsi-header"></div>`;
      store.renderButton($("#gsi-header"));
    }
  }

  function applyPermissions() {
    $("#evidence-form").hidden = !can("evidence:add");
    $("#ev-import-label").hidden = !(store.mode === "local" || can("admin"));
    $("#as-clear").hidden = !can("admin");
    $$(".admin-only").forEach((el) => { el.hidden = !can("admin"); });
    $$(".local-only").forEach((el) => { el.hidden = store.mode !== "local"; });
    $$(".remote-only").forEach((el) => { el.hidden = store.mode !== "remote"; });
  }

  // ---------- หน้าแรก ----------
  const TH_MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
  const PHASE_ARC = { P: [-90, 0], D: [0, 90], C: [90, 180], A: [180, 270] };
  const PHASE_EN = { P: "Plan", D: "Do", C: "Check", A: "Act" };
  // ไอคอนประกอบ 6 ขั้นตอน (ตามลำดับขั้นใน data.js)
  const STEP_ICON = { 1: "target", 2: "clipboard-list", 3: "rocket", 4: "search-check", 5: "refresh-cw", 6: "file-text" };
  const PD_COLORS = { P: ["#6a8ccc", "#254b91"], D: ["#47b3a6", "#11857c"], C: ["#e2c993", "#c6a15b"], A: ["#ad8fd6", "#8560b0"] };

  function inMonths(m, [a, b]) { return a <= b ? m >= a && m <= b : m >= a || m <= b; }

  function polar(r, deg) {
    const t = (deg * Math.PI) / 180;
    return [160 + r * Math.cos(t), 160 + r * Math.sin(t)];
  }

  // ขั้นตอนที่อยู่ในช่วงเดือนปัจจุบันตามปฏิทินใน data.js
  function currentSteps() {
    const month = new Date().getMonth() + 1;
    return new Set(D.calendar.filter((c) => c.months && inMonths(month, c.months)).flatMap((c) => c.steps));
  }

  // วิสัยทัศน์ + อัตลักษณ์ ใช้ร่วมกันระหว่างหน้าแรกกับหน้าโรงเรียน ("" เมื่อยังไม่มีข้อมูล)
  function identityHTML() {
    const sc = D.school;
    const emphasize = (html, key) => key && html.includes(key) ? html.replace(key, `<em>${key}</em>`) : html;
    const idn = [["school", "เอกลักษณ์ของโรงเรียน", sc.schoolIdentity], ["graduation-cap", "อัตลักษณ์ของนักเรียน", sc.studentIdentity],
      ["quote", "คำขวัญ", sc.motto], ["book-open", "ปรัชญา", sc.philosophy]].filter(([, , v]) => v);
    if (!sc.vision && !idn.length) return "";
    return `
      ${sc.vision ? `<figure class="idn-vision"><figcaption>วิสัยทัศน์</figcaption><blockquote>${emphasize(esc(sc.vision), esc(sc.name || ""))}</blockquote></figure>` : ""}
      ${idn.length ? `<dl class="idn-list">${idn.map(([ic, k, v]) =>
        `<div><span class="idn-icon" aria-hidden="true"><svg class="icon"><use href="#i-${ic}"/></svg></span><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>` : ""}`;
  }

  // วงจร PDCA พร้อมตำแหน่งปัจจุบันของปีการศึกษา (คำนวณจากเดือนปัจจุบันกับปฏิทินใน data.js)
  function renderCycle() {
    const month = new Date().getMonth() + 1;
    const now = D.calendar.filter((c) => c.months && inMonths(month, c.months));
    const active = currentSteps();
    const activePhases = new Set(D.pdca.filter((p) => active.has(p.step)).map((p) => p.phase));

    // วางขั้นตอนบนวง: กระจายขั้นของแต่ละ phase ให้เท่ากันภายในส่วนโค้งของ phase นั้น
    const marks = [];
    Object.entries(PHASE_ARC).forEach(([ph, [a, b]]) => {
      const steps = D.pdca.filter((p) => p.phase === ph);
      steps.forEach((p, i) => marks.push({ p, deg: a + ((b - a) * (i + 1)) / (steps.length + 1) }));
    });

    // หน้าปัด PDCA: วงแหวน 4 ส่วนยาวเท่ากัน (ไม่ใช่ % ความสำเร็จ) ปลายมน ไล่สีอ่อน ๆ ภายในวง
    const C0 = 180, R = 116;
    const pt = (r, deg) => { const t = (deg * Math.PI) / 180; return [C0 + r * Math.cos(t), C0 + r * Math.sin(t)]; };
    const f1 = (n) => n.toFixed(1);
    const defs = Object.entries(PHASE_ARC).map(([ph, [a, b]]) => {
      const [x1, y1] = pt(R, a), [x2, y2] = pt(R, b);
      return `<linearGradient id="pd-g-${ph}" gradientUnits="userSpaceOnUse" x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}">
        <stop offset="0" stop-color="${PD_COLORS[ph][0]}"/><stop offset="1" stop-color="${PD_COLORS[ph][1]}"/></linearGradient>`;
    }).join("");
    const arcs = Object.entries(PHASE_ARC).map(([ph, [a, b]]) => {
      const [x1, y1] = pt(R, a + 10), [x2, y2] = pt(R, b - 10);
      const [lx, ly] = pt(R + 56, (a + b) / 2);
      const [sx1, sy1] = pt(R + 9, a + 11), [sx2, sy2] = pt(R + 9, b - 11);
      return `<path class="pd-arc ${activePhases.has(ph) ? "on" : ""}" data-ph="${ph}" stroke="url(#pd-g-${ph})" d="M${f1(x1)} ${f1(y1)} A${R} ${R} 0 0 1 ${f1(x2)} ${f1(y2)}"/>
        <path class="pd-sheen" d="M${f1(sx1)} ${f1(sy1)} A${R + 9} ${R + 9} 0 0 1 ${f1(sx2)} ${f1(sy2)}"/>
        <text class="pd-label" data-ph="${ph}" x="${f1(lx)}" y="${f1(ly - 8)}">${ph}</text>
        <text class="pd-label-en" data-ph="${ph}" x="${f1(lx)}" y="${f1(ly + 12)}">${PHASE_EN[ph]}</text>`;
    }).join("");
    const nodes = marks.map(({ p, deg }) => {
      const [x, y] = pt(R, deg);
      const on = active.has(p.step);
      return `<g class="pd-node ${on ? "on" : ""}" data-ph="${p.phase}" data-step="${p.step}" tabindex="0" role="button"
          aria-label="ขั้นที่ ${p.step} ${PHASE_EN[p.phase]} ${esc(p.title)}${on ? " กำลังดำเนินการ" : ""}" aria-describedby="pd-tip">
        ${on ? `<circle class="pd-halo" cx="${f1(x)}" cy="${f1(y)}" r="27"/>` : ""}
        <circle class="pd-dot" cx="${f1(x)}" cy="${f1(y)}" r="${on ? 19 : 16}"/><text x="${f1(x)}" y="${f1(y)}">${p.step}</text></g>`;
    }).join("");

    // รายละเอียดเชิงวิทยาศาสตร์รอบวง (ตกแต่ง): ขีดสเกล วงโคจรเอียง 2 วงพร้อมอิเล็กตรอน
    const ticks = Array.from({ length: 60 }, (_, i) => {
      const d = i * 6 - 90, [x1, y1] = pt(R + 25, d), [x2, y2] = pt(R + (i % 5 ? 29 : 34), d);
      return `<line class="pd-tick${i % 5 ? "" : " major"}" x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}"/>`;
    }).join("");
    const orb = (rot, sign, cls) => `<g transform="rotate(${rot} ${C0} ${C0})"><ellipse class="pd-orbit" cx="${C0}" cy="${C0}" rx="${R + 58}" ry="${f1((R + 58) * 0.34)}"/>
      <circle class="pd-electron ${cls}" cx="${C0 + sign * (R + 58)}" cy="${C0}" r="3.5"/></g>`;
    const science = `<g class="pd-sci" aria-hidden="true"><circle class="pd-orbit dash" cx="${C0}" cy="${C0}" r="${R + 42}"/>${ticks}${orb(-24, 1, "")}${orb(30, -1, "g")}</g>`;

    const stepNames = D.pdca.filter((p) => active.has(p.step));
    const stepText = stepNames.length ? "ขั้นที่ " + stepNames.map((p) => p.step).join(" และ ") : "";
    const cyc = $("#cycle");
    cyc.innerHTML = `
      <div class="pd-dial">
        <svg viewBox="-8 -8 376 376" role="img" aria-labelledby="cycle-title">
          <title id="cycle-title">วงจร PDCA ของการประกันคุณภาพภายใน เดือน${TH_MONTHS[month - 1]} ${stepText}</title>
          <defs>${defs}<radialGradient id="pd-core-g" cx=".4" cy=".35" r=".8"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#e8eef9"/></radialGradient></defs>
          ${science}
          <circle class="pd-core" cx="${C0}" cy="${C0}" r="${R - 31}"/>
          ${arcs}${nodes}
        </svg>
        <div class="pd-center">
          <span class="pd-center-label">เดือนปัจจุบัน</span>
          <strong class="pd-month">${TH_MONTHS[month - 1]}</strong>
          ${stepText ? `<span class="pd-badge">${stepText}</span>` : ""}
        </div>
        <div class="pd-tip" id="pd-tip" role="tooltip" hidden></div>
      </div>
      <figcaption class="pd-legend">
        ${stepNames.length ? `<p class="pd-legend-steps">${stepNames.map((p) => `<span data-ph="${p.phase}"><b>${p.step}</b>${esc(p.title)}</span>`).join("")}</p>` : ""}
        ${now.length ? now.map((c) => `<p class="pd-legend-time"><strong>${esc(c.period)}</strong> ${esc(c.activity)}</p>`).join("")
          : `<p class="pd-legend-time">ดูปฏิทินการดำเนินงานในหน้ากระบวนการ</p>`}
      </figcaption>`;

    // tooltip: ชี้เมาส์ / โฟกัสด้วยคีย์บอร์ด / แตะบนมือถือ และเน้นส่วนวงแหวนของกลุ่มนั้น
    const dial = cyc.querySelector(".pd-dial"), svg = dial.querySelector("svg"), tip = cyc.querySelector("#pd-tip");
    const show = (g) => {
      const p = D.pdca.find((x) => String(x.step) === g.dataset.step);
      if (!p) return;
      tip.innerHTML = `<strong>ขั้นที่ ${p.step} · ${PHASE_EN[p.phase]}</strong>${esc(p.title)}
        ${p.owner ? `<span>ผู้รับผิดชอบ: ${esc(p.owner)}</span>` : ""}${p.output ? `<span>ผลผลิต: ${esc(p.output)}</span>` : ""}`;
      tip.hidden = false;
      const d = dial.getBoundingClientRect(), r = g.querySelector(".pd-dot").getBoundingClientRect();
      const x = r.left + r.width / 2 - d.left, below = r.top - d.top < d.height / 2;
      tip.style.left = `${Math.min(Math.max(x, 110), d.width - 110)}px`;
      tip.style.top = below ? `${r.bottom - d.top + 8}px` : "";
      tip.style.bottom = below ? "" : `${d.bottom - r.top + 8}px`;
      svg.dataset.hl = p.phase;
    };
    const hide = () => { tip.hidden = true; delete svg.dataset.hl; };
    svg.querySelectorAll(".pd-node").forEach((g) => {
      g.addEventListener("mouseenter", () => show(g));
      g.addEventListener("focus", () => show(g));
      g.addEventListener("click", () => show(g));
      g.addEventListener("mouseleave", hide);
      g.addEventListener("blur", hide);
      g.addEventListener("keydown", (e) => { if (e.key === "Escape") hide(); });
    });
  }

  function renderHome() {
    const ev = S.evidence;
    const assessed = issues.filter((i) => issueLevel(i) != null).length;
    const covered = issues.filter((i) => ev.some((e) => e.issue === i.code)).length;
    const locked = store.mode === "remote" && !signedIn();
    renderCycle();

    // มาตรฐาน: ไอคอน/สีตามลำดับมาตรฐาน (1–4) แถบ 5 ระดับใช้สีระดับเดิมของระบบ ไม่ใช่ % ความสำเร็จ
    const STD_ICON = { 1: "graduation-cap", 2: "network", 3: "book-open", 4: "trophy" };
    const lvTip = D.levels.slice().sort((a, b) => a.level - b.level);
    $("#home-standards").innerHTML = D.standards.map((s) => {
      const lv = locked ? null : standardLevel(s);
      const k = (((parseInt(s.code, 10) || 1) - 1) % 4) + 1;
      const m = /^(.*?)\s*\((ร้อยละ[^)]*)\)\s*$/.exec(s.targetText || "");
      const target = s.targetText ? (m ? `<b>${esc(m[1])}</b> <span>(${esc(m[2])})</span>` : `<b>${esc(s.targetText)}</b>`) : "—";
      return `<a class="std-panel" ${scAttr(s)} href="#assessment">
        <svg class="std-mark" aria-hidden="true"><use href="#i-${STD_ICON[k]}"/></svg>
        <span class="std-head"><span class="std-icon" aria-hidden="true"><svg class="icon"><use href="#i-${STD_ICON[k]}"/></svg></span>
          <span class="std-num" aria-label="มาตรฐานที่ ${esc(s.code)}">${esc(String(s.code).padStart(2, "0"))}</span></span>
        <span class="std-title">${esc(s.name)}</span>
        <span class="qbar" role="img" aria-label="${lv ? `ระดับ ${lv} ${esc(levelInfo(lv).name)}` : "ยังไม่ประเมิน"}">${lvTip.map((l) =>
          `<i class="${lv && l.level <= lv ? "on lv" + lv : ""}" title="ระดับ ${l.level} ${esc(l.name)}"></i>`).join("")}</span>
        <span class="std-result">${levelBadge(lv)}</span>
        <span class="std-fact"><span class="k">ค่าเป้าหมาย</span> ${target}</span>
        <span class="std-fact prev"><span class="k">ผลปี ${PY}</span> ${s.prev ? esc(levelInfo(s.prev.level).name) : "—"}</span>
      </a>`;
    }).join("");

    $("#home-stats").innerHTML = [
      ["folder-open", locked ? "—" : ev.length, "หลักฐานในคลัง"],
      ["link", locked ? "—" : `${covered}<small>/${issues.length}</small>`, "ประเด็นที่มีหลักฐาน"],
      ["clipboard-check", locked ? "—" : `${assessed}<small>/${issues.length}</small>`, "ประเด็นที่ประเมินแล้ว"],
    ].map(([ic, v, k]) => `<div class="kpi"><svg class="icon" aria-hidden="true"><use href="#i-${ic}"/></svg><strong>${v}</strong><span>${k}</span></div>`).join("");
    $("#home-locked").hidden = !locked;

    renderDocuments();
  }

  // เอกสารดาวน์โหลด (กำหนดในหลังบ้าน) จัดกลุ่มตามหมวด
  function renderDocuments() {
    const docs = (D.documents || []).filter((d) => d.title && /^https:\/\//i.test(d.url || ""));
    $("#home-docs").hidden = !docs.length;
    const groups = [];
    docs.forEach((d) => {
      const cat = d.category || "เอกสารอื่น ๆ";
      let g = groups.find((x) => x.cat === cat);
      if (!g) groups.push((g = { cat, items: [] }));
      g.items.push(d);
    });
    $("#docs-count").textContent = `${docs.length} รายการ`;
    $("#docs-list").innerHTML = groups.map((g) => `
      <section class="doc-group"><h3>${esc(g.cat)} <small>${g.items.length}</small></h3>
        <ul>${g.items.map((d) => `<li><a href="${esc(d.url)}" target="_blank" rel="noopener">
          <span class="doc-icon" aria-hidden="true"><svg class="icon"><use href="#i-file-text"/></svg></span>
          <span class="doc-text"><span class="doc-title">${esc(d.title)}</span>${d.note ? `<small>${esc(d.note)}</small>` : ""}</span>
          <svg class="icon doc-open" aria-label="เปิดในแท็บใหม่"><use href="#i-external-link"/></svg></a></li>`).join("")}</ul>
      </section>`).join("");
  }

  // ---------- ข้อมูลโรงเรียน ----------
  // ช่องทางติดต่อโรงเรียน ใช้ทั้งหน้าข้อมูลโรงเรียนและท้ายเว็บ: [ไอคอน, หัวข้อ, ค่า, ลิงก์]
  const contactIcon = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${CONTACT_ICON[k]}"/></svg>`;
  const CONTACT_ICON = {
      pin: "M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21zm0-9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
      phone: "M6.6 3h3l1.5 4.5-2 1.3a11 11 0 0 0 6.1 6.1l1.3-2 4.5 1.5v3A2 2 0 0 1 19 19.6 16.6 16.6 0 0 1 4.4 5 2 2 0 0 1 6.6 3z",
      fax: "M6 9V3h12v6M6 17H4v-6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v6h-2M7 14h10v7H7z",
      mail: "M3 6h18v12H3zM3 7l9 6 9-6",
      web: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3z",
      fb: "M14 8h3V4h-3a4 4 0 0 0-4 4v2H8v4h2v7h4v-7h3l1-4h-4V8z",
  };
  function schoolContacts() {
    const sc = D.school;
    const P = Object.fromEntries(sc.profile);
    return [
      ["pin", "ที่ตั้ง", P["ที่ตั้ง"], `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(sc.name || P["ชื่อสถานศึกษา"])}`],
      ["phone", "โทรศัพท์", P["โทรศัพท์"], `tel:${String(P["โทรศัพท์"] || "").replace(/-(\d)$/, "").replace(/\D/g, "")}`],
      ["fax", "โทรสาร", P["โทรสาร"]],
      ["mail", "Email", P["Email"], `mailto:${P["Email"]}`],
      ["web", "เว็บไซต์", P["เว็บไซต์"], `https://${P["เว็บไซต์"]}`],
      ["fb", "Facebook", P["Facebook"], `https://www.facebook.com/${P["Facebook"]}`],
    ].filter((c) => c[2]);
  }

  function renderFooter() {
    $("#foot-year").textContent = new Date().getFullYear() + 543;
    $("#foot-contact").innerHTML = schoolContacts().filter(([ic]) => ic !== "fax").map(([ic, k, v, href]) =>
      `<li>${contactIcon(ic)}<span><span class="sr-only">${esc(k)} </span>${href ? `<a href="${esc(href)}"${/^https?:/.test(href) ? ` target="_blank" rel="noopener"` : ""}>${esc(v)}</a>` : esc(v)}</span></li>`).join("");
  }

  function renderSchool() {
    renderPlan();
    const sc = D.school;
    const P = Object.fromEntries(sc.profile);
    const contact = schoolContacts();
    const stats = [
      ["พื้นที่", P["พื้นที่"]],
      ["ระดับชั้นที่เปิดสอน", "ม.1 – ม.6"],
      ["เขตพื้นที่บริการ", sc.serviceArea || P["เขตพื้นที่บริการ"]],
      ["ชื่อย่อ", `${P["ชื่อย่อภาษาไทย"] || ""} · ${P["ชื่อย่อภาษาอังกฤษ"] || ""}`],
    ].filter((x) => x[1]);
    // พันธกิจ / ภารกิจ จากหลังบ้าน: ซ่อนหัวข้อเมื่อยังไม่มีรายการ
    const numbered = (title, list) => list.length ? `<h2 class="sch-h2">${title}</h2>
      <ol class="sch-list">${list.map((x) => `<li>${x.code ? `<b>${esc(x.code)}.</b> ` : ""}${esc(x.text)}</li>`).join("")}</ol>` : "";
    const ext = (u) => /^https?:/.test(u) ? ` target="_blank" rel="noopener"` : "";

    $("#school-view").innerHTML = `
      <header class="sch-hero">
        <div class="sch-hero-main">
          <div class="sch-seal"><img src="assets/img/school-logo.png" width="320" height="483" alt="ตราโรงเรียน${esc(P["ชื่อย่อภาษาไทย"] || "")}"></div>
          <div>
            <p class="sch-eyebrow">รหัสสถานศึกษา ${esc(P["รหัสสถานศึกษา"] || "")}</p>
            <h2 class="sch-name">${esc(P["ชื่อสถานศึกษา"] || "")}</h2>
            <p class="sch-en">${esc(P["ชื่อภาษาอังกฤษ"] || "")}</p>
            <p class="sch-aff">${esc(P["สังกัด"] || "")}</p>
          </div>
        </div>
        <dl class="sch-stats">${stats.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
      </header>

      ${(() => { const h = identityHTML(); return h ? `<section class="sch-idn idn-panel" aria-label="วิสัยทัศน์และอัตลักษณ์">${h}</section>` : ""; })()}

      <h2 class="sch-h2">สัญลักษณ์ประจำโรงเรียน</h2>
      <div class="sch-symbols">
        <section class="sch-card">
          <h3>สีประจำโรงเรียน</h3>
          <div class="sch-colors">${sc.colors.map((c) => `<div class="sch-color" style="--c:${esc(c.hex)}"><i></i><div><strong>${esc(c.name)}</strong><span>${esc(c.meaning)}</span></div></div>`).join("")}</div>
        </section>
        <section class="sch-card">
          <h3>ตราประจำโรงเรียน</h3>
          <figure class="sch-crest"><img src="assets/img/school-logo.png" width="320" height="483" alt="" loading="lazy"></figure>
          <p class="sch-note">${esc(sc.crest[0])}</p>
          <ul class="sch-list">${sc.crest.slice(1).map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
        </section>
        <section class="sch-card sch-tree">
          <h3>ต้นไม้ประจำโรงเรียน</h3>
          <figure class="sch-tree-photo"><img src="assets/img/school-tree.jpg" width="597" height="407" alt="ดอกต้นแคแสดสีแสดบานเป็นช่อ" loading="lazy"></figure>
          <p class="sch-tree-name">${esc(sc.tree.name)}</p>
          <dl class="sch-facts">${sc.tree.facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
        </section>
      </div>

      ${numbered("พันธกิจ", sc.missions)}
      ${numbered("ภารกิจ", sc.tasks)}`;

    // ติดต่อโรงเรียน อยู่ท้ายสุดของหน้า
    $("#school-contact").innerHTML = `
      <h2 class="sch-h2">ติดต่อโรงเรียน</h2>
      <section class="sch-card sch-contact">
          <ul>${contact.map(([ic, k, v, href]) => `<li><span class="sch-ic">${contactIcon(ic)}</span><div><small>${esc(k)}</small>${href ? `<a href="${esc(href)}"${ext(href)}>${esc(v)}</a>` : `<span>${esc(v)}</span>`}</div></li>`).join("")}</ul>
          <p class="sch-area"><small>เขตพื้นที่บริการ</small>${esc(P["เขตพื้นที่บริการ"] || "")}</p>
        </section>`;

    // ค่านิยมองค์กร อยู่ต่อจากเป้าหมายและกลยุทธ์
    $("#school-values").innerHTML = `
      <h2 class="sch-h2">ค่านิยมองค์กร ${esc(sc.values.name)}</h2>
      <ol class="sch-values">${sc.values.items.map(([l, en, th]) => `<li><b>${esc(l)}</b><strong>${esc(en)}</strong><span>${esc(th)}</span></li>`).join("")}</ol>`;

  }

  // ---------- โครงสร้าง ----------
  // ไอคอนหน้ารายการคณะกรรมการ/ภาคีเครือข่าย (Lucide) วนตามลำดับ เพราะจำนวนรายการมาจากหลังบ้าน
  const ORG_ICONS = {
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    landmark: '<path d="M3 22h18"/><path d="M6 18v-7"/><path d="M10 18v-7"/><path d="M14 18v-7"/><path d="M18 18v-7"/><path d="M12 2 20 7H4z"/>',
    talk: '<path d="M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z"/><path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1"/>',
    heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.59 13.51 6.83 3.98"/><path d="m15.41 6.51-6.82 3.98"/>',
  };
  const orgSide = (list, cls, icons) => `<ul class="org2-side ${cls}">${list.map((x, k) =>
    `<li><span class="org2-ic" aria-hidden="true"><svg class="icon" viewBox="0 0 24 24">${ORG_ICONS[icons[k % icons.length]]}</svg></span>${esc(x)}</li>`).join("")}</ul>`;

  function renderStructure() {
    const A = D.admin;
    $("#admin-structure").innerHTML = `
      <div class="org2">
        <div class="org2-top">
          <div class="org2-head"><span class="org2-head-ic" aria-hidden="true"><svg class="icon"><use href="#i-school"/></svg></span>${esc(A.head)}</div>
          ${orgSide(A.boards, "left", ["users", "landmark", "talk"])}
          <span class="org2-link" aria-hidden="true"></span>
          ${orgSide(A.partners, "right", ["users", "heart", "share"])}
        </div>
        <ol class="org2-groups">${A.groups.map((g, gi) => {
          const n = g.sections.reduce((t, s) => t + s.units.length, 0);
          return `<li class="org2-group">
            <header><span class="org2-no">${gi + 1}</span><h3>${esc(g.name)}</h3><small>${n} งานหลัก</small></header>
            <div class="org2-body">${g.sections.map((sec) => `<div class="org2-sec"><h4>${esc(sec.name)}</h4>
              <ol>${sec.units.map((u) => `<li${/ประกันคุณภาพ/.test(u.name) ? ` class="hl"` : ""}>${esc(u.name)}${u.subs.length ? `<ul class="org2-subs">${u.subs.map((x) => `<li>${esc(x.name)}</li>`).join("")}</ul>` : ""}</li>`).join("")}</ol></div>`).join("")}</div>
          </li>`;
        }).join("")}</ol>
      </div>`;
    $("#roles-table tbody").innerHTML = (D.committees || D.roles.map((r) => ({ name: r.unit, duties: [r.duty] }))).map((r) =>
      `<tr><th scope="row">${esc(r.name)}</th><td>${esc(r.duties.join(" "))}</td></tr>`).join("");
  }

  // ---------- มาตรฐาน ----------
  function renderStandards() {
    const list = (title, items) => items && items.length
      ? `<div><h4>${title}</h4><ol>${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ol></div>` : "";
    const rows = (s, i) => {
      if (i.checklist) {
        return i.checklist.map((t, k) => `<tr>${k === 0 ? `<td rowspan="${i.checklist.length}" class="issue-cell"><span class="code">${i.code}</span> ${esc(i.name)}</td>` : ""}
          <td>${i.code}.${k + 1} ${esc(t.text)}</td>${k === 0 ? `<td rowspan="${i.checklist.length}" class="num sum" data-label="ค่าเป้าหมายปี ${AY}">ยอดเยี่ยม<br><small class="hint">ครบ 5 ข้อ</small></td><td rowspan="${i.checklist.length}" class="num sum" data-label="ผลปี ${PY}">${i.prevLevel ? esc(levelInfo(i.prevLevel).name) : "—"}</td>` : ""}</tr>`).join("");
      }
      if (i.rubric) {
        return `<tr><td class="issue-cell"><span class="code">${i.code}</span> ${esc(i.name)}</td>
          <td><ol class="rubric-list" reversed>${i.rubric.slice().reverse().map((t, k) => `<li><b>${esc(levelInfo(5 - k).name)}</b> ${esc(t)}</li>`).join("")}</ol></td>
          <td class="num" data-label="ค่าเป้าหมายปี ${AY}">ยอดเยี่ยม</td><td class="num" data-label="ผลปี ${PY}">${i.prevLevel ? esc(levelInfo(i.prevLevel).name) : "—"}</td></tr>`;
      }
      const it = issueTarget(i);
      return i.indicators.map((ind, k) => {
        const below = ind.prev != null && metTarget(ind, ind.prev) === false;
        return `<tr>${k === 0 ? `<td rowspan="${i.indicators.length}" class="issue-cell"><span class="code">${i.code}</span> ${esc(i.name)}${it != null ? `<small class="hint">เป้าหมายประเด็น ร้อยละ ${fmt(it)}</small>` : ""}</td>` : ""}
          <td>${esc(ind.name)}</td><td class="num" data-label="ค่าเป้าหมายปี ${AY}">${fmtTarget(ind)}</td>
          <td class="num ${below ? "below" : ""}" data-label="ผลปี ${PY}">${ind.prev == null ? `<span class="hint">ตัวชี้วัดใหม่</span>` : fmtInd(ind, ind.prev)}</td></tr>`;
      }).join("");
    };
    // การ์ดสรุปบนสุด: กดแล้วเปิดมาตรฐานนั้นและเลื่อนไปหา
    const nav = `<nav class="stdx-nav" aria-label="เลือกมาตรฐาน">${D.standards.map((s) => `
      <button type="button" class="stdx-card" ${scAttr(s)} data-std="${esc(s.code)}">
        <b class="stdx-badge">${esc(s.code)}</b>
        <span class="std-no">มาตรฐานที่ ${esc(s.code)}</span>
        <strong>${esc(s.name)}</strong>
        <span class="stdx-meta"><span>${s.issues.length} ประเด็น</span>${s.prev ? levelBadge(s.prev.level) : ""}</span>
      </button>`).join("")}</nav>`;
    $("#standards-list").innerHTML = nav + D.standards.map((s) => `
      <details class="panel std" id="std-${esc(s.code)}" ${scAttr(s)} ${s.code === "1" ? "open" : ""}>
        <summary><b class="stdx-badge">${esc(s.code)}</b><span class="stdx-head"><span class="std-no">มาตรฐานที่ ${s.code}</span><strong>${esc(s.name)}</strong></span><small>${s.issues.length} ประเด็น</small></summary>
        <div class="std-meta">
          <div><span class="meta-k">ค่าเป้าหมายปี ${AY}</span><strong>${esc(s.targetText || "—")}</strong></div>
          <div><span class="meta-k">นวัตกรรม/วิธีปฏิบัติที่เป็นเลิศ</span><strong>${esc(s.model || "—")}</strong></div>
          <div><span class="meta-k">ผลปี ${PY}</span>${s.prev ? levelBadge(s.prev.level) : "—"}</div>
        </div>
        <p class="criteria"><span class="meta-k">เกณฑ์การตัดสิน</span>${esc(s.criteria || "")}</p>
        <div class="table-wrap"><table>
          <thead><tr><th>ประเด็น</th><th>${s.method === "checklist" ? "รายการประเมิน" : "ตัวชี้วัด"}</th><th class="num">ค่าเป้าหมายปี ${AY}</th><th class="num">ผลปี ${PY}</th></tr></thead>
          <tbody>${s.issues.map((i) => rows(s, i)).join("")}</tbody></table></div>
        ${s.review ? `<div class="review"><p class="review-title">สรุปจาก SAR ปีการศึกษา ${PY}</p>
          <div class="review-grid">${list("จุดเด่น", s.review.strengths)}${list("จุดที่ควรพัฒนา", s.review.improve)}${list("ข้อเสนอแนะ", s.review.suggest)}</div></div>` : ""}
      </details>`).join("");

    $$(".stdx-card").forEach((btn) => btn.addEventListener("click", () => {
      const d = document.getElementById(`std-${btn.dataset.std}`);
      if (!d) return;
      d.open = true;
      d.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    }));

    // เกณฑ์ระดับคุณภาพ สร้างจากค่าเกณฑ์ของแต่ละมาตรฐานในปีที่แสดง
    const legendLine = (s, lv) => {
      const bands = (s.method === "checklist" ? s.scoreBands : s.bands) || [];
      const b = bands.find((x) => x.level === lv);
      if (!b) return "";
      const what = s.method === "checklist" ? `คะแนนรวม ${fmt(b.min)} ขึ้นไป` : s.method === "achievement" ? `สำเร็จร้อยละ ${fmt(b.min)} ขึ้นไป` : `ร้อยละ ${fmt(b.min)} ขึ้นไป`;
      return `มาตรฐานที่ ${esc(s.code)}: ${what}`;
    };
    $("#levels-legend").innerHTML = [5, 4, 3, 2, 1].map((lv) =>
      `<div class="level-item">${levelBadge(lv)}<p>${D.standards.map((s) => legendLine(s, lv)).filter(Boolean).join("<br>") || "—"}</p></div>`).join("");

  }

  // เป้าหมายและกลยุทธ์ของปีการศึกษา (หน้าโรงเรียน)
  function renderPlan() {
    const goals = D.goals || [];
    const strategies = D.strategies || [];
    const goalCode = Object.fromEntries(goals.map((g) => [g.id, g.code]));
    $("#plan").hidden = !goals.length && !strategies.length;
    $("#plan-goals").innerHTML = goals.map((g) => `<li><span class="plan-no">${esc(g.code)}</span><span>${esc(g.text)}</span></li>`).join("")
      || `<li class="hint">ยังไม่ได้กำหนดเป้าหมาย</li>`;
    $("#plan-strategies").innerHTML = strategies.map((st) => `<li><span class="plan-no">${esc(st.code)}</span><span>${esc(st.name)}
        ${st.goals.length || st.standards.length ? `<span class="plan-links">${st.standards.map((c) => `<span class="chip">มาตรฐานที่ ${esc(c)}</span>`).join("")}${st.goals.map((id) => goalCode[id] ? `<span class="chip">เป้าหมาย ${esc(goalCode[id])}</span>` : "").join("")}</span>` : ""}</span></li>`).join("")
      || `<li class="hint">ยังไม่ได้กำหนดกลยุทธ์</li>`;
  }

  // ---------- กระบวนการ ----------
  function renderProcess() {
    const active = currentSteps();
    const month = new Date().getMonth() + 1;
    const phaseOf = Object.fromEntries(D.pdca.map((p) => [p.step, p.phase]));
    const now = `<span class="flow-now">ช่วงนี้</span>`;

    // แถบ PDCA: ขั้นที่อยู่ในแต่ละ phase อ่านจาก D.pdca
    const legend = ["P", "D", "C", "A"].map((ph) => {
      const steps = D.pdca.filter((p) => p.phase === ph).map((p) => p.step);
      if (!steps.length) return "";
      const range = steps.length > 1 ? `${steps[0]}–${steps[steps.length - 1]}` : `${steps[0]}`;
      return `<li class="pdx-ph" style="--pc: var(--ph-${ph})"><b>${ph}</b><span><strong>${PHASE_NAME[ph]}</strong><small>ขั้นที่ ${range}</small></span></li>`;
    }).join("");

    $("#process-list").innerHTML = `<ol class="pdx-legend" aria-label="วงจร PDCA">${legend}</ol>
      <div class="pdx-steps">${D.pdca.map((p) => `
      <div class="panel step${active.has(p.step) ? " is-now" : ""}">
        <div class="step-head"><span class="step-no">${p.step}</span><span class="phase ph-${p.phase}">${p.phase} ${PHASE_NAME[p.phase]}</span>${active.has(p.step) ? now : ""}<span class="pdx-ic" aria-hidden="true"><svg class="icon"><use href="#i-${STEP_ICON[p.step] || "workflow"}"/></svg></span></div>
        <h3>${esc(p.title)}</h3>
        <ul>${p.tasks.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
        <dl><dt>ผู้รับผิดชอบ</dt><dd>${esc(p.owner)}</dd><dt>ผลผลิต</dt><dd>${esc(p.output)}</dd></dl>
      </div>`).join("")}</div>`;

    $("#calendar-list").innerHTML = D.calendar.map((c) => {
      const isNow = c.months && inMonths(month, c.months);
      return `
      <div class="tl-item${isNow ? " is-now" : ""}">
        <div class="tl-period">${esc(c.period)}${isNow ? now : ""}</div>
        <div class="tl-body"><div class="tl-steps">${c.steps.map((s) => `<span class="chip"${phaseOf[s] ? ` style="--pc: var(--ph-${phaseOf[s]})"` : ""}>ขั้นที่ ${s}</span>`).join("")}</div>${esc(c.activity)}</div>
      </div>`;
    }).join("");
  }

  // ---------- คลังหลักฐาน ----------
  function fillEvidenceOptions() {
    $("#evidence-form select[name=issue]").innerHTML = D.standards.map((s) =>
      `<optgroup label="มาตรฐานที่ ${esc(s.code)} ${esc(s.name)}">${s.issues.map((i) =>
        `<option value="${esc(i.code)}">${esc(i.code)} ${esc(i.name)}</option>`).join("")}</optgroup>`).join("");
    $("#ev-filter-std").innerHTML = `<option value="">ทุกมาตรฐาน</option>` + D.standards.map((s) => `<option value="${esc(s.code)}">มาตรฐานที่ ${esc(s.code)}</option>`).join("");
  }

  function initEvidence() {

    $("#evidence-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.target;
      const btn = $("button[type=submit]", form);
      const f = new FormData(form);
      const p = {
        title: f.get("title").trim(), issue: f.get("issue"), phase: f.get("phase"),
        owner: f.get("owner").trim(), url: f.get("url").trim(),
      };
      btn.disabled = true;
      try {
        const item = await run(() => store.addEvidence(p), "บันทึกหลักฐานแล้ว");
        S.evidence.push(item);
        form.reset();
        renderEvidence();
      } catch (err) { /* แจ้งผ่าน toast แล้ว */ } finally {
        btn.disabled = false;
      }
    });

    ["#ev-search", "#ev-filter-std", "#ev-filter-phase"].forEach((s) => $(s).addEventListener("input", renderEvidence));

    $("#evidence-table").addEventListener("click", async (e) => {
      const id = e.target.dataset.del;
      if (!id || !confirm(`ลบหลักฐาน ${id} ?`)) return;
      try {
        await run(() => store.deleteEvidence(id), "ลบแล้ว");
        S.evidence = S.evidence.filter((x) => x.id !== id);
        renderEvidence();
      } catch (err) { /* toast */ }
    });

    $("#ev-export-json").addEventListener("click", () =>
      download(`iqa-evidence-${AY}.json`, JSON.stringify(S.evidence, null, 2), "application/json"));

    $("#ev-export-csv").addEventListener("click", () => {
      const cols = ["id", "title", "issue", "phase", "owner", "url", "createdAt", "createdBy"];
      const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const csv = "﻿" + [cols.join(","), ...S.evidence.map((r) => cols.map((c) => q(r[c])).join(","))].join("\n");
      download(`iqa-evidence-${AY}.csv`, csv, "text/csv;charset=utf-8");
    });

    $("#ev-import").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (!Array.isArray(data)) throw new Error("รูปแบบไฟล์ไม่ถูกต้อง");
        const valid = data.filter((x) => x && issueByCode[x.issue]);
        const r = await run(() => store.importEvidence(valid));
        toast(`นำเข้า ${r.added} รายการ (ข้าม ${data.length - r.added} รายการที่ซ้ำหรือไม่ถูกต้อง)`, "ok");
        await reload();
        renderEvidence();
      } catch (err) {
        toast("นำเข้าไม่สำเร็จ: " + err.message, "error");
      }
    });
  }

  function canDelete(e) {
    if (can("evidence:delete:any")) return true;
    return can("evidence:add") && store.user && e.createdBy && e.createdBy === store.user.email;
  }

  function renderEvidence() {
    const q = $("#ev-search").value.trim().toLowerCase();
    const std = $("#ev-filter-std").value;
    const phase = $("#ev-filter-phase").value;
    const all = S.evidence;
    const rows = all.filter((e) =>
      (!std || e.issue.split(".")[0] === std) &&
      (!phase || e.phase === phase) &&
      (!q || [e.id, e.title, e.owner, e.createdBy].join(" ").toLowerCase().includes(q)));

    $("#evidence-table tbody").innerHTML = rows.length ? rows.map((e) => `
      <tr>
        <td class="code">${esc(e.id)}</td>
        <td>${/^https:\/\//i.test(e.url || "") ? `<a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.title)}</a>` : esc(e.title)}
          ${e.createdBy ? `<small class="by">${esc(e.createdBy)}</small>` : ""}</td>
        <td class="code">${esc(e.issue)}</td>
        <td><span class="phase ph-${esc(e.phase)}">${esc(e.phase)}</span></td>
        <td>${esc(e.owner)}</td>
        <td>${canDelete(e) ? `<button class="link danger" data-del="${esc(e.id)}" type="button">ลบ</button>` : ""}</td>
      </tr>`).join("")
      : `<tr><td colspan="6" class="empty"><span class="ev-empty"><svg class="icon" aria-hidden="true"><use href="#i-folder-open"/></svg><strong>${all.length ? "ไม่พบหลักฐานตามเงื่อนไข" : "ยังไม่มีหลักฐาน"}</strong><small>${all.length ? "ลองเปลี่ยนคำค้นหรือตัวกรอง" : "เพิ่มหลักฐานชิ้นแรกจากฟอร์มด้านบน"}</small></span></td></tr>`;

    // แถบสรุป: นับจากหลักฐานจริงทั้งหมด (ไม่ขึ้นกับตัวกรอง)
    const issues = D.standards.flatMap((s) => s.issues);
    const covered = issues.filter((i) => all.some((e) => e.issue === i.code)).length;
    const pct = issues.length ? Math.round((covered / issues.length) * 100) : 0;
    $("#ev-stats").innerHTML = `
      <div class="ev-stat ev-total"><span>หลักฐานทั้งหมด</span><strong>${all.length}</strong><small>รายการ</small></div>
      <div class="ev-stat ev-cover"><span>ประเด็นที่มีหลักฐานแล้ว</span><strong>${covered}<small> / ${issues.length}</small></strong>
        <span class="ev-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="ร้อยละประเด็นที่มีหลักฐาน"><i style="width:${pct}%"></i></span><small>ร้อยละ ${pct}</small></div>
      <div class="ev-stat ev-phases"><span>แยกตามขั้น PDCA</span><div>${["P", "D", "C", "A"].map((p) =>
        `<span class="ev-ph" style="--pc: var(--ph-${p})"><b>${p}</b>${all.filter((e) => e.phase === p).length}</span>`).join("")}</div></div>`;

    $("#coverage").innerHTML = D.standards.map((s) => `
      <div class="panel cov-std" ${scAttr(s)}>${(() => {
        const done = s.issues.filter((i) => all.some((e) => e.issue === i.code)).length;
        return `<h3><span>มาตรฐานที่ ${s.code}</span><small>${done}/${s.issues.length} ประเด็น</small></h3>
        <span class="ev-bar" aria-hidden="true"><i style="width:${s.issues.length ? Math.round(done / s.issues.length * 100) : 0}%"></i></span>`;
      })()}
        ${s.issues.map((i) => {
          const mine = all.filter((e) => e.issue === i.code);
          return `<div class="cov-row" title="${esc(i.name)}"><span class="code">${i.code}</span>
            <span class="cov-phases">${["P", "D", "C", "A"].map((p) => {
              const n = mine.filter((e) => e.phase === p).length;
              return `<span class="cov ${n ? "ph-" + p : ""}">${p}${n ? " " + n : ""}</span>`;
            }).join("")}</span></div>`;
        }).join("")}
      </div>`).join("");
  }

  // ---------- ผลการประเมิน ----------
  function renderAssessment() {
    const editable = can("assess");
    const dis = editable ? "" : "disabled";
    $("#as-readonly").hidden = editable;

    // จำนวนรายการที่กรอกแล้วของประเด็น
    const filled = (i) => {
      if (i.rubric) return [has(S.results[indKey(i, RUBRIC)]) ? 1 : 0, 1];
      if (i.checklist) return [i.checklist.filter((t) => Number(S.results[indKey(i, t)]) === 1).length, i.checklist.length];
      return [i.indicators.filter((t) => has(S.results[indKey(i, t)])).length, i.indicators.length];
    };
    const meter = (lv) => `<span class="as-meter" aria-hidden="true">${[1, 2, 3, 4, 5].map((k) => `<i class="${lv && k <= lv ? "on" : ""}"></i>`).join("")}</span>`;

    const body = (s, i) => {
      if (i.checklist) {
        return `<ul class="as-checks">${i.checklist.map((t, k) => {
          const key = indKey(i, t);
          const on = Number(S.results[key]) === 1;
          return `<li><label class="as-check ${on ? "on" : ""}"><input type="checkbox" data-result="${esc(key)}" ${on ? "checked" : ""} ${dis}>
            <span class="box" aria-hidden="true"></span>
            <span class="txt"><span class="code">${i.code}.${k + 1}</span> ${esc(t.text)}</span></label></li>`;
        }).join("")}</ul>`;
      }
      if (i.rubric) {
        const key = indKey(i, RUBRIC);
        return `<ul class="as-rubric">${i.rubric.map((t, k) => ({ t, lv: k + 1 })).reverse().map(({ t, lv }) => {
          const on = String(S.results[key]) === String(lv);
          return `<li><label class="as-rb lv${lv} ${on ? "on" : ""}"><input type="radio" name="rb-${i.code}" data-result="${key}" value="${lv}" ${on ? "checked" : ""} ${dis}>
            <span class="as-rb-lv"><b>${lv}</b>${esc(levelInfo(lv).name)}</span><span class="txt">${esc(t)}</span></label></li>`;
        }).join("")}</ul>`;
      }
      return `<div class="as-inds">${i.indicators.map((ind, k) => {
        const key = indKey(i, ind);
        const v = S.results[key] ?? "";
        const ok = metTarget(ind, v);
        const pct = !has(v) ? 0 : ind.dir === "min" ? Math.min(120, achievement(ind, v)) : Math.min(120, (Number(v) / ind.target) * 100);
        return `<div class="as-ind ${ok == null ? "" : ok ? "is-ok" : "is-miss"}">
          <span class="as-ind-no">${k + 1}</span>
          <span class="as-ind-name">${esc(ind.name)}</span>
          <span class="as-ind-target as-ind-prevt"><small>เป้าหมายปี ${PY}</small><b>${has(ind.prevTarget) ? `${ind.dir === "min" ? "≤ " : ""}${fmtInd(ind, ind.prevTarget)}` : "—"}</b></span>
          <span class="as-ind-target"><small>เป้าหมายปี ${AY}</small><b>${fmtTarget(ind)}</b><small>ผลปี ${PY}: ${ind.prev == null ? "ตัวชี้วัดใหม่" : fmtInd(ind, ind.prev)}</small></span>
          <label class="as-ind-input"><small>ผล${ind.unit && ind.unit !== "%" ? ` (${esc(ind.unit)})` : ""}</small><input type="number" step="any" min="0" inputmode="decimal" data-result="${esc(key)}" value="${esc(v)}" placeholder="—" ${dis}></label>
          <span class="as-ind-status">
            <span class="bar ${ok === false ? "miss" : ""}" aria-hidden="true"><i class="${ok == null ? "" : ok ? "lv4" : "lv1"}" style="width:${pct / 1.2}%"></i><em></em></span>
            <span class="status ${ok == null ? "" : ok ? "ok" : "miss"}">${ok == null ? "ยังไม่กรอกผล" : ok ? "✓ บรรลุเป้าหมาย" : "✗ ต่ำกว่าเป้าหมาย"}</span>
          </span>
        </div>`;
      }).join("")}</div>`;
    };

    // มาตรฐานที่เลือกอยู่ = มาตรฐานของประเด็นที่เลือก
    const curStd = (D.standards.find((x) => x.issues.some((i) => i.code === asPick)) || D.standards.find((x) => x.issues.length) || {}).code;
    const overview = D.standards.map((s) => {
      const ss = standardScore(s);
      const done = s.issues.filter((i) => issueLevel(i)).length;
      const on = s.code === curStd;
      return `<div class="as-ov lv${ss.level || 0} ${on ? "on" : ""}" ${scAttr(s)} role="button" tabindex="0" aria-pressed="${on}" ${s.issues.length ? `data-pick-std="${esc(s.code)}"` : ""}>
        <span class="as-ov-top"><b class="stdx-badge" aria-hidden="true">${esc(s.code)}</b><span class="as-ov-no">มาตรฐานที่ ${s.code}</span></span>
        <strong>${esc(s.name)}</strong>
        <span class="as-ov-row">${levelBadge(ss.level)}<small>${esc(ss.label || "")}</small></span>
        ${meter(ss.level)}
        <small class="as-ov-prog">ประเมินแล้ว ${done}/${s.issues.length} ประเด็น</small>
      </div>`;
    }).join("");

    const all = D.standards.flatMap((s) => s.issues.map((i) => ({ s, i })));
    if (!all.length) { $("#assessment-list").innerHTML = `<div class="as-overview">${overview}</div><p class="empty">ยังไม่มีประเด็นพิจารณาในปีการศึกษานี้</p>`; return; }
    const at = Math.max(0, all.findIndex((x) => x.i.code === asPick));
    const { s } = all[at];
    const ss = standardScore(s);
    // แสดงเฉพาะประเด็นของมาตรฐานที่เลือก
    const idx = s.issues.indexOf(all[at].i);
    const options = s.issues.map((i) => {
      const [f, t] = filled(i);
      return `<option value="${esc(i.code)}" ${i === all[at].i ? "selected" : ""}>${f === t ? "✓ " : ""}${esc(i.code)} ${esc(i.name)} (${f}/${t})</option>`;
    }).join("");
    const picker = `<div class="as-pick" id="as-pick-box">
      <label for="as-pick">เลือกประเด็นพิจารณาของคุณ (มาตรฐานที่ ${esc(s.code)}) <small>ประเด็นที่ ${idx + 1} จาก ${s.issues.length}</small></label>
      <div class="as-pick-row">
        <button type="button" class="btn as-step" data-step="-1" ${idx === 0 ? "disabled" : ""} aria-label="ประเด็นก่อนหน้า">‹</button>
        <select id="as-pick">${options}</select>
        <button type="button" class="btn as-step" data-step="1" ${idx === s.issues.length - 1 ? "disabled" : ""} aria-label="ประเด็นถัดไป">›</button>
      </div>
    </div>`;

    // ความคืบหน้ารวม: จำนวนประเด็นที่ได้ระดับแล้ว จากทุกมาตรฐาน
    const doneAll = all.filter((x) => issueLevel(x.i)).length;
    const pctAll = Math.round((doneAll / all.length) * 100);
    const progress = `<div class="as-progress">
      <div><span>ความคืบหน้าการประเมินทั้งหมด</span><strong>${doneAll}<small> / ${all.length} ประเด็น</small></strong></div>
      <span class="ev-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pctAll}" aria-label="ร้อยละประเด็นที่ประเมินแล้ว"><i style="width:${pctAll}%"></i></span>
      <b>${pctAll}%</b>
    </div>`;

    $("#assessment-list").innerHTML = `${progress}<p class="as-ov-hint">คลิกเลือกมาตรฐาน แล้วเลือกประเด็นพิจารณาที่จะกรอกผล</p><div class="as-overview">${overview}</div>` + [s].map((s) => `
      <div class="as-std" ${scAttr(s)} data-std="${s.code}">
        <header class="as-head">
          <span class="as-std-no">${s.code}</span>
          <div class="as-head-title"><small>มาตรฐานที่ ${s.code}</small><h2>${esc(s.name)}</h2></div>
          <div class="as-score">${levelBadge(ss.level)}${ss.label ? `<small>${esc(ss.label)}</small>` : ""}</div>
        </header>
        ${picker}
        ${s.criteria ? `<p class="as-criteria"><b>เกณฑ์การตัดสิน</b> ${esc(s.criteria)}</p>` : ""}
        ${[all[at].i].map((i) => {
          const sc = issueScore(i);
          const it = issueTarget(i);
          const lv = issueLevel(i);
          const n = S.notes[i.code] || {};
          const [f, t] = filled(i);
          const byCommittee = has(S.verdicts[i.code]);
          return `<article class="as-issue lv${lv || 0}">
            <header class="as-issue-head">
              <span class="as-code">${i.code}</span>
              <div class="as-issue-title"><h3>${esc(i.name)}</h3>
                <div class="as-tags">${it != null ? `<span class="as-tag">เป้าหมายประเด็น ร้อยละ ${fmt(it)}</span>` : ""}<span class="as-tag ${f === t ? "done" : ""}">${i.checklist ? "ปฏิบัติได้" : "กรอกแล้ว"} ${f}/${t}</span></div>
              </div>
              <div class="as-score">${levelBadge(lv)}${byCommittee ? `<small>ตัดสินโดยคณะกรรมการ</small>` : sc.label ? `<small>${esc(sc.label)}</small>` : ""}</div>
            </header>
            ${body(s, i)}
            <div class="as-verdict">
              <label class="as-v-level">ระดับที่คณะกรรมการตัดสิน
                <select data-verdict="${i.code}" ${dis}>
                  <option value="">ตามเกณฑ์ (${sc.level ? sc.level + " " + levelInfo(sc.level).name : "—"})</option>
                  ${D.levels.map((l) => `<option value="${l.level}" ${String(S.verdicts[i.code]) === String(l.level) ? "selected" : ""}>${l.level} ${esc(l.name)}</option>`).join("")}
                </select>
              </label>
              <label class="as-v-good">จุดเด่น<textarea rows="2" data-note="${i.code}" data-field="strengths" placeholder="สิ่งที่ทำได้ดีในประเด็นนี้" ${dis}>${esc(n.strengths)}</textarea></label>
              <label class="as-v-dev">จุดที่ควรพัฒนา<textarea rows="2" data-note="${i.code}" data-field="improve" placeholder="สิ่งที่ควรปรับปรุงในปีถัดไป" ${dis}>${esc(n.improve)}</textarea></label>
            </div>
          </article>`;
        }).join("")}
      </div>`).join("");
  }

  function initAssessment() {
    const list = $("#assessment-list");
    const pick = (code) => {
      setPick(code);
      renderAssessment();
      $("#assessment-list .as-std").scrollIntoView({ behavior: "smooth", block: "start" });
    };
    // คลิกมาตรฐาน: ถ้าประเด็นที่เลือกอยู่เป็นของมาตรฐานนั้นแล้วคงไว้ ไม่งั้นไปประเด็นแรก
    const pickStd = (code) => {
      const std = D.standards.find((x) => x.code === code);
      pick(std.issues.some((i) => i.code === asPick) ? asPick : std.issues[0].code);
    };
    list.addEventListener("click", (e) => {
      const card = e.target.closest("[data-pick-std]");
      if (card) return pickStd(card.dataset.pickStd);
      const step = e.target.closest("[data-step]");
      if (step) {
        const codes = [...$("#as-pick").options].map((o) => o.value);
        const at = Math.max(0, codes.indexOf($("#as-pick").value));
        const next = codes[at + Number(step.dataset.step)];
        if (next) pick(next);
      }
    });
    list.addEventListener("keydown", (e) => {
      const card = e.target.closest("[data-pick-std]");
      if (card && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); pickStd(card.dataset.pickStd); }
    });
    list.addEventListener("change", async (e) => {
      const t = e.target;
      if (t.id === "as-pick") { setPick(t.value); renderAssessment(); return; }
      try {
        if (t.dataset.result) {
          const value = t.type === "checkbox" ? (t.checked ? 1 : 0) : t.value === "" ? "" : Number(t.value);
          // same rule as setResult in Code.gs; min="0" alone does not stop typed values
          if (value !== "" && (!Number.isFinite(value) || value < 0)) {
            toast("ผลการดำเนินงานต้องเป็นตัวเลขไม่ติดลบ", "error");
            return renderAssessment();
          }
          await run(() => store.setResult(t.dataset.result, value), "บันทึกผลแล้ว");
          S.results[t.dataset.result] = value;
          renderAssessment();
        } else if (t.dataset.verdict) {
          const level = t.value ? Number(t.value) : "";
          await run(() => store.setAssessment(t.dataset.verdict, { level }), "บันทึกระดับแล้ว");
          if (level) S.verdicts[t.dataset.verdict] = level; else delete S.verdicts[t.dataset.verdict];
          renderAssessment();
        }
      } catch (err) { renderAssessment(); }
    });

    // บันทึกจุดเด่น/จุดที่ควรพัฒนา หลังหยุดพิมพ์ 1 วินาที
    const timers = {};
    list.addEventListener("input", (e) => {
      const t = e.target;
      if (!t.dataset.note) return;
      const code = t.dataset.note;
      const field = t.dataset.field;
      S.notes[code] = { ...(S.notes[code] || {}), [field]: t.value };
      const tk = code + field;
      clearTimeout(timers[tk]);
      timers[tk] = setTimeout(() => {
        run(() => store.setAssessment(code, { [field]: S.notes[code][field] }), "บันทึกแล้ว").catch(() => {});
      }, 1000);
    });

    $("#as-clear").addEventListener("click", async () => {
      if (!confirm("ล้างผลการดำเนินงานและระดับที่ตัดสินทั้งหมด?")) return;
      await run(() => store.clearResults(), "ล้างข้อมูลแล้ว").catch(() => {});
      await reload();
      renderAssessment();
    });
  }

  // ---------- รายงาน SAR ----------
  function renderSar() {
    const m = reportModel(CFG, { results: S.results, verdicts: S.verdicts, notes: S.notes, evidence: S.evidence });
    const issues = m.standards.flatMap((s) => s.issues);
    const doneStd = m.standards.filter((s) => s.level).length;
    const doneIss = issues.filter((i) => i.level).length;
    const meter = (lv) => `<span class="sar-meter" aria-hidden="true">${[1, 2, 3, 4, 5].map((k) => `<i class="${lv && k <= lv ? `on lv${lv}` : ""}"></i>`).join("")}</span>`;
    const metChip = (t) => t ? `<span class="sar-met ${t === "บรรลุ" ? "ok" : "no"}">${t === "บรรลุ" ? "✓ บรรลุ" : "✗ ไม่บรรลุ"}</span>` : `<span class="sar-met none">ยังไม่มีผล</span>`;
    const body = (i) => {
      if (i.kind === "indicators") {
        return `<div class="sar-table"><table>
          <thead><tr><th class="c-no">ข้อ</th><th>ตัวชี้วัด</th><th class="c-n">เป้าหมายปี ${esc(m.previousYear)}</th><th class="c-n">เป้าหมายปี ${esc(m.year)}</th><th class="c-n">ผล</th><th class="c-st">เทียบเป้าหมาย</th><th class="c-n">ผลปี ${esc(m.previousYear)}</th></tr></thead>
          <tbody>${i.items.map((it) => `<tr>
            <td class="c-no">${esc(it.no)}</td><td>${esc(it.name)}</td>
            <td class="c-n muted" data-label="เป้าหมายปี ${esc(m.previousYear)}">${esc(it.prevTargetText)}</td>
            <td class="c-n" data-label="เป้าหมายปี ${esc(m.year)}">${esc(it.targetText)}</td>
            <td class="c-n" data-label="ผล"><strong>${it.resultText ? esc(it.resultText) : "—"}</strong></td>
            <td class="c-st">${metChip(it.met)}</td>
            <td class="c-n muted" data-label="ผลปี ${esc(m.previousYear)}">${esc(it.prevText)}</td></tr>`).join("")}</tbody></table></div>`;
      }
      if (i.kind === "checklist") {
        return `<ul class="sar-checks">${i.items.map((it) => `<li class="${it.result === 1 ? "yes" : it.resultText ? "no" : ""}"><span class="tick" aria-label="${esc(it.resultText || "ยังไม่ประเมิน")}"></span><span><small>${esc(it.no)}</small> ${esc(it.name)}</span></li>`).join("")}</ul>`;
      }
      const it = i.items[0];
      return `<div class="sar-rubric ${it.result ? "" : "empty"}">${it.resultText ? `<span class="sar-rubric-lv">${esc(it.resultText)}</span>` : ""}<p>${esc(it.name)}</p></div>`;
    };

    $("#sar").innerHTML = `
      <header class="sar-cover">
        <div class="sar-cover-main">
          <span class="sar-logo"><img src="assets/img/school-logo.png" width="320" height="483" alt=""></span>
          <div>
          <p class="sar-eyebrow">Self-Assessment Report · ฉบับร่าง</p>
          <h2>รายงานผลการประเมินตนเองของสถานศึกษา</h2>
          <p class="sar-school">${esc(m.school)}</p>
          <p class="sar-year">ปีการศึกษา ${esc(m.year)}</p>
          </div>
        </div>
        <dl class="sar-kpi">
          <div><dt>มาตรฐานที่ประเมินแล้ว</dt><dd>${doneStd}<small>/${m.standards.length}</small></dd></div>
          <div><dt>ประเด็นที่ประเมินแล้ว</dt><dd>${doneIss}<small>/${issues.length}</small></dd></div>
          <div><dt>หลักฐานอ้างอิง</dt><dd>${m.evidence.length}<small> รายการ</small></dd></div>
        </dl>
      </header>

      <h3 class="sar-h">สรุปผลการประเมินรายมาตรฐาน</h3>
      <div class="sar-cards">${m.standards.map((s) => `
        <div class="sar-card lv${s.level || 0}" ${scAttr(s)} role="link" tabindex="0" data-jump="sar-std-${esc(s.code)}">
          <span class="as-ov-top"><b class="stdx-badge" aria-hidden="true">${esc(s.code)}</b><span class="sar-card-no">มาตรฐานที่ ${esc(s.code)}</span></span>
          <strong class="sar-card-name">${esc(s.name)}</strong>
          <span class="sar-card-level">${levelBadge(s.level)}</span>
          ${meter(s.level)}
          <dl>
            <div><dt>ค่าเป้าหมาย</dt><dd>${esc(s.targetText || "—")}</dd></div>
            <div><dt>ผลการประเมิน</dt><dd>${esc(s.label || "—")}</dd></div>
            <div><dt>ผลปี ${esc(m.previousYear)}</dt><dd>${esc(s.prevLevelName || "—")}</dd></div>
          </dl>
        </div>`).join("")}
      </div>

      ${m.standards.map((s) => `
        <section class="sar-std" ${scAttr(s)} id="sar-std-${esc(s.code)}">
          <header class="sar-std-head">
            <span class="sar-std-no">${esc(s.code)}</span>
            <div class="sar-std-title"><small>มาตรฐานที่ ${esc(s.code)}</small><h3>${esc(s.name)}</h3></div>
            <div class="sar-std-level">${levelBadge(s.level)}${s.label ? `<small>${esc(s.label)}</small>` : ""}</div>
          </header>
          ${s.issues.map((i) => `
            <article class="sar-issue lv${i.level || 0}">
              <header>
                <span class="sar-code">${esc(i.code)}</span>
                <h4>${esc(i.name)}</h4>
                <div class="sar-issue-level">${levelBadge(i.level)}${i.committeeLevelName ? `<small>ตัดสินโดยคณะกรรมการ</small>` : i.label ? `<small>${esc(i.label)}</small>` : ""}</div>
              </header>
              ${body(i)}
              ${i.strengths || i.improve ? `<div class="sar-notes">
                ${i.strengths ? `<div class="good"><b>จุดเด่น</b><p>${esc(i.strengths)}</p></div>` : ""}
                ${i.improve ? `<div class="dev"><b>จุดที่ควรพัฒนา</b><p>${esc(i.improve)}</p></div>` : ""}
              </div>` : ""}
              <footer class="sar-ev"><span>หลักฐานอ้างอิง ${i.evidence.length} รายการ</span>${i.evidence.map((id) => `<code>${esc(id)}</code>`).join("")}</footer>
            </article>`).join("")}
        </section>`).join("")}`;
  }

  // ---------- routing ----------
  const RENDER = {
    home: renderHome, school: renderSchool, structure: renderStructure, standards: renderStandards, process: renderProcess,
    evidence: renderEvidence, projects: () => window.IQAProjects.render(), assessment: renderAssessment, reports: renderSar,
    admin: () => window.IQAAdmin && window.IQAAdmin.render(),
  };

  function route(scroll = true) {
    const name = (location.hash || "#home").slice(1);
    const page = RENDER[name] ? name : "home";
    const locked = (GATED.has(page) || page === "admin") && store.mode === "remote" && !signedIn();
    const denied = !locked && page === "admin" && !can("admin");
    $$(".page").forEach((p) => { p.hidden = p.id !== (locked ? "page-login" : denied ? "page-denied" : "page-" + page); });
    $$("#nav a").forEach((a) => a.classList.toggle("active", a.getAttribute("href") === "#" + page));
    $(".foot-nav").hidden = page === "home"; // หน้าแรกมีการ์ดทางลัดครบแล้ว เมนูท้ายเว็บจึงซ้ำ
    if (locked) {
      store.renderButton($("#gsi-page"));
    } else if (!denied) {
      RENDER[page]();
    }
    setDrawer(false);
    $$("details.nav-more, details.profile").forEach((d) => { d.open = false; });
    if (scroll) window.scrollTo(0, 0);
  }

  // ---------- ปีการศึกษา ----------
  async function refreshYears() {
    try {
      const y = await store.listYears();
      YEARS = y && y.years && y.years.length ? y : { active: M.SEED_YEAR, years: [{ year: M.SEED_YEAR }] };
      if (!YEARS.active) YEARS.active = YEARS.years[YEARS.years.length - 1].year;
    } catch (e) {
      toast("โหลดรายการปีการศึกษาไม่สำเร็จ: " + e.message, "error");
    }
    return YEARS;
  }

  // ค่าตั้งค่าของปี: ที่บันทึกไว้ หรือค่าตั้งต้นจาก data.js (เฉพาะปีตั้งต้น)
  async function loadYearConfig(year) {
    const stored = await store.getYearConfig(year);
    if (stored) return M.normalizeYear(stored);
    if (String(year) === String(M.SEED_YEAR)) return M.seedYear();
    return null;
  }

  async function showYear(year, { reloadData = true } = {}) {
    let cfg = null;
    try { cfg = await loadYearConfig(year); } catch (e) { toast("โหลดค่าตั้งค่าปี " + year + " ไม่สำเร็จ: " + e.message, "error"); }
    if (!cfg) cfg = M.normalizeYear({ academicYear: String(year), previousYear: String(Number(year) - 1) });
    setModel(cfg);
    store.setYear(AY);
    $$(".ay").forEach((el) => { el.textContent = AY; });
    $$(".py").forEach((el) => { el.textContent = PY; });
    fillEvidenceOptions();
    if (reloadData) await reload();
  }

  // คำนวณระดับด้วยค่าตั้งค่าและผลชุดอื่นชั่วคราว (ใช้ตอนสร้างปีใหม่จากผลของปีก่อน)
  function scoreWith(cfg, data) {
    const saved = { CFG };
    const savedS = { ...S };
    setModel(cfg);
    Object.assign(S, { results: data.results || {}, verdicts: data.verdicts || {} });
    try {
      const out = { issues: {}, standards: {} };
      D.standards.forEach((s) => {
        s.issues.forEach((i) => { out.issues[i.code] = issueLevel(i); });
        out.standards[s.code] = standardLevel(s);
      });
      return out;
    } finally {
      setModel(saved.CFG);
      Object.assign(S, savedS);
    }
  }

  // ข้อมูลรายงานทั้งปี (ใช้สร้างไฟล์ Excel และ Word) จากค่าตั้งค่าและผลของปีนั้น
  function reportModel(cfg, data) {
    const savedCFG = CFG;
    const savedS = { ...S };
    setModel(cfg);
    Object.assign(S, { results: data.results || {}, verdicts: data.verdicts || {}, notes: data.notes || {}, evidence: data.evidence || [] });
    const lvName = (n) => (n ? levelInfo(Number(n)).name : "");
    try {
      return {
        year: AY, previousYear: PY, school: D.school.name,
        goals: D.goals || [], strategies: D.strategies || [], evidence: S.evidence,
        standards: D.standards.map((s) => {
          const ss = standardScore(s);
          return {
            code: s.code, name: s.name, targetText: s.targetText || "", label: ss.label || "", level: ss.level, levelName: lvName(ss.level),
            prevLevelName: s.prev && s.prev.level ? lvName(s.prev.level) : "",
            issues: s.issues.map((i) => {
              const sc = issueScore(i);
              const lv = issueLevel(i);
              const n = S.notes[i.code] || {};
              let items;
              if (i.checklist) {
                items = i.checklist.map((t, k) => {
                  const v = S.results[indKey(i, t)];
                  return { no: `${i.code}.${k + 1}`, name: t.text, resultText: Number(v) === 1 ? "ปฏิบัติได้" : has(v) ? "ไม่ได้ปฏิบัติ" : "", result: has(v) ? Number(v) : "" };
                });
              } else if (i.rubric) {
                const v = S.results[indKey(i, RUBRIC)];
                items = [{ no: i.code, name: has(v) ? i.rubric[Number(v) - 1] : "ยังไม่ได้เลือกระดับ", resultText: has(v) ? `ระดับ ${v} ${lvName(v)}` : "", result: has(v) ? Number(v) : "" }];
              } else {
                items = i.indicators.map((ind, k) => {
                  const v = S.results[indKey(i, ind)];
                  const ok = metTarget(ind, v);
                  return {
                    no: String(k + 1), name: ind.name, unit: ind.unit || "%", dir: ind.dir === "min" ? "ไม่เกิน" : "ไม่น้อยกว่า",
                    target: ind.target, targetText: fmtTarget(ind),
                    prevTarget: has(ind.prevTarget) ? Number(ind.prevTarget) : "", prevTargetText: has(ind.prevTarget) ? fmtTarget({ ...ind, target: ind.prevTarget }) : "—", result: has(v) ? Number(v) : "", resultText: has(v) ? fmtInd(ind, v) : "",
                    prev: ind.prev == null ? "" : ind.prev, prevText: ind.prev == null ? "ตัวชี้วัดใหม่" : fmtInd(ind, ind.prev),
                    met: ok == null ? "" : ok ? "บรรลุ" : "ไม่บรรลุ",
                  };
                });
              }
              return {
                code: i.code, name: i.name, kind: i.checklist ? "checklist" : i.rubric ? "rubric" : "indicators", label: sc.label || "",
                computedLevelName: lvName(sc.level), committeeLevelName: lvName(S.verdicts[i.code]), level: lv, levelName: lvName(lv),
                prevLevelName: lvName(i.prevLevel), strengths: n.strengths || "", improve: n.improve || "",
                evidence: S.evidence.filter((e) => e.issue === i.code).map((e) => e.id), items,
              };
            }),
          };
        }),
      };
    } finally {
      setModel(savedCFG);
      Object.assign(S, savedS);
    }
  }

  // ให้หน้าหลังบ้านเรียกใช้
  window.IQAApp = {
    store, esc, toast, run, levelBadge, fmt, scoreWith, reportModel,
    get data() { return { results: S.results, verdicts: S.verdicts, notes: S.notes, evidence: S.evidence }; },
    get cfg() { return CFG; },
    get years() { return YEARS; },
    get year() { return AY; },
    levels: () => D.levels,
    loadYearConfig, refreshYears, showYear,
    rerender: () => route(false),
  };

  // ---------- init ----------
  async function start() {
    setModel(M.seedYear());
    renderFooter();
    fillEvidenceOptions();
    $$(".domain").forEach((el) => { el.textContent = (window.IQA_CONFIG || {}).allowedDomain || ""; });
    $(".nav-toggle").addEventListener("click", () => setDrawer(true));
    $(".nav-close").addEventListener("click", () => setDrawer(false));
    $(".nav-backdrop").addEventListener("click", () => setDrawer(false));
    // คลิกนอกเมนูย่อย หรือกด Esc ให้ปิดเมนูย่อยและเมนูข้าง
    document.addEventListener("click", (e) => {
      $$("details.nav-more[open], details.profile[open]").forEach((d) => { if (!d.contains(e.target)) d.open = false; });
    });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      $$("details.nav-more[open], details.profile[open]").forEach((d) => { d.open = false; });
      if ($("#nav").classList.contains("open")) { setDrawer(false); $(".nav-toggle").focus(); }
    });
    $("#print-sar").addEventListener("click", () => window.print());
    const jump = (e) => {
      const c = e.target.closest("[data-jump]");
      if (!c || (e.type === "keydown" && e.key !== "Enter")) return;
      const t = document.getElementById(c.dataset.jump);
      if (t && t.tagName === "DETAILS") t.open = true;
      if (t) t.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    $("#sar").addEventListener("click", jump);
    $("#assessment-list").addEventListener("click", jump);
    $("#assessment-list").addEventListener("keydown", jump);
    $("#sar").addEventListener("keydown", jump);
    $("#word-sar").addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try { await run(() => window.IQAExport.word(AY, { cfg: CFG, data: { results: S.results, verdicts: S.verdicts, notes: S.notes, evidence: S.evidence } }), "ดาวน์โหลดไฟล์ Word แล้ว"); }
      catch (err) { /* แจ้งแล้ว */ } finally { btn.disabled = false; }
    });
    initEvidence();
    initAssessment();
    window.addEventListener("hashchange", () => route());

    store.onError = (e) => toast(e.message || String(e), "error");
    if (store.onAuthChange) {
      store.onAuthChange(async (u) => {
        renderAuth();
        applyPermissions();
        if (u) toast(`ยินดีต้อนรับ ${u.name}`, "ok");
        await reload();
        route(false);
      });
    }

    applyPermissions();
    await refreshYears();
    await showYear(YEARS.active, { reloadData: false });
    route();
    try {
      await store.init();
    } catch (e) {
      toast(e.message, "error");
    }
    renderAuth();
    applyPermissions();
    await reload();
    route(false);
  }

  // กล่องที่เลื่อนข้างได้ (ตารางกว้าง เมนูหลังบ้านบนมือถือ): จางขอบด้านที่ยังมีเนื้อหาซ่อนอยู่
  const SCROLLERS = ".table-wrap, .sar-table, .adm-nav";
  function updateScrollHints() {
    document.querySelectorAll(SCROLLERS).forEach((el) => {
      const max = el.scrollWidth - el.clientWidth;
      el.classList.toggle("more-left", max > 1 && el.scrollLeft > 1);
      el.classList.toggle("more-right", max > 1 && el.scrollLeft < max - 1);
    });
  }
  let hintQueued = false;
  const queueHints = () => {
    if (hintQueued) return;
    hintQueued = true;
    requestAnimationFrame(() => { hintQueued = false; updateScrollHints(); });
  };
  document.addEventListener("scroll", queueHints, true);
  window.addEventListener("resize", queueHints);
  // ตารางถูกสร้างใหม่บ่อยและหน้าถูกซ่อน/แสดงด้วย hidden จึงตามดูทั้งสองแบบ
  new MutationObserver(queueHints).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });

  start();
})();
