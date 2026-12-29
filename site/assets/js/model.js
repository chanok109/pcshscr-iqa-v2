/*
 * แบบจำลองข้อมูลรายปีการศึกษา
 * ค่าตั้งค่าของแต่ละปี = { academicYear, previousYear, goals, strategies, standards }
 * ค่าตั้งต้นมาจาก data.js และแก้ไขได้ที่หน้า "หลังบ้าน"
 *
 * ทุกตัวชี้วัดและรายการตรวจสอบมี id คงที่ ผลการประเมินผูกกับ id นี้
 * (ไม่ใช่ลำดับ) จึงจัดเรียงหรือลบรายการอื่นได้โดยผลไม่เลื่อนไปผิดตัว
 */
(function () {
  "use strict";
  const D = window.IQA_DATA;
  const uid = () => "n" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const clone = (x) => JSON.parse(JSON.stringify(x));

  function normalizeYear(input) {
    const cfg = clone(input || {});
    cfg.academicYear = String(cfg.academicYear || "");
    // ปีก่อนคือปีการศึกษา - 1 เสมอ (ไม่ใช่ปีที่คัดลอกมา)
    cfg.previousYear = /^\d{4}$/.test(cfg.academicYear) ? String(Number(cfg.academicYear) - 1) : String(cfg.previousYear || "");
    cfg.goals = Array.isArray(cfg.goals) ? cfg.goals : [];
    cfg.strategies = Array.isArray(cfg.strategies) ? cfg.strategies : [];
    cfg.standards = Array.isArray(cfg.standards) ? cfg.standards : [];
    // เอกสารให้ดาวน์โหลด (ลิงก์ไฟล์ใน Google Drive) ของปีการศึกษานั้น
    cfg.documents = Array.isArray(cfg.documents) ? cfg.documents : [];
    cfg.documents.forEach((d) => { if (!d.id) d.id = "d" + uid(); d.title = d.title || ""; d.category = d.category || ""; d.url = d.url || ""; d.note = d.note || ""; });
    // ข้อมูลพื้นฐาน (หลังบ้านขั้น 3–6, 8): config รุ่นเก่าที่ไม่มีคีย์ profile ใช้ข้อความจาก data.js
    // ถ้ามีคีย์แล้วแต่ช่องว่าง = ผู้ดูแลตั้งใจลบ จึงไม่เติมกลับ
    if (!cfg.profile || typeof cfg.profile !== "object") {
      cfg.profile = "profile" in cfg ? {} : { schoolIdentity: D.school.schoolIdentity, studentIdentity: D.school.studentIdentity, vision: D.school.vision };
    }
    const pf = cfg.profile;
    ["schoolIdentity", "studentIdentity", "vision"].forEach((k) => { pf[k] = String(pf[k] || ""); });
    ["missions", "tasks"].forEach((k) => {
      pf[k] = Array.isArray(pf[k]) ? pf[k] : [];
      pf[k].forEach((x) => { if (!x.id) x.id = k[0] + uid(); x.code = String(x.code || ""); x.text = String(x.text || ""); });
    });
    // โครงสร้างการบริหารโรงเรียน (หลังบ้านขั้น 10): config ที่ยังไม่มีคีย์ใช้ผังจาก data.js
    const as = cfg.adminStructure && typeof cfg.adminStructure === "object" ? cfg.adminStructure : clone(D.admin);
    const strs = (a) => (Array.isArray(a) ? a.map((x) => String(x ?? "")) : []);
    cfg.adminStructure = {
      head: String(as.head ?? ""), boards: strs(as.boards), partners: strs(as.partners),
      groups: (Array.isArray(as.groups) ? as.groups : []).map((g) => ({
        name: String((g && g.name) || ""),
        sections: (Array.isArray(g && g.sections) ? g.sections : []).map((x) => ({
          name: String((x && x.name) || ""),
          // 5 ระดับ: กลุ่มบริหาร > กลุ่มงาน > งานหลัก (units) > งานย่อย (subs) > กิจกรรม (activities)
          // ข้อมูลเดิมที่งานหลัก/งานย่อยเป็นข้อความ แปลงเป็น { name, ... }
          units: (Array.isArray(x && x.units) ? x.units : []).map((u) => {
            const o = u && typeof u === "object" ? u : { name: u };
            return {
              name: String(o.name ?? ""),
              subs: (Array.isArray(o.subs) ? o.subs : []).map((s) => {
                const b = s && typeof s === "object" ? s : { name: s };
                return { name: String(b.name ?? ""), activities: strs(b.activities) };
              }),
            };
          }),
        })),
      })),
    };
    // ข้อมูลโรงเรียน ขั้นตอน PDCA และปฏิทิน (หลังบ้านขั้น 2, 12, 13): config ที่ยังไม่มีคีย์ใช้ค่าจาก data.js
    const P0 = Object.fromEntries(D.school.profile);
    const si = cfg.schoolInfo && typeof cfg.schoolInfo === "object" ? cfg.schoolInfo : { name: D.school.name, nameEn: D.school.nameEn,
      address: P0["ที่ตั้ง"], phone: P0["โทรศัพท์"], fax: P0["โทรสาร"], email: P0["Email"], website: P0["เว็บไซต์"], facebook: P0["Facebook"] };
    cfg.schoolInfo = Object.fromEntries(SCHOOL_KEYS.map((k) => [k, String(si[k] ?? "")]));
    cfg.pdca = (Array.isArray(cfg.pdca) ? cfg.pdca : clone(D.pdca)).map((p) => ({
      step: Number(p && p.step) || 0, phase: /^[PDCA]$/.test(p && p.phase) ? p.phase : "P", title: String((p && p.title) || ""),
      tasks: strs(p && p.tasks), owner: String((p && p.owner) || ""), output: String((p && p.output) || ""),
    }));
    // แต่งตั้งการปฏิบัติหน้าที่ (หลังบ้าน): ข้อมูลคำสั่ง + รายการแต่งตั้ง; config ที่ยังไม่มีคีย์ใช้รายการบทบาทจาก data.js
    // work = งานในโครงสร้างการบริหาร (ชื่อแต่ละระดับคั่นด้วย " › "), duties = ข้อ "มีหน้าที่", กรรมการอ้างถึง staff.id
    const ao = cfg.appointOrder && typeof cfg.appointOrder === "object" ? cfg.appointOrder : {};
    cfg.appointOrder = { number: String(ao.number || ""), date: String(ao.date || ""), subject: String(ao.subject || ""), preamble: String(ao.preamble || ""),
      signer: String(ao.signer ?? D.school.director ?? ""), position: String(ao.position ?? `ผู้อำนวยการ${D.school.name}`) };
    cfg.committees = (Array.isArray(cfg.committees) ? cfg.committees : D.roles.map((r) => ({ name: r.unit, duties: [r.duty] }))).map((c) => ({
      id: String((c && c.id) || "c" + uid()), name: String((c && c.name) || ""), work: String((c && c.work) || ""),
      // ข้อมูลเดิมเก็บหน้าที่เป็นข้อความเดียว (duty)
      duties: Array.isArray(c && c.duties) ? strs(c.duties) : c && c.duty ? [String(c.duty)] : [],
      members: (Array.isArray(c && c.members) ? c.members : []).map((m) => ({ staffId: String((m && m.staffId) || ""), role: String((m && m.role) || "กรรมการ") })),
    }));
    const month = (n) => (Number(n) >= 1 && Number(n) <= 12 ? Number(n) : 1);
    cfg.calendar = (Array.isArray(cfg.calendar) ? cfg.calendar : clone(D.calendar)).map((c) => {
      const m = Array.isArray(c && c.months) ? c.months : [];
      return { period: String((c && c.period) || ""), months: [month(m[0]), month(m[1] ?? m[0])],
        steps: (Array.isArray(c && c.steps) ? c.steps : []).map(Number).filter((n) => Number.isFinite(n) && n > 0), activity: String((c && c.activity) || "") };
    });
    cfg.goals.forEach((g, k) => { if (!g.id) g.id = "g" + (k + 1) + uid(); });
    cfg.strategies.forEach((s, k) => {
      if (!s.id) s.id = "s" + (k + 1) + uid();
      s.goals = Array.isArray(s.goals) ? s.goals : [];
      s.standards = Array.isArray(s.standards) ? s.standards : [];
    });
    // ตัดการเชื่อมที่อ้างถึงเป้าหมาย/มาตรฐานที่ถูกลบ (แต่ละขั้นบันทึกแยกกัน จึงไม่แก้กลยุทธ์ตอนลบ)
    const goalIds = new Set(cfg.goals.map((g) => g.id));
    const stdCodes = new Set(cfg.standards.map((s) => String(s.code)));
    cfg.strategies.forEach((s) => {
      s.goals = s.goals.filter((id) => goalIds.has(id));
      s.standards = s.standards.filter((c) => stdCodes.has(String(c)));
    });
    // ผู้ลงนามประกาศ (ไฟล์ Word ประกาศค่าเป้าหมาย)
    const an = cfg.announce && typeof cfg.announce === "object" ? cfg.announce : {};
    cfg.announce = { date: String(an.date || ""), signer: String(an.signer ?? D.school.director ?? ""), position: String(an.position ?? `ผู้อำนวยการ${D.school.name}`) };
    cfg.standards.forEach((s) => {
      s.issues = Array.isArray(s.issues) ? s.issues : [];
      // หัวข้อย่อย "รหัส ชื่อ" บรรทัดละหัวข้อ: config รุ่นเก่าที่ไม่มีคีย์ใช้ของ data.js
      if (!Array.isArray(s.groups)) s.groups = M_GROUPS(s.code);
      s.issues.forEach((i) => {
        if (i.indicators) i.indicators.forEach((ind, k) => { if (ind.id == null || ind.id === "") ind.id = String(k); });
        if (i.checklist) {
          i.checklist = i.checklist.map((t, k) => (typeof t === "string" ? { id: String(k), text: t } : { id: t.id != null && t.id !== "" ? String(t.id) : String(k), text: t.text || "" }));
        }
        if (i.rubric) i.rubric = [0, 1, 2, 3, 4].map((k) => String(i.rubric[k] || ""));
      });
      const t = standardTarget(s);
      if (t) s.targetText = t.text;
    });
    return cfg;
  }

  // ค่าเป้าหมายอัตโนมัติ: ประเด็น = เฉลี่ยค่าเป้าหมายตัวชี้วัด, มาตรฐานแบบค่าร้อยละ = เฉลี่ยเป้าหมายประเด็น
  // (เหมือนวิธีตัดสินผล: ผลมาตรฐาน = เฉลี่ยผลรายประเด็น) มาตรฐานแบบอื่นยังพิมพ์ข้อความเอง
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const issueTarget = (i) => avg((i.indicators || []).map((x) => (x.target === "" || x.target == null ? NaN : Number(x.target))).filter((x) => isFinite(x) && x > 0));
  function levelFor(value, bandList) {
    const bands = [...(bandList && bandList.length ? bandList : DEFAULT_BANDS)].sort((a, b) => b.min - a.min);
    const level = (bands.find((b) => value >= b.min) || bands[bands.length - 1]).level;
    return { level, name: (D.levels.find((l) => l.level === level) || {}).name || "" };
  }
  function standardTarget(s) {
    if (!s || s.method !== "percent") return null;
    const value = avg((s.issues || []).map(issueTarget).filter((x) => x != null));
    if (value == null) return null;
    const { level, name } = levelFor(value, s.bands);
    return { value, level, text: `${name} (ร้อยละ ${(Math.round(value * 100) / 100).toFixed(2)})` };
  }
  const M_GROUPS = (code) => [...((D.standards.find((x) => String(x.code) === String(code)) || {}).groups || [])];
  const groupsOf = (s) => (s.groups || []).map((t) => String(t).trim().match(/^(\S+)\s+(.+)$/)).filter(Boolean).map((m) => ({ code: m[1], name: m[2].trim() }));
  const groupTarget = (s, code) => avg((s.issues || []).filter((i) => String(i.code).startsWith(code + ".")).map(issueTarget).filter((x) => x != null));

  function seedYear() {
    return normalizeYear({
      academicYear: D.school.academicYear,
      previousYear: D.school.previousYear,
      goals: D.goals,
      strategies: D.strategies,
      standards: D.standards,
    });
  }

  const DEFAULT_BANDS = [
    { level: 5, min: 90 }, { level: 4, min: 80 }, { level: 3, min: 70 }, { level: 2, min: 60 }, { level: 1, min: 0 },
  ];
  const DEFAULT_SCORE_BANDS = [
    { level: 5, min: 25 }, { level: 4, min: 20 }, { level: 3, min: 14 }, { level: 2, min: 8 }, { level: 1, min: 0 },
  ];

  // ---------------------------------------------------------------- ขั้นของหลังบ้าน (บันทึกทีละส่วน)
  // paths = ส่วนของ config ที่ปุ่มบันทึกของขั้นนั้นเขียน
  // ช่องข้อมูลโรงเรียน (หลังบ้านขั้น 2) ใช้ทั้งหน้าแรก ท้ายเว็บ หน้าข้อมูลโรงเรียน และรายงาน
  const SCHOOL_KEYS = ["name", "nameEn", "address", "phone", "fax", "email", "website", "facebook"];
  const SECTIONS = [
    { key: "years", no: 1, title: "ปีการศึกษา", paths: [] },
    { key: "schoolInfo", no: 2, title: "ข้อมูลโรงเรียน", paths: ["schoolInfo"] },
    { key: "schoolIdentity", no: 3, title: "เอกลักษณ์", paths: ["profile.schoolIdentity"] },
    { key: "studentIdentity", no: 4, title: "อัตลักษณ์", paths: ["profile.studentIdentity"] },
    { key: "vision", no: 5, title: "วิสัยทัศน์", paths: ["profile.vision"] },
    { key: "missions", no: 6, title: "พันธกิจ", paths: ["profile.missions"] },
    { key: "goals", no: 7, title: "อุดมการณ์และเป้าหมาย", paths: ["goals"] },
    { key: "tasks", no: 8, title: "ภารกิจ", paths: ["profile.tasks"] },
    { key: "strategies", no: 9, title: "กลยุทธ์", paths: ["strategies"] },
    { key: "adminStructure", no: 10, title: "โครงสร้างการบริหาร", paths: ["adminStructure"] },
    { key: "standards", no: 11, title: "มาตรฐานการศึกษา", paths: ["standards", "announce"] },
    { key: "pdca", no: 12, title: "ขั้นตอนการประกันคุณภาพ", paths: ["pdca"] },
    { key: "calendar", no: 13, title: "ปฏิทินการดำเนินงาน", paths: ["calendar"] },
    { key: "committees", no: null, title: "แต่งตั้งการปฏิบัติหน้าที่", paths: ["appointOrder", "committees"] },
    { key: "documents", no: null, title: "เอกสาร", paths: ["documents"] },
  ];
  const sectionOf = (key) => SECTIONS.find((s) => s.key === key);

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

  const pick = (cfg, paths) => clone(Object.fromEntries(paths.map((p) => [p, getPath(cfg, p) ?? null])));
  function mergeSection(base, draft, paths) {
    const out = clone(base);
    paths.forEach((p) => setPath(out, p, clone(getPath(draft, p) ?? null)));
    return out;
  }
  const sectionDirty = (draft, savedJson, paths) =>
    Boolean(draft) && JSON.stringify(pick(draft, paths)) !== JSON.stringify(pick(savedJson ? JSON.parse(savedJson) : {}, paths));
  function sectionStatus(savedCfg, key, yearSaved) {
    if (!yearSaved) return "default";
    if (key === "years") return "saved";
    const filled = sectionOf(key).paths.some((p) => {
      const v = getPath(savedCfg, p);
      return Array.isArray(v) ? v.length > 0 : String(v ?? "").trim() !== "";
    });
    return filled ? "saved" : "empty";
  }

  // งบโครงการ: ยอดรายการ = จำนวน × หน่วยละ (ไม่มีจำนวน = ใช้หน่วยละเป็นยอดรวม) แล้วรวมรายไตรมาส 1–4
  const num = (v) => (v === "" || v == null || isNaN(v) ? null : Number(v));
  function itemAmount(it) {
    const q = num(it.qty), p = num(it.price);
    return p == null ? 0 : q == null ? p : Math.round(q * p * 100) / 100;
  }
  function projectBudget(p) {
    const q = [0, 0, 0, 0];
    let total = 0;
    (p.items || []).forEach((it) => {
      const a = itemAmount(it);
      total += a;
      const k = Number(it.quarter) - 1;
      if (k >= 0 && k < 4) q[k] += a;
    });
    return { q, total };
  }

  window.IQAModel = {
    itemAmount, projectBudget,
    uid, clone, normalizeYear, seedYear, SEED_YEAR: D.school.academicYear, DEFAULT_BANDS, DEFAULT_SCORE_BANDS,
    SECTIONS, SCHOOL_KEYS, sectionOf, getPath, setPath, pick, mergeSection, sectionDirty, sectionStatus, issueTarget, standardTarget, levelFor, groupsOf, groupTarget,
  };
})();
