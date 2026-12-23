-- โครงการตามแผนปฏิบัติการ: เนื้อหาโครงการเก็บเป็น JSON ก้อนเดียว (ฟอร์มโครงการของโรงเรียน)
-- owner = อีเมลผู้สร้าง แก้/ลบได้เฉพาะเจ้าของหรือผู้ดูแลระบบ
CREATE TABLE IF NOT EXISTS projects (
  id          TEXT PRIMARY KEY,
  year        TEXT NOT NULL,              -- ปีการศึกษาที่โครงการผูกกับมาตรฐาน/ประเด็น
  owner       TEXT NOT NULL,
  data        TEXT NOT NULL,
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_by  TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS projects_year ON projects (year);
