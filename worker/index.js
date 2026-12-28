/**
 * pcshscr-iqa — Cloudflare Worker + D1 (คำสั่ง API เหมือน apps-script/Code.gs ทุกคำสั่ง)
 * หน้าเว็บ (../site) เสิร์ฟโดย Workers Static Assets; Worker รับเฉพาะ POST /api และ /assets/js/config.js
 * ตัวแปรตั้งค่า: ดู wrangler.jsonc (vars) และ .dev.vars.example
 */

const ROLE_PERMS = {
  admin: ["read", "evidence:add", "evidence:delete:any", "assess", "admin", "project:add", "project:edit:any"],
  evaluator: ["read", "evidence:add", "assess", "project:add"],
  teacher: ["read", "evidence:add", "project:add"],
  viewer: ["read"],
};
const PUBLIC_ACTIONS = new Set(["listYears", "getYearConfig"]);
const YEAR_RE = /^\d{4}$/;
const ISSUE_RE = /^\d+(\.\d+){1,2}$/;
const KEY_RE = /^\d+(\.\d+){1,2}#[A-Za-z0-9_-]{1,32}$/;
const ID_RE = /^\d{4}-\d+(\.\d+){1,2}-[PDCA]-\d{3,}$/;
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

const httpError = (code, message) => Object.assign(new Error(message), { code });

/** ค่าตั้งค่าจาก env ของ Worker (vars ใน wrangler.jsonc หรือ .dev.vars ตอนทดสอบในเครื่อง) */
function settings(env, url) {
  // โหมดทดสอบ: ไม่ต้องล็อกอิน Google — ใช้ได้เฉพาะ wrangler dev บน localhost เท่านั้น แม้ตั้ง DEV_EMAIL ไว้บนเว็บจริงก็ไม่ทำงาน
  const dev = LOCAL_HOSTS.includes(url.hostname) ? (env.DEV_EMAIL || "").trim().toLowerCase() : "";
  const role = env.DEFAULT_ROLE || "teacher";
  return {
    db: env.DB,
    clientId: env.GOOGLE_CLIENT_ID || "",
    domain: (env.ALLOWED_DOMAIN || "pcccr.ac.th").toLowerCase(),
    defaultYear: env.ACADEMIC_YEAR || "2569",
    defaultRole: ROLE_PERMS[role] ? role : "viewer",
    devEmail: dev,
    adminEmail: (env.ADMIN_EMAIL || dev).trim().toLowerCase(),
  };
}

// ---------------------------------------------------------------- Database

/**
 * เขียนข้อมูลพร้อมบันทึก log ใน batch เดียว — D1 ทำ batch เป็น transaction (สำเร็จทั้งหมดหรือไม่เขียนเลย)
 * และ D1 รันคำสั่งทีละคำสั่งอยู่แล้ว จึงไม่ต้องล็อกแบบ pg_advisory_xact_lock
 */
function write(cfg, user, action, detail, stmts) {
  return cfg.db.batch([
    ...stmts,
    cfg.db.prepare("INSERT INTO log (email, action, detail) VALUES (?, ?, ?)").bind(user.email, action, String(detail)),
  ]);
}

const first = (cfg, sql, ...args) => cfg.db.prepare(sql).bind(...args).first();
const all = async (cfg, sql, ...args) => (await cfg.db.prepare(sql).bind(...args).all()).results;

let seeded = ""; // ใส่ ADMIN_EMAIL เป็น admin ครั้งเดียวต่อ isolate
async function seedAdmin(cfg) {
  if (!cfg.adminEmail || seeded === cfg.adminEmail) return;
  await cfg.db.prepare("INSERT OR IGNORE INTO users (email, name, role, unit) VALUES (?, ?, 'admin', 'งานประกันคุณภาพ')")
    .bind(cfg.adminEmail, cfg.adminEmail).run();
  seeded = cfg.adminEmail;
}

// ---------------------------------------------------------------- Auth

const tokenCache = new Map();

