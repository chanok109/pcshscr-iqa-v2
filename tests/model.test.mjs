// ทดสอบ site/assets/js/model.js (ส่วนบันทึกทีละขั้นของหลังบ้าน) — รัน: node tests/model.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const js = (f) => fs.readFileSync(new URL(`../site/assets/js/${f}`, import.meta.url), "utf8");
const ctx = vm.createContext({});
ctx.window = ctx;
vm.runInContext(js("data.js"), ctx);
vm.runInContext(js("model.js"), ctx);
const M = ctx.IQAModel;
const D = ctx.IQA_DATA;
const plain = (x) => JSON.parse(JSON.stringify(x)); // วัตถุจาก vm อื่นเทียบ deepEqual ตรง ๆ ไม่ได้

// profile: ไม่มีคีย์ = เติมจาก data.js, มีคีย์แล้ว = ไม่เติมกลับ
const old = M.normalizeYear({ academicYear: "2570" });
assert.equal(old.profile.vision, D.school.vision);
assert.equal(old.profile.schoolIdentity, D.school.schoolIdentity);
assert.deepEqual(plain(old.profile.missions), []);
assert.deepEqual(plain(old.profile.tasks), []);
const cleared = M.normalizeYear({ academicYear: "2570", profile: { vision: "" } });
assert.equal(cleared.profile.vision, "");
assert.equal(cleared.profile.schoolIdentity, "");
assert.equal(M.seedYear().profile.studentIdentity, D.school.studentIdentity);
const withM = M.normalizeYear({ profile: { missions: [{ code: "1", text: "a" }] } });
assert.ok(typeof withM.profile.missions[0].id === "string" && withM.profile.missions[0].id);

// mergeSection: แทนเฉพาะ path ที่ระบุ
assert.deepEqual(
  plain(M.mergeSection(
    { goals: [1], strategies: [9], profile: { vision: "old", tasks: [] } },
    { goals: [2], strategies: [8], profile: { vision: "new", tasks: [3] } },
    ["profile.vision"])),
  { goals: [1], strategies: [9], profile: { vision: "new", tasks: [] } });

// sectionDirty: เทียบเฉพาะส่วนนั้น
const d = M.seedYear();
const savedJson = JSON.stringify(d);
assert.equal(M.sectionDirty(d, savedJson, ["goals"]), false);
d.strategies.push({});
assert.equal(M.sectionDirty(d, savedJson, ["goals"]), false);
d.goals.push({});
assert.equal(M.sectionDirty(d, savedJson, ["goals"]), true);

// sectionStatus
const cfg = M.normalizeYear({ academicYear: "2570", profile: { vision: "v", tasks: [] } });
assert.equal(M.sectionStatus(null, "years", false), "default");
assert.equal(M.sectionStatus(cfg, "years", true), "saved");
assert.equal(M.sectionStatus(cfg, "vision", true), "saved");
assert.equal(M.sectionStatus(cfg, "tasks", true), "empty");
assert.equal(M.sectionStatus(cfg, "vision", false), "default");
assert.equal(M.sectionStatus(M.seedYear(), "standards", true), "saved");

