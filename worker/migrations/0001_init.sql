-- ตารางของระบบ IQA บน Cloudflare D1 (SQLite) — แปลงจาก server/schema.sql
-- เวลาเก็บเป็นข้อความ ISO 8601 (UTC) เช่น 2026-12-12T08:00:00.000Z
CREATE TABLE IF NOT EXISTS users (
  email   TEXT PRIMARY KEY,               -- ตัวพิมพ์เล็กเสมอ
  name    TEXT NOT NULL DEFAULT '',
  role    TEXT NOT NULL DEFAULT 'teacher' CHECK (role IN ('admin','evaluator','teacher','viewer')),
  unit    TEXT NOT NULL DEFAULT '',
  active  INTEGER NOT NULL DEFAULT 1      -- 1 = ใช้งาน, 0 = ระงับ
);

CREATE TABLE IF NOT EXISTS evidence (
  id          TEXT PRIMARY KEY,           -- เช่น 2569-1.1.3-D-001 (ขึ้นต้นด้วยปีการศึกษา)
  title       TEXT NOT NULL,
  issue       TEXT NOT NULL,
  phase       TEXT NOT NULL CHECK (phase IN ('P','D','C','A')),
  owner       TEXT NOT NULL DEFAULT '',
  url         TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  created_by  TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS results (
  year        TEXT NOT NULL,
  key         TEXT NOT NULL,              -- รหัสประเด็น#id ตัวชี้วัด
  value       REAL,                       -- NULL = ยังไม่กรอก
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_by  TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (year, key)
);

CREATE TABLE IF NOT EXISTS assessments (
  year        TEXT NOT NULL,
  issue       TEXT NOT NULL,
  level       INTEGER CHECK (level BETWEEN 1 AND 5),
  strengths   TEXT NOT NULL DEFAULT '',
  improve     TEXT NOT NULL DEFAULT '',
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_by  TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (year, issue)
);

-- ปีการศึกษาและค่าตั้งค่าของปีนั้น เก็บเป็นข้อความ JSON ก้อนเดียว (คงลำดับคีย์ตามที่หน้าเว็บส่งมา)
CREATE TABLE IF NOT EXISTS years (
  year        TEXT PRIMARY KEY,
  active      INTEGER NOT NULL DEFAULT 0,
  config      TEXT NOT NULL,
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_by  TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS log (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  time    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  email   TEXT NOT NULL,
  action  TEXT NOT NULL,
  detail  TEXT NOT NULL DEFAULT ''
);
