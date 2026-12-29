/*
 * ระบบหลังบ้าน: 13 ขั้นตามลำดับ (ปีการศึกษา → ข้อมูลโรงเรียน → … → มาตรฐานการศึกษา → ขั้นตอน PDCA → ปฏิทิน) + เอกสาร ผู้ใช้
 * แต่ละขั้นแก้บน "ฉบับร่าง" แล้วกดบันทึกเฉพาะขั้นนั้น (ดึงค่าล่าสุดจากฐานข้อมูล แทนเฉพาะส่วนนั้น แล้วบันทึกทั้งก้อน)
 */
(function () {
  "use strict";

  const M = window.IQAModel;
  const app = () => window.IQAApp;
  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const has = (v) => v !== "" && v != null && !isNaN(v);
  const LEVEL_NAMES = { 5: "ยอดเยี่ยม", 4: "ดีเลิศ", 3: "ดี", 2: "ปานกลาง", 1: "กำลังพัฒนา" };
  const METHODS = {
    percent: "ค่าร้อยละเฉลี่ยของตัวชี้วัด เทียบเกณฑ์",
    achievement: "ร้อยละความสำเร็จเทียบกับค่าเป้าหมาย",
    checklist: "นับข้อที่ปฏิบัติได้ / เลือกระดับตาม rubric แล้วรวมคะแนน",
  };
  const UNITS = ["%", "คน", "ผลงาน", "รางวัล", "ครั้ง/ปี", "ทุน", "เครือข่าย", "ชิ้น", "เรื่อง"];

  const st = { asView: "groups", asG: 0, asS: 0, asU: 0, asB: 0, sub: "std", tab: "years", users: null, staff: null, year: null, draft: null, saved: "", errors: [], std: 0, open: new Set(["iss-0-0"]), bound: false };

  // ---------------------------------------------------------------- helpers
  const isDirty = () => Boolean(st.draft) && JSON.stringify(st.draft) !== st.saved;
  const parts = (path) => path.split(".").map((k) => (/^\d+$/.test(k) ? Number(k) : k));
  function getPath(obj, path) { return parts(path).reduce((o, k) => (o == null ? o : o[k]), obj); }
  function setPath(obj, path, value) {
    const ks = parts(path);
    let o = obj;
    ks.slice(0, -1).forEach((k, i) => {
      if (o[k] == null || typeof o[k] !== "object") o[k] = typeof ks[i + 1] === "number" ? [] : {};
      o = o[k];
    });
    o[ks[ks.length - 1]] = value;
  }
  function nextCode(list, prefix = "") {
    const n = list.reduce((m, x) => Math.max(m, parseInt(String(x.code || "").split(".").pop(), 10) || 0), 0) + 1;
    return prefix ? `${prefix}.${n}` : String(n);
  }
  const levelOptions = (v, empty = "—") => `<option value="">${empty}</option>` +
    [5, 4, 3, 2, 1].map((l) => `<option value="${l}" ${Number(v) === l ? "selected" : ""}>${l} ${LEVEL_NAMES[l]}</option>`).join("");

  // ---------------------------------------------------------------- ขั้นที่เปิดอยู่
  const curPaths = () => (M.sectionOf(st.tab) || { paths: [] }).paths;
  const curDirty = () => M.sectionDirty(st.draft, st.saved, curPaths());
  const restoreSection = () => { st.draft = M.mergeSection(st.draft, JSON.parse(st.saved), curPaths()); st.errors = []; };

  function markDirty() {
    const d = curDirty();
    const bar = $("#adm-dirty");
    if (bar) bar.hidden = !d;
    const tag = $("#adm-tab-tag");
    if (tag) { tag.textContent = d ? "ยังไม่บันทึก" : tag.dataset.label; tag.className = "step-tag " + (d ? "warn" : tag.dataset.cls); }
  }

  async function edit(year) {
    year = String(year);
    let cfg = null;
    try { cfg = await app().loadYearConfig(year); } catch (e) { app().toast(e.message, "error"); }
    if (!cfg) cfg = M.normalizeYear({ academicYear: year, previousYear: String(Number(year) - 1) });
    st.year = year;
    st.std = 0;
    st.open = new Set(["iss-0-0"]);
    st.draft = cfg;
    st.saved = JSON.stringify(cfg);
    st.errors = [];
  }

  // ออกจากขั้นที่ยังไม่บันทึก: ถามก่อน แล้วคืนค่าเฉพาะขั้นนั้น
  function confirmDiscard() {
    if (!curDirty()) return true;
    if (!confirm(`ขั้น "${title(st.tab)}" มีการแก้ไขที่ยังไม่บันทึก ต้องการทิ้งการแก้ไขหรือไม่?`)) return false;
    restoreSection();
    return true;
  }

  // ---------------------------------------------------------------- validation
  // ตรวจเฉพาะขั้นที่บันทึก (key = คีย์ของขั้นใน M.SECTIONS; ไม่ระบุ = ทุกขั้น)
  function validate(cfg, key) {
    const errs = [];
    const on = (k) => !key || key === k;
    if (!/^\d{4}$/.test(cfg.academicYear)) errs.push("ปีการศึกษาต้องเป็นตัวเลข 4 หลัก");
    const seenStd = new Set();
    const seenIssue = new Set();
    const lines = (list, noun) => list.forEach((g, k) => { if (!String(g.text || "").trim()) errs.push(`${noun}ลำดับที่ ${k + 1}: ยังไม่ได้กรอกข้อความ`); });
    if (on("missions")) lines(cfg.profile.missions, "พันธกิจ");
    if (on("goals")) lines(cfg.goals, "เป้าหมาย");
    if (on("tasks")) lines(cfg.profile.tasks, "ภารกิจ");
    if (on("schoolInfo") && !String(cfg.schoolInfo.name || "").trim()) errs.push("ยังไม่ได้กรอกชื่อโรงเรียน");
    if (on("pdca")) {
      const seen = new Set();
      cfg.pdca.forEach((p, k) => {
        const w = `ขั้นตอนลำดับที่ ${k + 1}`;
        if (!(p.step > 0)) errs.push(`${w}: เลขขั้นต้องเป็นตัวเลขมากกว่า 0`);
        else if (seen.has(p.step)) errs.push(`${w}: เลขขั้น ${p.step} ซ้ำ`);
        seen.add(p.step);
        if (!String(p.title || "").trim()) errs.push(`${w}: ยังไม่ได้กรอกชื่อขั้นตอน`);
      });
    }
    if (on("calendar")) cfg.calendar.forEach((c, k) => {
      if (!String(c.period || "").trim()) errs.push(`ปฏิทินลำดับที่ ${k + 1}: ยังไม่ได้กรอกช่วงเวลา`);
      if (!String(c.activity || "").trim()) errs.push(`ปฏิทินลำดับที่ ${k + 1}: ยังไม่ได้กรอกกิจกรรม`);
    });
    if (on("adminStructure")) {
      const a = cfg.adminStructure;
      if (!String(a.head || "").trim()) errs.push("ยังไม่ได้กรอกตำแหน่งผู้บริหารสูงสุด");
      a.groups.forEach((g, k) => {
        if (!String(g.name || "").trim()) errs.push(`กลุ่มบริหารลำดับที่ ${k + 1}: ยังไม่ได้กรอกชื่อกลุ่ม`);
        g.sections.forEach((x, j) => {
          if (!String(x.name || "").trim()) errs.push(`กลุ่มบริหารลำดับที่ ${k + 1} กลุ่มงานที่ ${j + 1}: ยังไม่ได้กรอกชื่อกลุ่มงาน`);
          x.units.forEach((u, n) => {
            const where = `กลุ่มบริหารลำดับที่ ${k + 1} กลุ่มงานที่ ${j + 1} งานหลักที่ ${n + 1}`;
            if (!String(u.name || "").trim()) errs.push(`${where}: ยังไม่ได้กรอกชื่องานหลัก`);
            u.subs.forEach((s, m) => {
              if (!String(s.name || "").trim()) errs.push(`${where} งานย่อยที่ ${m + 1}: ยังไม่ได้กรอกชื่องานย่อย`);
              s.activities.forEach((t, q) => { if (!String(t || "").trim()) errs.push(`${where} งานย่อยที่ ${m + 1} กิจกรรมที่ ${q + 1}: ยังไม่ได้กรอกชื่อกิจกรรม`); });
            });
          });
        });
      });
    }
    if (on("committees")) cfg.committees.forEach((c, k) => {
      if (!String(c.name || "").trim()) errs.push(`การแต่งตั้งลำดับที่ ${k + 1}: ยังไม่ได้กรอกชื่อคณะ/งาน`);
      const seen = new Set();
      c.members.forEach((m, j) => {
        if (!m.staffId) errs.push(`การแต่งตั้งลำดับที่ ${k + 1} คนที่ ${j + 1}: ยังไม่ได้เลือกรายชื่อ`);
        else if (seen.has(m.staffId)) errs.push(`การแต่งตั้งลำดับที่ ${k + 1} คนที่ ${j + 1}: รายชื่อซ้ำในคณะเดียวกัน`);
        seen.add(m.staffId);
      });
    });
    if (on("strategies")) cfg.strategies.forEach((s, k) => { if (!String(s.name || "").trim()) errs.push(`กลยุทธ์ลำดับที่ ${k + 1}: ยังไม่ได้กรอกชื่อกลยุทธ์`); });
    if (on("documents")) (cfg.documents || []).forEach((d, k) => {
      if (!String(d.title || "").trim()) errs.push(`เอกสารลำดับที่ ${k + 1}: ยังไม่ได้กรอกชื่อเอกสาร`);
      if (!/^https:\/\/\S+$/i.test(String(d.url || "").trim())) errs.push(`เอกสารลำดับที่ ${k + 1}: ลิงก์ต้องขึ้นต้นด้วย https://`);
    });
    if (on("standards")) cfg.standards.forEach((s, si) => {
      const where = `มาตรฐานลำดับที่ ${si + 1}${s.code ? ` (มาตรฐานที่ ${s.code})` : ""}`;
      if (!/^\d+$/.test(String(s.code || ""))) errs.push(`${where}: รหัสมาตรฐานต้องเป็นตัวเลข`);
      else if (seenStd.has(s.code)) errs.push(`${where}: รหัสมาตรฐานซ้ำ`);
      seenStd.add(s.code);
      if (!String(s.name || "").trim()) errs.push(`${where}: ยังไม่ได้กรอกชื่อมาตรฐาน`);
      const bands = (s.method === "checklist" ? s.scoreBands : s.bands) || [];
      const mins = bands.filter((b) => b.level > 1).map((b) => Number(b.min));
      if (mins.some((m) => !isFinite(m)) || mins.some((m, i) => i > 0 && m >= mins[i - 1])) errs.push(`${where}: เกณฑ์ระดับคุณภาพต้องเป็นตัวเลขและลดหลั่นจากยอดเยี่ยมลงไป`);
      s.issues.forEach((i, ii) => {
        const iw = `${where} ประเด็นลำดับที่ ${ii + 1}${i.code ? ` (${i.code})` : ""}`;
        if (!/^\d+(\.\d+){1,2}$/.test(String(i.code || ""))) errs.push(`${iw}: รหัสประเด็นต้องอยู่ในรูป 1.1 หรือ 1.1.1`);
        else if (seenIssue.has(i.code)) errs.push(`${iw}: รหัสประเด็นซ้ำ`);
        seenIssue.add(i.code);
        if (!String(i.name || "").trim()) errs.push(`${iw}: ยังไม่ได้กรอกชื่อประเด็น`);
        if (i.indicators) {
          if (!i.indicators.length) errs.push(`${iw}: ยังไม่มีตัวชี้วัด`);
          i.indicators.forEach((ind, k) => {
            if (!String(ind.name || "").trim()) errs.push(`${iw} ตัวชี้วัดที่ ${k + 1}: ยังไม่ได้กรอกชื่อ`);
            if (!has(ind.target) || Number(ind.target) <= 0) errs.push(`${iw} ตัวชี้วัดที่ ${k + 1}: ค่าเป้าหมายต้องเป็นตัวเลขมากกว่า 0`);
          });
        } else if (i.checklist) {
          if (!i.checklist.length) errs.push(`${iw}: ยังไม่มีรายการประเมิน`);
          i.checklist.forEach((c, k) => { if (!String(c.text || "").trim()) errs.push(`${iw} รายการที่ ${k + 1}: ยังไม่ได้กรอกข้อความ`); });
        } else if (i.rubric) {
          i.rubric.forEach((t, k) => { if (!String(t || "").trim()) errs.push(`${iw}: ยังไม่ได้กรอกคำอธิบายระดับ ${k + 1}`); });
        } else {
          errs.push(`${iw}: ยังไม่ได้กำหนดตัวชี้วัด`);
        }
      });
    });
    return errs;
  }

  // ---------------------------------------------------------------- templates
  function newIssue(std) {
    const code = nextCode(std.issues, std.code);
    if (std.method === "checklist") return { code, name: "", prevLevel: null, checklist: [] };
    return { code, name: "", prevLevel: null, indicators: [] };
  }
  const TEMPLATES = {
    goal: (list) => ({ id: "g" + M.uid(), code: nextCode(list), text: "" }),
    mission: (list) => ({ id: "m" + M.uid(), code: nextCode(list), text: "" }),
    task: (list) => ({ id: "t" + M.uid(), code: nextCode(list), text: "" }),
    strategy: (list) => ({ id: "s" + M.uid(), code: nextCode(list), name: "", goals: [], standards: [] }),
    standard: (list) => ({
      code: nextCode(list), name: "", method: "percent", bands: M.clone(M.DEFAULT_BANDS),
      targetText: "ยอดเยี่ยม", model: "", focus: "", criteria: "", prev: null, review: null, issues: [],
    }),
    indicator: () => ({ id: M.uid(), name: "", target: null, prevTarget: null, prev: null, unit: "%", dir: "max" }),
    check: () => ({ id: M.uid(), text: "" }),
    doc: () => ({ id: "d" + M.uid(), title: "", category: "ประกาศ", url: "", note: "" }),
    adminGroup: () => ({ name: "", sections: [] }),
    adminUnit: () => ({ name: "", subs: [] }),
    adminSub: () => ({ name: "", activities: [] }),
    adminAct: () => "",
    pdcaStep: (list) => ({ step: list.reduce((m, p) => Math.max(m, Number(p.step) || 0), 0) + 1, phase: "A", title: "", tasks: [], owner: "", output: "" }),
    calItem: () => ({ period: "", months: [1, 1], steps: [], activity: "" }),
    adminSection: () => ({ name: "", units: [] }),
    committee: () => ({ id: "c" + M.uid(), name: "", work: "", duties: [], members: [] }),
    member: () => ({ staffId: "", role: "กรรมการ" }),
  };

  // ---------------------------------------------------------------- render
  // คำอธิบายใต้หัวข้อของแต่ละขั้น (ชื่อขั้นและลำดับมาจาก M.SECTIONS)
  const DESC = {
    years: "เพิ่มปีการศึกษา กำหนดปีปัจจุบันของเว็บไซต์ และจัดการข้อมูลสำรอง",
    schoolInfo: "ชื่อโรงเรียนและช่องทางติดต่อ แสดงที่หน้าแรก ท้ายเว็บ หน้าข้อมูลโรงเรียน และรายงาน",
    pdca: "ขั้นตอนการประกันคุณภาพภายในตามวงจร PDCA แสดงในวงจรหน้าแรกและหน้ากระบวนการ",
    calendar: "ช่วงเวลาและกิจกรรมของแต่ละขั้นตอน ใช้บอกว่าเดือนปัจจุบันอยู่ขั้นไหนในหน้าแรกและหน้ากระบวนการ",
    schoolIdentity: "เอกลักษณ์ของโรงเรียน: ความโดดเด่นของสถานศึกษาที่แตกต่างจากที่อื่น",
    studentIdentity: "อัตลักษณ์ของผู้เรียน: คุณลักษณะของนักเรียนที่โรงเรียนมุ่งพัฒนาให้เกิดขึ้น",
    vision: "ภาพความสำเร็จที่โรงเรียนมุ่งไปให้ถึงในอนาคต",
    missions: "สิ่งที่โรงเรียนต้องทำเพื่อให้บรรลุวิสัยทัศน์ เรียงเป็นข้อ",
    goals: "อุดมการณ์และเป้าหมายการพัฒนาของโรงเรียน ใช้เชื่อมโยงกับกลยุทธ์",
    tasks: "ภารกิจของโรงเรียน เรียงเป็นข้อ",
    strategies: "กลยุทธ์ของโรงเรียน และมาตรฐาน/เป้าหมายที่แต่ละกลยุทธ์ขับเคลื่อน",
    adminStructure: "ผังโครงสร้างการบริหารโรงเรียนที่แสดงในหน้าโครงสร้าง: ผู้บริหาร คณะกรรมการ ภาคีเครือข่าย กลุ่มบริหาร กลุ่มงาน งานหลัก งานย่อย และกิจกรรม",
    standards: "มาตรฐาน ประเด็นพิจารณา ตัวชี้วัด และค่าเป้าหมาย ตามประกาศของโรงเรียน",
    documents: "ลิงก์เอกสารให้ครูเปิดหรือดาวน์โหลดจากหน้าแรก เช่น ประกาศ คำสั่ง แบบฟอร์ม คู่มือ",
    committees: "คำสั่งแต่งตั้งข้าราชการครูและบุคลากรทางการศึกษาปฏิบัติหน้าที่ของปีการศึกษา แต่ละรายการผูกกับงานในโครงสร้างการบริหาร มีรายชื่อพร้อมตำแหน่งในคณะ และข้อ \"มีหน้าที่\" ดาวน์โหลดเป็นไฟล์ Word ตามรูปแบบคำสั่งได้ ชื่อคณะและหน้าที่แสดงในตารางบทบาทหน้าที่ของหน้าโครงสร้าง รายชื่อเห็นเฉพาะในหลังบ้าน",
    staff: "รายชื่อครูและบุคลากรของโรงเรียน ใช้แต่งตั้งการปฏิบัติหน้าที่ เห็นได้เฉพาะผู้ดูแลระบบ ไม่ผูกกับปีการศึกษา",
    users: "กำหนดบทบาทของครูแต่ละคน และระงับบัญชีที่ไม่ใช้งาน มีผลทันทีโดยไม่ขึ้นกับปีการศึกษา",
  };
  const title = (k) => (k === "users" ? "ผู้ใช้และสิทธิ์" : k === "staff" ? "ข้อมูลบุคลากร" : M.sectionOf(k).title);
  const STATUS = { saved: ["✓ บันทึกแล้ว", "ok"], empty: ["ยังไม่กรอก", "muted"], default: ["ค่าตั้งต้น", "muted"] };
  const ROLES = ["admin", "evaluator", "teacher", "viewer"];
  // แท็บผู้ใช้มีเฉพาะเมื่อเชื่อมเซิร์ฟเวอร์ (โหมดทดลองในเบราว์เซอร์ไม่มีบัญชีผู้ใช้)
  const hasUsers = () => app().store.mode === "remote" && typeof app().store.listUsers === "function";
  const DOC_CATS = ["ประกาศ", "คำสั่ง", "แบบฟอร์ม", "คู่มือ", "รายงาน", "แผน"];
  const itemCount = (i) => (i.indicators ? i.indicators.length : i.checklist ? i.checklist.length : i.rubric ? 1 : 0);
  const itemWord = (s) => (s.method === "checklist" ? "รายการ" : "ตัวชี้วัด");
  const fmtN = (v) => Number(v).toLocaleString("th-TH", { maximumFractionDigits: 2 });

  function render() {
    const root = $("#admin-app");
    if (!root) return;
    bind(root);
    if (!st.draft || st.year == null) {
      root.innerHTML = `<p class="hint">กำลังโหลด…</p>`;
      edit(app().year).then(render);
      return;
    }
    const Y = app().years;
    const yInfo = Y.years.find((y) => y.year === st.year);
    const yearSaved = Boolean(yInfo && yInfo.updatedAt);
    const savedCfg = JSON.parse(st.saved);
    const NAV_ICONS = {
      documents: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></svg>',
      committees: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="7" r="3"/><circle cx="5" cy="10" r="2"/><circle cx="19" cy="10" r="2"/><path d="M7 20a5 5 0 0 1 10 0M1.5 18a3.5 3.5 0 0 1 5-3M22.5 18a3.5 3.5 0 0 0-5-3"/></svg>',
      staff: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="11" r="2.5"/><path d="M5.5 17a3.5 3.5 0 0 1 7 0M15 9h3M15 13h3"/></svg>',
      users: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/></svg>',
    };
    const navBtn = (key, no, tag) => {
      const cur = st.tab === key;
      const [label, cls] = tag || ["", ""];
      const shown = cur && curDirty() ? ["ยังไม่บันทึก", "warn"] : [label, cls];
      return `<button type="button" role="tab" class="adm-nav-item ${cur ? "on" : ""}" aria-selected="${cur}" data-act="tab" data-tab="${key}">
        <span>${no || NAV_ICONS[key] ? `<b class="step-no">${no || NAV_ICONS[key]}</b>` : ""}${esc(title(key))}</span>
        ${label ? `<small class="step-tag ${shown[1]}" ${cur ? `id="adm-tab-tag"` : ""} data-label="${label}" data-cls="${cls}">${shown[0]}</small>` : ""}</button>`;
    };
    const GROUPS = { 1: "การตั้งค่า", 3: "กำหนดทิศทางการบริหาร", 11: "กำหนดมาตรฐาน", 12: "กระบวนการประกันคุณภาพ" };
    const steps = M.SECTIONS.filter((x) => x.no).map((x) => (GROUPS[x.no] ? `<p class="adm-nav-sep">${GROUPS[x.no]}</p>` : "")
      + navBtn(x.key, x.no, STATUS[M.sectionStatus(savedCfg, x.key, yearSaved)])
      + (x.key === "adminStructure" ? `<div class="adm-nav-subs">${AS_VIEWS.map(([k, t]) => {
        const on = st.tab === "adminStructure" && st.asView === k;
        return `<button type="button" class="adm-nav-sub ${on ? "on" : ""}" ${on ? `aria-current="page"` : ""} data-act="as-view" data-view="${k}">${t}</button>`;
      }).join("")}</div>` : "")).join("");
    const others = navBtn("documents", null, STATUS[M.sectionStatus(savedCfg, "documents", yearSaved)])
      + (hasUsers() ? navBtn("users", null, null) : "");
    const numbered = M.SECTIONS.filter((x) => x.no);
    const nSaved = numbered.filter((x) => M.sectionStatus(savedCfg, x.key, yearSaved) === "saved").length;
    const pSaved = Math.round((nSaved / numbered.length) * 100);
    const editing = !["years", "users", "staff"].includes(st.tab);
    const desc = DESC[st.tab];
    root.innerHTML = `
      <div class="adm">
        <aside class="adm-side">
          <label class="adm-side-year">
            <span>ปีการศึกษาที่แก้ไข</span>
            <select data-act="edit-year">${Y.years.map((y) => `<option value="${esc(y.year)}" ${y.year === st.year ? "selected" : ""}>${esc(y.year)}</option>`).join("")}</select>
            <small>${st.year === Y.active ? "เป็นปีปัจจุบันของเว็บไซต์" : "ไม่ใช่ปีปัจจุบันของเว็บไซต์"}</small>
          </label>
          <div class="adm-prog"><span>บันทึกแล้ว <b>${nSaved}</b>/${numbered.length} ขั้นตอน</span>
            <div class="ev-bar" role="progressbar" aria-label="ขั้นตอนที่บันทึกแล้ว" aria-valuemin="0" aria-valuemax="${numbered.length}" aria-valuenow="${nSaved}"><i style="width:${pSaved}%"></i></div></div>
          <nav class="adm-nav" role="tablist" aria-label="ขั้นตอนของหลังบ้าน">${steps}${hasUsers() ? `<p class="adm-nav-sep">ข้อมูลบุคลากร</p>${navBtn("staff", null, null)}<p class="adm-nav-sep">แต่งตั้งการปฏิบัติหน้าที่</p>${navBtn("committees", null, STATUS[M.sectionStatus(savedCfg, "committees", yearSaved)])}` : ""}<p class="adm-nav-sep">อื่น ๆ</p>${others}</nav>
        </aside>

        <section class="adm-main">
          <header class="adm-head">
            <div class="adm-head-text"><h2>${M.sectionOf(st.tab) && M.sectionOf(st.tab).no ? `<b class="adm-head-no" aria-hidden="true">${M.sectionOf(st.tab).no}</b><span class="sr-only">${M.sectionOf(st.tab).no}. </span>` : ""}${esc(title(st.tab))}</h2><p>${desc}</p></div>
            ${editing ? `<div class="adm-head-actions">
              <span class="adm-dirty" id="adm-dirty" ${curDirty() ? "" : "hidden"}>ยังไม่บันทึก</span>
              <button type="button" class="btn" data-act="discard">ยกเลิกการแก้ไข</button>
              <button type="button" class="btn primary" data-act="save">บันทึก${esc(title(st.tab))}</button>
            </div>` : ""}
          </header>
          ${st.errors.length ? `<div class="adm-errors" role="alert"><strong>ยังบันทึกไม่ได้ ต้องแก้ ${st.errors.length} รายการ</strong><ul>${st.errors.slice(0, 10).map((e) => `<li>${esc(e)}</li>`).join("")}${st.errors.length > 10 ? `<li>และอีก ${st.errors.length - 10} รายการ</li>` : ""}</ul></div>` : ""}
          <div class="adm-body">${({
            years: renderYears, schoolInfo: renderSchoolInfo, pdca: renderPdca, calendar: renderCalendar,
            schoolIdentity: () => renderText("profile.schoolIdentity", "เช่น แหล่งเรียนรู้ด้านวิทยาศาสตร์"),
            studentIdentity: () => renderText("profile.studentIdentity", "เช่น มีภูมิรู้ ภูมิธรรม และภูมิฐาน"),
            vision: () => renderText("profile.vision", "ข้อความวิสัยทัศน์ของโรงเรียน"),
            missions: () => renderList("profile.missions", "mission", "พันธกิจ"),
            goals: () => renderList("goals", "goal", "เป้าหมาย"),
            tasks: () => renderList("profile.tasks", "task", "ภารกิจ"),
            strategies: renderStrategies, adminStructure: renderAdminStructure, standards: renderStandards, documents: renderDocuments, users: renderUsers, staff: renderStaff, committees: renderCommittees,
          })[st.tab]()}</div>
        </section>
      </div>
      <datalist id="adm-units">${UNITS.map((u) => `<option value="${esc(u)}">`).join("")}</datalist>
      <datalist id="adm-doc-cats">${DOC_CATS.map((u) => `<option value="${esc(u)}">`).join("")}</datalist>`;
    root.querySelectorAll("textarea").forEach(autosize);
    // ทำเครื่องหมายช่องบังคับ (ตรงกับ validate()) ให้ CSS ระบายสีเมื่อยังว่าง
    root.querySelectorAll("[data-bind], input[required]").forEach((el) => {
      if (!el.required && !REQUIRED.test(el.dataset.bind)) return;
      el.dataset.req = "";
      if (!el.placeholder) el.placeholder = " "; // ให้ :placeholder-shown ทำงาน
    });
  }
  const REQUIRED = /^(goals\.\d+\.text|strategies\.\d+\.name|documents\.\d+\.(title|url)|schoolInfo\.name|pdca\.\d+\.(step|title)|calendar\.\d+\.(period|activity)|adminStructure\.head|adminStructure\.groups\.\d+\.(name|sections\.\d+\.(name|units\.\d+\.(name|subs\.\d+\.(name|activities\.\d+))))|committees\.\d+\.name|standards\.\d+\.(code|name)|standards\.\d+\.(bands|scoreBands)\.\d+\.min|standards\.\d+\.issues\.\d+\.(code|name)|.*\.indicators\.\d+\.(name|target)|.*\.checklist\.\d+\.text|.*\.rubric\.\d+)$/;

  // ให้ช่องข้อความสูงพอดีกับเนื้อหา อ่านได้ครบโดยไม่ต้องเลื่อนในช่อง
  function autosize(t) {
    if (!t.offsetParent) return;
    t.rows = 1;
    t.style.height = "auto";
    t.style.height = t.scrollHeight + 2 + "px";
  }

  const card = (title, body, { meta = "", tools = "", cls = "" } = {}) => `
    <section class="adm-card ${cls}">
      <header class="adm-card-h"><h3>${title}${meta ? ` <small>${meta}</small>` : ""}</h3>${tools ? `<div class="adm-card-tools">${tools}</div>` : ""}</header>
      ${body}
    </section>`;

  // ไอคอนปุ่มเลื่อน/ลบ — มีข้อความกำกับสำหรับโปรแกรมอ่านหน้าจอ
  const rowTools = (list, k, n, what = "") => `<span class="adm-tools">
      <button type="button" class="icon-btn" data-act="up" data-list="${list}" data-index="${k}" ${k === 0 ? "disabled" : ""} aria-label="เลื่อน${what}ขึ้น" title="เลื่อนขึ้น">↑</button>
      <button type="button" class="icon-btn" data-act="down" data-list="${list}" data-index="${k}" ${k === n - 1 ? "disabled" : ""} aria-label="เลื่อน${what}ลง" title="เลื่อนลง">↓</button>
      <button type="button" class="icon-btn danger" data-act="remove" data-list="${list}" data-index="${k}" aria-label="ลบ${what}" title="ลบ">✕</button></span>`;

  // ---------- ปีการศึกษา
  function renderYears() {
    const Y = app().years;
    const last = Y.years[Y.years.length - 1].year;
    const list = Y.years.slice().reverse().map((y) => {
      const active = y.year === Y.active;
      const saved = Boolean(y.updatedAt);
      return `<li class="year-item ${active ? "is-active" : ""} ${y.year === st.year ? "is-editing" : ""}">
        <span class="year-num">${esc(y.year)}</span>
        <div class="year-meta">
          <div class="year-tags">${active ? `<span class="tag tag-active">ปีปัจจุบัน</span>` : ""}${y.year === st.year ? `<span class="tag">กำลังแก้ไข</span>` : ""}${saved ? "" : `<span class="tag tag-muted">ค่าตั้งต้น ยังไม่บันทึก</span>`}</div>
          <small>${saved ? `แก้ไขล่าสุด ${esc(new Date(y.updatedAt).toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" }))}${y.updatedBy ? ` โดย ${esc(y.updatedBy)}` : ""}` : `ใช้ค่าตามประกาศของโรงเรียน กด "บันทึกปีการศึกษา ${esc(y.year)}" เพื่อเก็บลงระบบ`}</small>
        </div>
        <div class="year-acts">
          ${saved ? "" : `<button type="button" class="btn small primary" data-act="save-year" data-year="${esc(y.year)}">บันทึกปีการศึกษา ${esc(y.year)}</button>`}
          <button type="button" class="btn small" data-act="goto-edit" data-year="${esc(y.year)}">แก้ไข</button>
          ${active ? "" : `<button type="button" class="btn small" data-act="activate" data-year="${esc(y.year)}" ${saved ? "" : "disabled title=\"บันทึกปีนี้ก่อน\""}>ตั้งเป็นปีปัจจุบัน</button>
          <button type="button" class="icon-btn danger" data-act="delete-year" data-year="${esc(y.year)}" aria-label="ลบปีการศึกษา ${esc(y.year)}" title="ลบ">✕</button>`}
        </div>
      </li>`;
    }).join("");

    return `<div class="adm-cols">
      <div class="adm-stack">
        ${card("ปีการศึกษาในระบบ", `<ul class="year-list">${list}</ul>
          <p class="hint">ปีปัจจุบันคือปีที่เว็บไซต์แสดงเป็นค่าเริ่มต้น ผู้ใช้เลือกดูปีอื่นได้จากแถบด้านบน</p>`)}
      </div>
      <div class="adm-stack">
        <form class="adm-card" data-form="newyear">
          <header class="adm-card-h"><h3>เพิ่มปีการศึกษา</h3></header>
          <div class="field-grid two">
            <label class="field">ปีการศึกษา (พ.ศ.)<input name="year" inputmode="numeric" pattern="\\d{4}" maxlength="4" required placeholder="${esc(String(Number(last) + 1))}"></label>
            <label class="field">คัดลอกค่าตั้งค่าจาก
              <select name="from"><option value="">เริ่มต้นจากว่าง</option>${Y.years.map((y) => `<option value="${esc(y.year)}" ${y.year === last ? "selected" : ""}>ปีการศึกษา ${esc(y.year)}</option>`).join("")}</select></label>
          </div>
          <label class="check"><input type="checkbox" name="useResults" checked>
            <span>ใช้ผลการประเมินของปีต้นทางเป็น "ผลปีก่อน" ของปีใหม่ <small class="hint">(เฉพาะเมื่อปีต้นทางเป็นปีก่อนหน้า เช่น สร้าง 2570 จาก 2569)</small></span></label>
          <div class="adm-card-foot"><button class="btn primary" type="submit">สร้างปีการศึกษา</button></div>
        </form>

        ${card("เครื่องมือข้อมูล", `
          <div class="tool-row">
            <span class="tool-ic" aria-hidden="true"><svg class="icon"><use href="#i-file-text"/></svg></span><div><strong>ดาวน์โหลดข้อมูลและรายงานปี ${esc(st.year)}</strong><small>Excel: มาตรฐาน ตัวชี้วัด ค่าเป้าหมาย ผลการประเมิน หลักฐาน เป้าหมาย และกลยุทธ์ แยกแท็บ · Word: ร่างรายงาน SAR ฟอนต์ TH Sarabun New</small></div>
            <div class="tool-btns">
              <button type="button" class="btn small primary" data-act="dl-excel">Excel</button>
              <button type="button" class="btn small primary" data-act="dl-word">Word (SAR)</button>
            </div>
          </div>
          <div class="tool-row">
            <span class="tool-ic" aria-hidden="true"><svg class="icon"><use href="#i-settings"/></svg></span><div><strong>ค่าตั้งค่าปี ${esc(st.year)}</strong><small>ส่งออกเป็นไฟล์ หรือนำเข้าแทนค่าตั้งค่าทั้งปี (นำเข้าแล้วบันทึกทันที)</small></div>
            <div class="tool-btns">
              <button type="button" class="btn small" data-act="export">ส่งออก JSON</button>
              <label class="btn small file-btn">นำเข้า JSON<input type="file" accept="application/json" data-act="import" hidden></label>
            </div>
          </div>
          <div class="tool-row">
            <span class="tool-ic" aria-hidden="true"><svg class="icon"><use href="#i-shield-check"/></svg></span><div><strong>สำรองข้อมูลทั้งหมด</strong><small>ค่าตั้งค่า ผลการประเมิน ระดับที่ตัดสิน บันทึก และรายการหลักฐาน ในไฟล์เดียว</small></div>
            <div class="tool-btns">
              <select id="backup-year" aria-label="ปีการศึกษาที่จะสำรอง"><option value="">ทุกปีการศึกษา</option>${Y.years.map((y) => `<option value="${esc(y.year)}">ปี ${esc(y.year)}</option>`).join("")}</select>
              <button type="button" class="btn small primary" data-act="backup">ดาวน์โหลด</button>
            </div>
          </div>`)}
      </div>
    </div>`;
  }

  // ---------- ขั้นข้อความเดียว (เอกลักษณ์ อัตลักษณ์ วิสัยทัศน์)
  function renderText(path, placeholder) {
    return card(`${esc(title(st.tab))} ปีการศึกษา ${esc(st.year)}`, `
      <label class="field full"><span class="sr-only">${esc(title(st.tab))}</span>
        <textarea rows="3" data-bind="${path}" placeholder="${esc(placeholder)}">${esc(M.getPath(st.draft, path))}</textarea></label>`);
  }

  // ---------- ขั้นรายการเรียงข้อ (พันธกิจ อุดมการณ์และเป้าหมาย ภารกิจ)
  function renderList(path, kind, noun) {
    const g = M.getPath(st.draft, path);
    return card(`${esc(title(st.tab))} ปีการศึกษา ${esc(st.year)}`, `
      <ol class="num-list">${g.map((x, k) => `<li class="num-item">
        <input class="num-badge" data-bind="${path}.${k}.code" value="${esc(x.code)}" aria-label="ข้อที่">
        <textarea rows="2" data-bind="${path}.${k}.text" aria-label="ข้อความ${noun}" placeholder="ข้อความ${noun}">${esc(x.text)}</textarea>
        ${rowTools(path, k, g.length, noun)}</li>`).join("") || `<li class="empty">ยังไม่มี${noun}</li>`}</ol>
      <button type="button" class="btn add-btn" data-act="add" data-list="${path}" data-kind="${kind}">+ เพิ่ม${noun}</button>`,
    { meta: `${g.length} ข้อ` });
  }

  // ---------- กลยุทธ์
  function renderStrategies() {
    const ss = st.draft.strategies;
    const goals = st.draft.goals;
    const stds = st.draft.standards;
    return `<div class="adm-stack">${ss.map((x, k) => `
      <article class="adm-card strat">
        <div class="num-item">
          <input class="num-badge" data-bind="strategies.${k}.code" value="${esc(x.code)}" aria-label="กลยุทธ์ที่">
          <textarea rows="2" data-bind="strategies.${k}.name" aria-label="ชื่อกลยุทธ์" placeholder="ชื่อกลยุทธ์">${esc(x.name)}</textarea>
          ${rowTools("strategies", k, ss.length, "กลยุทธ์")}
        </div>
        <div class="strat-links">
          <div><h4>มาตรฐานที่ขับเคลื่อน</h4><div class="pills">${stds.map((s) => `<label class="pill"><input type="checkbox" data-toggle="strategies.${k}.standards" value="${esc(s.code)}" ${x.standards.includes(s.code) ? "checked" : ""}> มาตรฐานที่ ${esc(s.code)}</label>`).join("") || `<span class="hint">ยังไม่มีมาตรฐาน</span>`}</div></div>
          <div><h4>เป้าหมายที่เกี่ยวข้อง</h4><div class="pills">${goals.map((g) => `<label class="pill" title="${esc(g.text)}"><input type="checkbox" data-toggle="strategies.${k}.goals" value="${esc(g.id)}" ${x.goals.includes(g.id) ? "checked" : ""}> ${esc(g.code)}</label>`).join("") || `<span class="hint">ยังไม่มีเป้าหมาย</span>`}</div></div>
        </div>
      </article>`).join("") || `<div class="adm-card"><p class="empty">ยังไม่มีกลยุทธ์</p></div>`}
      <button type="button" class="btn add-btn" data-act="add" data-list="strategies" data-kind="strategy">+ เพิ่มกลยุทธ์</button>
    </div>`;
  }

  // ---------- ข้อมูลโรงเรียน
  function renderSchoolInfo() {
    const f = (k, label, hint = "", full = false, ph = "") => `<label class="field${full ? " full" : ""}">${label}${hint ? ` <small>${hint}</small>` : ""}
      <input data-bind="schoolInfo.${k}" value="${esc(st.draft.schoolInfo[k])}" placeholder="${esc(ph)}"></label>`;
    return card(`ข้อมูลโรงเรียน ปีการศึกษา ${esc(st.year)}`, `
      <p class="hint">ช่องที่เว้นว่างจะไม่แสดงบนเว็บไซต์</p>
      <div class="field-grid two">
        ${f("name", "ชื่อโรงเรียน (ภาษาไทย)")}
        ${f("nameEn", "ชื่อภาษาอังกฤษ")}
        ${f("address", "ที่ตั้ง", "", true)}
        ${f("phone", "โทรศัพท์", "", false, "เช่น 053-174-551-4")}
        ${f("fax", "โทรสาร", "แสดงเฉพาะหน้าข้อมูลโรงเรียน")}
        ${f("email", "Email")}
        ${f("website", "เว็บไซต์", "ไม่ต้องใส่ https://", false, "เช่น www.pcccr.ac.th")}
        ${f("facebook", "Facebook", "ชื่อเพจท้ายลิงก์ facebook.com/", false, "เช่น Pcshscrofficial")}
      </div>`);
  }

  // ---------- ขั้นตอนการประกันคุณภาพ (PDCA)
  const PHASES = [["P", "Plan วางแผน"], ["D", "Do ดำเนินการ"], ["C", "Check ประเมิน"], ["A", "Act ปรับปรุง"]];
  function renderPdca() {
    const ps = st.draft.pdca;
    return `<div class="adm-stack">${ps.map((p, k) => `<article class="adm-card">
      <div class="field-grid pdca-grid">
        <label class="field">ขั้นที่<input type="number" min="1" data-type="num" data-bind="pdca.${k}.step" value="${esc(p.step)}"></label>
        <label class="field">ช่วงของวงจร<select data-bind="pdca.${k}.phase">${PHASES.map(([v, t]) => `<option value="${v}" ${p.phase === v ? "selected" : ""}>${v} · ${t}</option>`).join("")}</select></label>
        ${rowTools("pdca", k, ps.length, "ขั้นตอน")}
        <label class="field full">ชื่อขั้นตอน<textarea rows="1" data-bind="pdca.${k}.title">${esc(p.title)}</textarea></label>
        <label class="field full">กิจกรรม <small>บรรทัดละ 1 กิจกรรม</small><textarea rows="3" data-type="lines" data-bind="pdca.${k}.tasks">${esc(p.tasks.join("\n"))}</textarea></label>
        <label class="field full">ผู้รับผิดชอบ<input data-bind="pdca.${k}.owner" value="${esc(p.owner)}"></label>
        <label class="field full">ผลผลิต<input data-bind="pdca.${k}.output" value="${esc(p.output)}"></label>
      </div></article>`).join("") || `<div class="adm-card"><p class="empty">ยังไม่มีขั้นตอน</p></div>`}
      <button type="button" class="btn add-btn" data-act="add" data-list="pdca" data-kind="pdcaStep">+ เพิ่มขั้นตอน</button>
    </div>`;
  }

  // ---------- ปฏิทินการดำเนินงาน
  const MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  function renderCalendar() {
    const cs = st.draft.calendar;
    const steps = st.draft.pdca.slice().sort((a, b) => a.step - b.step);
    const mSel = (k, j, v) => `<select data-type="num" data-bind="calendar.${k}.months.${j}">${MONTHS.map((m, i) => `<option value="${i + 1}" ${v === i + 1 ? "selected" : ""}>${m}</option>`).join("")}</select>`;
    return `<div class="adm-stack">
      <p class="hint">เดือนเริ่มและเดือนสิ้นสุดใช้บอกว่าเดือนปัจจุบันอยู่ช่วงไหน ข้ามปีได้ เช่น พ.ย. ถึง ก.พ.</p>
      ${cs.map((c, k) => `<article class="adm-card">
      <div class="field-grid cal-grid">
        <label class="field">ช่วงเวลาที่แสดง<input data-bind="calendar.${k}.period" value="${esc(c.period)}" placeholder="เช่น พ.ค.–ก.ย."></label>
        <label class="field">เดือนเริ่ม${mSel(k, 0, c.months[0])}</label>
        <label class="field">เดือนสิ้นสุด${mSel(k, 1, c.months[1])}</label>
        ${rowTools("calendar", k, cs.length, "ช่วงเวลา")}
        <div class="field full">ขั้นตอนที่เกี่ยวข้อง<div class="pills">${steps.map((p) => `<label class="pill" title="${esc(p.title)}"><input type="checkbox" data-toggle="calendar.${k}.steps" data-num value="${p.step}" ${c.steps.includes(p.step) ? "checked" : ""}> ขั้นที่ ${p.step}</label>`).join("") || `<span class="hint">ยังไม่มีขั้นตอน</span>`}</div></div>
        <label class="field full">กิจกรรม<textarea rows="2" data-bind="calendar.${k}.activity">${esc(c.activity)}</textarea></label>
      </div></article>`).join("") || `<div class="adm-card"><p class="empty">ยังไม่มีปฏิทิน</p></div>`}
      <button type="button" class="btn add-btn" data-act="add" data-list="calendar" data-kind="calItem">+ เพิ่มช่วงเวลา</button>
    </div>`;
  }

  // ---------- โครงสร้างการบริหาร (3 หน้าย่อย: กลุ่มบริหาร → กลุ่มงาน → งาน แก้ข้อมูลก้อนเดียวกัน บันทึกพร้อมกัน)
  const AS_VIEWS = [["groups", "กำหนดกลุ่มบริหาร"], ["sections", "กำหนดกลุ่มงาน"], ["units", "กำหนดงานหลัก"], ["subs", "กำหนดงานย่อย"], ["acts", "กำหนดกิจกรรม"]];
  const AS_G = "adminStructure.groups";
  const asTabs = () => `<div class="sub-tabs" role="tablist" aria-label="หน้าย่อยของโครงสร้างการบริหาร">${AS_VIEWS.map(([k, t]) =>
    `<button type="button" role="tab" class="sub-tab ${st.asView === k ? "on" : ""}" aria-selected="${st.asView === k}" data-act="as-view" data-view="${k}">${t}</button>`).join("")}</div>`;
  const asPick = (label, list, cur, act) => `<div class="ads-pick"><span>${label}</span><div class="pills">${list.map((x, k) =>
    `<button type="button" class="pill ads-pill ${k === cur ? "on" : ""}" aria-pressed="${k === cur}" data-act="${act}" data-index="${k}">${k + 1}. ${esc(x.name || "(ยังไม่มีชื่อ)")}</button>`).join("")}</div></div>`;
  const unitCount = (g) => g.sections.reduce((t, x) => t + x.units.length, 0);

  function renderAdminStructure() {
    const a = st.draft.adminStructure;
    const gs = a.groups;
    st.asG = Math.min(st.asG, Math.max(0, gs.length - 1));
    const g = gs[st.asG];
    if (g) st.asS = Math.min(st.asS, Math.max(0, g.sections.length - 1));
    const sec = g && g.sections[st.asS];
    if (sec) st.asU = Math.min(st.asU, Math.max(0, sec.units.length - 1));
    const unit = sec && sec.units[st.asU];
    if (unit) st.asB = Math.min(st.asB, Math.max(0, unit.subs.length - 1));
    const subw = unit && unit.subs[st.asB];
    const noUnit = `<div class="adm-card"><p class="empty">กลุ่มงานนี้ยังไม่มีงานหลัก เพิ่มได้ที่ "กำหนดงานหลัก"</p></div>`;
    const U = `${AS_G}.${st.asG}.sections.${st.asS}.units`;
    const noSec = `<div class="adm-card"><p class="empty">กลุ่มบริหารนี้ยังไม่มีกลุ่มงาน เพิ่มได้ที่ "กำหนดกลุ่มงาน"</p></div>`;
    const lines = (path, label, list) => `<label class="field">${label} <small>บรรทัดละ 1 รายการ</small>
      <textarea rows="3" data-type="lines" data-bind="${path}">${esc(list.join("\n"))}</textarea></label>`;
    const noGroup = `<div class="adm-card"><p class="empty">ยังไม่มีกลุ่มบริหาร เพิ่มได้ที่ "กำหนดกลุ่มบริหาร"</p></div>`;
    const views = {
      groups: () => `
        ${card(`ผู้บริหารและหน่วยงานที่เกี่ยวข้อง ปีการศึกษา ${esc(st.year)}`, `
          <label class="field">ผู้บริหารสูงสุด (กล่องกลางผัง)<input data-bind="adminStructure.head" value="${esc(a.head)}" placeholder="เช่น ผู้อำนวยการโรงเรียน"></label>
          <div class="field-grid two">
            ${lines("adminStructure.boards", "คณะกรรมการ (ซ้ายของผัง)", a.boards)}
            ${lines("adminStructure.partners", "ภาคีเครือข่าย (ขวาของผัง)", a.partners)}
          </div>`)}
        ${card("กลุ่มบริหาร", `
          <ol class="ads-list">${gs.map((x, gi) => `<li class="ads-item"><b class="ads-no">${gi + 1}</b>
            <input data-bind="${AS_G}.${gi}.name" value="${esc(x.name)}" aria-label="ชื่อกลุ่มบริหารที่ ${gi + 1}" placeholder="เช่น กลุ่มบริหารวิชาการ">
            <small>${x.sections.length} กลุ่มงาน · ${unitCount(x)} งานหลัก</small>${rowTools(AS_G, gi, gs.length, "กลุ่มบริหาร")}</li>`).join("") || `<li class="empty">ยังไม่มีกลุ่มบริหาร</li>`}</ol>
          <button type="button" class="btn add-btn" data-act="add" data-list="${AS_G}" data-kind="adminGroup">+ เพิ่มกลุ่มบริหาร</button>`, { meta: `${gs.length} กลุ่ม` })}`,
      sections: () => !g ? noGroup : `
        ${asPick("เลือกกลุ่มบริหาร", gs, st.asG, "as-g")}
        ${card(`กลุ่มงานใน${esc(g.name || "กลุ่มบริหารนี้")}`, `
          <ol class="ads-list">${g.sections.map((x, si) => `<li class="ads-item"><b class="ads-no">${si + 1}</b>
            <input data-bind="${AS_G}.${st.asG}.sections.${si}.name" value="${esc(x.name)}" aria-label="ชื่อกลุ่มงานที่ ${si + 1}" placeholder="เช่น กลุ่มงานวิชาการ">
            <small>${x.units.length} งานหลัก</small>${rowTools(`${AS_G}.${st.asG}.sections`, si, g.sections.length, "กลุ่มงาน")}</li>`).join("") || `<li class="empty">ยังไม่มีกลุ่มงาน</li>`}</ol>
          <button type="button" class="btn add-btn" data-act="add" data-list="${AS_G}.${st.asG}.sections" data-kind="adminSection">+ เพิ่มกลุ่มงาน</button>`, { meta: `${g.sections.length} กลุ่มงาน` })}`,
      units: () => !g ? noGroup : `
        ${asPick("เลือกกลุ่มบริหาร", gs, st.asG, "as-g")}
        ${g.sections.length ? asPick("เลือกกลุ่มงาน", g.sections, st.asS, "as-s") : ""}
        ${!sec ? noSec : card(`งานหลักใน${esc(sec.name || "กลุ่มงานนี้")}`, `
          <ol class="ads-list">${sec.units.map((u, k) => `<li class="ads-item"><b class="ads-no">${k + 1}</b>
            <input data-bind="${U}.${k}.name" value="${esc(u.name)}" aria-label="ชื่องานหลักที่ ${k + 1}" placeholder="เช่น งานกิจกรรมพัฒนาผู้เรียน">
            <small>${u.subs.length} งานย่อย</small>${rowTools(U, k, sec.units.length, "งานหลัก")}</li>`).join("") || `<li class="empty">ยังไม่มีงานหลัก</li>`}</ol>
          <button type="button" class="btn add-btn" data-act="add" data-list="${U}" data-kind="adminUnit">+ เพิ่มงานหลัก</button>`, { meta: `${sec.units.length} งานหลัก` })}`,
      subs: () => !g ? noGroup : `
        ${asPick("เลือกกลุ่มบริหาร", gs, st.asG, "as-g")}
        ${g.sections.length ? asPick("เลือกกลุ่มงาน", g.sections, st.asS, "as-s") : ""}
        ${sec && sec.units.length ? asPick("เลือกงานหลัก", sec.units, st.asU, "as-u") : ""}
        ${!sec ? noSec : !unit ? noUnit : card(`งานย่อยใน${esc(unit.name || "งานหลักนี้")}`, `
          <ol class="ads-list">${unit.subs.map((x, k) => `<li class="ads-item"><b class="ads-no">${k + 1}</b>
            <input data-bind="${U}.${st.asU}.subs.${k}.name" value="${esc(x.name)}" aria-label="ชื่องานย่อยที่ ${k + 1}" placeholder="เช่น งานพัฒนาคุณลักษณะและทักษะชีวิตของผู้เรียน">
            <small>${x.activities.length} กิจกรรม</small>${rowTools(`${U}.${st.asU}.subs`, k, unit.subs.length, "งานย่อย")}</li>`).join("") || `<li class="empty">ยังไม่มีงานย่อย</li>`}</ol>
          <button type="button" class="btn add-btn" data-act="add" data-list="${U}.${st.asU}.subs" data-kind="adminSub">+ เพิ่มงานย่อย</button>`, { meta: `${unit.subs.length} งานย่อย` })}`,
      acts: () => !g ? noGroup : `
        ${asPick("เลือกกลุ่มบริหาร", gs, st.asG, "as-g")}
        ${g.sections.length ? asPick("เลือกกลุ่มงาน", g.sections, st.asS, "as-s") : ""}
        ${sec && sec.units.length ? asPick("เลือกงานหลัก", sec.units, st.asU, "as-u") : ""}
        ${unit && unit.subs.length ? asPick("เลือกงานย่อย", unit.subs, st.asB, "as-b") : ""}
        ${!sec ? noSec : !unit ? noUnit : !subw ? `<div class="adm-card"><p class="empty">งานหลักนี้ยังไม่มีงานย่อย เพิ่มได้ที่ "กำหนดงานย่อย"</p></div>` : card(`กิจกรรมใน${esc(subw.name || "งานย่อยนี้")}`, `
          <ol class="ads-list">${subw.activities.map((t, k) => `<li class="ads-item"><b class="ads-no">${k + 1}</b>
            <input data-bind="${U}.${st.asU}.subs.${st.asB}.activities.${k}" value="${esc(t)}" aria-label="ชื่อกิจกรรมที่ ${k + 1}" placeholder="เช่น กิจกรรมค่ายคุณธรรมและจริยธรรม">
            ${rowTools(`${U}.${st.asU}.subs.${st.asB}.activities`, k, subw.activities.length, "กิจกรรม")}</li>`).join("") || `<li class="empty">ยังไม่มีกิจกรรม</li>`}</ol>
          <button type="button" class="btn add-btn" data-act="add" data-list="${U}.${st.asU}.subs.${st.asB}.activities" data-kind="adminAct">+ เพิ่มกิจกรรม</button>`, { meta: `${subw.activities.length} กิจกรรม` })}`,
    };
    const dl = card("ดาวน์โหลดโครงสร้างการบริหาร", `
      <p class="hint">ไฟล์ใช้ข้อมูลที่แสดงอยู่ในหน้านี้ รวมถึงที่ยังไม่ได้บันทึก · Word: ผู้บริหาร คณะกรรมการ ภาคีเครือข่าย และงานเรียงตามกลุ่ม 5 ระดับ · Excel: หนึ่งแถวต่อกิจกรรม กรองได้</p>
      <div class="tool-btns">
        <button type="button" class="btn primary" data-act="as-dl" data-kind="structureWord">ดาวน์โหลดไฟล์ Word</button>
        <button type="button" class="btn primary" data-act="as-dl" data-kind="structureExcel">ดาวน์โหลดไฟล์ Excel</button></div>`);
    const levels = `<p class="hint ads-levels">ลำดับชั้นของโครงสร้าง: ${AS_VIEWS.map(([k, t], i) => `<b>${i + 1}</b> ${t.replace("กำหนด", "")}`).join(" › ")}</p>`;
    return `<div class="adm-stack">${asTabs()}${levels}${views[st.asView]()}${dl}</div>`;
  }

  // ---------- เอกสาร
  function renderDocuments() {
    const docs = st.draft.documents;
    return card(`เอกสาร ปีการศึกษา ${esc(st.year)}`, `
      <p class="hint">วางลิงก์ไฟล์จาก Google Drive (ตั้งสิทธิ์แชร์ให้คนในโรงเรียนเปิดได้) เอกสารจะแสดงในหัวข้อ "เอกสารดาวน์โหลด" ที่หน้าแรก จัดกลุ่มตามหมวด</p>
      <ol class="doc-edit">${docs.map((x, k) => `<li class="doc-item">
        <div class="field-grid doc-grid">
          <label class="field">ชื่อเอกสาร<input data-bind="documents.${k}.title" value="${esc(x.title)}" placeholder="เช่น ประกาศค่าเป้าหมาย ปีการศึกษา ${esc(st.year)}"></label>
          <label class="field">หมวด<input list="adm-doc-cats" data-bind="documents.${k}.category" value="${esc(x.category)}"></label>
          <label class="field">ลิงก์ไฟล์ (https://)<input type="url" data-bind="documents.${k}.url" value="${esc(x.url)}" placeholder="https://drive.google.com/…"></label>
          <label class="field">คำอธิบาย (ไม่บังคับ)<input data-bind="documents.${k}.note" value="${esc(x.note)}"></label>
        </div>
        <div class="doc-tools">${/^https:\/\//i.test(x.url || "") ? `<a class="btn small" href="${esc(x.url)}" target="_blank" rel="noopener">เปิดดู</a>` : ""}${rowTools("documents", k, docs.length, "เอกสาร")}</div>
      </li>`).join("") || `<li class="empty">ยังไม่มีเอกสาร</li>`}</ol>
      <button type="button" class="btn add-btn" data-act="add" data-list="documents" data-kind="doc">+ เพิ่มเอกสาร</button>`,
    { meta: `${docs.length} รายการ` });
  }

  // ---------- ผู้ใช้และสิทธิ์
  function loadUsers() {
    st.users = {}; // กำลังโหลด: กันเรียกซ้ำระหว่างรอ
    app().run(() => app().store.listUsers())
      .then((u) => { st.users = u; }, () => { st.users = { users: [], failed: true }; })
      .then(() => { if (st.tab === "users") render(); });
  }

  function userRow(u, me) {
    const self = u.email && u.email === me;
    return `<li><form class="doc-item" data-form="user">
      <div class="field-grid doc-grid user-grid">
        <label class="field">อีเมล${self ? ` <span class="tag">คุณ</span>` : ""}<input name="email" type="email" value="${esc(u.email)}" ${u.email ? "readonly" : "required"} placeholder="ชื่อ@${esc((window.IQA_CONFIG || {}).allowedDomain || "")}"></label>
        <label class="field">ชื่อ-สกุล<input name="name" value="${esc(u.name)}"></label>
        <label class="field">บทบาท<select name="role" ${self ? "disabled title=\"เปลี่ยนบทบาทของตนเองไม่ได้\"" : ""}>${ROLES.map((r) => `<option value="${r}" ${u.role === r ? "selected" : ""}>${esc(app().store.roleName(r))}</option>`).join("")}</select></label>
        <label class="field">หน่วยงาน/กลุ่มสาระ<input name="unit" value="${esc(u.unit)}"></label>
      </div>
      <div class="doc-tools">
        <label class="check"><input type="checkbox" name="active" ${u.active !== false ? "checked" : ""} ${self ? "disabled" : ""}> ใช้งาน</label>
        <button class="btn small primary" type="submit">${u.email ? "บันทึก" : "เพิ่มผู้ใช้"}</button>
        ${u.email && !self ? `<button type="button" class="icon-btn danger" data-act="delete-user" data-email="${esc(u.email)}" aria-label="ลบผู้ใช้ ${esc(u.email)}" title="ลบ">✕</button>` : ""}
      </div>
    </form></li>`;
  }

  function renderUsers() {
    if (!st.users) loadUsers();
    if (!st.users || !st.users.users) return `<p class="hint">กำลังโหลด…</p>`;
    const { users, me, defaultRole, failed } = st.users;
    if (failed) return card("ผู้ใช้", `<p class="hint">โหลดรายชื่อผู้ใช้ไม่สำเร็จ <button type="button" class="btn small" data-act="reload-users">ลองใหม่</button></p>`);
    return `<div class="adm-stack">
      ${card("เพิ่มผู้ใช้", `<ol class="doc-edit">${userRow({ email: "", name: "", role: "evaluator", unit: "", active: true }, me)}</ol>`)}
      ${card("ผู้ใช้ในระบบ", `
        <p class="hint">บัญชีโรงเรียนที่ไม่มีในรายชื่อนี้ เข้าระบบได้ในบทบาท "${esc(app().store.roleName(defaultRole))}" · ผู้ดูแลระบบ: แก้ไขทุกอย่าง · กรรมการประเมิน: กรอกผลและตัดสินระดับ · ครู: บันทึกหลักฐาน · ผู้อ่าน: ดูอย่างเดียว</p>
        <ol class="doc-edit">${users.map((u) => userRow(u, me)).join("") || `<li class="empty">ยังไม่มีผู้ใช้</li>`}</ol>`,
      { meta: `${users.length} คน` })}
    </div>`;
  }

  async function saveUser(form) {
    const E = form.elements;
    const u = { email: E.email.value.trim(), name: E.name.value, role: E.role.value, unit: E.unit.value, active: E.active.checked };
    try {
      await app().run(() => app().store.saveUser(u), `บันทึกผู้ใช้ ${u.email} แล้ว`);
      st.users = null;
      render();
    } catch (e) { /* toast แล้ว */ }
  }

  // ---------- ข้อมูลบุคลากร (ตาราง staff บันทึกทีละคน ไม่ผูกกับปีการศึกษา)
  const STANDINGS = ["", "ชำนาญการ", "ชำนาญการพิเศษ", "เชี่ยวชาญ", "เชี่ยวชาญพิเศษ"];
  const POSITIONS = ["ผู้อำนวยการ", "รองผู้อำนวยการ", "ครู", "ครูผู้ช่วย", "พนักงานราชการ", "ครูอัตราจ้าง", "เจ้าหน้าที่"];
  const PREFIXES = ["นาย", "นาง", "นางสาว", "ดร.", "ว่าที่ร้อยตรี"];
  const staffName = (s) => `${s.prefix || ""}${s.firstName || ""} ${s.lastName || ""}`.trim();
  function loadStaff() {
    st.staff = {}; // กำลังโหลด: กันเรียกซ้ำระหว่างรอ
    app().run(() => app().store.listStaff())
      .then((list) => { st.staff = { list }; }, () => { st.staff = { list: [], failed: true }; })
      .then(() => { if (st.tab === "staff" || st.tab === "committees") render(); });
  }

  // ---------- แต่งตั้งการปฏิบัติหน้าที่ (เก็บใน config ของปี; กรรมการอ้าง staff.id)
  const COMMITTEE_ROLES = ["ประธานกรรมการ", "รองประธานกรรมการ", "กรรมการ", "กรรมการและเลขานุการ", "กรรมการและผู้ช่วยเลขานุการ",
    "หัวหน้า", "รองหัวหน้า", "หัวหน้ากลุ่มสาระการเรียนรู้", "รองหัวหน้ากลุ่มสาระการเรียนรู้"];
  // งานทุกระดับในโครงสร้างการบริหาร เป็นข้อความ "กลุ่มบริหาร › กลุ่มงาน › งานหลัก › งานย่อย"
  function structureWorks(a) {
    const out = [];
    a.groups.forEach((g) => { out.push(g.name); g.sections.forEach((s) => { const ps = `${g.name} › ${s.name}`; out.push(ps);
      s.units.forEach((u) => { const pu = `${ps} › ${u.name}`; out.push(pu); u.subs.forEach((x) => out.push(`${pu} › ${x.name}`)); }); }); });
    return out;
  }
  function renderCommittees() {
    if (!st.staff) loadStaff();
    if (!st.staff || !st.staff.list) return `<p class="hint">กำลังโหลด…</p>`;
    const people = st.staff.list;
    const cs = st.draft.committees;
    const o = st.draft.appointOrder;
    const works = structureWorks(M.normalizeYear(st.draft).adminStructure);
    const workOpts = (w) => `<option value="">— ไม่ผูกกับงาน —</option>${w && !works.includes(w) ? `<option value="${esc(w)}" selected>${esc(w)} (ไม่พบในโครงสร้างการบริหาร)</option>` : ""}`
      + works.map((x) => `<option value="${esc(x)}" ${x === w ? "selected" : ""}>${esc(x.split(" › ").map((_, i, arr) => (i < arr.length - 1 ? "· " : "")).join("") + x.split(" › ").pop())}</option>`).join("");
    const opts = (id) => {
      const cur = people.find((s) => s.id === id);
      const list = people.filter((s) => s.active || s.id === id);
      return `<option value="">— เลือกบุคลากร —</option>${id && !cur ? `<option value="${esc(id)}" selected>(ไม่พบในข้อมูลบุคลากร)</option>` : ""}`
        + list.map((s) => `<option value="${esc(s.id)}" ${s.id === id ? "selected" : ""}>${esc(staffName(s))}${s.position ? ` · ${esc(s.position)}` : ""}${s.active ? "" : " (ไม่ได้ปฏิบัติงานแล้ว)"}</option>`).join("");
    };
    return `<div class="adm-stack">
      ${st.staff.failed ? `<p class="hint">โหลดข้อมูลบุคลากรไม่สำเร็จ <button type="button" class="btn small" data-act="reload-staff">ลองใหม่</button></p>`
        : !people.length ? `<p class="hint">ยังไม่มีข้อมูลบุคลากร เพิ่มรายชื่อที่เมนู "ข้อมูลบุคลากร" ก่อน แล้วจึงเลือกเป็นกรรมการได้</p>` : ""}
      ${card(`คำสั่งแต่งตั้ง ปีการศึกษา ${esc(st.year)}`, `
        <div class="field-grid">
          <label class="field">เลขที่คำสั่ง<input data-bind="appointOrder.number" value="${esc(o.number)}" placeholder="เช่น 280/${esc(st.year)}"></label>
          <label class="field">วันที่สั่ง<input data-bind="appointOrder.date" value="${esc(o.date)}" placeholder="เช่น 4 มิถุนายน พ.ศ. ${esc(st.year)}"></label>
          <label class="field full">เรื่อง<input data-bind="appointOrder.subject" value="${esc(o.subject)}" placeholder="แต่งตั้งข้าราชการครูและบุคลากรทางการศึกษา ปฏิบัติหน้าที่ ประจำปีการศึกษา ${esc(st.year)}"></label>
          <label class="field full">ข้อความนำ<textarea rows="3" data-bind="appointOrder.preamble" placeholder="เหตุผลและอำนาจในการออกคำสั่ง ก่อนรายการแต่งตั้ง">${esc(o.preamble)}</textarea></label>
          <label class="field">ผู้สั่ง<input data-bind="appointOrder.signer" value="${esc(o.signer)}"></label>
          <label class="field wide">ตำแหน่งผู้สั่ง<input data-bind="appointOrder.position" value="${esc(o.position)}"></label>
        </div>
        <div class="adm-card-foot"><span class="hint">ไฟล์ใช้ข้อมูลที่แสดงอยู่ในหน้านี้ รวมถึงที่ยังไม่ได้บันทึก</span><button type="button" class="btn primary" data-act="appoint-doc" ${st.staff.failed ? "disabled" : ""}>ดาวน์โหลดคำสั่ง (Word)</button></div>`)}
      <datalist id="adm-cmt-roles">${COMMITTEE_ROLES.map((r) => `<option value="${esc(r)}">`).join("")}</datalist>
      ${cs.map((c, k) => card(`${k + 1}. ${esc(c.name) || "การแต่งตั้งใหม่"}`, `
        <div class="field-grid cmt-grid">
          <label class="field">ชื่อคณะ/งาน<input data-bind="committees.${k}.name" value="${esc(c.name)}" placeholder="เช่น งานรับนักเรียน"></label>
          <label class="field">ผูกกับงานในโครงสร้างการบริหาร<select data-bind="committees.${k}.work">${workOpts(c.work)}</select></label>
          <label class="field full">มีหน้าที่ <small>บรรทัดละ 1 ข้อ</small><textarea rows="3" data-type="lines" data-bind="committees.${k}.duties">${esc(c.duties.join("\n"))}</textarea></label>
        </div>
        <ol class="cmt-members">${c.members.map((m, j) => `<li>
          <span class="cmt-no">${j + 1}</span>
          <label class="field">รายชื่อ<select data-bind="committees.${k}.members.${j}.staffId">${opts(m.staffId)}</select></label>
          <label class="field">ตำแหน่งในคณะ<input list="adm-cmt-roles" data-bind="committees.${k}.members.${j}.role" value="${esc(m.role)}"></label>
          ${rowTools(`committees.${k}.members`, j, c.members.length, "กรรมการ")}
        </li>`).join("") || `<li class="empty">ยังไม่มีกรรมการ</li>`}</ol>
        <button type="button" class="btn small add-btn" data-act="add" data-list="committees.${k}.members" data-kind="member" ${people.length ? "" : "disabled"}>+ เพิ่มกรรมการ</button>`,
      { meta: `${c.members.length} คน`, tools: rowTools("committees", k, cs.length, "การแต่งตั้ง") })).join("")}
      <button type="button" class="btn add-btn" data-act="add" data-list="committees" data-kind="committee">+ เพิ่มการแต่งตั้ง</button>
    </div>`;
  }

  function staffRow(s) {
    const q = [staffName(s), s.position, s.standing, s.dept, s.email].join(" ").toLowerCase();
    return `<li data-q="${esc(q)}"><form class="doc-item" data-form="staff" data-id="${esc(s.id || "")}">
      <div class="field-grid staff-grid">
        <label class="field">คำนำหน้า<input name="prefix" list="adm-prefixes" value="${esc(s.prefix)}"></label>
        <label class="field">ชื่อ<input name="firstName" value="${esc(s.firstName)}" required></label>
        <label class="field">นามสกุล<input name="lastName" value="${esc(s.lastName)}"></label>
        <label class="field">ตำแหน่ง<input name="position" list="adm-positions" value="${esc(s.position)}"></label>
        <label class="field">วิทยฐานะ<select name="standing">${STANDINGS.concat(STANDINGS.includes(s.standing) ? [] : [s.standing]).map((v) => `<option value="${esc(v)}" ${v === (s.standing || "") ? "selected" : ""}>${esc(v || "ไม่มี")}</option>`).join("")}</select></label>
        <label class="field">กลุ่มสาระ / ฝ่าย<input name="dept" list="adm-depts" value="${esc(s.dept)}"></label>
        <label class="field">อีเมล<input name="email" type="email" value="${esc(s.email)}"></label>
        <label class="field">หมายเหตุ<input name="note" value="${esc(s.note)}"></label>
      </div>
      <div class="doc-tools">
        <label class="check"><input type="checkbox" name="active" ${s.active !== false ? "checked" : ""}> ปฏิบัติงานอยู่</label>
        <button class="btn small primary" type="submit">${s.id ? "บันทึก" : "เพิ่มบุคลากร"}</button>
        ${s.id ? `<button type="button" class="icon-btn danger" data-act="delete-staff" data-id="${esc(s.id)}" data-name="${esc(staffName(s))}" aria-label="ลบ ${esc(staffName(s))}" title="ลบ">✕</button>` : ""}
      </div>
    </form></li>`;
  }

  function renderStaff() {
    if (!st.staff) loadStaff();
    if (!st.staff || !st.staff.list) return `<p class="hint">กำลังโหลด…</p>`;
    const { list, failed } = st.staff;
    if (failed) return card("ข้อมูลบุคลากร", `<p class="hint">โหลดข้อมูลบุคลากรไม่สำเร็จ <button type="button" class="btn small" data-act="reload-staff">ลองใหม่</button></p>`);
    // รายชื่อกลุ่มสาระ/ฝ่าย: จากที่กรอกไว้แล้ว + กลุ่มงานในโครงสร้างการบริหาร
    const depts = [...new Set(list.map((s) => s.dept).concat(st.draft.adminStructure.groups.flatMap((g) => g.sections.flatMap((x) => [x.name, ...x.units.map((u) => u.name)]))).filter(Boolean))];
    const on = list.filter((s) => s.active).length;
    return `<div class="adm-stack">
      ${card("เพิ่มบุคลากร", `<ol class="doc-edit">${staffRow({ active: true })}</ol>`)}
      ${card("รายชื่อบุคลากร", `
        <label class="field staff-search">ค้นหา<input type="search" data-act="staff-q" placeholder="ชื่อ ตำแหน่ง กลุ่มสาระ หรืออีเมล"></label>
        <p class="hint">ย้ายหรือเกษียณแล้ว ให้เอาเครื่องหมายออกจาก "ปฏิบัติงานอยู่" แทนการลบ เพื่อเก็บประวัติไว้</p>
        <ol class="doc-edit" id="staff-list">${list.map(staffRow).join("") || `<li class="empty">ยังไม่มีข้อมูลบุคลากร</li>`}</ol>`,
      { meta: `ปฏิบัติงานอยู่ ${on} คน · ทั้งหมด ${list.length} คน` })}
      <datalist id="adm-prefixes">${PREFIXES.map((v) => `<option value="${esc(v)}">`).join("")}</datalist>
      <datalist id="adm-positions">${POSITIONS.map((v) => `<option value="${esc(v)}">`).join("")}</datalist>
      <datalist id="adm-depts">${depts.map((v) => `<option value="${esc(v)}">`).join("")}</datalist>
    </div>`;
  }

  async function saveStaff(form) {
    const E = form.elements;
    const s = { id: form.dataset.id || undefined, active: E.active.checked };
    ["prefix", "firstName", "lastName", "position", "standing", "dept", "email", "note"].forEach((k) => { s[k] = E[k].value; });
    try {
      await app().run(() => app().store.saveStaff(s), `บันทึกข้อมูล ${staffName(s)} แล้ว`);
      st.staff = null;
      render();
    } catch (e) { /* toast แล้ว */ }
  }

  // ---------- มาตรฐาน ตัวชี้วัด ค่าเป้าหมาย (เลือกทีละมาตรฐาน)
  function renderStandards() {
    const stds = st.draft.standards;
    if (st.std >= stds.length) st.std = Math.max(0, stds.length - 1);
    const picker = stds.map((s, si) => {
      const n = s.issues.reduce((a, i) => a + itemCount(i), 0);
      return `<li><button type="button" class="std-pick ${si === st.std ? "on" : ""}" data-act="pick-std" data-index="${si}" aria-current="${si === st.std}">
        <span class="std-no">มาตรฐานที่ ${esc(s.code)}</span>
        <strong>${esc(s.name) || "ยังไม่มีชื่อ"}</strong>
        <small>${s.issues.length} ประเด็น · ${n} ${itemWord(s)}</small></button></li>`;
    }).join("");
    const no = M.sectionOf("standards").no;
    const SUBS = [["std", `${no}.1 มาตรฐาน`], ["issues", `${no}.2 ประเด็นพิจารณา`], ["indicators", `${no}.3 ตัวชี้วัด`], ["targets", `${no}.4 ค่าเป้าหมาย`]];
    const bar = `<div class="sub-tabs" role="tablist" aria-label="ขั้นย่อยของมาตรฐานการศึกษา">${SUBS.map(([k, t]) =>
      `<button type="button" role="tab" class="sub-tab ${st.sub === k ? "on" : ""}" aria-selected="${st.sub === k}" data-act="sub" data-sub="${k}">${t}</button>`).join("")}</div>
      <p class="hint">ทั้ง 4 ขั้นย่อยใช้ปุ่ม "บันทึกมาตรฐานการศึกษา" ปุ่มเดียว สลับขั้นย่อยได้โดยการแก้ไขไม่หาย</p>`;
    if (st.sub === "targets") return bar + `<div class="adm-stack">${renderAnnounce()}${renderTargets()}</div>`;
    return `${bar}<div class="std-layout">
      <nav class="std-picker" aria-label="เลือกมาตรฐาน">
        <select class="std-picker-select" data-act="pick-std-select" aria-label="เลือกมาตรฐาน">${stds.map((s, si) => `<option value="${si}" ${si === st.std ? "selected" : ""}>มาตรฐานที่ ${esc(s.code)} ${esc(s.name)}</option>`).join("")}</select>
        <ol>${picker}</ol>
        ${st.sub === "std" ? `<button type="button" class="btn add-btn" data-act="add" data-list="standards" data-kind="standard">+ เพิ่มมาตรฐาน</button>` : ""}
      </nav>
      <div class="std-detail">${stds.length ? renderStandard(stds[st.std], st.std, stds.length) : `<div class="adm-card"><p class="empty">ยังไม่มีมาตรฐาน เริ่มจากปุ่ม "เพิ่มมาตรฐาน"</p></div>`}</div>
    </div>`;
  }

  function renderStandard(s, si, n) {
    const P = `standards.${si}`;
    const bandsKey = s.method === "checklist" ? "scoreBands" : "bands";
    const bands = s[bandsKey] || [];
    const rv = s.review || {};
    const rvCount = ["strengths", "improve", "suggest"].map((k) => (rv[k] || []).length);
    const autoT = M.standardTarget(s);
    const unit = s.method === "checklist" ? "คะแนนรวม" : s.method === "achievement" ? "ร้อยละความสำเร็จ" : "ร้อยละ";

    const info = card(`มาตรฐานที่ ${esc(s.code)}`, `
      <div class="field-grid">
        <label class="field narrow">รหัส<input data-bind="${P}.code" value="${esc(s.code)}"></label>
        <label class="field wide">ชื่อมาตรฐาน<input data-bind="${P}.name" value="${esc(s.name)}"></label>
        ${autoT ? `<div class="field">ค่าเป้าหมายระดับมาตรฐาน<output class="auto-target">${esc(autoT.text)}</output><small class="hint">คำนวณอัตโนมัติ: เฉลี่ยเป้าหมายของทุกประเด็น (แก้ที่ขั้นย่อย 9.4)</small></div>`
          : `<label class="field">ค่าเป้าหมายระดับมาตรฐาน<input data-bind="${P}.targetText" value="${esc(s.targetText)}" placeholder="เช่น ยอดเยี่ยม"></label>`}
        <label class="field">ผลปี ${esc(st.draft.previousYear)}<select data-bind="${P}.prev.level" data-type="level">${levelOptions(s.prev && s.prev.level)}</select></label>
        <label class="field wide">นวัตกรรม/วิธีปฏิบัติที่เป็นเลิศ<input data-bind="${P}.model" value="${esc(s.model)}"></label>
        <label class="field full">จุดเน้น<textarea rows="2" data-bind="${P}.focus">${esc(s.focus)}</textarea></label>
        <label class="field full">หัวข้อย่อยในประกาศ <small>บรรทัดละหัวข้อ "รหัส ชื่อ" เช่น 1.1 ผลสัมฤทธิ์ทางวิชาการของผู้เรียน (ประเด็น 1.1.x จะอยู่ใต้หัวข้อนี้) ไม่มีให้เว้นว่าง</small><textarea rows="2" data-type="lines" data-bind="${P}.groups">${esc((s.groups || []).join("\n"))}</textarea></label>
      </div>`, { tools: rowTools("standards", si, n, "มาตรฐาน") });

    const method = card("วิธีตัดสินระดับคุณภาพ", `
      <div class="method-grid" role="radiogroup" aria-label="วิธีตัดสินระดับคุณภาพ">${Object.entries(METHODS).map(([k, v]) => `
        <label class="method-opt ${s.method === k ? "on" : ""}">
          <input type="radio" name="method-${si}" value="${k}" data-act="method" data-std="${si}" ${s.method === k ? "checked" : ""}>
          <strong>${({ percent: "ค่าร้อยละ", achievement: "ความสำเร็จเทียบเป้าหมาย", checklist: "รายการตรวจสอบ / rubric" })[k]}</strong>
          <small>${v}</small></label>`).join("")}</div>
      <div class="bands">
        <span class="bands-label">เกณฑ์ขั้นต่ำ (${unit})</span>
        ${bands.filter((b) => b.level > 1).map((b) => `<label class="band"><span class="badge lv${b.level}"><b>${b.level}</b>${LEVEL_NAMES[b.level]}</span>
          <input type="number" step="any" data-type="num" data-bind="${P}.${bandsKey}.${bands.indexOf(b)}.min" value="${esc(b.min)}" aria-label="เกณฑ์ขั้นต่ำระดับ ${LEVEL_NAMES[b.level]}"></label>`).join("")}
        <span class="hint">ต่ำกว่าระดับปานกลาง = กำลังพัฒนา</span>
      </div>
      <label class="field full">คำอธิบายเกณฑ์ (แสดงในหน้ามาตรฐาน)<textarea rows="2" data-bind="${P}.criteria">${esc(s.criteria)}</textarea></label>`);

    const review = `<details class="adm-card adm-collapse" data-key="rv-${si}" ${st.open.has(`rv-${si}`) ? "open" : ""}>
      <summary class="adm-card-h"><h3>สรุปจาก SAR ปีก่อน <small>${rvCount[0]} จุดเด่น · ${rvCount[1]} จุดที่ควรพัฒนา · ${rvCount[2]} ข้อเสนอแนะ</small></h3><span class="chev" aria-hidden="true"></span></summary>
      <div class="field-grid three">
        <label class="field">จุดเด่น <small>บรรทัดละข้อ</small><textarea rows="5" data-type="lines" data-bind="${P}.review.strengths">${esc((rv.strengths || []).join("\n"))}</textarea></label>
        <label class="field">จุดที่ควรพัฒนา <small>บรรทัดละข้อ</small><textarea rows="5" data-type="lines" data-bind="${P}.review.improve">${esc((rv.improve || []).join("\n"))}</textarea></label>
        <label class="field">ข้อเสนอแนะ <small>บรรทัดละข้อ</small><textarea rows="5" data-type="lines" data-bind="${P}.review.suggest">${esc((rv.suggest || []).join("\n"))}</textarea></label>
      </div>
    </details>`;

    if (st.sub === "std") return `<div class="adm-stack">${info}${method}${review}</div>`;
    const issuesMode = st.sub === "issues";
    return `<div class="adm-stack">${card(`มาตรฐานที่ ${esc(s.code)} · ${issuesMode ? "ประเด็นพิจารณา" : itemWord(s) === "รายการ" ? "รายการประเมิน" : "ตัวชี้วัด"}`, `
      <div class="issue-list">${s.issues.map((i, ii) => renderIssue(s, si, i, ii)).join("") || `<p class="empty">ยังไม่มีประเด็นพิจารณา${issuesMode ? "" : " เพิ่มได้ที่ขั้นย่อย 9.2"}</p>`}</div>
      ${issuesMode ? `<button type="button" class="btn add-btn" data-act="add" data-list="${P}.issues" data-kind="issue" data-std="${si}">+ เพิ่มประเด็นพิจารณา</button>` : ""}`,
    { meta: `${s.issues.length} ประเด็น`, cls: "issues-card" })}</div>`;
  }

  const issueTargetText = (i) => { const v = M.issueTarget(i); return v == null ? "ยังไม่มีค่าเป้าหมาย" : `ร้อยละ ${fmtN(v)}`; };
  const stdTargetText = (s) => { const t = M.standardTarget(s); return t ? t.text : "ยังไม่มีค่าเป้าหมาย"; };
  // อัปเดตแถวสรุปเป้าหมายระหว่างพิมพ์ (ไม่ render ใหม่ เพื่อไม่ให้ช่องที่กำลังพิมพ์หลุดโฟกัส)
  function refreshTargets(root) {
    root.querySelectorAll("[data-tgt-issue]").forEach((el) => { const [si, ii] = el.dataset.tgtIssue.split(".").map(Number); el.textContent = issueTargetText(st.draft.standards[si].issues[ii]); });
    root.querySelectorAll("[data-tgt-std]").forEach((el) => { el.textContent = stdTargetText(st.draft.standards[Number(el.dataset.tgtStd)]); });
  }

  // 9.4 ข้อมูลผู้ลงนาม + ดาวน์โหลดไฟล์ Word ประกาศการใช้มาตรฐานและค่าเป้าหมาย
  function renderAnnounce() {
    const a = st.draft.announce || {};
    return card(`ประกาศค่าเป้าหมาย ปีการศึกษา ${esc(st.year)} (ไฟล์ Word)`, `
      <div class="field-grid">
        <label class="field">วันที่ประกาศ<input data-bind="announce.date" value="${esc(a.date)}" placeholder="เช่น 16 พฤษภาคม พ.ศ. 2569"></label>
        <label class="field">ผู้ลงนาม<input data-bind="announce.signer" value="${esc(a.signer)}"></label>
        <label class="field wide">ตำแหน่ง<input data-bind="announce.position" value="${esc(a.position)}"></label>
      </div>
      <div class="adm-card-foot"><span class="hint">ไฟล์ใช้ข้อมูลที่แสดงอยู่ในหน้านี้ รวมถึงที่ยังไม่ได้บันทึก</span><button type="button" class="btn primary" data-act="announce-doc">ดาวน์โหลดประกาศ (Word)</button></div>`);
  }

  // 9.4 ค่าเป้าหมาย: ตัวชี้วัดทุกตัวของทุกมาตรฐานในตารางเดียว
  function renderTargets() {
    const rows = [];
    const sum = (label, attr, text, cls = "") => `<div class="tgt-row tgt-sum ${cls}" role="row"><span role="cell" class="tgt-sum-label">${label}</span><strong role="cell" class="tgt-sum-val" ${attr}>${esc(text)}</strong></div>`;
    st.draft.standards.forEach((s, si) => { s.issues.forEach((i, ii) => { (i.indicators || []).forEach((ind, k) => {
      const P = `standards.${si}.issues.${ii}.indicators.${k}`;
      rows.push(`<div class="tgt-row" role="row">
        <span role="cell" class="tgt-code">${esc(i.code)}</span>
        <span role="cell" class="tgt-name">${esc(ind.name) || `<span class="hint">ยังไม่มีชื่อ</span>`}</span>
        <label role="cell"><span class="ind-lbl">เป้าหมายปี ${esc(st.draft.previousYear)}</span><input type="number" step="any" min="0" class="num-in" data-type="num" data-bind="${P}.prevTarget" value="${esc(ind.prevTarget ?? "")}" placeholder="—" aria-label="ค่าเป้าหมายปี ${esc(st.draft.previousYear)} ${esc(i.code)} ตัวชี้วัดที่ ${k + 1}"></label>
        <label role="cell"><span class="ind-lbl">เป้าหมายปี ${esc(st.year)}</span><input type="number" step="any" min="0" class="num-in" data-type="num" data-bind="${P}.target" value="${esc(ind.target ?? "")}" aria-label="ค่าเป้าหมาย ${esc(i.code)} ตัวชี้วัดที่ ${k + 1}"></label>
        <span role="cell" class="tgt-unit">${esc(ind.unit || "%")} ${ind.dir === "min" ? "(ไม่เกิน)" : ""}</span>
        <label role="cell"><span class="ind-lbl">ผลปีก่อน</span><input type="number" step="any" min="0" class="num-in" data-type="num" data-bind="${P}.prev" value="${esc(ind.prev ?? "")}" placeholder="ใหม่" aria-label="ผลปี ${esc(st.draft.previousYear)} ${esc(i.code)} ตัวชี้วัดที่ ${k + 1}"></label>
      </div>`);
      });
      if (s.method === "percent" && (i.indicators || []).length) rows.push(sum(`เป้าหมายประเด็น ${esc(i.code)} (เฉลี่ยตัวชี้วัด)`, `data-tgt-issue="${si}.${ii}"`, issueTargetText(i)));
    });
    if (s.method === "percent" && s.issues.some((i) => (i.indicators || []).length)) rows.push(sum(`เป้าหมายมาตรฐานที่ ${esc(s.code)} (เฉลี่ยประเด็น)`, `data-tgt-std="${si}"`, stdTargetText(s), "tgt-std"));
    });
    return card(`ค่าเป้าหมาย ปีการศึกษา ${esc(st.year)}`, rows.length ? `<div class="tgt-table" role="table" aria-label="ค่าเป้าหมายของตัวชี้วัดทั้งหมด">
      <div class="tgt-row tgt-head" role="row"><span role="columnheader">ประเด็น</span><span role="columnheader">ตัวชี้วัด</span><span role="columnheader">เป้าหมายปี ${esc(st.draft.previousYear)}</span><span role="columnheader">เป้าหมายปี ${esc(st.year)}</span><span role="columnheader">หน่วย</span><span role="columnheader">ผลปี ${esc(st.draft.previousYear)}</span></div>
      ${rows.join("")}</div>
      <p class="hint">มาตรฐานที่ตัดสินด้วยรายการตรวจสอบ/rubric ไม่มีค่าเป้าหมายรายตัวชี้วัด จึงไม่อยู่ในตารางนี้</p>` : `<p class="empty">ยังไม่มีตัวชี้วัด เพิ่มได้ที่ขั้นย่อย 9.3</p>`, { meta: `${rows.length} ตัวชี้วัด` });
  }

  function renderIssue(s, si, i, ii) {
    const P = `standards.${si}.issues.${ii}`;
    const kind = i.rubric ? "rubric" : i.checklist ? "checklist" : "indicators";
    const key = `iss-${si}-${ii}`;
    const n = itemCount(i);
    let summary = kind === "rubric" ? "เลือกระดับตาม rubric" : `${n} ${kind === "checklist" ? "รายการ" : "ตัวชี้วัด"}`;
    if (kind === "indicators" && s.method === "percent" && n) {
      const t = i.indicators.map((x) => Number(x.target)).filter((x) => isFinite(x) && x > 0);
      if (t.length) summary += ` · เป้าหมายเฉลี่ย ${fmtN(t.reduce((a, b) => a + b, 0) / t.length)}`;
    }
    let body = "";
    if (kind === "indicators") {
      body = `<div class="ind-table" role="table" aria-label="ตัวชี้วัดของประเด็น ${esc(i.code)}">
        <div class="ind-row ind-head" role="row"><span role="columnheader">#</span><span role="columnheader">ตัวชี้วัด</span><span role="columnheader">หน่วย</span><span role="columnheader">ทิศทาง</span><span role="columnheader"><span class="sr-only">จัดการ</span></span></div>
        ${i.indicators.map((ind, k) => `<div class="ind-row" role="row">
          <span class="ind-no" role="cell">${k + 1}</span>
          <label role="cell" class="ind-name"><span class="sr-only">ชื่อตัวชี้วัด</span><textarea rows="2" data-bind="${P}.indicators.${k}.name" placeholder="ชื่อตัวชี้วัด">${esc(ind.name)}</textarea></label>
          <label role="cell"><span class="ind-lbl">หน่วย</span><input list="adm-units" class="unit-in" data-bind="${P}.indicators.${k}.unit" value="${esc(ind.unit || "%")}"></label>
          <label role="cell"><span class="ind-lbl">ทิศทาง</span><select data-bind="${P}.indicators.${k}.dir"><option value="max" ${ind.dir !== "min" ? "selected" : ""}>ไม่น้อยกว่า</option><option value="min" ${ind.dir === "min" ? "selected" : ""}>ไม่เกิน</option></select></label>
          <span role="cell">${rowTools(`${P}.indicators`, k, i.indicators.length, "ตัวชี้วัด")}</span>
        </div>`).join("") || `<p class="empty">ยังไม่มีตัวชี้วัด</p>`}
      </div>
      <button type="button" class="btn small add-btn" data-act="add" data-list="${P}.indicators" data-kind="indicator">+ เพิ่มตัวชี้วัด</button>`;
    } else if (kind === "checklist") {
      body = `<ol class="num-list compact">${i.checklist.map((c, k) => `<li class="num-item">
          <span class="num-badge static">${esc(i.code)}.${k + 1}</span>
          <textarea rows="2" data-bind="${P}.checklist.${k}.text" aria-label="รายการที่ ${k + 1}">${esc(c.text)}</textarea>
          ${rowTools(`${P}.checklist`, k, i.checklist.length, "รายการ")}</li>`).join("") || `<li class="empty">ยังไม่มีรายการ</li>`}</ol>
        <button type="button" class="btn small add-btn" data-act="add" data-list="${P}.checklist" data-kind="check">+ เพิ่มรายการประเมิน</button>`;
    } else {
      body = `<div class="rubric-edit">${[4, 3, 2, 1, 0].map((k) => `<label><span class="badge lv${k + 1}"><b>${k + 1}</b>${LEVEL_NAMES[k + 1]}</span>
          <textarea rows="2" data-bind="${P}.rubric.${k}" aria-label="คำอธิบายระดับ ${LEVEL_NAMES[k + 1]}">${esc(i.rubric[k])}</textarea></label>`).join("")}</div>`;
    }
    return `<details class="issue" data-key="${key}" ${st.open.has(key) ? "open" : ""}>
      <summary class="issue-sum">
        <span class="issue-code">${esc(i.code) || "—"}</span>
        <span class="issue-name">${esc(i.name) || `<span class="hint">ยังไม่มีชื่อ</span>`}</span>
        <span class="issue-meta">${summary}</span>
        <span class="chev" aria-hidden="true"></span>
      </summary>
      <div class="issue-body">${st.sub === "indicators" ? body : `
        <div class="field-grid issue-grid ${s.method === "checklist" ? "with-kind" : ""}">
          <label class="field">รหัส<input data-bind="${P}.code" value="${esc(i.code)}"></label>
          <label class="field">ประเด็นพิจารณา<textarea rows="2" data-bind="${P}.name">${esc(i.name)}</textarea></label>
          <label class="field">ผลปี ${esc(st.draft.previousYear)}<select data-bind="${P}.prevLevel" data-type="level">${levelOptions(i.prevLevel)}</select></label>
          ${s.method === "checklist" ? `<label class="field">รูปแบบการประเมิน<select data-act="issue-kind" data-path="${P}">
            <option value="checklist" ${kind === "checklist" ? "selected" : ""}>รายการตรวจสอบ</option>
            <option value="rubric" ${kind === "rubric" ? "selected" : ""}>เลือกระดับ (rubric)</option></select></label>` : ""}
        </div>
        <div class="issue-foot"><span class="hint">จัดการประเด็นนี้</span>${rowTools(`standards.${si}.issues`, ii, s.issues.length, "ประเด็น")}</div>`}
      </div>
    </details>`;
  }

  // ---------------------------------------------------------------- actions
  // บันทึกเฉพาะขั้นที่เปิดอยู่: ดึงค่าล่าสุด → แทนเฉพาะส่วนนี้ → บันทึกทั้งก้อน (ผู้ดูแลที่แก้ขั้นอื่นพร้อมกันไม่ถูกทับ)
  // shortcut: อ่าน-แล้ว-เขียนไม่ใช่ธุรกรรมเดียว ถ้าสองคนกดบันทึกห่างกันไม่ถึงเสี้ยววินาที ขั้นของคนแรกอาจหาย — เพิ่มคำสั่ง saveYearSection ฝั่ง worker ถ้ามีผู้ดูแลแก้พร้อมกันบ่อย
  async function save() {
    const paths = curPaths();
    st.errors = validate(M.normalizeYear(st.draft), st.tab);
    if (st.errors.length) { render(); window.scrollTo(0, 0); return; }
    try {
      await app().run(async () => {
        const base = (await app().loadYearConfig(st.year)) || M.normalizeYear({ academicYear: st.year, previousYear: String(Number(st.year) - 1) });
        const cfg = M.normalizeYear(M.mergeSection(base, st.draft, paths));
        await app().store.saveYearConfig(st.year, cfg);
        // ขั้นอื่นไม่มีการแก้ค้าง (คืนค่าทุกครั้งที่ออกจากขั้น) จึงรับค่าล่าสุดทั้งก้อนได้
        st.draft = cfg;
        st.saved = JSON.stringify(cfg);
      }, `บันทึก${title(st.tab)} ปี ${st.year} แล้ว`);
      await app().refreshYears();
      if (st.year === app().year) await app().showYear(st.year);
      render();
    } catch (e) { /* toast แล้ว */ }
  }

  // บันทึกค่าตั้งค่าทั้งปี (ขั้น 1: ปีที่ยังเป็นค่าตั้งต้น และการนำเข้า JSON)
  async function saveWhole(year, cfg, msg) {
    cfg = M.normalizeYear({ ...cfg, academicYear: year });
    const errs = validate(cfg);
    if (errs.length) { st.errors = errs; render(); window.scrollTo(0, 0); return; }
    await app().run(() => app().store.saveYearConfig(year, cfg), msg);
    await app().refreshYears();
    if (year === st.year) { st.draft = cfg; st.saved = JSON.stringify(cfg); st.errors = []; }
    if (year === app().year) await app().showYear(year);
    render();
  }

  async function createYear(form) {
    const f = new FormData(form);
    const year = String(f.get("year") || "").trim();
    const from = String(f.get("from") || "");
    const useResults = f.get("useResults") === "on";
    if (!/^\d{4}$/.test(year)) { app().toast("ปีการศึกษาต้องเป็นตัวเลข 4 หลัก", "error"); return; }
    if (app().years.years.some((y) => y.year === year)) { app().toast(`มีปีการศึกษา ${year} อยู่แล้ว`, "error"); return; }
    let cfg;
    if (from) {
      const src = await app().loadYearConfig(from);
      cfg = M.clone(src);
      cfg.academicYear = year;
      cfg.previousYear = String(Number(year) - 1);
      let data = null;
      // ผลการประเมินของปีต้นทางเป็น "ผลปีก่อน" ได้เฉพาะเมื่อปีต้นทางคือปีก่อนหน้าจริง
      if (useResults && from === cfg.previousYear) {
        try { data = await app().store.load(from); } catch (e) { app().toast("โหลดผลการประเมินปี " + from + " ไม่สำเร็จ: " + e.message, "error"); return; }
      }
      const lv = data ? app().scoreWith(src, data) : null;
      cfg.standards.forEach((s) => {
        s.review = null;
        s.prev = lv && lv.standards[s.code] ? { level: lv.standards[s.code] } : null;
        s.issues.forEach((i) => {
          i.prevLevel = lv ? lv.issues[i.code] || null : null;
          delete i.prevValue;
          (i.indicators || []).forEach((ind) => {
            // ค่าเป้าหมายของปีต้นทางเป็น "เป้าหมายปีก่อน" ได้เฉพาะเมื่อปีต้นทางคือปีก่อนหน้าจริง
            ind.prevTarget = from === cfg.previousYear && has(ind.target) ? ind.target : null;
            const v = data ? data.results[`${i.code}#${ind.id}`] : null;
            ind.prev = has(v) ? Number(v) : null;
          });
        });
      });
    } else {
      cfg = { academicYear: year, previousYear: String(Number(year) - 1), goals: [], strategies: [], standards: [], profile: {} };
    }
    cfg = M.normalizeYear(cfg);
    try {
      await app().run(() => app().store.saveYearConfig(year, cfg), `สร้างปีการศึกษา ${year} แล้ว`);
      await app().refreshYears();
      await edit(year);
      st.tab = "schoolIdentity";
      render();
    } catch (e) { /* toast แล้ว */ }
  }

  function downloadJson(name, obj) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
  }

  // ไฟล์สำรอง: ค่าตั้งค่า + ข้อมูลผลการประเมินและหลักฐานของแต่ละปี
  async function backup(only) {
    const years = only ? [only] : app().years.years.map((y) => y.year);
    const out = {
      format: "pcshscr-iqa-backup",
      version: 1,
      exportedAt: new Date().toISOString(),
      exportedBy: (app().store.user && app().store.user.email) || "",
      source: app().store.mode === "remote" ? "google-sheets" : "browser",
      activeYear: app().years.active,
      years: [],
    };
    for (const year of years) {
      const config = await app().loadYearConfig(year);
      const data = await app().store.load(year);
      out.years.push({
        year,
        config,
        evidence: data.evidence || [],
        results: data.results || {},
        verdicts: data.verdicts || {},
        notes: data.notes || {},
      });
    }
    const stamp = new Date().toISOString().slice(0, 10);
    downloadJson(`iqa-backup-${only || "all"}-${stamp}.json`, out);
    const n = out.years.reduce((a, y) => a + Object.keys(y.results).length + y.evidence.length, 0);
    return { years: out.years.length, records: n };
  }

  function moveItem(list, k, d) {
    const j = k + d;
    if (j < 0 || j >= list.length) return;
    [list[k], list[j]] = [list[j], list[k]];
  }

  function changeMethod(si, method) {
    const s = st.draft.standards[si];
    if (s.method === method) return;
    const lose = s.issues.some((i) => (method === "checklist" ? i.indicators && i.indicators.length : (i.checklist && i.checklist.length) || i.rubric));
    if (lose && !confirm("การเปลี่ยนวิธีตัดสินจะล้างตัวชี้วัด/รายการประเมินเดิมของทุกประเด็นในมาตรฐานนี้ ต้องการเปลี่ยนหรือไม่?")) { render(); return; }
    s.method = method;
    s.issues.forEach((i) => {
      if (method === "checklist") { delete i.indicators; if (!i.rubric) i.checklist = i.checklist || []; }
      else { delete i.checklist; delete i.rubric; i.indicators = i.indicators || []; }
    });
    if (method === "checklist" && !s.scoreBands) s.scoreBands = M.clone(M.DEFAULT_SCORE_BANDS);
    if (method !== "checklist" && !s.bands) s.bands = M.clone(M.DEFAULT_BANDS);
    render();
  }

  function readValue(el) {
    const t = el.dataset.type;
    const v = el.value;
    if (t === "num") return v === "" ? null : Number(v);
    if (t === "level") return v === "" ? null : Number(v);
    if (t === "lines") return v.split("\n").map((x) => x.trim()).filter(Boolean);
    return v;
  }

  function onBind(el) {
    const path = el.dataset.bind;
    const value = readValue(el);
    // ผลปีก่อนระดับมาตรฐาน: เลือก "—" ให้ล้างทั้งออบเจ็กต์
    if (/\.prev\.level$/.test(path) && value == null) setPath(st.draft, path.replace(/\.level$/, ""), null);
    else setPath(st.draft, path, value);
    markDirty();
  }

  function bind(root) {
    if (st.bound) return;
    st.bound = true;

    root.addEventListener("input", (e) => {
      const el = e.target;
      if (el.tagName === "TEXTAREA") autosize(el);
      if (el.dataset.bind && el.tagName !== "SELECT") onBind(el);
      // ค้นหาบุคลากร: ซ่อนแถวที่ไม่ตรง ไม่ต้องวาดใหม่ (ฟอร์มที่กำลังแก้ไม่หาย)
      if (el.dataset.act === "staff-q") {
        const q = el.value.trim().toLowerCase();
        root.querySelectorAll("#staff-list > li[data-q]").forEach((li) => { li.hidden = Boolean(q) && !li.dataset.q.includes(q); });
      }
      if (/\.target$/.test(el.dataset.bind || "")) refreshTargets(root);
    });

    root.addEventListener("change", async (e) => {
      const el = e.target;
      if (el.dataset.bind && el.tagName === "SELECT") { onBind(el); return; }
      if (el.dataset.toggle) {
        const list = getPath(st.draft, el.dataset.toggle);
        // data-num: รายการเก็บเป็นตัวเลข (เช่น ขั้นที่ในปฏิทิน) เทียบแบบข้อความทั้งสองแบบ
        const i = list.findIndex((x) => String(x) === el.value);
        if (el.checked && i < 0) list.push("num" in el.dataset ? Number(el.value) : el.value);
        if (!el.checked && i >= 0) list.splice(i, 1);
        markDirty();
        return;
      }
      const act = el.dataset.act;
      if (act === "method") changeMethod(Number(el.dataset.std), el.value);
      else if (act === "issue-kind") {
        const issue = getPath(st.draft, el.dataset.path);
        if ((issue.checklist && issue.checklist.length) || (issue.rubric && issue.rubric.some(Boolean))) {
          if (!confirm("การเปลี่ยนรูปแบบจะล้างรายการเดิมของประเด็นนี้ ต้องการเปลี่ยนหรือไม่?")) { render(); return; }
        }
        delete issue.checklist; delete issue.rubric;
        if (el.value === "rubric") issue.rubric = ["", "", "", "", ""]; else issue.checklist = [];
        render();
      } else if (act === "edit-year") {
        if (!confirmDiscard()) { el.value = st.year; return; }
        await edit(el.value);
        render();
      } else if (act === "pick-std-select") {
        st.std = Number(el.value);
        st.open.add(`iss-${st.std}-0`);
        render();
      } else if (act === "io-year") {
        if (!confirmDiscard()) { el.value = st.year; return; }
        await edit(el.value);
      } else if (act === "import") {
        const file = el.files[0];
        el.value = "";
        if (!file) return;
        let obj;
        try {
          obj = JSON.parse(await file.text());
          if (!obj || !Array.isArray(obj.standards)) throw new Error("ไฟล์ไม่ใช่ค่าตั้งค่าปีการศึกษา");
        } catch (err) { app().toast("นำเข้าไม่สำเร็จ: " + err.message, "error"); return; }
        if (!confirm(`แทนที่ค่าตั้งค่าทั้งหมดของปีการศึกษา ${st.year} ด้วยข้อมูลจากไฟล์ และบันทึกทันที?`)) return;
        try { await saveWhole(st.year, obj, `นำเข้าและบันทึกค่าตั้งค่าปี ${st.year} แล้ว`); } catch (err) { /* toast แล้ว */ }
      }
    });

    root.addEventListener("click", async (e) => {
      const el = e.target.closest("[data-act]");
      if (!el || el.tagName === "SELECT" || el.type === "file") return;
      const act = el.dataset.act;
      if (act === "tab") {
        if (el.dataset.tab === st.tab || !confirmDiscard()) return;
        st.tab = el.dataset.tab; st.errors = []; render(); window.scrollTo(0, 0); return;
      }
      if (act === "sub") { st.sub = el.dataset.sub; render(); return; }
      // หน้าย่อยของโครงสร้างการบริหารแก้ข้อมูลก้อนเดียวกัน สลับกันเองได้โดยไม่ต้องบันทึกก่อน
      if (act === "as-view") {
        if (st.tab !== "adminStructure") { if (!confirmDiscard()) return; st.tab = "adminStructure"; st.errors = []; window.scrollTo(0, 0); }
        st.asView = el.dataset.view; render(); return;
      }
      if (act === "as-g") { st.asG = Number(el.dataset.index); st.asS = 0; st.asU = 0; st.asB = 0; render(); return; }
      if (act === "as-s") { st.asS = Number(el.dataset.index); st.asU = 0; st.asB = 0; render(); return; }
      if (act === "as-u") { st.asU = Number(el.dataset.index); st.asB = 0; render(); return; }
      if (act === "as-b") { st.asB = Number(el.dataset.index); render(); return; }
      if (act === "pick-std") {
        st.std = Number(el.dataset.index);
        st.open.add(`iss-${st.std}-0`);
        render();
        return;
      }
      if (act === "save") { await save(); return; }
      if (act === "as-dl") {
        const kind = el.dataset.kind;
        el.disabled = true;
        try { await app().run(() => window.IQAExport[kind](M.normalizeYear(st.draft)), `ดาวน์โหลดไฟล์ ${kind === "structureWord" ? "Word" : "Excel"} แล้ว`); } catch (err) { /* toast แล้ว */ } finally { el.disabled = false; }
        return;
      }
      if (act === "appoint-doc") {
        el.disabled = true;
        try { await app().run(() => window.IQAExport.appointWord(M.normalizeYear(st.draft), st.staff.list || []), "ดาวน์โหลดไฟล์คำสั่งแล้ว"); } catch (err) { /* toast แล้ว */ } finally { el.disabled = false; }
        return;
      }
      if (act === "announce-doc") {
        el.disabled = true;
        try { await app().run(() => window.IQAExport.announcement(M.normalizeYear(st.draft)), "ดาวน์โหลดไฟล์ประกาศแล้ว"); } catch (err) { /* toast แล้ว */ } finally { el.disabled = false; }
        return;
      }
      if (act === "discard") {
        if (!curDirty() || confirm(`ทิ้งการแก้ไขของขั้น "${title(st.tab)}" ที่ยังไม่บันทึก?`)) { restoreSection(); render(); }
        return;
      }
      if (act === "goto-edit") {
        if (!confirmDiscard()) return;
        await edit(el.dataset.year);
        st.tab = "schoolIdentity";
        render();
        return;
      }
      if (act === "save-year") {
        const y = el.dataset.year;
        el.disabled = true;
        try {
          // ดึงค่าล่าสุดเสมอ: ผู้ดูแลคนอื่นอาจบันทึกปีนี้ไปแล้วหลังจากหน้านี้โหลด
          const cfg = await app().loadYearConfig(y);
          if (cfg) await saveWhole(y, cfg, `บันทึกปีการศึกษา ${y} แล้ว`);
        } catch (err) { /* toast แล้ว */ } finally { el.disabled = false; }
        return;
      }
      if (act === "activate") {
        try {
          await app().run(() => app().store.setActiveYear(el.dataset.year), `ตั้งปีการศึกษา ${el.dataset.year} เป็นปีปัจจุบันแล้ว`);
          await app().refreshYears();
          await app().showYear(el.dataset.year);
          render();
        } catch (err) { /* toast */ }
        return;
      }
      if (act === "delete-year") {
        const y = el.dataset.year;
        if (!confirm(`ลบค่าตั้งค่าของปีการศึกษา ${y}? (ผลการประเมินและหลักฐานที่บันทึกไว้จะไม่ถูกลบ)`)) return;
        try {
          await app().run(() => app().store.deleteYear(y), `ลบปีการศึกษา ${y} แล้ว`);
          await app().refreshYears();
          if (st.year === y) await edit(app().years.active);
          render();
        } catch (err) { /* toast */ }
        return;
      }
      if (act === "reload-users") { st.users = null; render(); return; }
      if (act === "reload-staff") { st.staff = null; render(); return; }
      if (act === "delete-staff") {
        if (!confirm(`ลบข้อมูล ${el.dataset.name}? (ถ้าย้ายหรือเกษียณ แนะนำให้เอาเครื่องหมาย "ปฏิบัติงานอยู่" ออกแทน)`)) return;
        try { await app().run(() => app().store.deleteStaff(el.dataset.id), `ลบข้อมูล ${el.dataset.name} แล้ว`); st.staff = null; render(); } catch (e) { /* toast แล้ว */ }
        return;
      }
      if (act === "delete-user") {
        const email = el.dataset.email;
        if (!confirm(`ลบผู้ใช้ ${email}? (ถ้ายังเป็นบัญชีโรงเรียน จะเข้าระบบได้ในบทบาทเริ่มต้น หากต้องการกันไม่ให้เข้า ให้ติ๊ก "ใช้งาน" ออกแทน)`)) return;
        try {
          await app().run(() => app().store.deleteUser(email), `ลบผู้ใช้ ${email} แล้ว`);
          st.users = null;
          render();
        } catch (err) { /* toast */ }
        return;
      }
      if (act === "export") {
        downloadJson(`iqa-config-${st.year}.json`, st.draft);
        return;
      }
      if (act === "dl-excel" || act === "dl-word") {
        if (isDirty() && !confirm("ฉบับร่างยังไม่ได้บันทึก ไฟล์จะใช้ค่าตั้งค่าที่บันทึกไว้ล่าสุด ดาวน์โหลดต่อหรือไม่?")) return;
        el.disabled = true;
        try {
          const kind = act === "dl-excel" ? "excel" : "word";
          await app().run(() => window.IQAExport[kind](st.year), `ดาวน์โหลดไฟล์ ${kind === "excel" ? "Excel" : "Word"} ปี ${st.year} แล้ว`);
        } catch (err) { /* แจ้งแล้ว */ } finally { el.disabled = false; }
        return;
      }
      if (act === "backup") {
        el.disabled = true;
        try {
          const r = await app().run(() => backup($("#backup-year").value));
          app().toast(`สำรองข้อมูล ${r.years} ปีการศึกษา (${r.records} รายการ) แล้ว`, "ok");
        } catch (err) { /* toast แล้ว */ } finally { el.disabled = false; }
        return;
      }
      const listPath = el.dataset.list;
      if (!listPath) return;
      const list = getPath(st.draft, listPath);
      const k = Number(el.dataset.index);
      if (act === "add") {
        const kind = el.dataset.kind;
        const item = kind === "issue" ? newIssue(st.draft.standards[Number(el.dataset.std)]) : TEMPLATES[kind](list);
        list.push(item);
        if (kind === "standard") st.std = list.length - 1;
        if (kind === "issue") st.open.add(`iss-${el.dataset.std}-${list.length - 1}`);
      } else if (act === "up" || act === "down") {
        moveItem(list, k, act === "up" ? -1 : 1);
        if (listPath === "standards" && st.std === k) st.std = k + (act === "up" ? -1 : 1);
      }
      else if (act === "remove") {
        const label = listPath.endsWith("indicators") ? "ตัวชี้วัด" : listPath.endsWith("issues") ? "ประเด็นพิจารณา" : listPath === "standards" ? "มาตรฐาน" : "รายการ";
        if (!confirm(`ลบ${label}นี้?`)) return;
        list.splice(k, 1);
        // การเชื่อมในกลยุทธ์ที่อ้างถึงสิ่งที่ถูกลบ ตัดทิ้งตอนบันทึก (M.normalizeYear) ไม่แก้ขั้นกลยุทธ์จากที่นี่
        if (listPath === "standards") st.std = Math.min(st.std, Math.max(0, list.length - 1));
      }
      render();
    });

    root.addEventListener("submit", (e) => {
      if (e.target.dataset.form === "newyear") { e.preventDefault(); createYear(e.target); }
      if (e.target.dataset.form === "user") { e.preventDefault(); saveUser(e.target); }
      if (e.target.dataset.form === "staff") { e.preventDefault(); saveStaff(e.target); }
    });

    root.addEventListener("toggle", (e) => {
      const key = e.target.dataset && e.target.dataset.key;
      if (!key) return;
      if (e.target.open) { st.open.add(key); e.target.querySelectorAll("textarea").forEach(autosize); } else st.open.delete(key);
    }, true);

    window.addEventListener("beforeunload", (e) => {
      if (isDirty()) { e.preventDefault(); e.returnValue = ""; }
    });
  }

  window.IQAAdmin = { render, isDirty };
})();