assert.deepEqual(plain(M.SECTIONS.map((s) => s.no)), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, null, null]);
// ข้อมูลโรงเรียน PDCA ปฏิทิน: config เก่าได้ค่าจาก data.js, ค่าที่บันทึกแล้วคงไว้และจัดรูปให้ครบ
const blank = M.normalizeYear({});
assert.ok(blank.schoolInfo.name.length > 0);
assert.equal(blank.pdca.length, 6);
assert.ok(blank.calendar.length > 0);
const own = M.normalizeYear({ schoolInfo: { name: "ร.ร.ทดสอบ" }, pdca: [{ step: "2", phase: "X", title: "t" }], calendar: [{ period: "พ.ค.", months: [5], steps: ["3", "x"], activity: "a" }] });
assert.deepEqual(plain(own.schoolInfo), { name: "ร.ร.ทดสอบ", nameEn: "", address: "", phone: "", fax: "", email: "", website: "", facebook: "" });
assert.deepEqual(plain(own.pdca), [{ step: 2, phase: "P", title: "t", tasks: [], owner: "", output: "" }]);
assert.deepEqual(plain(own.calendar), [{ period: "พ.ค.", months: [5, 5], steps: [3], activity: "a" }]);
// โครงสร้างการบริหาร: config เก่าที่ไม่มีคีย์ได้ผังจาก data.js, ค่าที่บันทึกแล้วคงไว้และจัดรูปให้ครบ
assert.equal(M.normalizeYear({}).adminStructure.groups.length, 4);
const asx = M.normalizeYear({ adminStructure: { head: "ผอ.", boards: ["ก"], groups: [{ name: "กลุ่ม", sections: [{ name: "งาน" }] }] } }).adminStructure;
assert.deepEqual(plain(asx), { head: "ผอ.", boards: ["ก"], partners: [], groups: [{ name: "กลุ่ม", sections: [{ name: "งาน", units: [] }] }] });
// งานแบบเดิม (ข้อความ) แปลงเป็น { name, subs } และงานแบบใหม่คงงานย่อยไว้
const asu = M.normalizeYear({ adminStructure: { groups: [{ name: "ก", sections: [{ name: "ข", units: ["งานเก่า", { name: "งานใหม่", subs: ["ย่อย", { name: "ย่อย2", activities: ["ค่าย", 5] }] }] }] }] } }).adminStructure;
assert.deepEqual(plain(asu.groups[0].sections[0].units), [{ name: "งานเก่า", subs: [] },
  { name: "งานใหม่", subs: [{ name: "ย่อย", activities: [] }, { name: "ย่อย2", activities: ["ค่าย", "5"] }] }]);
assert.ok(M.normalizeYear({}).adminStructure.groups[0].sections[0].units.every((u) => typeof u.name === "string" && Array.isArray(u.subs)));
// การเชื่อมกลยุทธ์ที่อ้างถึงเป้าหมาย/มาตรฐานที่ถูกลบแล้ว ถูกตัดทิ้งตอน normalize (ลบในขั้น 6/9 แล้วบันทึกเฉพาะขั้นนั้นได้)
const linked = M.normalizeYear({ goals: [{ id: "g1", code: "1", text: "x" }], standards: [{ code: "1", issues: [] }],
  strategies: [{ id: "s1", code: "1", name: "y", goals: ["g1", "gone"], standards: ["1", "9"] }] });
assert.deepEqual(plain(linked.strategies[0].goals), ["g1"]);
assert.deepEqual(plain(linked.strategies[0].standards), ["1"]);
// เป้าหมายประเด็น = เฉลี่ยตัวชี้วัด, เป้าหมายมาตรฐาน (แบบค่าร้อยละ) = เฉลี่ยเป้าหมายประเด็น
const ind = (t) => ({ name: "x", target: t });
assert.equal(M.issueTarget({ indicators: [ind(90), ind(85), ind(""), ind(null)] }), 87.5);
assert.equal(M.issueTarget({ checklist: [] }), null);
const pctStd = { code: "1", method: "percent", bands: M.DEFAULT_BANDS, targetText: "พิมพ์เอง",
  issues: [{ code: "1.1", indicators: [ind(90), ind(85)] }, { code: "1.2", indicators: [ind(95)] }, { code: "1.3", checklist: [] }] };
