"""抖音直播预检、取流与分派；不访问网络，全部用假响应。"""
import importlib
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import time
import unittest
from unittest.mock import patch


SHARE_TEXT = ("4- #在抖音，记录美好生活#【掌上优衣库】正在直播，来和我一起支持Ta吧。"
              "复制下方链接，打开【抖音】，直接观看直播！ https://v.douyin.com/au66o66c904/ 0@7.com :2pm")


class FakeResponse:
    def __init__(self, raw=b"", url=""):
        self.raw = raw
        self.url = url
        self.status = 200

    def read(self, *_args):
        return self.raw

    def geturl(self):
        return self.url

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False


def room_payload(status=2, *, title="测试抖音直播", uploader="测试主播", cover="",
                 flv=None, hls=None, sdk=""):
    stream_url = {"default_resolution": "HD1",
                  "flv_pull_url": flv if flv is not None else {
                      "HD1": "http://pull.example.test/hd.flv?expire=6b35b9af&sign=abc",
                      "FULL_HD1": "http://pull.example.test/full.flv?expire=6b35b9af&sign=def",
                  },
                  "hls_pull_url_map": hls or {},
                  "live_core_sdk_data": {"pull_data": {"stream_data": sdk}} if sdk else {}}
    room = {"id_str": "123", "status": status, "status_str": str(status), "title": title,
            "owner": {"nickname": uploader},
            "cover": {"url_list": [cover] if cover else ["http://image.example.test/cover.jpg"]},
            "room_view_stats": {"display_value": 123},
            "stream_url": stream_url}
    return {"data": {"data": [room], "user": {"nickname": uploader}}}


class DouyinLiveTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = tempfile.TemporaryDirectory(prefix="meetclip-douyin-live-tests-")
        cls.environment = patch.dict(os.environ, {
            "ZHIBO_DATA_DIR": cls.data.name,
            "MEETCLIP_ASR_BASE_URL": "https://gateway.example.test/v1",
            "MEETCLIP_ASR_MODEL": "demo-asr",
        })
        cls.environment.start()
        sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "app"))
        cls.database = importlib.import_module("database")
        if Path(cls.database.DATA_DIR) != Path(cls.data.name):
            raise unittest.SkipTest("请单独运行本测试文件")
        cls.capture = importlib.import_module("capture")
        cls.douyin = importlib.import_module("douyin")
        cls.live = importlib.import_module("douyin_live")
        cls.main = importlib.import_module("main")
        cls.auth = importlib.import_module("auth")
        cls.link = importlib.import_module("link_video")
        from fastapi.testclient import TestClient
        cls.client = TestClient(cls.main.app, base_url="http://127.0.0.1:8321",
                                headers={"X-MeetClip-Token": cls.auth.API_TOKEN})

    @classmethod
    def tearDownClass(cls):
        cls.client.close()
        cls.database.db._conn.close()
        cls.environment.stop()
        cls.data.cleanup()

    def setUp(self):
        self.live._anon_cache.update(value="", at=0.0)
        self.douyin.COOKIE_FILE.unlink(missing_ok=True)
        self.database.db.query("DELETE FROM sessions")
        self.link._preview_cache.clear()

    # ---------- URL 解析 ----------
    def test_room_url_variants(self):
        self.assertEqual(self.live.direct_room_id("https://live.douyin.com/77217772750"),
                         "77217772750")
        self.assertEqual(self.live.direct_room_id("live.douyin.com/yall1102/?from=share"),
                         "yall1102")
        self.assertEqual(self.live.canonical_url("77217772750"),
                         "https://live.douyin.com/77217772750")
        self.assertIsNone(self.live.direct_room_id("https://live.douyin.com/categorynew/4_101"))
        self.assertIsNone(self.live.direct_room_id("https://www.douyin.com/video/12345"))
        self.assertTrue(self.live.looks_like_live_url("https://v.douyin.com/AbCdEf/"))

    def test_extract_live_url_from_mobile_share_text(self):
        self.assertEqual(self.capture.extract_live_url(SHARE_TEXT),
                         "https://v.douyin.com/au66o66c904/")
        self.assertEqual(self.capture.extract_live_url("https://live.douyin.com/77217772750"),
                         "https://live.douyin.com/77217772750")
        self.assertEqual(self.capture.extract_live_url("12345"), "12345")

    def test_precheck_route_extracts_share_text_url(self):
        fake = {"ok": True, "status": "live", "platform": "douyin", "title": "掌上优衣库"}
        with patch.object(self.live, "check_live", return_value=fake) as check:
            response = self.client.post("/api/precheck", json={"url": SHARE_TEXT})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["title"], "掌上优衣库")
        check.assert_called_once_with("https://v.douyin.com/au66o66c904/")

    def test_short_link_to_live_resolves_canonical_room(self):
        response = FakeResponse(url="https://live.douyin.com/77217772750?from=share")
        with patch.object(self.live, "cookie_header", return_value="ttwid=x"), \
                patch.object(self.live.urllib.request, "urlopen", return_value=response):
            room, canonical = self.live._resolve_room("https://v.douyin.com/AbCdEf/")
        self.assertEqual(room, "77217772750")
        self.assertEqual(canonical, "https://live.douyin.com/77217772750")

    def test_short_link_to_video_is_not_a_live_room(self):
        response = FakeResponse(url="https://www.douyin.com/video/7380000000000000000")
        with patch.object(self.live, "cookie_header", return_value="ttwid=x"), \
                patch.object(self.live.urllib.request, "urlopen", return_value=response):
            with self.assertRaises(self.live.DouyinLiveError) as raised:
                self.live._resolve_room("https://v.douyin.com/AbCdEf/")
        self.assertEqual(raised.exception.code, "douyin_not_live")
        self.assertEqual(raised.exception.status, "invalid")

    def test_short_link_to_reflow_page_resolves_web_rid(self):
        reflow = FakeResponse(url="https://webcast.amemv.com/douyin/webcast/reflow/7256729322256419636")
        page = FakeResponse(raw=b'xx \\"webRid\\":\\"326500301367\\" yy')
        with patch.object(self.live, "cookie_header", return_value="ttwid=x"), \
                patch.object(self.live.urllib.request, "urlopen", side_effect=[reflow, page]):
            room, canonical = self.live._resolve_room("https://v.douyin.com/iQFeBnt/")
        self.assertEqual(room, "326500301367")
        self.assertEqual(canonical, "https://live.douyin.com/326500301367")

    # ---------- 预检 ----------
    def test_check_live_returns_room_metadata(self):
        payload = room_payload(cover="http://image.example.test/cover.jpg")
        room = payload["data"]["data"][0]
        with patch.object(self.live, "_fetch_room", return_value=room):
            result = self.live.check_live("https://live.douyin.com/77217772750")
        self.assertTrue(result["ok"])
        self.assertEqual(result["status"], "live")
        self.assertEqual(result["platform"], "douyin")
        self.assertEqual(result["title"], "测试抖音直播")
        self.assertEqual(result["uploader"], "测试主播")
        self.assertEqual(result["thumbnail"], "https://image.example.test/cover.jpg")
        self.assertEqual(result["room_id"], "77217772750")
        self.assertEqual(result["canonical_url"], "https://live.douyin.com/77217772750")
        self.assertEqual(result["viewer_count"], 123)
        self.assertIsNone(result["started_at"])
        self.assertEqual(result["category"], "")
        self.assertEqual(result["message"], "直播进行中，可以开始采集")

    def test_check_live_keeps_metadata_when_offline(self):
        room = room_payload(4)["data"]["data"][0]
        with patch.object(self.live, "_fetch_room", return_value=room):
            result = self.live.check_live("https://live.douyin.com/77217772750")
        self.assertFalse(result["ok"])
        self.assertEqual(result["status"], "not_started")
        self.assertEqual(result["title"], "测试抖音直播")
        self.assertEqual(result["uploader"], "测试主播")
        self.assertIn("未开播", result["message"])

    def test_check_live_reports_missing_room(self):
        with patch.object(self.live, "_fetch_room", return_value=None):
            result = self.live.check_live("https://live.douyin.com/123456")
        self.assertFalse(result["ok"])
        self.assertEqual(result["status"], "invalid")
        self.assertEqual(result["code"], "douyin_live_not_found")

    def test_empty_response_is_blocked_with_douyin_login_action(self):
        with patch.object(self.live, "cookie_header", return_value="ttwid=x"), \
                patch.object(self.live.urllib.request, "urlopen", return_value=FakeResponse(b"")):
            with self.assertRaises(self.live.DouyinLiveError) as raised:
                self.live._fetch_room("77217772750")
        self.assertEqual(raised.exception.code, "douyin_live_blocked")
        self.assertEqual(raised.exception.status, "unreachable")
        self.assertEqual(raised.exception.action["id"], "douyin_login")
        self.assertIn("风控", str(raised.exception))

    def test_signed_query_is_tried_first_and_unsigned_is_a_fallback(self):
        requests = []
        payload = json.dumps(room_payload()).encode()

        def urlopen(request, timeout=0):
            requests.append(request.full_url)
            if len(requests) == 1:
                return FakeResponse(b"")
            return FakeResponse(payload)

        with patch.object(self.live, "cookie_header", return_value="ttwid=x"), \
                patch.object(self.live.urllib.request, "urlopen", side_effect=urlopen):
            room = self.live._fetch_room("77217772750")
        self.assertEqual(room["status"], 2)
        self.assertEqual(len(requests), 2)
        self.assertIn("a_bogus=", requests[0])
        self.assertNotIn("a_bogus=", requests[1])

    # ---------- Cookie ----------
    def test_cookie_header_uses_only_ttwid(self):
        with patch.object(self.douyin, "_load_jar") as load:
            jar = self.douyin.http.cookiejar.MozillaCookieJar()
            def cookie(name, domain, value):
                return self.douyin.http.cookiejar.Cookie(
                    0, name, value, None, False, domain, True, True, "/", True,
                    False, int(time.time()) + 3600, False, None, None, {},
                )
            jar.set_cookie(cookie("sessionid", ".douyin.com", "secret"))
            jar.set_cookie(cookie("ttwid", ".douyin.com", "ttwid-value"))
            load.return_value = jar
            self.assertEqual(self.douyin.live_ttwid(), "ttwid-value")
            self.assertEqual(self.live.cookie_header(), "ttwid=ttwid-value")
            self.assertNotIn("sessionid", self.live.cookie_header())

    def test_anonymous_ttwid_is_created_when_file_has_none(self):
        with patch.object(self.douyin, "live_ttwid", return_value=""), \
                patch.object(self.live, "_fetch_anonymous_ttwid", return_value="anon-value") as fetch:
            self.assertEqual(self.live.cookie_header(), "ttwid=anon-value")
            self.assertEqual(self.live.cookie_header(), "ttwid=anon-value")
        self.assertEqual(fetch.call_count, 1)

    # ---------- 取流 ----------
    def test_get_stream_prefers_full_hd_and_parses_hex_expire(self):
        room = room_payload()["data"]["data"][0]
        with patch.object(self.live, "_fetch_room", return_value=room):
            stream = self.live.get_stream("https://live.douyin.com/77217772750")
        self.assertEqual(stream["quality"], "原画")
        self.assertTrue(stream["url"].startswith("https://pull.example.test/full.flv"))
        self.assertEqual(stream["expires_at"], 1798683055.0)
        self.assertIsNone(self.live.expires_at("https://x.test/live.flv?expires=1"))
        self.assertEqual(
            self.live.expires_at("https://x.test/live.flv?wsTime=6b2ca980&keeptime=00093a80"),
            1798089088.0 + 604800.0,
        )

    def test_get_stream_falls_back_to_hls_map_and_sdk_origin(self):
        room = room_payload(flv={}, hls={
            "HD1": "http://pull.example.test/hd.m3u8?expire=6b35b9af",
        })["data"]["data"][0]
        with patch.object(self.live, "_fetch_room", return_value=room):
            self.assertEqual(self.live.get_stream("https://live.douyin.com/1")["quality"], "高清")
        sdk_room = room_payload(flv={}, sdk=json.dumps({"data": {
            "origin": {"main": {"flv": "http://pull.example.test/origin.flv?expire=6b35b9af"}}}}))["data"]["data"][0]
        with patch.object(self.live, "_fetch_room", return_value=sdk_room):
            self.assertEqual(self.live.get_stream("https://live.douyin.com/1")["quality"], "原画")

    def test_get_stream_rejects_offline_or_missing_stream(self):
        room = room_payload(4)["data"]["data"][0]
        with patch.object(self.live, "_fetch_room", return_value=room):
            with self.assertRaises(self.live.DouyinLiveError) as raised:
                self.live.get_stream("https://live.douyin.com/1")
        self.assertEqual(raised.exception.status, "not_started")
        empty = room_payload(flv={})["data"]["data"][0]
        with patch.object(self.live, "_fetch_room", return_value=empty):
            with self.assertRaises(self.live.DouyinLiveError) as raised:
                self.live.get_stream("https://live.douyin.com/1")
        self.assertEqual(raised.exception.code, "douyin_no_stream")

    # ---------- 分派与录流头 ----------
    def test_capture_dispatch_uses_douyin_check(self):
        result = {"ok": True, "status": "live", "platform": "douyin"}
        with patch.object(self.live, "check_live", return_value=result) as check:
            self.assertIs(self.capture.check_live("https://live.douyin.com/77217772750"), result)
            check.assert_called_once()
        with patch.object(self.capture, "check_bilibili_live", return_value={"status": "live"}) as check:
            self.assertEqual(self.capture.check_live("https://live.bilibili.com/123")["status"], "live")
            check.assert_called_once()

    def test_douyin_capture_uses_douyin_referer_and_ua(self):
        task = object.__new__(self.capture.CaptureTask)
        task.url = "https://live.douyin.com/77217772750"
        task.headers = {"cookie": "ttwid=abc"}
        ua, headers = task._live_request_headers()
        self.assertEqual(ua, self.live.UA)
        self.assertIn("Referer: https://live.douyin.com/", headers)
        self.assertIn("Cookie: ttwid=abc", headers)
        task.url = "https://live.bilibili.com/123"
        ua, headers = task._live_request_headers()
        self.assertEqual(ua, self.capture.bilibili.UA)
        self.assertIn("Referer: https://live.bilibili.com/", headers)

    def test_stream_live_checks_douyin_status(self):
        task = object.__new__(self.capture.CaptureTask)
        task.url = "https://live.douyin.com/77217772750"
        with patch.object(self.capture, "check_live", return_value={"status": "live"}):
            self.assertTrue(task._stream_live())
        with patch.object(self.capture, "check_live", return_value={"status": "not_started"}):
            self.assertFalse(task._stream_live())
        with patch.object(self.capture, "check_live", return_value={"status": "unreachable"}):
            self.assertTrue(task._stream_live())

    # ---------- API 路由 ----------
    def test_precheck_route_accepts_douyin_live(self):
        fake = {"ok": True, "status": "live", "platform": "douyin", "title": "测试抖音直播"}
        with patch.object(self.live, "check_live", return_value=fake) as check:
            response = self.client.post("/api/precheck",
                                        json={"url": "https://live.douyin.com/77217772750"})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["platform"], "douyin")
        check.assert_called_once_with("https://live.douyin.com/77217772750")

    def test_create_session_keeps_douyin_platform_title_and_canonical_url(self):
        fake = {"ok": True, "status": "live", "platform": "douyin", "title": "测试抖音直播",
                "canonical_url": "https://live.douyin.com/77217772750"}
        with patch.object(self.capture, "check_live", return_value=fake):
            response = self.client.post("/api/sessions",
                                        json={"url": "https://v.douyin.com/AbCdEf/"})
        self.assertEqual(response.status_code, 200, response.text)
        sid = response.json()["id"]
        row = self.database.db.get_session(sid)
        self.assertEqual(row["platform"], "douyin")
        self.assertEqual(row["source_url"], "https://live.douyin.com/77217772750")
        self.assertEqual(row["title"], "测试抖音直播")
        self.database.db.delete_session(sid)

    def test_link_preview_explains_douyin_live_links_go_to_live_entry(self):
        with patch.object(self.live, "check_live", return_value={
                "ok": True, "status": "live", "platform": "douyin", "title": "测试抖音直播",
                "canonical_url": "https://live.douyin.com/77217772750"}):
            result = self.link.preview("https://live.douyin.com/77217772750")
        self.assertFalse(result["ok"])
        self.assertEqual(result["code"], "use_live")
        self.assertIn("发布会直播", result["message"])
        self.assertEqual(result["title"], "测试抖音直播")

    def test_douyin_test_route_uses_live_preview_for_live_links(self):
        fake = {"ok": True, "status": "live", "platform": "douyin", "title": "测试抖音直播"}
        with patch.object(self.capture, "preview_live", return_value=fake) as preview:
            response = self.client.post("/api/douyin/test",
                                        json={"url": "https://live.douyin.com/77217772750"})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["status"], "live")
        preview.assert_called_once()


if __name__ == "__main__":
    unittest.main()
