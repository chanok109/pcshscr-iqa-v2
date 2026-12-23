# Admin Sections (step-by-step save) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split the IQA admin pages into 9 numbered sections, each with its own save button, and add editable เอกลักษณ์ / อัตลักษณ์ / วิสัยทัศน์ / พันธกิจ / ภารกิจ.

**Architecture:** The year config stays one JSON record (`years.config`). A new `profile` object holds the 5 new items. Each section's save button reloads the latest config, copies over only that section's keys, and saves the whole record (approach A). All of this is front-end only: `site/assets/js/{model,app,admin}.js` plus CSS. No worker or DB change.

**Tech Stack:** Plain browser JS (IIFE modules on `window`, no build), Node 22 for tests (`node:vm`, `node:assert`).

**Spec:** `docs/superpowers/specs/2026-12-12-admin-sections-design.md`

## Global Constraints
- No new dependencies, no build step; scripts stay as loaded in `site/index.html` (data → model → store → admin → export → app).
- No change under `worker/`. Stored configs without `profile` must keep loading.
- Standards hierarchy unchanged: มาตรฐาน → ประเด็นพิจารณา → ตัวชี้วัด → ค่าเป้าหมาย.
- UI copy in Thai; section names exactly: ปีการศึกษา, เอกลักษณ์, อัตลักษณ์, วิสัยทัศน์, พันธกิจ, อุดมการณ์และเป้าหมาย, ภารกิจ, กลยุทธ์, มาตรฐานการศึกษา; sub-steps 9.1 มาตรฐาน, 9.2 ประเด็นพิจารณา, 9.3 ตัวชี้วัด, 9.4 ค่าเป้าหมาย.
- Status labels exactly: `✓ บันทึกแล้ว`, `ยังไม่กรอก`, `ค่าตั้งต้น`, `ยังไม่บันทึก`.
- Folder is not a git repo: no commit steps. Deploy only after the user approves.

## Review Focus
1. Saving one section while another admin saved a different section a moment earlier: both changes survive (merge from freshly loaded config) — test in Task 1 (`mergeSection` keeps base keys).
2. Old stored config with no `profile`: page shows data.js vision/identities, not blanks — test in Task 1.
3. Admin clears vision on purpose and saves: it stays empty after reload (no refill from data.js) — test in Task 1.
4. Switching section with unsaved edits in the current one: confirm prompt; edits in *other* sections are not counted — `sectionDirty` test in Task 1.
5. Adding an issue in 9.2 then entering indicators in 9.3 before saving: nothing lost (9.x share one draft and one save) — manual check in Task 4.

---

### Task 1: Model — `profile`, section map, merge and status helpers

**Files:**
- Modify: `site/assets/js/model.js` (normalizeYear, seedYear, export line 61)
- Create: `tests/model.test.mjs`

**Interfaces:**
- Produces on `window.IQAModel`:
  - `SECTIONS`: ordered array of `{ key, no, title, paths }` — keys `years`(no 1, paths `[]`), `schoolIdentity`(2, `["profile.schoolIdentity"]`), `studentIdentity`(3, `["profile.studentIdentity"]`), `vision`(4, `["profile.vision"]`), `missions`(5, `["profile.missions"]`), `goals`(6, `["goals"]`), `tasks`(7, `["profile.tasks"]`), `strategies`(8, `["strategies"]`), `standards`(9, `["standards"]`), `documents`(no `null`, `["documents"]`).
  - `pick(cfg, paths) -> object` — `{ [path]: value }` deep-cloned.
  - `mergeSection(base, draft, paths) -> cfg` — clone of `base` with each path's value replaced from `draft`.
  - `sectionDirty(draft, savedJson, paths) -> boolean`.
  - `sectionStatus(savedCfg | null, key, yearSaved) -> "saved" | "empty" | "default"` — `years`: `yearSaved ? "saved" : "default"`; others: `!yearSaved ? "default"` else non-empty text / non-empty array → `"saved"`, else `"empty"`.
- `profile` shape: `{ schoolIdentity: "", studentIdentity: "", vision: "", missions: [{id, code, text}], tasks: [{id, code, text}] }`.