const t = M.standardTarget(pctStd);
assert.equal(t.value, 91.25);
assert.equal(t.level, 5);
assert.equal(t.text, "ยอดเยี่ยม (ร้อยละ 91.25)");
assert.equal(M.standardTarget({ ...pctStd, issues: [{ code: "1.1", indicators: [ind(75)] }] }).text, "ดี (ร้อยละ 75.00)");
assert.equal(M.standardTarget({ ...pctStd, method: "achievement" }), null);
assert.equal(M.standardTarget({ ...pctStd, issues: [] }), null);
assert.equal(M.normalizeYear({ standards: [pctStd] }).standards[0].targetText, "ยอดเยี่ยม (ร้อยละ 91.25)");
assert.equal(M.normalizeYear({ standards: [{ ...pctStd, method: "checklist" }] }).standards[0].targetText, "พิมพ์เอง");
assert.equal(M.normalizeYear({ standards: [{ ...pctStd, issues: [] }] }).standards[0].targetText, "พิมพ์เอง");
// ข้อมูลจริงมาตรฐานที่ 1 ปี 2569
assert.equal(M.standardTarget(D.standards[0]).text, "ยอดเยี่ยม (ร้อยละ 90.65)");
// ปีก่อน = ปีการศึกษา - 1 เสมอ (ปี 2568 ที่สร้างโดยคัดลอกจาก 2569 เคยได้ "ผลปี 2569")
assert.equal(M.normalizeYear({ academicYear: "2568", previousYear: "2569" }).previousYear, "2567");
assert.equal(M.normalizeYear({ academicYear: "", previousYear: "" }).previousYear, "");
// หัวข้อย่อยของมาตรฐาน (1.1, 1.2) และค่าเป้าหมายเฉลี่ยของหัวข้อ
const g = M.normalizeYear({ standards: [{ code: "1", method: "percent", issues: [] }] }).standards[0].groups;
assert.deepEqual(plain(g), ["1.1 ผลสัมฤทธิ์ทางวิชาการของผู้เรียน", "1.2 คุณลักษณะที่พึงประสงค์ของผู้เรียน"]);
assert.deepEqual(plain(M.normalizeYear({ standards: [{ code: "1", groups: [], issues: [] }] }).standards[0].groups), []);
assert.deepEqual(plain(M.normalizeYear({ standards: [{ code: "9", issues: [] }] }).standards[0].groups), []);
assert.deepEqual(plain(M.groupsOf({ groups: ["1.1 ก", " ", "1.2  ข ค"] })), [{ code: "1.1", name: "ก" }, { code: "1.2", name: "ข ค" }]);
assert.equal(M.groupTarget({ issues: [{ code: "1.1.1", indicators: [ind(90)] }, { code: "1.1.2", indicators: [ind(80)] }, { code: "1.2.1", indicators: [ind(50)] }] }, "1.1"), 85);
assert.equal(M.levelFor(90, M.DEFAULT_BANDS).name, "ยอดเยี่ยม");
assert.equal(M.levelFor(89.99, M.DEFAULT_BANDS).level, 4);
// ข้อมูลผู้ลงนามประกาศ
const an = M.normalizeYear({ academicYear: "2570" }).announce;
assert.equal(an.signer, D.school.director);
assert.equal(an.date, "");
assert.equal(M.normalizeYear({ announce: { signer: "x", date: "1 มกราคม 2570", position: "p" } }).announce.signer, "x");
// งบโครงการ: จำนวน × หน่วยละ (ไม่มีจำนวน = ใช้หน่วยละเป็นยอดรวม) รวมรายไตรมาส
{
  const b = M.projectBudget({ items: [
    { quarter: "1", qty: "1", price: "18000" }, { quarter: "1", qty: "", price: "10000" },
    { quarter: "3", qty: "2", price: "245" }, { quarter: "3", qty: "6", price: "1500" }, { quarter: "", qty: "", price: "" },
  ] });
  assert.deepEqual(plain(b.q), [28000, 0, 9490, 0]);
  assert.equal(b.total, 37490);
  assert.equal(M.itemAmount({ qty: "50", price: "140" }), 7000);
  assert.equal(M.projectBudget({}).total, 0);
}

// คณะทำงาน: ไม่มีคีย์ = รายการบทบาทจาก data.js, กรรมการเติมตำแหน่งตั้งต้น
const cm0 = M.normalizeYear({}).committees;
assert.ok(cm0.length > 0 && cm0.every((c) => c.name && c.id && Array.isArray(c.members)));
const cm1 = M.normalizeYear({ committees: [{ name: "ก", members: [{ staffId: "s1" }] }] }).committees;
assert.deepEqual(plain(cm1[0].members), [{ staffId: "s1", role: "กรรมการ" }]);
assert.equal(M.normalizeYear({ committees: [] }).committees.length, 0);
// แต่งตั้งการปฏิบัติหน้าที่: หน้าที่เดิมแบบข้อความเดียวกลายเป็นข้อแรก, ข้อมูลคำสั่งมีค่าตั้งต้น
assert.ok(cm0.every((c) => c.duties.length === 1 && c.work === ""));
assert.deepEqual(plain(M.normalizeYear({ committees: [{ name: "ก", duty: "ดูแล" }] }).committees[0].duties), ["ดูแล"]);
assert.deepEqual(plain(M.normalizeYear({ committees: [{ name: "ก", duty: "x", duties: ["1", "2"] }] }).committees[0].duties), ["1", "2"]);
const ao = M.normalizeYear({ appointOrder: { number: "280/2569" } }).appointOrder;
assert.equal(ao.number, "280/2569");
assert.equal(ao.date, "");
assert.ok(ao.position.startsWith("ผู้อำนวยการ"));
console.log("ok");
