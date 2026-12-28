"""金句 quotes：CRUD、详情、列表查询、复制/删除级联、备份往返。

运行：MEETCLIP_TEST_PYTHON=... python -m tests.test_quotes
"""
import importlib
import os
from pathlib import Path
import shutil
import sys
import tempfile
import time
import unittest
import uuid
from unittest.mock import patch


class QuoteTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = tempfile.TemporaryDirectory(prefix="meetclip-quotes-")
        cls.environment = patch.dict(os.environ, {"ZHIBO_DATA_DIR": cls.data.name})
        cls.environment.start()
        sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "app"))
        cls.database = importlib.import_module("database")
        if Path(cls.database.DATA_DIR) != Path(cls.data.name):
            raise unittest.SkipTest("请单独运行本测试文件（数据库模块已被其他测试以不同目录加载）")
        cls.db = cls.database.db
        cls.main = importlib.import_module("main")
        cls.auth = importlib.import_module("auth")
        cls.backup = importlib.import_module("backup")
        cls.cards = importlib.import_module("cards")
        from fastapi.testclient import TestClient
        cls.client = TestClient(cls.main.app, base_url="http://127.0.0.1:8321",
                                headers={"X-MeetClip-Token": cls.auth.API_TOKEN})

    @classmethod
    def tearDownClass(cls):
        cls.client.close()
        cls.db._conn.close()
        cls.environment.stop()
        cls.data.cleanup()

    def setUp(self):
        for table in ("backup_import_items", "card_pack_members", "card_packs", "marks", "quotes",
                      "session_minutes", "session_minutes_interactions", "screenshots",
                      "transcripts", "sticky_notes", "board_images", "doc_cards", "sessions"):
            self.db.execute(f"DELETE FROM {table}")
        for name in ("会摘卡片", "board-images", "便利签", "卡包", "标记", "图片", "批次", "备份"):
            shutil.rmtree(Path(self.data.name) / name, ignore_errors=True)

    def session(self, title="金句测试", duration=60.0):
        sid = uuid.uuid4().hex[:12]
        self.db.create_session(sid, title, "", kind="live")
        self.db.update_session(sid, status="done", duration=duration)
        self.db.add_transcripts(sid, [
            (0.0, 4.0, "第一句转写。", None),
            (5.0, 9.0, "提前热车，并注意跟车距离。", None),
            (10.0, 14.0, "第三句转写。", None),
        ])
        return sid

    def post_quote(self, sid, **overrides):
        body = {"ts": 5.0, "ts_end": 9.0, "text": "提前热车，并注意跟车距离。",
                "before": "第一句转写。", "after": "第三句转写。", "scope": "sentence"}
        body.update(overrides)
        return self.client.post(f"/api/sessions/{sid}/quotes", json=body)

    def wait_job(self, timeout=15.0):
        deadline = time.time() + timeout
        while time.time() < deadline:
            job = self.client.get("/api/backup/job").json().get("job")
            if job and job.get("state") != "running":
                return job
            time.sleep(0.05)
        self.fail("备份任务没有在预期时间内结束")

    # ------------------------------------------------------------------ CRUD
    def test_quote_crud_detail_and_list(self):
        sid = self.session("金句 CRUD")
        response = self.post_quote(sid)
        self.assertEqual(response.status_code, 200, response.text)
        payload = response.json()
        self.assertFalse(payload["duplicate"])
        quote = payload["quote"]
        self.assertEqual(quote["text"], "提前热车，并注意跟车距离。")
        self.assertEqual(quote["ts"], 5.0)
        self.assertEqual(quote["ts_end"], 9.0)
        self.assertEqual(quote["scope"], "sentence")

        # 同一原文 + 同一时间重复提交：返回已有那条，不新增。
        again = self.post_quote(sid).json()
        self.assertTrue(again["duplicate"])
        self.assertEqual(again["quote"]["id"], quote["id"])

        detail = self.client.get(f"/api/sessions/{sid}").json()
        self.assertEqual([item["id"] for item in detail["quotes"]], [quote["id"]])

        listing = self.client.get("/api/quotes").json()
        self.assertEqual(listing["total"], 1)
        self.assertFalse(listing["has_more"])
        row = listing["quotes"][0]
        self.assertEqual(row["session_id"], sid)
        self.assertEqual(row["session_title"], "金句 CRUD")
        self.assertEqual(row["kind"], "live")
        self.assertEqual(row["text"], "提前热车，并注意跟车距离。")

        self.assertEqual(self.client.get("/api/quotes?query=热车").json()["total"], 1)
        self.assertEqual(self.client.get("/api/quotes?query=不存在的词").json()["total"], 0)
        self.assertEqual(self.client.get(f"/api/quotes?session_id={sid}").json()["total"], 1)

        # 首页金句流与全局搜索也接上 quotes。
        home = self.client.get("/api/home").json()
        home_quotes = [item for item in home["highlights"] if item.get("origin") == "quote"]
        self.assertEqual(len(home_quotes), 1)
        self.assertTrue(str(home_quotes[0]["id"]).startswith("quote-"))
        self.assertEqual(home_quotes[0]["note"], "提前热车，并注意跟车距离。")
        search = self.client.get("/api/search", params={"q": "热车"}).json()
        favorite_hits = [item for item in search["results"] if item.get("field") == "favorite"]
        self.assertTrue(favorite_hits, search)
        self.assertEqual(favorite_hits[0]["field_label"], "金句")

        # 记录 @ 卡片也带「## 金句」，且 quote 增加会触发卡片重建。
        self.cards.sync_cards(force=True)
        card_dir = Path(self.data.name) / self.cards.CARD_DIR_NAME
        cards = list(card_dir.glob("*.md")) if card_dir.exists() else []
        card_text = "\n".join(path.read_text(encoding="utf-8") for path in cards)
        self.assertIn("## 金句", card_text)
        self.assertIn("提前热车，并注意跟车距离。", card_text)

        deleted = self.client.delete(f"/api/quotes/{quote['id']}")
        self.assertEqual(deleted.status_code, 200)
        self.assertEqual(self.client.get(f"/api/sessions/{sid}").json()["quotes"], [])
        self.assertEqual(self.client.delete(f"/api/quotes/{quote['id']}").status_code, 404)
        self.cards.sync_cards(force=True)
        card_text = "\n".join(path.read_text(encoding="utf-8") for path in cards if path.exists())
        self.assertNotIn("## 金句", card_text)

    def test_quote_validation_and_paging(self):
        sid = self.session("金句校验")
        self.assertEqual(self.post_quote(sid, text="   ").status_code, 400)
        self.assertEqual(self.post_quote(sid, text="字" * 501).status_code, 400)
        self.assertEqual(self.post_quote(sid, ts=9, ts_end=5).status_code, 400)
        self.assertEqual(self.post_quote(sid, ts=-1).status_code, 400)

        for index in range(3):
            response = self.post_quote(sid, ts=float(index), ts_end=float(index) + 0.5,
                                       text=f"第 {index} 条金句")
            self.assertEqual(response.status_code, 200, response.text)

        # 有 session_id：按 ts 升序；全局：按收藏时间倒序（不在这里断言先后，只查分页）。
        ordered = self.client.get(f"/api/quotes?session_id={sid}").json()["quotes"]
        self.assertEqual([row["text"] for row in ordered], ["第 0 条金句", "第 1 条金句", "第 2 条金句"])
        page = self.client.get(f"/api/quotes?session_id={sid}&limit=2&offset=0").json()
        self.assertEqual(page["total"], 3)
        self.assertTrue(page["has_more"])
        self.assertEqual(len(page["quotes"]), 2)

    # --------------------------------------------------- 复制 / 删除 / 备份
    def test_duplicate_delete_and_backup_roundtrip(self):
        sid = self.session("金句备份")
        quote = self.post_quote(sid).json()["quote"]

        # duplicate_session 复制 quotes。
        duplicate = self.client.post(f"/api/sessions/{sid}/duplicate")
        self.assertEqual(duplicate.status_code, 200, duplicate.text)
        dup_id = duplicate.json()["id"]
        dup_detail = self.client.get(f"/api/sessions/{dup_id}").json()
        self.assertEqual(len(dup_detail["quotes"]), 1)
        self.assertEqual(dup_detail["quotes"][0]["text"], quote["text"])
        self.assertNotEqual(dup_detail["quotes"][0]["id"], quote["id"])
        # delete_session 级联删 quotes。
        self.db.delete_session(dup_id)
        self.assertEqual(self.db.query("SELECT * FROM quotes WHERE session_id=?", (dup_id,)), [])

        # 备份导出带上 quotes；导入后新记录也有同一条金句。
        dest = tempfile.mkdtemp(prefix="meetclip-quotes-out-")
        try:
            export = self.client.post("/api/backup/export", json={
                "dest": dest, "include_media": False,
                "items": [{"type": "session", "id": sid}],
            })
            self.assertEqual(export.status_code, 200, export.text)
            job = self.wait_job()
            self.assertEqual(job["state"], "done", job)
            self.assertEqual(job["result"]["counts"]["quotes"], 1)
            archive_path = job["result"]["path"]

            self.db.execute("DELETE FROM quotes")
            self.db.execute("DELETE FROM sessions WHERE id NOT IN (?,?)", (sid, dup_id))
            imported = self.client.post("/api/backup/import", json={
                "path": archive_path, "include_media": False, "skip_existing": False,
            })
            self.assertEqual(imported.status_code, 200, imported.text)
            job = self.wait_job()
            self.assertEqual(job["state"], "done", job)
            self.assertEqual(job["result"]["counts"]["quotes"], 1)
            rows = self.db.query("SELECT * FROM quotes")
            self.assertEqual(len(rows), 1)
            self.assertEqual(rows[0]["text"], quote["text"])
            self.assertEqual(rows[0]["ts"], quote["ts"])
            self.assertEqual(rows[0]["scope"], "sentence")
            self.db.delete_session(rows[0]["session_id"])
            self.assertEqual(self.db.query("SELECT * FROM quotes"), [])
        finally:
            shutil.rmtree(dest, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
