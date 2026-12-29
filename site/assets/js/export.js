/*
 * ดาวน์โหลดไฟล์: Excel (ข้อมูลทั้งปี) และ Word (ร่างรายงาน SAR)
 * ไลบรารีโหลดเมื่อกดดาวน์โหลดเท่านั้น:
 *   - assets/vendor/xlsx.mini.min.js  SheetJS CE 0.18.5 (Apache-2.0)
 *   - assets/vendor/docx.iife.js      docx 9.5.1 (MIT)
 */
(function () {
  "use strict";

  const app = () => window.IQAApp;
  const FONT = "TH Sarabun New";
  const pending = {};

  function loadScript(src) {
    if (pending[src]) return pending[src];
    pending[src] = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = resolve;
      s.onerror = () => { delete pending[src]; reject(new Error("โหลดตัวสร้างไฟล์ไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่")); };
      document.head.appendChild(s);
    });
    return pending[src];
  }

  // ข้อมูลรายงานของปีที่เลือก (ใช้ค่าตั้งค่าและผลที่ส่งมา หรือโหลดจากระบบ)
  async function yearModel(year, given) {
    const cfg = (given && given.cfg) || (await app().loadYearConfig(year));
    if (!cfg) throw new Error(`ยังไม่มีค่าตั้งค่าของปีการศึกษา ${year}`);
    const data = (given && given.data) || (await app().store.load(year));
    return app().reportModel(cfg, data);
  }

  function saveBlob(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
  }

  // ------------------------------------------------------------------ Excel
  async function excel(year, given) {
    await loadScript("assets/vendor/xlsx.mini.min.js");
    const m = await yearModel(year, given);
    const X = window.XLSX;
    const wb = X.utils.book_new();
    const add = (name, header, rows, widths) => {
      const ws = X.utils.aoa_to_sheet([header, ...rows]);
      ws["!cols"] = widths.map((w) => ({ wch: w }));
      ws["!autofilter"] = { ref: X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: header.length - 1 } }) };
      X.utils.book_append_sheet(wb, ws, name);
    };

    add("สรุปรายมาตรฐาน",
      ["มาตรฐานที่", "มาตรฐาน", "ค่าเป้าหมาย", "ผลการประเมิน", "ระดับคุณภาพ", `ผลปี ${m.previousYear}`],
      m.standards.map((s) => [s.code, s.name, s.targetText, s.label, s.levelName, s.prevLevelName]),
      [10, 50, 26, 18, 14, 14]);

    const rows = [];
    m.standards.forEach((s) => s.issues.forEach((i) => i.items.forEach((it) => rows.push([
      s.code, i.code, i.name, it.no, it.name, it.dir || "", it.prevTarget ?? "", it.target ?? "", it.unit || "",
      it.result, it.met || it.resultText || "", it.prev ?? "",
      i.label, i.computedLevelName, i.committeeLevelName, i.levelName, i.strengths, i.improve, i.evidence.join(", "),
    ]))));
    add("ตัวชี้วัดและผล",
      ["มาตรฐานที่", "ประเด็น", "ประเด็นพิจารณา", "ข้อ", "ตัวชี้วัด / รายการ", "ทิศทาง", `เป้าหมายปี ${m.previousYear}`, `เป้าหมายปี ${m.year}`, "หน่วย", "ผล",
        "เทียบเป้าหมาย", `ผลปี ${m.previousYear}`, "ผลรายประเด็น", "ระดับตามเกณฑ์", "ระดับที่คณะกรรมการตัดสิน", "ระดับคุณภาพ", "จุดเด่น", "จุดที่ควรพัฒนา", "หลักฐานอ้างอิง"],
      rows,
      [9, 8, 40, 6, 55, 11, 13, 13, 9, 9, 14, 11, 16, 14, 14, 13, 40, 40, 30]);

    add("หลักฐาน",
      ["รหัสหลักฐาน", "ชื่อหลักฐาน", "ประเด็น", "ขั้น PDCA", "ผู้รับผิดชอบ", "ลิงก์", "บันทึกเมื่อ", "ผู้บันทึก"],
      m.evidence.map((e) => [e.id, e.title, e.issue, e.phase, e.owner || "", e.url || "", e.createdAt ? new Date(e.createdAt).toLocaleString("th-TH") : "", e.createdBy || ""]),
      [20, 50, 9, 9, 24, 45, 20, 28]);

    add("เป้าหมาย", ["ข้อ", "เป้าหมาย"], m.goals.map((g) => [g.code, g.text]), [6, 110]);

    const goalCode = Object.fromEntries(m.goals.map((g) => [g.id, g.code]));
    add("กลยุทธ์",
      ["กลยุทธ์ที่", "กลยุทธ์", "มาตรฐานที่เชื่อมโยง", "เป้าหมายที่เชื่อมโยง"],
      m.strategies.map((s) => [s.code, s.name, s.standards.join(", "), s.goals.map((id) => goalCode[id]).filter(Boolean).join(", ")]),
      [10, 90, 20, 22]);

    X.writeFile(wb, `IQA-data-${m.year}.xlsx`, { compression: true });
    return { file: `IQA-data-${m.year}.xlsx`, rows: rows.length };
  }

  // ------------------------------------------------------------------ Word
  async function word(year, given) {
    await loadScript("assets/vendor/docx.iife.js");
    const m = await yearModel(year, given);
    const W = window.docx;
    const { Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, AlignmentType, BorderStyle, TableLayoutType } = W;
    // ตัดคำไทยด้วย zero-width space ให้ Word ขึ้นบรรทัดใหม่ตรงรอยคำ (เหมือนไฟล์ประกาศ)
    const seg = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("th", { granularity: "word" }) : null;
    const TH = /[\u0E00-\u0E7F]/;
    const thai = (t) => (seg ? [...seg.segment(t)].map((x) => x.segment).reduce((acc, x, k, a) => acc + (k && TH.test(a[k - 1]) && TH.test(x) ? "\u200B" : "") + x, "") : t);

    const run = (text, o = {}) => new TextRun({ text: thai(String(text ?? "")), font: FONT, size: o.size || 32, bold: o.bold, color: o.color, language: { value: "th-TH", bidirectional: "th-TH" } });
    const para = (parts, o = {}) => new Paragraph({
      children: (Array.isArray(parts) ? parts : [parts]).map((p) => (typeof p === "string" ? run(p) : p)),
      alignment: o.align, heading: o.heading, spacing: { after: o.after ?? 80, before: o.before ?? 0 }, bullet: o.bullet ? { level: 0 } : undefined,
    });
    const border = { style: BorderStyle.SINGLE, size: 4, color: "999999" };
    const cell = (text, o = {}) => new TableCell({
      children: [para(run(text, { bold: o.bold, size: 30 }), { after: 0, align: o.align })],
      width: { size: o.w, type: WidthType.DXA },
      shading: o.head ? { fill: "E8ECF3" } : undefined,
      margins: { top: 40, bottom: 40, left: 80, right: 80 },
      borders: { top: border, bottom: border, left: border, right: border },
    });
    // Word ไม่สนความกว้างแบบร้อยละ: แปลงเป็น twips ของ A4 หักขอบ (11906 − 1700 − 1440 = 8766)
    const table = (header, rows, pct) => { const widths = pct.map((p) => Math.round(p * 87.66)); return new Table({
      width: { size: 8766, type: WidthType.DXA }, columnWidths: widths, layout: TableLayoutType.FIXED,
      rows: [
        new TableRow({ tableHeader: true, children: header.map((h, k) => cell(h, { bold: true, head: true, w: widths[k] })) }),
        ...rows.map((r) => new TableRow({ cantSplit: true, children: r.map((v, k) => cell(v, { w: widths[k], align: k > 0 && pct[k] < 20 ? AlignmentType.CENTER : undefined })) })),
      ],
    }); };

    const body = [
      para(run("รายงานผลการประเมินตนเองของสถานศึกษา (Self-Assessment Report: SAR)", { size: 40, bold: true }), { align: AlignmentType.CENTER, after: 60 }),
      para(run(m.school, { size: 36, bold: true }), { align: AlignmentType.CENTER, after: 60 }),
      para(run(`ปีการศึกษา ${m.year}`, { size: 36 }), { align: AlignmentType.CENTER, after: 360 }),
      para(run("สรุปผลการประเมินรายมาตรฐาน", { size: 36, bold: true }), { heading: HeadingLevel.HEADING_1, after: 120 }),
      table(["มาตรฐาน", "ค่าเป้าหมาย", "ผลการประเมิน", "ระดับคุณภาพ"],
        m.standards.map((s) => [`มาตรฐานที่ ${s.code} ${s.name}`, s.targetText, s.label || "-", s.levelName || "ยังไม่ประเมิน"]),
        [46, 20, 18, 16]),
    ];

    m.standards.forEach((s) => {
      body.push(para(run(`มาตรฐานที่ ${s.code} ${s.name}`, { size: 36, bold: true }), { heading: HeadingLevel.HEADING_1, before: 360, after: 80 }));
      body.push(para([run("ระดับคุณภาพ: ", { bold: true }), run(`${s.levelName || "ยังไม่ประเมิน"}${s.label ? ` (${s.label})` : ""}`), run(`   ค่าเป้าหมาย: ${s.targetText || "-"}`)]));
      s.issues.forEach((i) => {
        body.push(para(run(`${i.code} ${i.name}`, { size: 32, bold: true }), { heading: HeadingLevel.HEADING_2, before: 200, after: 60 }));
        body.push(para([run("ระดับคุณภาพ: ", { bold: true }), run(`${i.levelName || "ยังไม่ประเมิน"}${i.label ? ` (${i.label})` : ""}${i.committeeLevelName ? " — ตัดสินโดยคณะกรรมการ" : ""}`)]));
        if (i.kind === "indicators") {
          body.push(table(["ตัวชี้วัด", `เป้าหมายปี ${m.previousYear}`, `เป้าหมายปี ${m.year}`, "ผล", `ผลปี ${m.previousYear}`],
            i.items.map((it) => [`${it.no}. ${it.name}`, it.prevTargetText, it.targetText, it.resultText || "-", it.prevText]),
            [44, 14, 14, 12, 16]));
        } else {
          i.items.forEach((it) => body.push(para(`${it.resultText ? (it.resultText === "ปฏิบัติได้" ? "✓ " : it.resultText.startsWith("ระดับ") ? `${it.resultText}: ` : "– ") : "– "}${it.name}`, { bullet: true, after: 40 })));
        }
        if (i.strengths) body.push(para([run("จุดเด่น: ", { bold: true }), run(i.strengths)], { before: 80 }));
        if (i.improve) body.push(para([run("จุดที่ควรพัฒนา: ", { bold: true }), run(i.improve)]));
        body.push(para(run(`หลักฐานอ้างอิง (${i.evidence.length}): ${i.evidence.join(", ") || "-"}`, { size: 28, color: "555555" })));
      });
    });

    const doc = new Document({
      creator: m.school,
      title: `SAR ปีการศึกษา ${m.year}`,
      styles: { default: { document: { run: { font: FONT, size: 32 } } } },
      sections: [{ properties: { page: { margin: { top: 1440, bottom: 1440, left: 1700, right: 1440 } } }, children: body }],
    });
    const blob = await Packer.toBlob(doc);
    const name = `SAR-${m.year}-draft.docx`;
    saveBlob(blob, name);
    return { file: name };
  }

  // ------------------------------------------------------------------ ประกาศค่าเป้าหมาย (Word)
  // ประกาศการใช้มาตรฐาน + รายการมาตรฐาน + ประกาศค่าเป้าหมาย + ตารางค่าเป้าหมายรายมาตรฐาน
  // ค่าเป้าหมายของหัวข้อ/ประเด็น/มาตรฐานคำนวณจากตัวชี้วัด (IQAModel) จึงตรงกันทุกหน้า
  async function announcement(cfg) {
    await loadScript("assets/vendor/docx.iife.js");
    const M = window.IQAModel;
    const D = window.IQA_DATA;
    const W = window.docx;
    const { Document, Packer, Paragraph, TextRun, ImageRun, Table, TableRow, TableCell, WidthType, AlignmentType, BorderStyle, VerticalAlign, TableLayoutType } = W;
    const school = window.IQAApp.cfg.schoolInfo.name || D.school.name;
    const Y = cfg.academicYear;
    const an = cfg.announce || {};
    const JUSTIFY = AlignmentType.THAI_DISTRIBUTE || AlignmentType.JUSTIFIED;

    const n2 = (v) => String(Math.round(Number(v) * 100) / 100);
    // ภาษาไทยต้องตั้ง w:lang ไม่งั้น Word กระจายตัวอักษร (thaiDistribute) ผิด
    // ใส่ช่องว่างความกว้างศูนย์ระหว่างคำไทย: Word ที่ไม่มีพจนานุกรมไทยจะตัดบรรทัดได้เฉพาะที่เว้นวรรค แล้วกระจายตัวอักษรห่าง
    const seg = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("th", { granularity: "word" }) : null;
    const thai = (t) => (seg ? [...seg.segment(t)].map((x) => x.segment).join("\u200B") : t);
    const run = (text, o = {}) => new TextRun({ text: thai(String(text ?? "")), font: FONT, size: o.size || 32, bold: o.bold, color: o.color, language: { value: "th-TH", bidirectional: "th-TH" } });
    const cn = (code, name) => `${code}\u00A0${name}`; // รหัสติดกับชื่อ ไม่ให้ตัดบรรทัดหลังรหัส
    const para = (text, o = {}) => new Paragraph({
      children: Array.isArray(text) ? text : [run(text, o)],
      alignment: o.align, pageBreakBefore: o.pageBreak, keepNext: o.keepNext, spacing: { after: o.after ?? 0, before: o.before ?? 0 },
      indent: o.firstLine || o.left ? { firstLine: o.firstLine, left: o.left } : undefined,
    });
    const border = { style: BorderStyle.SINGLE, size: 4, color: "000000" };
    const borders = { top: border, bottom: border, left: border, right: border };
    // c = { t: ข้อความหรืออาร์เรย์บรรทัด, b: ตัวหนา, fill, align, span, w }
    const cell = (c) => new TableCell({
      children: (Array.isArray(c.t) ? c.t : [c.t]).map((t) => para(t, { bold: c.b, size: 30, align: c.align, color: c.color, keepNext: c.keep })),
      columnSpan: c.span,
      shading: c.fill ? { fill: c.fill } : undefined, verticalAlign: VerticalAlign.CENTER,
      margins: { top: 30, bottom: 30, left: 90, right: 90 }, borders,
    });
    // ความกว้างหน้ากระดาษ A4 หักขอบ = 9071 twips; Word ไม่สนความกว้างแบบร้อยละ จึงกำหนด columnWidths
    // keep: ทั้งตารางอยู่หน้าเดียวกัน (ตารางเกณฑ์สั้น ๆ); แถวยาวที่รวมคอลัมน์ให้แยกข้ามหน้าได้
    const table = (rows, widths = [6700, 2371], keep = false) => new Table({ width: { size: 9071, type: WidthType.DXA }, columnWidths: widths, layout: TableLayoutType.FIXED,
      rows: rows.map((r, k) => new TableRow({ cantSplit: !r.some((c) => c.span), children: r.map((c) => cell({ ...c, keep: keep && k < rows.length - 1 })) })) });
    const C = AlignmentType.CENTER;
    const HEAD = "D5DCE8", STD = "ACB9CA", GRP = "DCE3ED";

    const garuda = await (await fetch("assets/img/garuda.png")).arrayBuffer();
    const emblem = () => new Paragraph({ alignment: C, children: [new ImageRun({ type: "png", data: garuda, transformation: { width: 96, height: 96 } })] });
    const sign = () => [
      para(`ประกาศ ณ วันที่ ${an.date || "...................................."}`, { left: 1700, before: 160, after: 680, keepNext: true }),
      para(`(${an.signer || "...................................."})`, { align: C, left: 3600, keepNext: true }),
      para(an.position || "", { align: C, left: 3600 }),
    ];
    const preamble = "พระราชบัญญัติการศึกษาแห่งชาติ พ.ศ.2542 และที่แก้ไขเพิ่มเติม (ฉบับที่ 2) พ.ศ.2545 กำหนดให้หน่วยงานต้นสังกัดและสถานศึกษา จัดให้มีระบบการประกันคุณภาพภายในของสถานศึกษา อันนำไปสู่การกำหนดให้มีมาตรฐานการศึกษาขั้นพื้นฐานขึ้น ประกอบกับได้มีการประกาศใช้กฎกระทรวง การประกันคุณภาพการศึกษา พ.ศ.2561 และกระทรวงศึกษาธิการมีการประกาศให้ใช้มาตรฐานการศึกษาระดับปฐมวัย ระดับการศึกษาขั้นพื้นฐาน และระดับการศึกษาขั้นพื้นฐานศูนย์การศึกษาพิเศษ พ.ศ.2561 ลงวันที่ 6 สิงหาคม 2561 สำหรับให้สถานศึกษาใช้เป็นแนวทางดำเนินงาน เพื่อการประกันคุณภาพภายในของสถานศึกษา และเตรียมการสำหรับการประเมินคุณภาพภายนอก";
    const body = (t) => para(t, { align: JUSTIFY, firstLine: 1134, after: 60 });
    const titleBlock = (lines, pageBreak) => [
      ...(pageBreak ? [para("", { pageBreak: true })] : []), emblem(),
      ...lines.map((t, k) => para(t, { bold: true, align: C, before: k ? 0 : 120 })),
      para("******************************************************", { align: C, after: 160 }),
    ];

    // ค่าเป้าหมายรายระดับ
    const level = (s, v) => (v == null ? "" : M.levelFor(v, s.bands).name);
    const pct = (s) => s.method === "percent";
    const stdT = (s) => (pct(s) ? M.standardTarget(s) : null);
    const issueGroups = (s) => {
      const gs = M.groupsOf(s);
      const inGroup = (i) => gs.find((g) => String(i.code).startsWith(g.code + "."));
      const out = []; let last = null;
      s.issues.forEach((i) => { const g = inGroup(i) || null; if (g !== last && g) out.push({ g }); last = g; out.push({ i }); });
      return out;
    };
    const indTarget = (s, ind) => {
      if (ind.target === "" || ind.target == null) return "-";
      const v = n2(ind.target);
      const pre = ind.dir === "min" ? "ไม่เกิน " : "";
      if (pct(s)) return pre + v;
      return !ind.unit || ind.unit === "%" ? `${pre}ร้อยละ ${v}` : `${pre || "ไม่น้อยกว่า "}${v} ${ind.unit}`;
    };
    const stds = cfg.standards;

    const doc = [];
    // 1) ประกาศการใช้มาตรฐาน
    doc.push(...titleBlock([`ประกาศ${school}`, "เรื่อง การใช้มาตรฐานการศึกษาของสถานศึกษา ระดับการศึกษาขั้นพื้นฐาน", `เพื่อการประกันคุณภาพภายในของสถานศึกษา ประจำปีการศึกษา ${Y}`]));
    doc.push(body(preamble + " ซึ่งจะทำให้เกิดความมั่นใจแก่ผู้มีส่วนเกี่ยวข้องทุกฝ่ายว่าการจัดการศึกษาของสถานศึกษามีคุณภาพ ได้มาตรฐาน และคงรักษาไว้ซึ่งมาตรฐานจากการดำเนินงานประกันคุณภาพภายในของสถานศึกษา"));
    doc.push(body(`${school} จึงกำหนดมาตรฐานการศึกษาของสถานศึกษา ระดับการศึกษาขั้นพื้นฐาน โดยความเห็นชอบของคณะกรรมการสถานศึกษาขั้นพื้นฐาน และการมีส่วนร่วมของผู้เกี่ยวข้อง ทั้งบุคลากรทุกคนในโรงเรียน ผู้ปกครอง และประชาชนในชุมชน ให้เหมาะสมและสอดคล้องกัน เพื่อนำไปสู่การพัฒนาคุณภาพการศึกษา การประเมินคุณภาพภายใน และเพื่อรองรับการประเมินคุณภาพการศึกษาภายนอก`));
    doc.push(body(`${school} จึงประกาศการใช้มาตรฐานการศึกษาของสถานศึกษา ระดับการศึกษาขั้นพื้นฐาน ตามเอกสารแนบท้ายประกาศนี้ เพื่อเป็นเป้าหมายในการพัฒนาคุณภาพและมาตรฐานการศึกษา ระดับการศึกษาขั้นพื้นฐาน และการประเมินคุณภาพภายในสถานศึกษา`));
    doc.push(...sign());

    // 2) รายการมาตรฐานแนบท้าย
    ["มาตรฐานการศึกษาของสถานศึกษา", `แนบท้ายประกาศ${school}`, "เรื่อง การใช้มาตรฐานการศึกษาของสถานศึกษา ระดับการศึกษาขั้นพื้นฐาน", `เพื่อการประกันคุณภาพภายในของสถานศึกษา ประจำปีการศึกษา ${Y}`]
      .forEach((t, k) => doc.push(para(t, { bold: true, align: C, pageBreak: k === 0, after: k === 3 ? 200 : 0 })));
    const listRows = [[{ t: "มาตรฐานการศึกษา", b: true, align: C, fill: HEAD }]];
    stds.forEach((s) => {
      listRows.push([{ t: `มาตรฐานที่ ${s.code} ${s.name}`, b: true, fill: STD }]);
      issueGroups(s).forEach((x) => listRows.push(x.g ? [{ t: cn(x.g.code, x.g.name), b: true, fill: GRP }] : [{ t: cn(x.i.code, x.i.name) }]));
    });
    doc.push(table(listRows, [9071]));

    // 3) ประกาศค่าเป้าหมาย
    doc.push(...titleBlock([`ประกาศ${school}`, `เรื่อง กำหนดค่าเป้าหมายตามมาตรฐานการศึกษาของสถานศึกษา ปีการศึกษา ${Y}`], true));
    doc.push(body(preamble));
    doc.push(body(`เพื่อให้การพัฒนาคุณภาพการศึกษาของ${school} มีคุณภาพและได้มาตรฐานตามที่สถานศึกษากำหนด จึงกำหนดค่าเป้าหมาย ระดับการศึกษาขั้นพื้นฐาน ในปีการศึกษา ${Y} โดยความเห็นชอบของคณะกรรมการสถานศึกษาขั้นพื้นฐาน รายละเอียดการกำหนดค่าเป้าหมายตามเอกสารแนบท้ายประกาศนี้`));
    doc.push(...sign());

    // 4) ตารางสรุปค่าเป้าหมาย
    ["กำหนดค่าเป้าหมายตามมาตรฐานการศึกษาระดับการศึกษาขั้นพื้นฐาน", `${school} ปีการศึกษา ${Y}`]
      .forEach((t, k) => doc.push(para(t, { bold: true, align: C, pageBreak: k === 0, after: k === 1 ? 200 : 0 })));
    const sumRows = [[{ t: "มาตรฐานการศึกษา", b: true, align: C, fill: HEAD }, { t: "กำหนดค่าเป้าหมาย", b: true, align: C, fill: HEAD }]];
    stds.forEach((s) => {
      const t = stdT(s);
      sumRows.push([{ t: `มาตรฐานที่ ${s.code} ${s.name}`, b: true, fill: STD }, { t: t ? `ร้อยละ ${n2(t.value)}` : s.targetText || "-", b: true, fill: STD, align: C }]);
      issueGroups(s).forEach((x) => {
        if (x.g) { const v = M.groupTarget(s, x.g.code); sumRows.push([{ t: cn(x.g.code, x.g.name), b: true, fill: GRP }, { t: pct(s) && v != null ? `ร้อยละ ${n2(v)}` : s.targetText || "-", b: true, fill: GRP, align: C }]); return; }
        const v = pct(s) ? M.issueTarget(x.i) : null;
        sumRows.push([{ t: cn(x.i.code, x.i.name) }, { t: v != null ? `ร้อยละ ${n2(v)}` : s.targetText || "-", align: C }]);
      });
    });
    doc.push(table(sumRows));

    // 5) รายละเอียดรายมาตรฐาน
    stds.forEach((s) => {
      const t = stdT(s);
      const lvText = t ? t.text.split(" (")[0] : s.targetText || "";
      doc.push(para("", { pageBreak: true }));
      doc.push(table([[{ t: `มาตรฐานที่ ${s.code} ${s.name}`, b: true, fill: STD }, { t: lvText, b: true, fill: STD, align: C }]]));
      doc.push(para("", { after: 120 }));
      const head = pct(s) ? "ค่าเป้าหมาย (ร้อยละ)" : s.method === "checklist" ? "ค่าเป้าหมาย ระดับคุณภาพ" : "ค่าเป้าหมาย";
      const rows = [[{ t: "ประเด็นการพิจารณา", b: true, align: C, fill: HEAD }, { t: head, b: true, align: C, fill: HEAD }]];
      if (t) rows.push([{ t: `มาตรฐานที่ ${s.code} ${s.name}`, b: true, fill: STD }, { t: `${level(s, t.value)} (${n2(t.value)})`, b: true, fill: STD, align: C }]);
      issueGroups(s).forEach((x) => {
        if (x.g) {
          const v = M.groupTarget(s, x.g.code);
          rows.push([{ t: cn(x.g.code, x.g.name), b: true, fill: STD }, { t: pct(s) && v != null ? `${level(s, v)} (${n2(v)})` : s.targetText || "", b: true, fill: STD, align: C }]);
          return;
        }
        const i = x.i;
        const v = pct(s) ? M.issueTarget(i) : null;
        rows.push([{ t: cn(i.code, i.name), b: true, fill: GRP }, { t: v != null ? `${level(s, v)} (${n2(v)})` : s.targetText || "", b: true, fill: GRP, align: C }]);
        if (i.indicators) i.indicators.forEach((ind, k) => rows.push([{ t: `${k + 1}) ${ind.name}` }, { t: indTarget(s, ind), align: C }]));
        if (i.checklist) {
          const n = i.checklist.length;
          rows.push([{ span: 2, t: [
            ...i.checklist.map((c, k) => cn(`${i.code}.${k + 1}`, c.text)),
            "เกณฑ์การประเมินคุณภาพ",
            ...[5, 4, 3, 2, 1].map((lv) => `- สถานศึกษาปฏิบัติได้ ${lv === 5 && n > 5 ? "5 ข้อขึ้นไป" : `${lv} ข้อ`} ระดับ ${M.levelFor(0, [{ level: lv, min: 0 }]).name}`),
          ] }]);
        }
        if (i.rubric) {
          rows.push([{ span: 2, t: ["เกณฑ์การประเมินคุณภาพ", ...[5, 4, 3, 2, 1].map((lv) => `${M.levelFor(0, [{ level: lv, min: 0 }]).name} (${lv}): ${i.rubric[lv - 1] || "-"}`)] }]);
        }
      });
      doc.push(table(rows));

      // เกณฑ์ระดับคุณภาพของมาตรฐาน
      const isScore = s.method === "checklist";
      const bands = [...((isScore ? s.scoreBands : s.bands) || (isScore ? M.DEFAULT_SCORE_BANDS : M.DEFAULT_BANDS))].sort((a, b) => b.min - a.min);
      const max = s.issues.length * 5;
      const range = (b, k) => {
        const upper = k === 0 ? null : bands[k - 1].min;
        if (isScore) return `${b.min} - ${upper == null ? max : upper - 1}`;
        if (upper == null) return `ร้อยละ ${n2(b.min)} ขึ้นไป`;
        if (k === bands.length - 1) return `ต่ำกว่าร้อยละ ${n2(upper)}`;
        return `ร้อยละ ${n2(b.min)} - ${n2(upper - 0.01)}`;
      };
      doc.push(para(`ระดับคุณภาพ มาตรฐานที่ ${s.code} ${s.name}`, { bold: true, before: 320, after: 120, keepNext: true }));
      doc.push(table([
        [{ t: "ระดับคุณภาพ", b: true, align: C, fill: HEAD }, { t: isScore ? "คะแนน" : s.method === "achievement" ? "ร้อยละความสำเร็จเทียบกับค่าเป้าหมาย" : "ค่าร้อยละ", b: true, align: C, fill: HEAD, w: 65 }],
        ...bands.map((b, k) => [{ t: M.levelFor(0, [{ level: b.level, min: 0 }]).name, align: C }, { t: range(b, k), align: C }]),
      ], [3000, 6071], true));
    });

    const file = new Document({
      creator: school,
      title: `ประกาศค่าเป้าหมาย ปีการศึกษา ${Y}`,
      styles: { default: { document: { run: { font: FONT, size: 32 } } } },
      sections: [{ properties: { page: { margin: { top: 1134, bottom: 1134, left: 1701, right: 1134 } } }, children: doc }],
    });
    const name = `ประกาศค่าเป้าหมาย-${Y}.docx`;
    saveBlob(await Packer.toBlob(file), name);
    return { file: name };
  }

  // ------------------------------------------------------------------ โครงการตามแผนปฏิบัติการ (Word)
  // ตามแบบฟอร์มโครงการของโรงเรียน: ข้อ 3 (ผู้เข้าร่วม) มีเฉพาะเมื่อติ๊ก ข้อถัดไปจึงเลื่อนเลขตาม
  async function project(d, cfg) {
    await loadScript("assets/vendor/docx.iife.js");
    const M = window.IQAModel;
    const D = window.IQA_DATA;
    const W = window.docx;
    const { Document, Packer, Paragraph, TextRun, ImageRun, Table, TableRow, TableCell, WidthType, AlignmentType, BorderStyle,
      VerticalAlign, TableLayoutType, Header, PageNumber, UnderlineType } = W;
    const C = AlignmentType.CENTER, R = AlignmentType.RIGHT;
    const JUSTIFY = AlignmentType.THAI_DISTRIBUTE || AlignmentType.JUSTIFIED;
    const TH = /[฀-๿]/;
    const seg = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("th", { granularity: "word" }) : null;
    const thai = (t) => (seg ? [...seg.segment(t)].map((x) => x.segment).reduce((acc, x, k, a) => acc + (k && TH.test(a[k - 1]) && TH.test(x) ? "​" : "") + x, "") : t);
    const run = (text, o = {}) => new TextRun({ text: thai(String(text ?? "")), font: FONT, size: o.size || 32, bold: o.bold,
      underline: o.u ? { type: UnderlineType.DOTTED } : undefined, language: { value: "th-TH", bidirectional: "th-TH" } });
    const para = (parts, o = {}) => new Paragraph({
      children: (Array.isArray(parts) ? parts : [parts]).map((p) => (typeof p === "string" ? run(p, o) : p)),
      alignment: o.align, keepNext: o.keepNext, spacing: { after: o.after ?? 0, before: o.before ?? 0 },
      indent: o.left || o.firstLine ? { left: o.left, firstLine: o.firstLine } : undefined,
    });
    const lines = (t) => String(t || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    const money = (v) => Number(v || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
    const blankDash = (v) => (v === "" || v == null ? "-" : String(v));

    const line = { style: BorderStyle.SINGLE, size: 4, color: "000000" };
    const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
    const HEAD = "F1ECE2", SUB = "EFEFEF";
    // c = { t: ข้อความ/อาร์เรย์บรรทัด/อาร์เรย์ของ {t,b}, b, fill, align, span, vspan }
    const cell = (c) => new TableCell({
      children: (Array.isArray(c.t) ? c.t : [c.t]).map((t) => (typeof t === "object" && t !== null
        ? para(t.t, { bold: t.b, size: 32, align: c.align, keepNext: c.keep }) : para(String(t ?? ""), { bold: c.b, size: 32, align: c.align, keepNext: c.keep }))),
      columnSpan: c.span, rowSpan: c.vspan, shading: c.fill ? { fill: c.fill } : undefined,
      verticalAlign: c.top ? VerticalAlign.TOP : VerticalAlign.CENTER,
      margins: { top: 20, bottom: 20, left: 80, right: 80 },
      borders: c.nob ? { top: none, bottom: none, left: none, right: none } : { top: line, bottom: line, left: line, right: line },
    });
    const FULL = 9071; // A4 หักขอบ 1.5 / 1 นิ้ว (ซ้าย 1701 ขวา 1134)
    const table = (rows, widths, o = {}) => new Table({ width: { size: FULL, type: WidthType.DXA }, columnWidths: widths, layout: TableLayoutType.FIXED,
      // keep: จำนวนแถวแรกที่ต้องอยู่หน้าเดียวกับแถวถัดไป (หัวตารางไม่ค้างท้ายหน้า)
      rows: rows.map((r, k) => new TableRow({ tableHeader: o.head && k < o.head, cantSplit: true, children: r.map((c) => cell({ ...c, keep: k < (o.keep || 0) })) })) });
    const h = (t) => para(t, { bold: true, before: 200, after: 80, keepNext: true });

    const a = d.activity || {};
    const actName = a.name || d.name || "";
    const fy = String(d.fiscalYear || "");
    const yy = (n) => String(n).slice(-2);
    const fyn = Number(fy) || 0;
    const qLabel = [`1ต.ค.-31 ธ.ค.${yy(fyn - 1)}`, `1ม.ค.-31 มี.ค.${yy(fyn)}`, `1เม.ย.-30 มิ.ย.${yy(fyn)}`, `1ก.ค.-30 ก.ย.${yy(fyn)}`];
    const qLong = [`1 ต.ค. - 31 ธ.ค. ${yy(fyn - 1)}`, `1 ม.ค. - 31 มี.ค. ${yy(fyn)}`, `1 เม.ย. - 30 มิ.ย. ${yy(fyn)}`, `1 ก.ค. - 30 ก.ย. ${yy(fyn)}`];
    const budget = M.projectBudget(d);
    const box = (on) => (on ? "☑" : "☐");
    const checkRow = (label, items, chosen) => [
      para(label, { left: 851 }),
      para([run("ข้อที่   ", {}), ...items.flatMap((c) => [new TextRun({ text: box((chosen || []).includes(c)) + " ", font: "Segoe UI Symbol", size: 32 }), run(c + "    ")])], { left: 851 }),
    ];
    let no = 0;
    const sec = (t) => h(`${++no}) ${t}`);
    const body = [];

    const crest = await (await fetch("assets/img/crest.png")).arrayBuffer();
    body.push(new Paragraph({ alignment: C, children: [new ImageRun({ type: "png", data: crest, transformation: { width: 64, height: 84 } })] }));
    body.push(para(`โครงการตามแผนปฏิบัติการ ประจำปีงบประมาณ ${fy}`, { bold: true, align: C, before: 120 }));
    body.push(para([run("กลุ่มบริหารงาน ", { bold: true }), run(`  ${d.adminGroup || "        "}  `, { u: true }), run("  กลุ่มสาระการเรียนรู้ ", { bold: true }), run(`  ${d.dept || "        "}  `, { u: true })], { align: C, after: 160 }));

    body.push(para([run(`${++no}) ชื่อโครงการ : `, { bold: true }), run(d.name || "")], { before: 120 }));
    body.push(para([run("ผู้รับผิดชอบโครงการ : ", { bold: true }), run(d.leader || "")], { left: 284, after: 120 }));
    body.push(table([
      [{ t: "รหัสกิจกรรม", b: true, fill: HEAD, align: C }, { t: "กิจกรรมในโครงการ", b: true, fill: HEAD, align: C }, { t: "ผู้รับผิดชอบ", b: true, fill: HEAD, align: C }, { t: "ลักษณะโครงการ", b: true, fill: HEAD, align: C }],
      [{ t: a.code || "", align: C }, { t: actName }, { t: a.owner || "" }, { t: a.kind || "", align: C }],
    ], [1400, 4000, 2470, 1201], { keep: 1 }));

    body.push(sec("รายละเอียดงบประมาณ"));
    body.push(table([
      [{ t: "รหัสกิจกรรม", b: true, fill: HEAD, align: C }, { t: "กิจกรรมในโครงการ", b: true, fill: HEAD, align: C }, { t: "งบประมาณ", b: true, fill: HEAD, align: C },
        ...[1, 2, 3, 4].map((q) => ({ t: [{ t: `ไตรมาส\u00A0${q}`, b: true }, { t: qLabel[q - 1] }], fill: HEAD, align: C }))],
      [{ t: a.code || "", align: C }, { t: actName }, { t: money(budget.total), align: C }, ...budget.q.map((v) => ({ t: v ? money(v) : "", align: C }))],
    ], [1250, 2121, 1300, 1100, 1100, 1100, 1100], { keep: 1 }));

    const pp = d.participants || {};
    if (pp.on) {
      body.push(para([run(`${++no}) จำนวนผู้เข้าร่วมกิจกรรม `, { bold: true }), run("(กรณีจัดค่าย/การอบรม/ประชุม)")], { before: 200, after: 80, keepNext: true }));
      body.push(table([
        [{ t: "รหัสกิจกรรม", b: true, fill: HEAD, align: C, vspan: 2 }, { t: "กิจกรรมในโครงการ", b: true, fill: HEAD, align: C, vspan: 2 }, { t: "จำนวนผู้เข้าร่วม (ลงชื่อเข้าร่วมกิจกรรม)", b: true, fill: HEAD, align: C, span: 5 }],
        ["นร.", "ครู", "ผู้บริหาร", "วิทยากร", "อื่นๆ"].map((t) => ({ t, b: true, fill: HEAD, align: C })),
        [{ t: a.code || "", align: C }, { t: actName }, ...["students", "teachers", "admins", "speakers", "others"].map((k) => ({ t: blankDash(pp[k]), align: C }))],
      ], [1400, 3371, 800, 800, 1000, 900, 800], { keep: 2 }));
    }

    body.push(sec("ความสอดคล้องของโครงการ/กิจกรรมกับนโยบายต่าง ๆ"));
    const stds = cfg.standards.map((s) => s.code);
    const stdOn = [...new Set((d.issues || []).map((c) => String(c).split(".")[0]))];
    body.push(para("มาตรฐานการศึกษาขั้นพื้นฐาน", { left: 851 }));
    body.push(para([run("มาตรฐานที่   "), ...stds.flatMap((c) => [new TextRun({ text: box(stdOn.includes(c)) + " ", font: "Segoe UI Symbol", size: 32 }), run(c + "    ")])], { left: 851 }));
    body.push(para(`ตัวชี้วัดมาตรฐาน ${(d.issues || []).join(", ") || "-"}`, { left: 851 }));
    body.push(...checkRow("อุดมการณ์และเป้าหมายในการพัฒนานักเรียนของกลุ่มโรงเรียนวิทยาศาสตร์จุฬาภรณราชวิทยาลัย", cfg.goals.map((g) => g.code), d.goals));
    const missionCodes = (cfg.profile.missions || []).map((_, k) => String(k + 1));
    if (missionCodes.length) body.push(...checkRow("พันธกิจโรงเรียน", missionCodes, d.missions));
    body.push(...checkRow("กลยุทธ์โรงเรียน", cfg.strategies.map((s) => s.code), d.strategies));

    body.push(sec("หลักการและเหตุผล"));
    String(d.rationale || "").split(/\r?\n\s*\r?\n|\r?\n/).map((x) => x.trim()).filter(Boolean)
      .forEach((t) => body.push(para(t, { align: JUSTIFY, firstLine: 851, after: 40 })));

    const objNo = ++no;
    body.push(h(`${objNo}) วัตถุประสงค์ของโครงการ`));
    body.push(para(`${objNo}.1 กิจกรรม : ${actName}`, { left: 851 }));
    lines(d.objectives).forEach((t, k) => body.push(para(`${objNo}.1.${k + 1} ${t.replace(/^\d+(\.\d+)*\s*/, "")}`, { left: 1418, after: 20 })));

    body.push(sec("วิธีการดำเนินงาน"));
    const PH = { P: "P : Plan การวางแผน", D: "D : Do การดำเนินงาน", C: "C : Check การตรวจสอบและประเมินผล", A: "A : Act การปรับปรุงและพัฒนา" };
    const pd = d.pdca || {};
    body.push(table([
      [{ t: "การดำเนินงาน", b: true, fill: HEAD, align: C }, { t: "ระยะเวลา", b: true, fill: HEAD, align: C }, { t: "ผู้รับผิดชอบ", b: true, fill: HEAD, align: C }],
      [{ t: `กิจกรรม : ${actName}`, b: true, fill: SUB, span: 3 }],
      ...Object.keys(PH).map((k) => [
        { t: [{ t: PH[k], b: true }, ...lines((pd[k] || {}).steps).map((x, i) => ({ t: `${i + 1}. ${x.replace(/^\d+\.\s*/, "")}` }))] },
        { t: (pd[k] || {}).period || "", align: C }, { t: (pd[k] || {}).owner || "", align: C }]),
    ], [5571, 2000, 1500], { head: 1, keep: 2 }));

    const kpis = (d.kpis || []).filter((x) => x.text);
    body.push(sec("เป้าหมาย/ตัวชี้วัดความสำเร็จของโครงการ"));
    body.push(table([
      [{ t: "ตัวชี้วัดความสำเร็จ", b: true, fill: HEAD, align: C }, { t: "เป้าหมาย", b: true, fill: HEAD, align: C }],
      [{ t: `กิจกรรม : ${actName}`, b: true, fill: SUB, span: 2 }],
      ...kpis.map((x, i) => [{ t: `${i + 1}. ${x.text}` }, { t: x.target || "", align: C }]),
    ], [6800, 2271], { head: 1, keep: 2 }));

    body.push(sec("เป้าหมาย/ตัวชี้วัดความสำเร็จและการประเมินผล"));
    const kpiRows = [];
    [["quant", "เชิงปริมาณ"], ["qual", "เชิงคุณภาพ"]].forEach(([type, label]) => {
      const xs = kpis.filter((x) => (x.type || "quant") === type);
      if (!xs.length) return;
      kpiRows.push([{ t: label, b: true, span: 4 }]);
      xs.forEach((x, i) => kpiRows.push([{ t: `${i + 1}. ${x.text}` }, { t: x.target || "", align: C }, { t: x.method || "" }, { t: x.tool || "" }]));
    });
    body.push(table([
      [{ t: "ตัวชี้วัด", b: true, fill: HEAD, align: C }, { t: "เป้าหมาย", b: true, fill: HEAD, align: C }, { t: "วิธีการประเมิน", b: true, fill: HEAD, align: C }, { t: "เครื่องมือที่ใช้", b: true, fill: HEAD, align: C }],
      [{ t: `กิจกรรม : ${actName}`, b: true, fill: SUB, span: 4 }],
      ...kpiRows,
    ], [2771, 1900, 2200, 2200], { head: 1, keep: 3 }));

    body.push(sec("รายละเอียดการจัดซื้อ/จัดจ้าง"));
    body.push(para(`กิจกรรม : ${actName}`, { bold: true, after: 60, keepNext: true }));
    const itemRows = [];
    [["mat", "วัสดุ/งานจ้าง"], ["equip", "ครุภัณฑ์"]].forEach(([cat, label]) => {
      const inCat = (d.items || []).filter((x) => (x.cat || "mat") === cat && (x.name || x.price));
      if (!inCat.length) return;
      [1, 2, 3, 4].forEach((q) => {
        const xs = inCat.filter((x) => String(x.quarter) === String(q));
        if (!xs.length) return;
        itemRows.push([{ t: `${label} ไตรมาส ${q} (${qLong[q - 1]})`, b: true, fill: SUB, span: 6 }]);
        xs.forEach((x, i) => itemRows.push([{ t: String(i + 1), align: C }, { t: x.name || "" }, { t: x.qty || "", align: C }, { t: x.unit || "", align: C },
          { t: x.price === "" || x.price == null ? "" : money(x.price), align: R }, { t: money(M.itemAmount(x)), align: R }]));
        itemRows.push([{ t: "" }, { t: "รวม", b: true }, { t: "" }, { t: "" }, { t: "" }, { t: money(xs.reduce((n, x) => n + M.itemAmount(x), 0)), b: true, align: R }]);
      });
    });
    body.push(table([
      [{ t: "ที่", b: true, fill: HEAD, align: C }, { t: "รายการ", b: true, fill: HEAD, align: C }, { t: "จำนวน", b: true, fill: HEAD, align: C }, { t: "หน่วย", b: true, fill: HEAD, align: C },
        { t: "หน่วยละ (บาท)", b: true, fill: HEAD, align: C }, { t: "ราคารวม (บาท)", b: true, fill: HEAD, align: C }],
      ...itemRows,
      [{ t: "รวมเป็นเงินทั้งสิ้น(บาท)", b: true, fill: HEAD, align: C, span: 2 }, { t: `${money(budget.total)} บาท`, b: true, fill: HEAD, align: C, span: 4 }],
    ], [600, 4071, 900, 900, 1300, 1300], { head: 1, keep: 2 }));

    // ลายเซ็น: 2 คอลัมน์ ไม่มีเส้น
    const sp = d.proposer || {};
    const sg = d.signers || [];
    const signCell = (role, s) => ({ nob: true, align: C, t: [`(ลงชื่อ)..................................${role}`, `(${(s && s.name) || "...................................."})`, (s && s.position) || ""] });
    body.push(para("", { after: 360 }));
    body.push(table([
      [signCell("ผู้เสนอโครงการ", sp), signCell(sg[0] ? sg[0].role : "ผู้เห็นชอบโครงการ", sg[0])],
      [{ nob: true, t: "" }, { nob: true, t: "" }],
      [signCell(sg[1] ? sg[1].role : "ผู้เสนออนุมัติ", sg[1]), signCell(sg[2] ? sg[2].role : "ผู้เห็นชอบเสนออนุมัติ", sg[2])],
    ], [4535, 4536], { keep: 2 }));
    const sym = (t) => para([new TextRun({ text: "☐ ", font: "Segoe UI Symbol", size: 32 }), run(t)], { left: 2835 });
    body.push(para("", { after: 200 }), sym("อนุมัติ"), sym("ไม่อนุมัติ"), sym("อื่นๆ....................................................................."));
    body.push(para("(ลงชื่อ)........................................................ผู้อนุมัติโครงการ", { align: C, before: 480 }));
    body.push(para(`(${D.school.director})`, { align: C }));
    body.push(para(`ผู้อำนวยการ${window.IQAApp.cfg.schoolInfo.name || D.school.name}`, { align: C }));

    const header = new Header({ children: [new Paragraph({ alignment: R, children: [
      run(`โครงการกิจกรรมตามแผนปฏิบัติการประจำปีงบประมาณ ${fy}  หน้า `, { size: 32 }),
      new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 32, bold: true }), run(" จาก ", { size: 32 }),
      new TextRun({ children: [PageNumber.TOTAL_PAGES], font: FONT, size: 32, bold: true })] })] });
    const doc = new Document({
      styles: { default: { document: { run: { font: FONT, size: 32 } } } },
      sections: [{
        properties: { titlePage: true, page: { margin: { top: 1134, bottom: 1134, left: 1701, right: 1134, header: 567 } } },
        headers: { default: header, first: new Header({ children: [new Paragraph("")] }) },
        children: body,
      }],
    });
    const blob = await Packer.toBlob(doc);
    const name = `โครงการ-${(a.code || d.name || "ใหม่").replace(/[\\/:*?"<>|]+/g, "-")}.docx`;
    saveBlob(blob, name);
  }

  // ------------------------------------------------------------------ โครงสร้างการบริหาร (Word / Excel)
  // cfg = ค่าตั้งค่าที่ normalize แล้ว (หลังบ้านส่งฉบับร่างที่แสดงอยู่ รวมที่ยังไม่บันทึก)
  const schoolName = () => window.IQAApp.cfg.schoolInfo.name || window.IQA_DATA.school.name;

  async function structureExcel(cfg) {
    await loadScript("assets/vendor/xlsx.mini.min.js");
    const X = window.XLSX;
    const a = cfg.adminStructure;
    const wb = X.utils.book_new();
    const add = (name, header, rows, widths) => {
      const ws = X.utils.aoa_to_sheet([header, ...rows]);
      ws["!cols"] = widths.map((w) => ({ wch: w }));
      ws["!autofilter"] = { ref: X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: header.length - 1 } }) };
      X.utils.book_append_sheet(wb, ws, name);
    };
    // หนึ่งแถวต่อกิจกรรม ระดับที่ไม่มีรายการลูกได้หนึ่งแถว
    const rows = [];
    a.groups.forEach((g, gi) => g.sections.forEach((s) => s.units.forEach((u, ui) => {
      const base = [`${gi + 1}. ${g.name}`, s.name, ui + 1, u.name];
      if (!u.subs.length) rows.push([...base, "", "", "", ""]);
      u.subs.forEach((x, k) => {
        const sub = [...base, `${ui + 1}.${k + 1}`, x.name];
        if (!x.activities.length) rows.push([...sub, "", ""]);
        x.activities.forEach((t, j) => rows.push([...sub, `${ui + 1}.${k + 1}.${j + 1}`, t]));
      });
    })));
    add("โครงสร้างการบริหาร", ["กลุ่มบริหาร", "กลุ่มงาน", "ลำดับงานหลัก", "งานหลัก", "ลำดับงานย่อย", "งานย่อย", "ลำดับกิจกรรม", "กิจกรรม"], rows, [34, 34, 11, 40, 12, 40, 12, 40]);
    add("ผู้บริหารและภาคี", ["ประเภท", "รายการ"],
      [["ผู้บริหารสูงสุด", a.head], ...a.boards.map((x) => ["คณะกรรมการ", x]), ...a.partners.map((x) => ["ภาคีเครือข่าย", x])], [18, 60]);
    const file = `โครงสร้างการบริหาร-${cfg.academicYear}.xlsx`;
    X.writeFile(wb, file, { compression: true });
    return { file, rows: rows.length };
  }

  async function structureWord(cfg) {
    await loadScript("assets/vendor/docx.iife.js");
    const { Document, Packer, Paragraph, TextRun, AlignmentType } = window.docx;
    const a = cfg.adminStructure;
    const seg = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("th", { granularity: "word" }) : null;
    const TH = /[\u0E00-\u0E7F]/;
    const thai = (t) => (seg ? [...seg.segment(t)].map((x) => x.segment).reduce((acc, x, k, arr) => acc + (k && TH.test(arr[k - 1]) && TH.test(x) ? "\u200B" : "") + x, "") : t);
    const run = (text, o = {}) => new TextRun({ text: thai(String(text ?? "")), font: FONT, size: o.size || 32, bold: o.bold, color: o.color, language: { value: "th-TH", bidirectional: "th-TH" } });
    const para = (text, o = {}) => new Paragraph({
      children: [run(text, o)], alignment: o.align, keepNext: o.keepNext,
      spacing: { before: o.before ?? 0, after: o.after ?? 0 }, indent: o.left ? { left: o.left, hanging: o.hanging } : undefined,
    });
    const body = [
      para("โครงสร้างการบริหารโรงเรียน", { size: 40, bold: true, align: AlignmentType.CENTER }),
      para(schoolName(), { size: 36, bold: true, align: AlignmentType.CENTER }),
      para(`ปีการศึกษา ${cfg.academicYear}`, { size: 36, align: AlignmentType.CENTER, after: 240 }),
      para("ผู้บริหารสูงสุด", { bold: true, keepNext: true }),
      para(a.head || "-", { left: 567, after: 120 }),
    ];
    [["คณะกรรมการ", a.boards], ["ภาคีเครือข่าย", a.partners]].forEach(([t, list]) => {
      if (!list.length) return;
      body.push(para(t, { bold: true, keepNext: true }));
      list.forEach((x, k) => body.push(para(`${k + 1}. ${x}`, { left: 567, after: k === list.length - 1 ? 120 : 0 })));
    });
    a.groups.forEach((g, gi) => {
      body.push(para(`${gi + 1}. ${g.name}`, { size: 36, bold: true, color: "1F3A68", before: 240, after: 60, keepNext: true }));
      g.sections.forEach((s) => {
        body.push(para(s.name, { bold: true, color: "B4500F", before: 80, keepNext: true }));
        s.units.forEach((u, ui) => {
          body.push(para(`${ui + 1}. ${u.name}`, { left: 567, hanging: 397, keepNext: u.subs.length > 0 }));
          u.subs.forEach((x, k) => {
            body.push(para(`${ui + 1}.${k + 1} ${x.name}`, { left: 1134, hanging: 567, size: 30, keepNext: k < u.subs.length - 1 || x.activities.length > 0 }));
            x.activities.forEach((t, j) => body.push(para(`${ui + 1}.${k + 1}.${j + 1} ${t}`, { left: 1814, hanging: 680, size: 28, color: "444444", keepNext: j < x.activities.length - 1 })));
          });
        });
      });
    });
    const doc = new Document({
      creator: schoolName(), title: `โครงสร้างการบริหาร ปีการศึกษา ${cfg.academicYear}`,
      styles: { default: { document: { run: { font: FONT, size: 32 } } } },
      sections: [{ properties: { page: { margin: { top: 1440, bottom: 1440, left: 1700, right: 1440 } } }, children: body }],
    });
    const file = `โครงสร้างการบริหาร-${cfg.academicYear}.docx`;
    saveBlob(await Packer.toBlob(doc), file);
    return { file };
  }

  // คำสั่งแต่งตั้งการปฏิบัติหน้าที่ (รูปแบบเดียวกับคำสั่งโรงเรียน) staff = รายชื่อจากตาราง staff
  async function appointWord(cfg, staff) {
    await loadScript("assets/vendor/docx.iife.js");
    const { Document, Packer, Paragraph, TextRun, AlignmentType, TabStopType } = window.docx;
    const o = cfg.appointOrder;
    const seg = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("th", { granularity: "word" }) : null;
    const TH = /[\u0E00-\u0E7F]/;
    const thai = (t) => (seg ? [...seg.segment(t)].map((x) => x.segment).reduce((acc, x, k, arr) => acc + (k && TH.test(arr[k - 1]) && TH.test(x) ? "\u200B" : "") + x, "") : t);
    const run = (text, o2 = {}) => new TextRun({ text: thai(String(text ?? "")), font: FONT, size: 32, bold: o2.bold, language: { value: "th-TH", bidirectional: "th-TH" } });
    const para = (text, o2 = {}) => new Paragraph({
      children: Array.isArray(text) ? text : [run(text, o2)], alignment: o2.align, keepNext: o2.keepNext, tabStops: o2.tabs,
      spacing: { before: o2.before ?? 0, after: o2.after ?? 0 }, indent: o2.left || o2.first ? { left: o2.left, hanging: o2.hanging, firstLine: o2.first } : undefined,
    });
    const WIDTH = 11906 - 1700 - 1134;
    const byId = new Map(staff.map((s) => [s.id, s]));
    const who = (s) => [`${s.prefix || ""}${s.firstName || ""} ${s.lastName || ""}`.trim(), s.position ? `ตำแหน่ง ${s.position}` : "", s.standing ? `วิทยฐานะ${s.standing}` : ""].filter(Boolean).join(" ");
    const subject = o.subject || `แต่งตั้งข้าราชการครูและบุคลากรทางการศึกษา ปฏิบัติหน้าที่ ประจำปีการศึกษา ${cfg.academicYear}`;
    const body = [
      para(`คำสั่ง${schoolName()}`, { bold: true, align: AlignmentType.CENTER }),
      para(`ที่ ${o.number || "........../" + cfg.academicYear}`, { align: AlignmentType.CENTER }),
      para(`เรื่อง ${subject}`, { align: AlignmentType.CENTER }),
      para("----------------------------------------", { align: AlignmentType.CENTER, after: 120 }),
    ];
    o.preamble.split(/\r?\n/).filter((t) => t.trim()).forEach((t) => body.push(para(t.trim(), { first: 1134, align: AlignmentType.THAI_DISTRIBUTE, after: 60 })));
    let group = null;
    cfg.committees.forEach((c, k) => {
      // หัวข้อกลุ่มบริหาร เมื่อกลุ่มของงานที่ผูกไว้เปลี่ยน
      const g = c.work ? c.work.split(" › ")[0] : "";
      if (g && g !== group) body.push(para(g, { bold: true, align: AlignmentType.CENTER, before: 240, after: 60, keepNext: true }));
      group = g || group;
      body.push(para(`${k + 1}. ${c.name}`, { bold: true, before: 160, keepNext: true }));
      c.members.forEach((m, j) => {
        const s = byId.get(m.staffId);
        body.push(para([run(`${j + 1}) ${s ? who(s) : "(ไม่พบในข้อมูลบุคลากร)"}`), new TextRun({ text: "\t", font: FONT, size: 32 }), run(m.role)],
          { left: 1134, hanging: 397, tabs: [{ type: TabStopType.RIGHT, position: WIDTH }], keepNext: true }));
      });
      if (c.duties.length) {
        body.push(para("มีหน้าที่", { left: 567, before: 60, keepNext: true }));
        c.duties.forEach((d, j) => body.push(para(`${j + 1}. ${d}`, { left: 1134, hanging: 397, keepNext: j < c.duties.length - 1 })));
      }
    });
    body.push(
      para("ทั้งนี้ ตั้งแต่บัดนี้เป็นต้นไป", { first: 1134, before: 240 }),
      para(`สั่ง ณ วันที่ ${o.date || "...................................."}`, { left: 3402, before: 240, after: 720 }),
      para(`(${o.signer || "...................................."})`, { align: AlignmentType.CENTER, left: 3402 }),
      para(o.position, { align: AlignmentType.CENTER, left: 3402 }),
    );
    const doc = new Document({
      creator: schoolName(), title: `คำสั่ง ${subject}`,
      styles: { default: { document: { run: { font: FONT, size: 32 } } } },
      sections: [{ properties: { page: { margin: { top: 1440, bottom: 1134, left: 1700, right: 1134 } } }, children: body }],
    });
    const file = `คำสั่งแต่งตั้งปฏิบัติหน้าที่-${cfg.academicYear}.docx`;
    saveBlob(await Packer.toBlob(doc), file);
    return { file };
  }

  window.IQAExport = { excel, word, announcement, project, structureWord, structureExcel, appointWord };
})();
