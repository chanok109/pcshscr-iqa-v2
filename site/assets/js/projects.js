/*
 * โครงการตามแผนปฏิบัติการ: ครูสร้าง/แก้โครงการของตนเอง (ผู้ดูแลระบบแก้ได้ทุกโครงการ) ทุกคนที่เข้าสู่ระบบเห็นรายการรวม
 * ฟอร์มตามแบบโครงการของโรงเรียน งบประมาณรายไตรมาสคำนวณจากรายการจัดซื้อ/จัดจ้าง แล้วดาวน์โหลดเป็น Word
 */
(function () {
  "use strict";

  const M = window.IQAModel;
  const app = () => window.IQAApp;
  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = (v) => Number(v || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
  const PHASES = [["P", "Plan การวางแผน"], ["D", "Do การดำเนินงาน"], ["C", "Check การตรวจสอบและประเมินผล"], ["A", "Act การปรับปรุงและพัฒนา"]];
  const PEOPLE = [["students", "นร."], ["teachers", "ครู"], ["admins", "ผู้บริหาร"], ["speakers", "วิทยากร"], ["others", "อื่นๆ"]];

  const st = { year: null, list: null, loading: false, edit: null, editId: "", mine: true, q: "", bound: false };

  const user = () => app().store.user || {};
  const can = (perm) => app().store.can(perm);
  const canEdit = (p) => can("project:edit:any") || (can("project:add") && (p.owner || "") === (user().email || ""));

  function blank() {
    const D = window.IQA_DATA;
    const ay = Number(app().year);
    const u = user();
    return {
      fiscalYear: String(ay + 1), adminGroup: "วิชาการ", dept: "",
      name: "", leader: u.name || "",
      activity: { code: "", name: "", owner: u.name || "", kind: "ต่อเนื่อง" },
      participants: { on: false, students: "", teachers: "", admins: "", speakers: "", others: "" },
      issues: [], goals: [], missions: [], strategies: [],
      rationale: "", objectives: "",
      pdca: Object.fromEntries(PHASES.map(([k]) => [k, { steps: "", period: "", owner: "" }])),
      kpis: [{ type: "quant", text: "", target: "", method: "", tool: "" }],
      items: [{ cat: "mat", quarter: "1", name: "", qty: "", unit: "", price: "" }],
      proposer: { name: u.name || "", position: "" },
      signers: D.projectSigners.map((s) => ({ ...s })),
    };
  }

  // ---------------------------------------------------------------- data
  async function load(force) {
    if (st.loading) return;
    if (!force && st.list && st.year === app().year) return;
    st.loading = true;
    try {
      st.list = await app().store.listProjects();
      st.year = app().year;
    } catch (e) {
      app().toast("โหลดโครงการไม่สำเร็จ: " + e.message, "error");
      st.list = st.list || [];
    } finally {
      st.loading = false;
    }
  }

  const title = (d) => [d.activity && d.activity.code, d.activity && d.activity.name].filter(Boolean).join(" ") || d.name || "(ยังไม่มีชื่อ)";

  // ---------------------------------------------------------------- list view
  function renderList(root) {
    const cfg = app().cfg;
    const me = user().email || "";
    const q = st.q.trim().toLowerCase();
    const all = st.list || [];
    const rows = all.filter((p) => (!st.mine || (p.owner || "") === me) &&
      (!q || [p.data.name, p.data.activity.code, p.data.activity.name, p.data.leader, p.data.activity.owner, p.owner].join(" ").toLowerCase().includes(q)));
    const sum = rows.reduce((n, p) => n + M.projectBudget(p.data).total, 0);
    const byIssue = {};
    all.forEach((p) => (p.data.issues || []).forEach((c) => { (byIssue[c] = byIssue[c] || []).push(p); }));

    root.innerHTML = `
      <div class="toolbar pj-toolbar">
        ${can("project:add") ? `<button class="btn primary" type="button" data-act="new">+ สร้างโครงการ</button>` : ""}
        <input type="search" placeholder="ค้นหาชื่อ / รหัส / ผู้รับผิดชอบ" value="${esc(st.q)}" data-act="search">
        <div class="seg" role="group" aria-label="แสดงโครงการ">
          <button type="button" class="${st.mine ? "on" : ""}" data-act="mine" aria-pressed="${st.mine}">ของฉัน</button>
          <button type="button" class="${st.mine ? "" : "on"}" data-act="all" aria-pressed="${!st.mine}">ทั้งโรงเรียน</button>
        </div>
      </div>
      ${(() => {
        // แถบสรุป: จำนวน/งบ ตามรายการที่แสดง, ความครอบคลุมนับจากโครงการทั้งโรงเรียน
        const issues = cfg.standards.flatMap((s) => s.issues);
        const covered = issues.filter((i) => byIssue[i.code]).length;
        const pct = issues.length ? Math.round((covered / issues.length) * 100) : 0;
        return `<div class="ev-stats pj-stats" aria-live="polite">
        <div class="ev-stat ev-total"><span>${st.mine ? "โครงการของฉัน" : "โครงการทั้งโรงเรียน"}</span><strong>${rows.length}</strong><small>โครงการ</small></div>
        <div class="ev-stat"><span>งบประมาณรวม</span><strong>${money(sum)}</strong><small>บาท</small></div>
        <div class="ev-stat"><span>ประเด็นที่มีโครงการรองรับ</span><strong>${covered}<small> / ${issues.length}</small></strong>
          <span class="ev-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="ร้อยละประเด็นที่มีโครงการรองรับ"><i style="width:${pct}%"></i></span><small>ร้อยละ ${pct}</small></div>
      </div>`;
      })()}
      <div class="table-wrap"><table class="pj-table">
        <thead><tr><th>รหัสกิจกรรม</th><th>กิจกรรม / โครงการ</th><th>ผู้รับผิดชอบ</th><th class="num">งบประมาณ</th><th>ประเด็นที่สอดคล้อง</th><th></th></tr></thead>
        <tbody>${rows.length ? rows.map((p) => `<tr>
          <td class="code">${esc(p.data.activity.code || "—")}</td>
          <td><strong>${esc(p.data.activity.name || p.data.name || "(ยังไม่มีชื่อ)")}</strong>${p.data.name && p.data.activity.name ? `<small class="by">${esc(p.data.name)}</small>` : ""}</td>
          <td>${esc(p.data.activity.owner || p.data.leader)}</td>
          <td class="num">${money(M.projectBudget(p.data).total)}</td>
          <td class="code">${esc((p.data.issues || []).join(", ") || "—")}</td>
          <td class="pj-acts">
            ${canEdit(p) ? `<button class="link" type="button" data-act="edit" data-id="${esc(p.id)}">แก้ไข</button>` : ""}
            <button class="link" type="button" data-act="word" data-id="${esc(p.id)}">Word</button>
            ${canEdit(p) ? `<button class="link danger" type="button" data-act="del" data-id="${esc(p.id)}">ลบ</button>` : ""}
          </td></tr>`).join("")
        : `<tr><td colspan="6" class="empty">${st.list == null ? "กำลังโหลด…" : `<span class="ev-empty"><svg class="icon" aria-hidden="true"><use href="#i-clipboard-list"/></svg><strong>${st.mine && all.length ? "ยังไม่มีโครงการของคุณ" : "ยังไม่มีโครงการ"}</strong><small>${st.mine && all.length ? "กด “ทั้งโรงเรียน” เพื่อดูของทุกคน" : can("project:add") ? "กด “+ สร้างโครงการ” เพื่อเริ่มเขียนโครงการแรก" : "เมื่อมีการบันทึกโครงการ จะแสดงที่นี่"}</small></span>`}</td></tr>`}</tbody>
      </table></div>

      <h2>โครงการที่รองรับแต่ละประเด็นพิจารณา</h2>
      <p class="muted">นับจากโครงการทั้งโรงเรียนที่ติ๊กประเด็นไว้ในข้อ “ความสอดคล้อง”</p>
      <div class="coverage pj-coverage">${cfg.standards.map((s) => `
        <div class="panel cov-std" data-sc="${(((parseInt(s.code, 10) || 1) - 1) % 4) + 1}">${(() => {
          const done = s.issues.filter((i) => byIssue[i.code]).length;
          return `<h3><span>มาตรฐานที่ ${esc(s.code)}</span><small>${done}/${s.issues.length} ประเด็น</small></h3>
          <span class="ev-bar" aria-hidden="true"><i style="width:${s.issues.length ? Math.round(done / s.issues.length * 100) : 0}%"></i></span>`;
        })()}
          ${s.issues.map((i) => {
            const ps = byIssue[i.code] || [];
            return `<div class="cov-row pj-cov" title="${esc(i.name)}"><span class="code">${esc(i.code)}</span>
              <span class="pj-chips">${ps.length ? ps.map((p) => `<span class="pj-chip" title="${esc(title(p.data))}">${esc(p.data.activity.code || p.data.activity.name || p.data.name)}</span>`).join("") : `<span class="pj-none">ยังไม่มี</span>`}</span></div>`;
          }).join("")}
        </div>`).join("")}</div>`;
  }

  // ---------------------------------------------------------------- editor
  const val = (path) => { const v = M.getPath(st.edit, path); return v == null ? "" : v; };
  const inp = (path, label, o = {}) => `<label class="${o.cls || ""}">${label}
    <input data-f="${path}" value="${esc(val(path))}" ${o.type ? `type="${o.type}" inputmode="decimal"` : ""} placeholder="${esc(o.ph || "")}"></label>`;
  const area = (path, label, o = {}) => `<label class="${o.cls || "span-2"}">${label}
    <textarea data-f="${path}" rows="${o.rows || 4}" placeholder="${esc(o.ph || "")}">${esc(val(path))}</textarea></label>`;
  const checks = (key, items) => `<div class="pj-checks">${items.map((x) => `<label class="chk">
    <input type="checkbox" data-set="${key}" value="${esc(x.code)}" ${(st.edit[key] || []).includes(x.code) ? "checked" : ""}>
    <span><b>${esc(x.code)}</b> ${esc(x.text)}</span></label>`).join("")}</div>`;

  function quarterLabel(q) {
    const fy = Number(st.edit.fiscalYear) || 0;
    const yy = (n) => String(n).slice(-2);
    return ["", `1 ต.ค.–31 ธ.ค. ${yy(fy - 1)}`, `1 ม.ค.–31 มี.ค. ${yy(fy)}`, `1 เม.ย.–30 มิ.ย. ${yy(fy)}`, `1 ก.ค.–30 ก.ย. ${yy(fy)}`][q];
  }

  function budgetHtml() {
    const b = M.projectBudget(st.edit);
    return `<table class="pj-budget"><thead><tr><th>งบประมาณ</th>${[1, 2, 3, 4].map((q) => `<th>ไตรมาส ${q}<small>${quarterLabel(q)}</small></th>`).join("")}</tr></thead>
      <tbody><tr><td><strong>${money(b.total)}</strong></td>${b.q.map((v) => `<td>${v ? money(v) : "—"}</td>`).join("")}</tr></tbody></table>`;
  }

  function renderEditor(root) {
    const d = st.edit;
    const cfg = app().cfg;
    const D = window.IQA_DATA;
    const missions = (app().cfg.profile.missions || []).map((t, k) => ({ code: String(k + 1), text: t }));
    root.innerHTML = `
      <div class="pj-head">
        <button class="link" type="button" data-act="back">← กลับไปรายการโครงการ</button>
        <h2>${st.editId ? "แก้ไขโครงการ" : "สร้างโครงการใหม่"}</h2>
      </div>
      <form class="pj-form" novalidate>
        <fieldset class="panel form-grid"><legend>หัวโครงการ</legend>
          ${inp("fiscalYear", "ปีงบประมาณ", { type: "text" })}
          ${inp("adminGroup", "กลุ่มบริหารงาน", { ph: "เช่น วิชาการ" })}
          ${inp("dept", "กลุ่มสาระการเรียนรู้ / งาน", { cls: "span-2", ph: "เช่น วิทยาศาสตร์และเทคโนโลยี" })}
        </fieldset>

        <fieldset class="panel form-grid"><legend>1) ชื่อโครงการและกิจกรรม</legend>
          ${inp("name", "ชื่อโครงการ", { cls: "span-2", ph: "เช่น A51 ส่งเสริมความสามารถในการใช้เทคโนโลยีและการสื่อสาร" })}
          ${inp("leader", "ผู้รับผิดชอบโครงการ")}
          <span></span>
          ${inp("activity.code", "รหัสกิจกรรม", { ph: "เช่น A51-01-ก" })}
          ${inp("activity.name", "กิจกรรมในโครงการ", { ph: "เช่น ค่ายคอมพิวเตอร์" })}
          ${inp("activity.owner", "ผู้รับผิดชอบกิจกรรม")}
          <label>ลักษณะโครงการ<select data-f="activity.kind">${["ต่อเนื่อง", "ใหม่"].map((k) => `<option ${d.activity.kind === k ? "selected" : ""}>${k}</option>`).join("")}</select></label>
        </fieldset>

        <fieldset class="panel"><legend>2) รายละเอียดงบประมาณ <small>คำนวณจากข้อ 10 รายการจัดซื้อ/จัดจ้าง</small></legend>
          <div class="table-wrap" id="pj-budget">${budgetHtml()}</div>
        </fieldset>

        <fieldset class="panel"><legend>3) จำนวนผู้เข้าร่วมกิจกรรม</legend>
          <label class="chk"><input type="checkbox" data-f="participants.on" ${d.participants.on ? "checked" : ""}> <span>มีผู้เข้าร่วม (กรณีจัดค่าย/การอบรม/ประชุม) — ถ้าไม่ติ๊ก ข้อนี้จะไม่อยู่ในไฟล์ Word</span></label>
          <div class="pj-people" ${d.participants.on ? "" : "hidden"}>${PEOPLE.map(([k, l]) => inp(`participants.${k}`, l, { type: "text" })).join("")}</div>
        </fieldset>

        <fieldset class="panel"><legend>4) ความสอดคล้องกับนโยบาย</legend>
          <h4>มาตรฐานการศึกษา — ติ๊กประเด็นพิจารณา/ตัวชี้วัดมาตรฐานที่โครงการนี้รองรับ</h4>
          ${cfg.standards.map((s) => `<details class="pj-std" ${s.issues.some((i) => d.issues.includes(i.code)) ? "open" : ""}>
            <summary>มาตรฐานที่ ${esc(s.code)} ${esc(s.name)} <span class="pj-count">${s.issues.filter((i) => d.issues.includes(i.code)).length || ""}</span></summary>
            ${checks("issues", s.issues.map((i) => ({ code: i.code, text: i.name })))}</details>`).join("")}
          <h4>อุดมการณ์และเป้าหมายในการพัฒนานักเรียน</h4>${checks("goals", cfg.goals.map((g) => ({ code: g.code, text: g.text })))}
          <h4>พันธกิจโรงเรียน</h4>${missions.length ? checks("missions", missions) : `<p class="muted">ยังไม่มีพันธกิจในหลังบ้าน</p>`}
          <h4>กลยุทธ์โรงเรียน</h4>${checks("strategies", cfg.strategies.map((s) => ({ code: s.code, text: s.name })))}
        </fieldset>

        <fieldset class="panel form-grid"><legend>5–6) หลักการและเหตุผล · วัตถุประสงค์</legend>
          ${area("rationale", "หลักการและเหตุผล (เว้นบรรทัดระหว่างย่อหน้า)", { rows: 8 })}
          ${area("objectives", "วัตถุประสงค์ (บรรทัดละ 1 ข้อ ระบบใส่เลขข้อให้เอง)", { rows: 4, ph: "เพื่อพัฒนาความรู้และทักษะ…" })}
        </fieldset>

        <fieldset class="panel"><legend>7) วิธีการดำเนินงาน (PDCA)</legend>
          ${PHASES.map(([k, l]) => `<div class="pj-phase form-grid"><h4 class="span-2">${k} : ${l}</h4>
            ${area(`pdca.${k}.steps`, "ขั้นตอน (บรรทัดละ 1 ข้อ)", { rows: 3 })}
            ${inp(`pdca.${k}.period`, "ระยะเวลา", { ph: "เช่น ต.ค. – ธ.ค. 2569" })}
            ${inp(`pdca.${k}.owner`, "ผู้รับผิดชอบ")}</div>`).join("")}
        </fieldset>

        <fieldset class="panel"><legend>8–9) ตัวชี้วัดความสำเร็จและการประเมินผล</legend>
          <div class="pj-rows">${d.kpis.map((x, i) => `<div class="pj-kpi">
            <select data-f="kpis.${i}.type" aria-label="ประเภท"><option value="quant" ${x.type === "quant" ? "selected" : ""}>เชิงปริมาณ</option><option value="qual" ${x.type === "qual" ? "selected" : ""}>เชิงคุณภาพ</option></select>
            <input data-f="kpis.${i}.text" value="${esc(x.text)}" placeholder="ตัวชี้วัด" aria-label="ตัวชี้วัด">
            <input data-f="kpis.${i}.target" value="${esc(x.target)}" placeholder="เป้าหมาย เช่น ไม่น้อยกว่าร้อยละ 80" aria-label="เป้าหมาย">
            <input data-f="kpis.${i}.method" value="${esc(x.method)}" placeholder="วิธีการประเมิน" aria-label="วิธีการประเมิน">
            <input data-f="kpis.${i}.tool" value="${esc(x.tool)}" placeholder="เครื่องมือที่ใช้" aria-label="เครื่องมือที่ใช้">
            <button class="link danger" type="button" data-act="del-kpi" data-i="${i}" aria-label="ลบตัวชี้วัด">ลบ</button></div>`).join("")}</div>
          <button class="btn" type="button" data-act="add-kpi">+ เพิ่มตัวชี้วัด</button>
        </fieldset>

        <fieldset class="panel"><legend>10) รายละเอียดการจัดซื้อ/จัดจ้าง <small>ไม่มีจำนวน = ใส่ยอดรวมในช่องหน่วยละ</small></legend>
          <div class="table-wrap"><table class="pj-items"><thead><tr><th>ประเภท</th><th>ไตรมาส</th><th>รายการ</th><th>จำนวน</th><th>หน่วย</th><th>หน่วยละ (บาท)</th><th>ราคารวม</th><th></th></tr></thead>
          <tbody>${d.items.map((x, i) => `<tr>
            <td><select data-f="items.${i}.cat" aria-label="ประเภท"><option value="mat" ${x.cat !== "equip" ? "selected" : ""}>วัสดุ/งานจ้าง</option><option value="equip" ${x.cat === "equip" ? "selected" : ""}>ครุภัณฑ์</option></select></td>
            <td><select data-f="items.${i}.quarter" aria-label="ไตรมาส">${[1, 2, 3, 4].map((q) => `<option value="${q}" ${String(x.quarter) === String(q) ? "selected" : ""}>${q}</option>`).join("")}</select></td>
            <td><input data-f="items.${i}.name" value="${esc(x.name)}" aria-label="รายการ" placeholder="เช่น ค่าอาหารว่างครู 4 มื้อ มื้อละ 35 บาท"></td>
            <td><input class="n" data-f="items.${i}.qty" value="${esc(x.qty)}" inputmode="decimal" aria-label="จำนวน"></td>
            <td><input class="u" data-f="items.${i}.unit" value="${esc(x.unit)}" aria-label="หน่วย"></td>
            <td><input class="n" data-f="items.${i}.price" value="${esc(x.price)}" inputmode="decimal" aria-label="หน่วยละ"></td>
            <td class="num" data-amt="${i}">${money(M.itemAmount(x))}</td>
            <td><button class="link danger" type="button" data-act="del-item" data-i="${i}" aria-label="ลบรายการ">ลบ</button></td></tr>`).join("")}</tbody>
          <tfoot><tr><td colspan="6">รวมเป็นเงินทั้งสิ้น (บาท)</td><td class="num" id="pj-total">${money(M.projectBudget(d).total)}</td><td></td></tr></tfoot></table></div>
          <button class="btn" type="button" data-act="add-item">+ เพิ่มรายการ</button>
        </fieldset>

        <fieldset class="panel form-grid"><legend>ผู้ลงนาม</legend>
          ${inp("proposer.name", "ผู้เสนอโครงการ")}${inp("proposer.position", "ตำแหน่ง")}
          ${d.signers.map((s, i) => `${inp(`signers.${i}.name`, esc(s.role))}${inp(`signers.${i}.position`, "ตำแหน่ง")}`).join("")}
          <p class="muted span-2">ผู้อนุมัติโครงการ: ${esc(D.school.director)} ผู้อำนวยการ${esc(window.IQAApp.cfg.schoolInfo.name || D.school.name)}</p>
        </fieldset>

        <div class="pj-actions">
          <button class="btn primary" type="button" data-act="save">บันทึกโครงการ</button>
          <button class="btn" type="button" data-act="save-word">บันทึกแล้วดาวน์โหลด Word</button>
          <button class="link" type="button" data-act="back">ยกเลิก</button>
        </div>
      </form>`;
  }

  // ---------------------------------------------------------------- events
  function refreshMoney(root) {
    st.edit.items.forEach((x, i) => { const c = root.querySelector(`[data-amt="${i}"]`); if (c) c.textContent = money(M.itemAmount(x)); });
    $("#pj-total", root).textContent = money(M.projectBudget(st.edit).total);
    $("#pj-budget", root).innerHTML = budgetHtml();
  }

  async function save() {
    const d = st.edit;
    if (!String(d.name).trim() && !String(d.activity.name).trim()) { app().toast("กรุณาใส่ชื่อโครงการหรือชื่อกิจกรรม", "error"); return null; }
    const saved = await app().run(() => app().store.saveProject({ id: st.editId || undefined, data: d }), "บันทึกโครงการแล้ว");
    st.list = [...(st.list || []).filter((p) => p.id !== saved.id), saved];
    st.editId = saved.id;
    return saved;
  }

  const word = (p) => app().run(() => window.IQAExport.project(p.data, app().cfg), "ดาวน์โหลดไฟล์ Word แล้ว");

  function bind(root) {
    if (st.bound) return;
    st.bound = true;
    root.addEventListener("input", (e) => {
      const t = e.target;
      if (t.dataset.act === "search") { st.q = t.value; const pos = t.selectionStart; render(); const s = $("[data-act=search]", root); s.focus(); s.setSelectionRange(pos, pos); return; }
      if (!st.edit) return;
      if (t.dataset.set) {
        const k = t.dataset.set;
        const set = new Set(st.edit[k] || []);
        t.checked ? set.add(t.value) : set.delete(t.value);
        st.edit[k] = [...set].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
        const det = t.closest("details");
        if (det) $(".pj-count", det).textContent = det.querySelectorAll("input:checked").length || "";
        return;
      }
      const path = t.dataset.f;
      if (!path) return;
      M.setPath(st.edit, path, t.type === "checkbox" ? t.checked : t.value);
      if (path === "participants.on") $(".pj-people", root).hidden = !t.checked;
      if (path.startsWith("items.") || path === "fiscalYear") refreshMoney(root);
    });
    root.addEventListener("change", (e) => { if (e.target.tagName === "SELECT") e.target.dispatchEvent(new Event("input", { bubbles: true })); });

    root.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-act]");
      if (!b || b.tagName === "INPUT") return;
      const act = b.dataset.act;
      const p = b.dataset.id && (st.list || []).find((x) => x.id === b.dataset.id);
      if (act === "mine" || act === "all") { st.mine = act === "mine"; render(); }
      else if (act === "new") { st.edit = blank(); st.editId = ""; render(); window.scrollTo(0, 0); }
      else if (act === "edit" && p) { st.edit = { ...blank(), ...M.clone(p.data) }; st.editId = p.id; render(); window.scrollTo(0, 0); }
      else if (act === "word" && p) { b.disabled = true; try { await word(p); } catch (err) { /* toast */ } b.disabled = false; }
      else if (act === "del" && p) {
        if (!confirm(`ลบโครงการ “${title(p.data)}” ?`)) return;
        try { await app().run(() => app().store.deleteProject(p.id), "ลบโครงการแล้ว"); st.list = st.list.filter((x) => x.id !== p.id); render(); } catch (err) { /* toast */ }
      }
      else if (act === "back") {
        if (st.editId === "" && st.edit && JSON.stringify(st.edit) !== JSON.stringify(blank()) && !confirm("ยังไม่ได้บันทึก ออกจากหน้านี้?")) return;
        st.edit = null; render(); window.scrollTo(0, 0);
      }
      else if (act === "add-kpi") { st.edit.kpis.push({ type: "quant", text: "", target: "", method: "", tool: "" }); render(); }
      else if (act === "del-kpi") { st.edit.kpis.splice(Number(b.dataset.i), 1); render(); }
      else if (act === "add-item") {
        const last = st.edit.items[st.edit.items.length - 1] || {};
        st.edit.items.push({ cat: last.cat || "mat", quarter: last.quarter || "1", name: "", qty: "", unit: "", price: "" }); render();
      }
      else if (act === "del-item") { st.edit.items.splice(Number(b.dataset.i), 1); render(); }
      else if (act === "save" || act === "save-word") {
        b.disabled = true;
        try {
          const saved = await save();
          if (saved && act === "save-word") await word(saved);
        } catch (err) { /* toast */ } finally { b.disabled = false; }
      }
    });
  }

  async function render() {
    const root = $("#projects");
    bind(root);
    if (st.edit) { renderEditor(root); return; }
    renderList(root);
    if (!st.list || st.year !== app().year) { await load(true); renderList(root); }
  }

  // เปลี่ยนผู้ใช้/ปี: ล้างรายการให้โหลดใหม่ (ฉบับร่างที่กำลังแก้คงไว้)
  function reset() { st.list = null; }

  window.IQAProjects = { render, reset };
})();