async function tokenInfo(cfg, idToken) {
  if (cfg.devEmail && idToken === "dev") return { email: cfg.devEmail, name: cfg.devEmail };
  if (!cfg.clientId) throw httpError(500, "ยังไม่ได้ตั้งค่า GOOGLE_CLIENT_ID");
  let info = tokenCache.get(idToken);
  if (!info) {
    const res = await fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(idToken));
    if (!res.ok) throw httpError(401, "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่");
    info = await res.json();
  }
  const email = String(info.email || "").toLowerCase();
  if (info.aud !== cfg.clientId) throw httpError(401, "โทเคนไม่ได้ออกให้เว็บไซต์นี้");
  if (String(info.email_verified) !== "true") throw httpError(401, "อีเมลยังไม่ได้ยืนยัน");
  if (Number(info.exp) * 1000 < Date.now()) throw httpError(401, "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่");
  if (String(info.hd || "").toLowerCase() !== cfg.domain || !email.endsWith("@" + cfg.domain)) {
    throw httpError(403, "ใช้ได้เฉพาะบัญชี @" + cfg.domain);
  }
  if (tokenCache.size > 1000) tokenCache.clear(); // shortcut: ล้างทั้งก้อนแทน LRU พอสำหรับผู้ใช้ระดับโรงเรียน
  tokenCache.set(idToken, info);
  return info;
}

async function authenticate(cfg, idToken) {
  if (!idToken) throw httpError(401, "กรุณาเข้าสู่ระบบ");
  const info = await tokenInfo(cfg, String(idToken));
  const email = String(info.email).toLowerCase();
  const row = await first(cfg, "SELECT * FROM users WHERE email = ?", email);
  if (row && !row.active) throw httpError(403, "บัญชีนี้ถูกระงับการใช้งาน");
  const role = row && ROLE_PERMS[row.role] ? row.role : cfg.defaultRole;
  return {
    email,
    name: row && row.name && row.name.toLowerCase() !== email ? row.name : (info.name || email),
    picture: info.picture || "",
    role,
    unit: (row && row.unit) || "",
    perms: ROLE_PERMS[role],
  };
}

function require_(user, perm) {
  if (!user.perms.includes(perm)) throw httpError(403, "บทบาท " + user.role + " ไม่มีสิทธิ์ทำรายการนี้");
}

function yearOf(cfg, p) {
  const y = String((p && p.year) || cfg.defaultYear);
  if (!YEAR_RE.test(y)) throw httpError(400, "ปีการศึกษาไม่ถูกต้อง");
  return y;
}

