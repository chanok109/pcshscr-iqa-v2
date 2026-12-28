-- ข้อมูลบุคลากร (หลังบ้าน เฉพาะผู้ดูแลระบบ) ไม่ผูกกับปีการศึกษา: ย้าย/เกษียณแล้วตั้ง active = 0 แทนการลบ
CREATE TABLE IF NOT EXISTS staff (
  id          TEXT PRIMARY KEY,
  prefix      TEXT NOT NULL DEFAULT '',   -- คำนำหน้า เช่น นาย นาง นางสาว
  first_name  TEXT NOT NULL,
  last_name   TEXT NOT NULL DEFAULT '',
  position    TEXT NOT NULL DEFAULT '',   -- ตำแหน่ง เช่น ครู รองผู้อำนวยการ
  standing    TEXT NOT NULL DEFAULT '',   -- วิทยฐานะ
  dept        TEXT NOT NULL DEFAULT '',   -- กลุ่มสาระการเรียนรู้ / ฝ่าย
  email       TEXT NOT NULL DEFAULT '',
  note        TEXT NOT NULL DEFAULT '',
  active      INTEGER NOT NULL DEFAULT 1, -- 1 = ปฏิบัติงานอยู่, 0 = ไม่ได้ปฏิบัติงานแล้ว
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_by  TEXT NOT NULL DEFAULT ''
);
