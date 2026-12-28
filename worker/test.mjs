// ทดสอบ API แบบรวดเร็ว: เปิด `wrangler dev` (มี .dev.vars ที่ตั้ง DEV_EMAIL) ไว้ก่อน แล้วรัน `node test.js`
// ใช้ปีการศึกษา 1999 เพื่อไม่ยุ่งกับข้อมูลจริง และลบสิ่งที่สร้างทิ้งตอนจบ
import assert from "node:assert/strict";

const API = `http://localhost:${process.env.PORT || 8787}/api`;
const call = async (action, payload, idToken = "dev") =>
  (await fetch(API, { method: "POST", body: JSON.stringify({ action, payload, idToken }) })).json();
const ok = async (...a) => { const r = await call(...a); assert.ok(r.ok, `${a[0]}: ${r.error}`); return r.data; };
const year = "1999";

const me = await ok("me");
assert.equal(me.role, "admin");
assert.equal((await call("load", {}, "")).code, 401);
assert.equal((await call("addEvidence", { year, title: "x", issue: "1.1", phase: "Z" })).code, 400);
assert.equal((await call("nope")).code, 400);
assert.ok(Array.isArray((await ok("listYears", {}, null)).years));

const e1 = await ok("addEvidence", { year, title: "=สูตร", issue: "1.1.3", phase: "D", url: "https://x.y" });
const e2 = await ok("addEvidence", { year, title: "สอง", issue: "1.1.3", phase: "D" });
assert.equal(e1.id, "1999-1.1.3-D-001");
assert.equal(e2.id, "1999-1.1.3-D-002");

await ok("setResult", { year, key: "1.1#k1", value: 85.5 });
await ok("setAssessment", { year, issue: "1.1", level: 4, strengths: "ดี" });
await ok("setAssessment", { year, issue: "1.1", improve: "เพิ่ม" }); // ต้องไม่ลบ level/strengths เดิม
let d = await ok("load", { year });
assert.equal(d.results["1.1#k1"], 85.5);
assert.equal(d.verdicts["1.1"], 4);
assert.deepEqual(d.notes["1.1"], { strengths: "ดี", improve: "เพิ่ม" });
assert.equal(d.evidence.length, 2);
assert.equal(d.evidence[0].title, "=สูตร");

const imp = await ok("importEvidence", { items: [{ ...e1 }, { id: "1999-2.1-P-001", title: "นำเข้า", issue: "2.1", phase: "P" }] });
assert.deepEqual(imp, { added: 1, skipped: 1 });

await ok("clearResults", { year });
d = await ok("load", { year });
assert.deepEqual(d.results, {});
assert.deepEqual(d.verdicts, {});

for (const id of [e1.id, e2.id, "1999-2.1-P-001"]) await ok("deleteEvidence", { id });
await ok("setAssessment", { year, issue: "1.1", strengths: "", improve: "" });
assert.equal((await ok("load", { year })).evidence.length, 0);
// ผู้ใช้และสิทธิ์
const t = "zz-test@pcccr.ac.th";
assert.equal((await call("saveUser", { email: "x@gmail.com", role: "teacher" })).code, 400);
assert.equal((await call("saveUser", { email: t, role: "boss" })).code, 400);
assert.equal((await call("saveUser", { email: me.email, role: "viewer" })).code, 400); // ห้ามลดสิทธิ์ตัวเอง
assert.equal((await call("deleteUser", { email: me.email })).code, 400);
await ok("saveUser", { email: " ZZ-Test@pcccr.ac.th ", name: "ทดสอบ", role: "evaluator", unit: "วิทย์" });
await ok("saveUser", { email: t, name: "ทดสอบ", role: "viewer", unit: "", active: false });
const u = (await ok("listUsers")).users.find((x) => x.email === t);
assert.deepEqual(u, { email: t, name: "ทดสอบ", role: "viewer", unit: "", active: false });
await ok("deleteUser", { email: t });
assert.equal((await call("deleteUser", { email: t })).code, 404);
// บุคลากร
assert.equal((await call("saveStaff", { firstName: " " })).code, 400);
assert.equal((await call("saveStaff", { firstName: "ก", email: "ไม่ใช่อีเมล" })).code, 400);
assert.equal((await call("saveStaff", { id: "nope", firstName: "ก" })).code, 404);
assert.equal((await call("listStaff", {}, "")).code, 401);
const s1 = await ok("saveStaff", { prefix: "นาง", firstName: " ทดสอบ ", lastName: "ระบบ", position: "ครู", standing: "ชำนาญการ", dept: "วิทยาศาสตร์", email: "ZZ@X.Y" });
assert.equal(s1.firstName, "ทดสอบ");
assert.equal(s1.email, "zz@x.y");
await ok("saveStaff", { ...s1, position: "ครูชำนาญการพิเศษ", active: false });
const s2 = (await ok("listStaff")).find((x) => x.id === s1.id);
assert.equal(s2.position, "ครูชำนาญการพิเศษ");
assert.equal(s2.active, false);
assert.equal(s2.updatedBy, me.email);
await ok("deleteStaff", { id: s1.id });
assert.equal((await call("deleteStaff", { id: s1.id })).code, 404);
// โครงการ
assert.equal((await call("saveProject", { year, data: { name: "" } })).code, 400);
assert.equal((await call("saveProject", { year, data: [1] })).code, 400);
assert.equal((await call("saveProject", { year, data: { name: "x".repeat(210000) } })).code, 413);
const p1 = await ok("saveProject", { year, data: { name: "โครงการทดสอบ", items: [{ quarter: "1", qty: "2", price: "50" }] } });
assert.equal(p1.owner, me.email);
await ok("saveProject", { year, id: p1.id, data: { name: "แก้ชื่อแล้ว" } });
let ps = await ok("listProjects", { year });
assert.equal(ps.length, 1);
assert.equal(ps[0].data.name, "แก้ชื่อแล้ว");
assert.equal(ps[0].owner, me.email); // แก้แล้วเจ้าของยังเป็นคนเดิม
assert.equal((await call("saveProject", { year, id: "nope", data: { name: "x" } })).code, 404);
assert.equal((await call("listProjects", { year }, "")).code, 401);
await ok("deleteProject", { id: p1.id });
assert.equal((await ok("listProjects", { year })).length, 0);
assert.equal((await call("deleteProject", { id: p1.id })).code, 404);
console.log("ผ่านทุกข้อ");