- [ ] **Step 1: Write the failing tests** in `tests/model.test.mjs`: load `data.js` then `model.js` into a `vm` context whose `window` is the context itself; assert:
  - `normalizeYear({academicYear:"2570"}).profile.vision === D.school.vision` (no `profile` key → filled from data.js); `.missions` deep-equals `[]`.
  - `normalizeYear({academicYear:"2570", profile:{vision:""}}).profile.vision === ""` and `.schoolIdentity === ""` (key present → no refill).
  - `seedYear().profile.studentIdentity === D.school.studentIdentity`.
  - missions items get `id` when missing: `normalizeYear({profile:{missions:[{code:"1",text:"a"}]}}).profile.missions[0].id` is a non-empty string.
  - `mergeSection({goals:[1],strategies:[9],profile:{vision:"old",tasks:[]}}, {goals:[2],strategies:[8],profile:{vision:"new",tasks:[3]}}, ["profile.vision"])` deep-equals `{goals:[1],strategies:[9],profile:{vision:"new",tasks:[]}}`.
  - `sectionDirty(d, JSON.stringify(d), ["goals"]) === false`; after `d.strategies.push({})` still `false`; after `d.goals.push({})` → `true` (where `savedJson` is the full saved config string).
  - `sectionStatus(null, "years", false) === "default"`; `sectionStatus(cfgWithVision, "vision", true) === "saved"`; `sectionStatus(cfgEmptyTasks, "tasks", true) === "empty"`; `sectionStatus(cfg, "vision", false) === "default"`.
  - `SECTIONS.map(s=>s.no)` deep-equals `[1,2,3,4,5,6,7,8,9,null]`.
- [ ] **Step 2: Run** `node tests/model.test.mjs` from `pcshscr-iqa/` — expected FAIL (`profile` undefined).
- [ ] **Step 3: Implement** in `model.js`: in `normalizeYear`, if `!("profile" in cfg)` set `profile` from `D.school` text fields with empty lists; then default missing fields (`""` / `[]`), give list items `id` (`"m"+uid()` / `"t"+uid()`) like goals. `seedYear` passes no `profile` (so it is filled). Add `SECTIONS`, `pick`, `mergeSection`, `sectionDirty`, `sectionStatus`; reuse a local `getPath`/`setPath` (same semantics as admin.js lines 25–35; may move them here and have admin.js use `M.getPath/M.setPath`).
- [ ] **Step 4: Run** `node tests/model.test.mjs` — expected prints `ok` and exits 0.

### Task 2: Public pages read `profile`

**Files:**
- Modify: `site/assets/js/app.js:34-37` (`setModel`), `renderHome` ~256–265, `renderSchool` ~318–355; `site/assets/css/style.css` (list styling only if needed)

**Interfaces:**
- Consumes: `cfg.profile` from Task 1.

- [ ] **Step 1: Implement** in `setModel`: `school: { ...BASE.school, ...textFields(cfg.profile), missions: cfg.profile.missions, tasks: cfg.profile.tasks, academicYear…, previousYear… }` where only the 3 text fields override BASE. Home: omit the vision blockquote / each identity row when its text is empty. School page: same omission; after the vision card add `<h2 class="sch-h2">พันธกิจ</h2>` and `<h2 class="sch-h2">ภารกิจ</h2>` sections as `<ol>` of `code. text`, each hidden when its list is empty.
- [ ] **Step 2: Verify** — run `node worker/dev-node.mjs`, open `http://localhost:8787/#school`: vision and identities match data.js (2569 default); no พันธกิจ/ภารกิจ headings yet. `node worker/test.mjs` still prints `ผ่านทุกข้อ`.

### Task 3: Admin — numbered sections, per-section save, new editors

**Files:**
- Modify: `site/assets/js/admin.js` (SECTIONS const 130–137, `render` 146–193, `renderYears` 227–289, `renderGoals` 292–301, `save` 519–531, `createYear` 564, click/change handlers 686–735, import 697–709); `site/assets/css/style.css` (status tags, step numbers)

**Interfaces:**
- Consumes: `M.SECTIONS`, `M.mergeSection`, `M.sectionDirty`, `M.sectionStatus` (Task 1).
- Produces: `st.tab` values = `M.SECTIONS` keys plus `"users"`; `st.savedCfg` (parsed saved config or `null` when year never saved).