function cleanEvidence(p) {
  const title = String(p.title || "").trim().slice(0, 300);
  const issue = String(p.issue || "");
  const phase = String(p.phase || "");
  const url = String(p.url || "").trim().slice(0, 1000);
  if (!title) throw httpError(400, "กรุณาระบุชื่อหลักฐาน");
  if (!ISSUE_RE.test(issue)) throw httpError(400, "รหัสประเด็นไม่ถูกต้อง");
  if (!"PDCA".includes(phase) || phase.length !== 1) throw httpError(400, "ขั้น PDCA ไม่ถูกต้อง");
  if (url && !/^https:\/\//i.test(url)) throw httpError(400, "ลิงก์ต้องขึ้นต้นด้วย https://");
  return { title, issue, phase, owner: String(p.owner || "").trim().slice(0, 200), url };
}

const insertEvidence = (cfg, e, orIgnore) => cfg.db.prepare(
  `INSERT ${orIgnore ? "OR IGNORE " : ""}INTO evidence (id, title, issue, phase, owner, url, created_at, created_by)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
  .bind(e.id, e.title, e.issue, e.phase, e.owner, e.url, e.createdAt, e.createdBy);

// โครงการ: เนื้อหาเป็น JSON ของฟอร์ม หน้าเว็บ escape ทุกครั้งที่แสดง ฝั่งนี้ตรวจแค่รูปแบบ ขนาด และชื่อโครงการ
function cleanProject(p) {
  const data = p.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) throw httpError(400, "ข้อมูลโครงการไม่ถูกต้อง");
  const text = JSON.stringify(data);
  if (text.length > 200_000) throw httpError(413, "ข้อมูลโครงการใหญ่เกินไป");
  if (!String(data.name || "").trim() && !String((data.activity || {}).name || "").trim()) throw httpError(400, "กรุณาระบุชื่อโครงการหรือชื่อกิจกรรม");
  return text;
}

async function ownProject(cfg, user, id) {
  const row = await first(cfg, "SELECT owner FROM projects WHERE id = ?", id);
  if (!row) throw httpError(404, "ไม่พบโครงการ");
  if (row.owner.toLowerCase() !== user.email && !user.perms.includes("project:edit:any")) {
    throw httpError(403, "แก้ไขได้เฉพาะโครงการที่ตนเองสร้าง");
  }
  return row;
}

// บุคลากร: ข้อความทุกช่องตัดช่องว่างและจำกัดความยาว ต้องมีชื่อ อีเมล (ถ้ามี) ต้องอยู่ในรูปแบบที่ถูกต้อง
function cleanStaff(p) {
  const s = (v, n = 200) => String(v ?? "").trim().slice(0, n);
  const firstName = s(p.firstName);
  if (!firstName) throw httpError(400, "กรุณาระบุชื่อ");
  const email = s(p.email).toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw httpError(400, "อีเมลไม่ถูกต้อง");
  return { prefix: s(p.prefix, 50), firstName, lastName: s(p.lastName), position: s(p.position), standing: s(p.standing, 100),
    dept: s(p.dept), email, note: s(p.note, 500), active: p.active !== false };
}
const STAFF_COLS = "id, prefix, first_name AS firstName, last_name AS lastName, position, standing, dept, email, note, active, updated_at AS updatedAt, updated_by AS updatedBy";

// ---------------------------------------------------------------- Actions

const ACTIONS = {
  me: (cfg, user) => user,

  async load(cfg, user, p) {
    require_(user, "read");
    const year = yearOf(cfg, p);
    const [r, a, e] = await Promise.all([
      all(cfg, "SELECT key, value FROM results WHERE year = ?", year),
      all(cfg, "SELECT issue, level, strengths, improve FROM assessments WHERE year = ?", year),
      all(cfg, `SELECT id, title, issue, phase, owner, url, created_at AS createdAt, created_by AS createdBy
                FROM evidence WHERE id LIKE ? ORDER BY created_at, id`, year + "-%"),
    ]);
    const results = {}, verdicts = {}, notes = {};
    for (const x of r) results[x.key] = x.value == null ? "" : x.value;
    for (const x of a) {
      if (x.level != null) verdicts[x.issue] = x.level;
      if (x.strengths || x.improve) notes[x.issue] = { strengths: x.strengths, improve: x.improve };
    }
    return { evidence: e, results, verdicts, notes, academicYear: year };
  },

  async addEvidence(cfg, user, p) {
    require_(user, "evidence:add");
    const item = cleanEvidence(p);
    const year = yearOf(cfg, p);
    const prefix = `${year}-${item.issue}-${item.phase}-`;
    // อ่านเลขล่าสุดแล้วเขียน; ถ้ามีคนบันทึกรหัสเดียวกันตัดหน้า INSERT จะชน PRIMARY KEY แล้วลองเลขถัดไป
    for (let attempt = 0; ; attempt++) {
      const rows = await all(cfg, "SELECT id FROM evidence WHERE substr(id, 1, ?) = ?", prefix.length, prefix);
      const max = Math.max(0, ...rows.map((x) => parseInt(x.id.slice(prefix.length), 10) || 0));
      Object.assign(item, { id: prefix + String(max + 1).padStart(3, "0"), createdAt: new Date().toISOString(), createdBy: user.email });
      try {
        await write(cfg, user, "addEvidence", item.id, [insertEvidence(cfg, item)]);
        return item;
      } catch (e) {
        if (attempt >= 4 || !/UNIQUE constraint/i.test(e.message)) throw e;
      }
    }
  },

  async deleteEvidence(cfg, user, p) {
    require_(user, "evidence:add");
    const id = String(p.id || "");
    const row = await first(cfg, "SELECT created_by FROM evidence WHERE id = ?", id);
    if (!row) throw httpError(404, "ไม่พบหลักฐาน " + id);
    if (row.created_by.toLowerCase() !== user.email && !user.perms.includes("evidence:delete:any")) {
      throw httpError(403, "ลบได้เฉพาะหลักฐานที่ตนเองบันทึก");
    }
    await write(cfg, user, "deleteEvidence", id, [cfg.db.prepare("DELETE FROM evidence WHERE id = ?").bind(id)]);
    return { id };
  },

  async listProjects(cfg, user, p) {
    require_(user, "read");
    const rows = await all(cfg, `SELECT id, owner, data, updated_at AS updatedAt, updated_by AS updatedBy
                                 FROM projects WHERE year = ? ORDER BY updated_at`, yearOf(cfg, p));
    return rows.map((r) => ({ ...r, data: JSON.parse(r.data) }));
  },

  async saveProject(cfg, user, p) {
    require_(user, "project:add");
    const year = yearOf(cfg, p);
    const text = cleanProject(p);
    const now = new Date().toISOString();
    let id = String(p.id || "");
    if (id) {
      await ownProject(cfg, user, id);
      await write(cfg, user, "saveProject", id, [
        cfg.db.prepare("UPDATE projects SET data = ?, updated_at = ?, updated_by = ? WHERE id = ?").bind(text, now, user.email, id)]);
      const row = await first(cfg, "SELECT owner FROM projects WHERE id = ?", id);
      return { id, owner: row.owner, data: JSON.parse(text), updatedAt: now, updatedBy: user.email };
    }
    id = crypto.randomUUID();
    await write(cfg, user, "addProject", id, [
      cfg.db.prepare("INSERT INTO projects (id, year, owner, data, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(id, year, user.email, text, now, user.email)]);
    return { id, owner: user.email, data: JSON.parse(text), updatedAt: now, updatedBy: user.email };
  },

  async deleteProject(cfg, user, p) {
    require_(user, "project:add");
    const id = String(p.id || "");
    await ownProject(cfg, user, id);
    await write(cfg, user, "deleteProject", id, [cfg.db.prepare("DELETE FROM projects WHERE id = ?").bind(id)]);
    return { id };
  },

  async importEvidence(cfg, user, p) {
    require_(user, "admin");
    const items = Array.isArray(p.items) ? p.items : [];
    const stmts = [];
    for (const raw of items) {
      let item;
      try { item = cleanEvidence(raw); } catch { continue; } // ข้ามรายการที่ไม่ถูกต้อง
      const id = String(raw.id || "");
      if (!ID_RE.test(id)) continue;
      const createdAt = raw.createdAt && !isNaN(Date.parse(raw.createdAt)) ? raw.createdAt : new Date().toISOString();
      stmts.push(insertEvidence(cfg, { ...item, id, createdAt, createdBy: user.email }, true));
    }
    const res = await write(cfg, user, "importEvidence", `${stmts.length} items`, stmts);
    const added = res.slice(0, stmts.length).reduce((n, r) => n + r.meta.changes, 0); // รหัสที่มีอยู่แล้วถูกข้าม (OR IGNORE)
    return { added, skipped: items.length - added };
  },

  async setResult(cfg, user, p) {
    require_(user, "assess");
    const key = String(p.key || "");
    if (!KEY_RE.test(key)) throw httpError(400, "รหัสตัวชี้วัดไม่ถูกต้อง");
    const value = p.value === "" || p.value == null ? "" : Number(p.value);
    if (value !== "" && (!isFinite(value) || value < 0)) throw httpError(400, "ผลการดำเนินงานต้องเป็นตัวเลขไม่ติดลบ");
    const year = yearOf(cfg, p);
    await write(cfg, user, "setResult", `${year}:${key}=${value}`, [cfg.db.prepare(
      `INSERT INTO results (year, key, value, updated_by) VALUES (?, ?, ?, ?)
       ON CONFLICT (year, key) DO UPDATE SET value = excluded.value, updated_at = ${NOW}, updated_by = excluded.updated_by`)
      .bind(year, key, value === "" ? null : value, user.email)]);
    return { key, value };
  },

  async setAssessment(cfg, user, p) {
    require_(user, "assess");
    const issue = String(p.issue || "");
    if (!ISSUE_RE.test(issue)) throw httpError(400, "รหัสประเด็นไม่ถูกต้อง");
    const year = yearOf(cfg, p);
    const patch = { issue, updatedAt: new Date().toISOString(), updatedBy: user.email };
    const cols = {}; // อัปเดตเฉพาะช่องที่ส่งมา
    if ("level" in p) {
      const lv = p.level === "" || p.level == null ? "" : Number(p.level);
      if (lv !== "" && ![1, 2, 3, 4, 5].includes(lv)) throw httpError(400, "ระดับคุณภาพต้องเป็น 1–5");
      patch.level = lv;
      cols.level = lv === "" ? null : lv;
    }
    if ("strengths" in p) cols.strengths = patch.strengths = String(p.strengths || "").slice(0, 5000);
    if ("improve" in p) cols.improve = patch.improve = String(p.improve || "").slice(0, 5000);
    const names = Object.keys(cols); // มาจากรายชื่อคงที่ข้างบนเท่านั้น จึงต่อเป็น SQL ได้
    await write(cfg, user, "setAssessment", `${year}:${issue}`, [cfg.db.prepare(
      `INSERT INTO assessments (year, issue, updated_by${names.map((n) => ", " + n).join("")})
       VALUES (?, ?, ?${names.map(() => ", ?").join("")})
       ON CONFLICT (year, issue) DO UPDATE SET updated_at = ${NOW}, updated_by = excluded.updated_by
       ${names.map((n) => `, ${n} = excluded.${n}`).join("")}`)
      .bind(year, issue, user.email, ...names.map((n) => cols[n]))]);
    return patch;
  },

  async clearResults(cfg, user, p) {
    require_(user, "admin");
    const year = yearOf(cfg, p);
    await write(cfg, user, "clearResults", year + ":", [
      cfg.db.prepare("DELETE FROM results WHERE year = ?").bind(year),
      cfg.db.prepare("UPDATE assessments SET level = NULL WHERE year = ?").bind(year),
    ]);
    return { cleared: true };
  },

  // ---------- ผู้ใช้และบทบาท (เฉพาะ admin) ----------
  async listUsers(cfg, user) {
    require_(user, "admin");
    const rows = await all(cfg, "SELECT email, name, role, unit, active FROM users ORDER BY role, email");
    return { users: rows.map((r) => ({ ...r, active: Boolean(r.active) })), defaultRole: cfg.defaultRole, me: user.email };
  },

  async saveUser(cfg, user, p) {
    require_(user, "admin");
    const email = String(p.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+$/.test(email) || !email.endsWith("@" + cfg.domain)) throw httpError(400, "อีเมลต้องเป็นบัญชี @" + cfg.domain);
    const role = String(p.role || "");
    if (!ROLE_PERMS[role]) throw httpError(400, "บทบาทไม่ถูกต้อง");
    const active = p.active !== false;
    // กันผู้ดูแลล็อกตัวเองออกจากหลังบ้าน
    if (email === user.email && (role !== "admin" || !active)) throw httpError(400, "เปลี่ยนบทบาทหรือระงับบัญชีของตนเองไม่ได้");
    const u = { email, name: String(p.name || "").trim().slice(0, 200), role, unit: String(p.unit || "").trim().slice(0, 200), active };
    await write(cfg, user, "saveUser", `${email} ${role}${active ? "" : " (ระงับ)"}`, [cfg.db.prepare(
      `INSERT INTO users (email, name, role, unit, active) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (email) DO UPDATE SET name = excluded.name, role = excluded.role, unit = excluded.unit, active = excluded.active`)
      .bind(u.email, u.name, u.role, u.unit, active ? 1 : 0)]);
    return u;
  },

  async deleteUser(cfg, user, p) {
    require_(user, "admin");
    const email = String(p.email || "").trim().toLowerCase();
    if (email === user.email) throw httpError(400, "ลบบัญชีของตนเองไม่ได้");
    if (!(await first(cfg, "SELECT 1 AS x FROM users WHERE email = ?", email))) throw httpError(404, "ไม่พบผู้ใช้ " + email);
    await write(cfg, user, "deleteUser", email, [cfg.db.prepare("DELETE FROM users WHERE email = ?").bind(email)]);
    return { email };
  },

  // ---------- ข้อมูลบุคลากร (เฉพาะ admin) ----------
  async listStaff(cfg, user) {
    require_(user, "admin");
    const rows = await all(cfg, `SELECT ${STAFF_COLS} FROM staff ORDER BY active DESC, dept, first_name, last_name`);
    return rows.map((r) => ({ ...r, active: Boolean(r.active) }));
  },

  async saveStaff(cfg, user, p) {
    require_(user, "admin");
    const s = cleanStaff(p);
    const id = p.id ? String(p.id) : crypto.randomUUID();
    if (p.id && !(await first(cfg, "SELECT 1 AS x FROM staff WHERE id = ?", id))) throw httpError(404, "ไม่พบบุคลากร");
    await write(cfg, user, "saveStaff", `${s.firstName} ${s.lastName}`.trim(), [cfg.db.prepare(
      `INSERT INTO staff (id, prefix, first_name, last_name, position, standing, dept, email, note, active, updated_at, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${NOW}, ?)
       ON CONFLICT (id) DO UPDATE SET prefix = excluded.prefix, first_name = excluded.first_name, last_name = excluded.last_name,
         position = excluded.position, standing = excluded.standing, dept = excluded.dept, email = excluded.email, note = excluded.note,
         active = excluded.active, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
      .bind(id, s.prefix, s.firstName, s.lastName, s.position, s.standing, s.dept, s.email, s.note, s.active ? 1 : 0, user.email)]);
    return { id, ...s };
  },

  async deleteStaff(cfg, user, p) {
    require_(user, "admin");
    const id = String(p.id || "");
    const row = await first(cfg, "SELECT first_name AS f, last_name AS l FROM staff WHERE id = ?", id);
    if (!row) throw httpError(404, "ไม่พบบุคลากร");
    await write(cfg, user, "deleteStaff", `${row.f} ${row.l}`.trim(), [cfg.db.prepare("DELETE FROM staff WHERE id = ?").bind(id)]);
    return { id };
  },

  // ---------- ปีการศึกษาและค่าตั้งค่า (อ่านได้ทุกคน แก้ไขได้เฉพาะ admin) ----------
  async listYears(cfg) {
    const rows = await all(cfg, "SELECT year, active, updated_at AS updatedAt, updated_by AS updatedBy FROM years ORDER BY year");
    return {
      active: (rows.find((r) => r.active) || {}).year || "",
      years: rows.map(({ year, updatedAt, updatedBy }) => ({ year, updatedAt, updatedBy })),
    };
  },

  async getYearConfig(cfg, user, p) {
    const row = await first(cfg, "SELECT config FROM years WHERE year = ?", yearOf(cfg, p));
    return row ? JSON.parse(row.config) : null;
  },

  async saveYearConfig(cfg, user, p) {
    require_(user, "admin");
    const year = yearOf(cfg, p);
    const c = p.config;
    if (!c || typeof c !== "object" || !Array.isArray(c.standards)) throw httpError(400, "ค่าตั้งค่าไม่ถูกต้อง");
    if (String(c.academicYear) !== year) throw httpError(400, "ปีการศึกษาในค่าตั้งค่าไม่ตรงกับปีที่บันทึก");
    const text = JSON.stringify(c);
    if (text.length > 900000) throw httpError(400, "ค่าตั้งค่ามีขนาดใหญ่เกินไป");
    // ปีแรกที่บันทึกจะเป็นปีที่ใช้งานอยู่โดยอัตโนมัติ
    await write(cfg, user, "saveYearConfig", `${year} (${text.length} chars)`, [cfg.db.prepare(
      `INSERT INTO years (year, active, config, updated_by)
       VALUES (?, NOT EXISTS (SELECT 1 FROM years), ?, ?)
       ON CONFLICT (year) DO UPDATE SET config = excluded.config, updated_at = ${NOW}, updated_by = excluded.updated_by`)
      .bind(year, text, user.email)]);
    return { year };
  },

  async setActiveYear(cfg, user, p) {
    require_(user, "admin");
    const year = yearOf(cfg, p);
    if (!(await first(cfg, "SELECT 1 AS x FROM years WHERE year = ?", year))) throw httpError(404, "ไม่พบปีการศึกษา " + year);
    await write(cfg, user, "setActiveYear", year, [cfg.db.prepare("UPDATE years SET active = (year = ?)").bind(year)]);
    return { year };
  },

  async deleteYear(cfg, user, p) {
    require_(user, "admin");
    const year = yearOf(cfg, p);
    const row = await first(cfg, "SELECT active FROM years WHERE year = ?", year);
    if (row && row.active) throw httpError(400, "ลบปีการศึกษาที่ใช้งานอยู่ไม่ได้");
    await write(cfg, user, "deleteYear", year, [cfg.db.prepare("DELETE FROM years WHERE year = ?").bind(year)]);
    return { year };
  },
};