- [ ] **Step 1: Sidebar** — build nav from `M.SECTIONS` (+ `users` when `hasUsers()`): numbered items show `no` and title; `documents`/`users` render under a small "อื่น ๆ" divider without number. Each shows the status tag from `sectionStatus(st.savedCfg, key, yearSaved)` where `yearSaved = Boolean(year.updatedAt)`, and `ยังไม่บันทึก` (orange) instead when it is the open tab and `sectionDirty`.
- [ ] **Step 2: Header actions** — for every tab except `years`/`users`: `ยกเลิกการแก้ไข` restores only that section's paths from `st.saved`; primary button text `บันทึก<title>` (e.g. `บันทึกวิสัยทัศน์`, `บันทึกมาตรฐานการศึกษา`).
- [ ] **Step 3: `saveSection(key)`** replaces `save()`: validate only that section (split `validate` into per-section validators keyed by section; `missions`/`tasks` items need non-empty text, messages `พันธกิจลำดับที่ N: ยังไม่ได้กรอกข้อความ` / `ภารกิจลำดับที่ N: …`); `base = await app().loadYearConfig(st.year) || M.normalizeYear({academicYear: st.year, previousYear: …})`; `cfg = M.normalizeYear(M.mergeSection(base, st.draft, paths))`; save; then set `st.saved = JSON.stringify(cfg)`, `st.savedCfg = cfg`, and copy *other* sections from `cfg` into `st.draft` only if they are not dirty; refresh years and `showYear` as before.
- [ ] **Step 4: Tab switching** — `confirmDiscard` checks only the current section (`sectionDirty`); on confirm, restore that section from `st.saved` before switching. `beforeunload` keeps whole-draft `isDirty`.
- [ ] **Step 5: New editors** — `schoolIdentity`, `studentIdentity`, `vision`: one card each with a single `<textarea data-bind="profile.…">` and a one-line hint of what it is. `missions`, `tasks`: generalise `renderGoals` into `renderList(path, noun)` and reuse for `goals` (title "อุดมการณ์และเป้าหมาย"), `profile.missions` ("พันธกิจ"), `profile.tasks` ("ภารกิจ"); add `TEMPLATES.mission`/`task` (`{ id, code: nextCode(list), text: "" }`, id prefix `m`/`t`).
- [ ] **Step 6: Step 1 page** — on the year card of an unsaved year, add primary button `บันทึกปีการศึกษา ${year}` (`data-act="save-year"`) that saves the full current config for that year; update the hint text to point to it. `goto-edit` opens tab `schoolIdentity` (step 2) instead of `standards`. JSON import: after the confirm, save the whole imported config immediately (`saveYearConfig`) and reload, instead of leaving a draft. `createYear` lands on `schoolIdentity`; its "เริ่มต้นจากว่าง" branch (line 564) adds `profile: {}` so a blank year starts with empty profile instead of data.js text (copying from a year already carries `profile`).
- [ ] **Step 7: Verify** with `node worker/dev-node.mjs` at `http://localhost:8787/#admin` (dev login): sidebar shows 1–9 with `ค่าตั้งต้น`; edit วิสัยทัศน์ → tag turns `ยังไม่บันทึก`; switch tab → confirm prompt; save → `✓ บันทึกแล้ว` on all filled sections, พันธกิจ/ภารกิจ `ยังไม่กรอก`; add 2 พันธกิจ, save, open `#school` → list shows. Merge check (Review Focus 1): two browser tabs, save vision in tab A, save goals in tab B (opened before A's save), reload → both present. Clear vision, save, reload → stays empty (Review Focus 3).

### Task 4: Standards sub-steps 9.1–9.4

**Files:**
- Modify: `site/assets/js/admin.js` (`renderStandards` 392–410, `renderStandard` 412–459, `renderIssue` 461–516); `site/assets/css/style.css`

**Interfaces:**
- Consumes: `st.draft.standards` (unchanged shape). Adds `st.sub` ∈ `"std" | "issues" | "indicators" | "targets"` (default `"std"`).

- [ ] **Step 1: Sub-tab bar** at top of the standards page: `9.1 มาตรฐาน · 9.2 ประเด็นพิจารณา · 9.3 ตัวชี้วัด · 9.4 ค่าเป้าหมาย` (`data-act="sub"`). Switching sub-tabs never prompts. The standard picker stays for 9.1–9.3.
- [ ] **Step 2: Split views** — 9.1: existing `info` + `method` + `review` cards. 9.2: issue list with only code / name / ผลปีก่อน / รูปแบบการประเมิน (no indicator table) + add-issue. 9.3: per issue (collapsible as now) the indicator table *without* the ค่าเป้าหมาย and ผลปีก่อน columns, or the checklist / rubric editors. 9.4: one table over all standards and issues with `method !== "checklist"`: columns มาตรฐาน, ประเด็น, ตัวชี้วัด (read-only text), ค่าเป้าหมาย (`data-bind=…target`, `data-type="num"`), หน่วย (read-only), ผลปี ${previousYear} (`…prev`); no picker.
- [ ] **Step 3: Verify** (Review Focus 5): in 9.2 add an issue, in 9.3 add an indicator to it, in 9.4 set its target, press `บันทึกมาตรฐานการศึกษา` once → reload, all three present; `node worker/test.mjs` prints `ผ่านทุกข้อ`; `node tests/model.test.mjs` prints `ok`.

### Task 5: Docs and release

**Files:**
- Modify: `README.md` (ระบบหลังบ้าน section: list the 9 steps and per-section save), `site/assets/js/admin.js:1-4` header comment.

- [ ] **Step 1:** Update README bullets; run both test commands again.
- [ ] **Step 2:** Ask the user to approve deploy; then `wrangler deploy` from `worker/` and check `https://iqa.manatzi.com/assets/js/admin.js` contains `saveSection`.