async function handleApi(cfg, body) {
  try {
    let req;
    try { req = JSON.parse(body || "{}"); } catch { throw httpError(400, "คำขอไม่ใช่ JSON"); }
    const handler = Object.hasOwn(ACTIONS, req.action) ? ACTIONS[req.action] : null;
    if (!handler) throw httpError(400, "ไม่รู้จักคำสั่ง: " + req.action);
    await seedAdmin(cfg);
    const user = PUBLIC_ACTIONS.has(req.action) ? null : await authenticate(cfg, req.idToken);
    return { ok: true, data: await handler(cfg, user, req.payload || {}) };
  } catch (err) {
    const known = typeof err.code === "number"; // ข้อผิดพลาดของฐานข้อมูลไม่มี code ตัวเลข: ไม่ส่งรายละเอียดให้หน้าเว็บ
    if (!known || err.code >= 500) console.error(err);
    return { ok: false, code: known ? err.code : 500, error: known ? err.message : "เกิดข้อผิดพลาดในเซิร์ฟเวอร์" };
  }
}

// ---------------------------------------------------------------- HTTP

const HEADERS = { "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" };
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { ...HEADERS, "Content-Type": "application/json" } });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cfg = settings(env, url);

    if (url.pathname === "/api") {
      if (request.method !== "POST") return json({ ok: true, service: "pcshscr-iqa" });
      if (Number(request.headers.get("content-length") || 0) > 2_000_000) {
        return json({ ok: false, code: 413, error: "ข้อมูลใหญ่เกินไป" }, 413);
      }
      const body = await request.text();
      if (body.length > 2_000_000) return json({ ok: false, code: 413, error: "ข้อมูลใหญ่เกินไป" }, 413);
      return json(await handleApi(cfg, body));
    }

    // config.js ของหน้าเว็บสร้างจากตัวแปรของ Worker ไฟล์ site/assets/js/config.js เดิม (ใช้กับ GitHub Pages) จึงไม่ต้องแก้
    if (url.pathname === "/assets/js/config.js") {
      const js = "window.IQA_CONFIG = " + JSON.stringify({
        apiUrl: "/api", googleClientId: cfg.clientId, allowedDomain: cfg.domain, devLogin: Boolean(cfg.devEmail),
      }) + ";\n";
      return new Response(js, { headers: { ...HEADERS, "Content-Type": "text/javascript; charset=utf-8" } });
    }

    return env.ASSETS.fetch(request);
  },
};
