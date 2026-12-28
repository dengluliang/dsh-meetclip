"""抖音直播：预检、元数据和取流（抖音网页端接口）。

这是网页端使用的非公开接口，字段和风控随时可能变化。已知两个坑：
- 只带 ttwid 一个 Cookie 能拿到房间数据；把浏览器里 60 个抖音 Cookie 全带上，
  接口反而返回 HTTP 200 空响应。
- 流地址的 expire 是十六进制时间戳；与 B 站的 expires 不同，不能套用。
"""
from __future__ import annotations

import http.cookiejar
import json
import re
import time
import urllib.parse
import urllib.request

import douyin
import platform_errors

UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
REFERER = "https://live.douyin.com/"
ROOM_API = "https://live.douyin.com/webcast/room/web/enter/"

# live.douyin.com/<web_rid>；web_rid 是数字或主播自定义号。
ROOM_RE = re.compile(r"^/([A-Za-z0-9_.-]+)/?$")
SHORT_HOST = "v.douyin.com"
LIVE_HOST = "live.douyin.com"
RESERVED_ROOM_NAMES = {"categorynew", "category", "search", "home", "rank"}

QUALITY_ORDER = ("FULL_HD1", "HD1", "SD1", "SD2")
QUALITY_LABEL = {"FULL_HD1": "原画", "HD1": "高清", "SD1": "标清", "SD2": "流畅"}

_ANON_TTL = 6 * 3600
_anon_cache = {"value": "", "at": 0.0}


class DouyinLiveError(RuntimeError):
    """带用户文案和诊断信息的抖音直播错误。"""

    def __init__(self, code, message, *, status="unreachable", detail="", action=None):
        super().__init__(message)
        self.code = code
        self.status = status
        self.detail = detail
        self.action = action


def _as_url(value: str) -> str:
    value = str(value or "").strip()
    if value and "://" not in value:
        value = "https://" + value
    return value


def _host(value: str) -> str:
    try:
        return (urllib.parse.urlsplit(_as_url(value)).hostname or "").lower()
    except ValueError:
        return ""


def direct_room_id(url: str) -> str | None:
    """live.douyin.com/<web_rid> → web_rid；其他地址返回 None。"""
    value = _as_url(url)
    if _host(value) != LIVE_HOST:
        return None
    try:
        path = urllib.parse.urlsplit(value).path or ""
    except ValueError:
        return None
    match = ROOM_RE.match(path)
    if not match:
        return None
    room = match.group(1)
    if room.lower() in RESERVED_ROOM_NAMES:
        return None
    return room


def is_direct_room_url(url: str) -> bool:
    return direct_room_id(url) is not None


def looks_like_live_url(url: str) -> bool:
    """直播入口能接的抖音链接：直播间直链，或需要跳转才能判断的短链。"""
    return _host(url) in (LIVE_HOST, SHORT_HOST)


def canonical_url(room_id: str) -> str:
    return f"https://live.douyin.com/{urllib.parse.quote(str(room_id), safe='')}"


def _ttwid_from_browser() -> str:
    try:
        return douyin.live_ttwid()
    except Exception:
        return ""


def _fetch_anonymous_ttwid() -> str:
    """打开 live.douyin.com 首页取一张匿名 ttwid（不写回导入的 Cookie 文件）。"""
    jar = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
    request = urllib.request.Request(REFERER, headers={
        "User-Agent": UA,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "zh-CN,zh;q=0.9",
    })
    try:
        with opener.open(request, timeout=10) as response:
            response.read(1024 * 1024)
    except Exception:
        return ""
    for cookie in jar:
        if cookie.name == "ttwid" and cookie.value:
            return cookie.value
    return ""


def _ttwid_value() -> str:
    value = _ttwid_from_browser()
    if value:
        return value
    now = time.time()
    cached = _anon_cache["value"]
    if cached and now - _anon_cache["at"] < _ANON_TTL:
        return cached
    value = _fetch_anonymous_ttwid()
    if value:
        _anon_cache.update(value=value, at=now)
    return value


def cookie_header() -> str:
    """直播接口只发送 ttwid 这一个 Cookie（全量 Cookie 会得到空响应）。"""
    value = _ttwid_value()
    return f"ttwid={value}" if value else ""


def _room_request(query: str) -> urllib.request.Request:
    headers = {
        "User-Agent": UA,
        "Referer": REFERER,
        "Accept": "application/json, text/plain, */*",
        "Accept-Language": "zh-CN,zh;q=0.9",
    }
    cookie = cookie_header()
    if cookie:
        headers["Cookie"] = cookie
    return urllib.request.Request(f"{ROOM_API}?{query}", headers=headers)


def _room_queries(room_id: str) -> list[str]:
    params = {
        "aid": "6383",
        "app_name": "douyin_web",
        "live_id": "1",
        "device_platform": "web",
        "language": "zh-CN",
        "browser_language": "zh-CN",
        "browser_platform": "Win32",
        "browser_name": "Chrome",
        "browser_version": "116.0.0.0",
        "web_rid": room_id,
        "msToken": "",
    }
    query = urllib.parse.urlencode(params)
    queries = []
    try:
        import douyin_ab_sign
        signed = douyin_ab_sign.ab_sign(query, UA)
        if signed:
            queries.append(query + "&a_bogus=" + urllib.parse.quote(signed, safe=""))
    except Exception:
        pass
    queries.append(query)
    return queries


def _fetch_room(room_id: str) -> dict | None:
    """请求抖音房间接口，返回 room dict；找不到房间返回 None。

    有 a_bogus 时先发签名请求；空响应/非 JSON 时回退一次无签名请求（实测也能成功）。
    两次都空 → douyin_live_blocked；HTTP/网络异常 → douyin_live_unreachable。
    """
    last_detail = ""
    saw_empty = False
    for query in _room_queries(room_id):
        request = _room_request(query)
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                raw = response.read()
        except Exception as exc:
            raise DouyinLiveError(
                "douyin_live_unreachable", "暂时无法连接抖音直播接口，请稍后重试。",
                detail=platform_errors.clean_detail(str(exc)),
            ) from exc
        if not raw.strip():
            saw_empty = True
            continue
        try:
            payload = json.loads(raw)
        except Exception:
            last_detail = platform_errors.clean_detail(raw[:500].decode("utf-8", "replace"))
            continue
        data = payload.get("data") if isinstance(payload, dict) else None
        rooms = data.get("data") if isinstance(data, dict) else None
        if isinstance(rooms, list) and rooms and isinstance(rooms[0], dict):
            return rooms[0]
        # 接口明确返回了业务错误（data 不是数组）时，记下 message 方便定位。
        detail = ""
        if isinstance(payload, dict):
            inner = payload.get("data")
            if isinstance(inner, dict):
                detail = inner.get("message") or inner.get("prompts") or ""
            detail = detail or payload.get("message") or payload.get("prompts") or ""
        last_detail = platform_errors.clean_detail(str(detail) or str(payload)[:300])
        return None
    if saw_empty:
        raise DouyinLiveError(
            "douyin_live_blocked",
            "抖音直播接口没有返回数据，可能触发了风控。请稍后重试，或在「设置 → 账号」里重新登录抖音。",
            detail=last_detail,
            action=platform_errors.login_action("douyin"),
        )
    raise DouyinLiveError(
        "douyin_live_error", "抖音直播数据解析失败，请稍后重试。", detail=last_detail,
    )


def _resolve_room(url: str) -> tuple[str, str]:
    """URL（直链或短链）→ (web_rid, canonical_url)，失败抛 DouyinLiveError。"""
    value = _as_url(url)
    room = direct_room_id(value)
    if room:
        return room, canonical_url(room)
    if _host(value) == SHORT_HOST:
        headers = {"User-Agent": UA, "Referer": REFERER}
        cookie = cookie_header()
        if cookie:
            headers["Cookie"] = cookie
        request = urllib.request.Request(value, headers=headers)
        try:
            with urllib.request.urlopen(request, timeout=15) as response:
                final = response.geturl()
        except Exception as exc:
            raise DouyinLiveError(
                "douyin_live_unreachable", "暂时无法打开这个抖音短链，请稍后重试。",
                detail=platform_errors.clean_detail(str(exc)),
            ) from exc
        room = direct_room_id(final)
        if room:
            return room, canonical_url(room)
        if "/reflow/" in urllib.parse.urlsplit(final).path:
            room = _web_rid_from_reflow(final)
            if room:
                return room, canonical_url(room)
        raise DouyinLiveError(
            "douyin_not_live",
            "这个抖音短链不是直播间链接（可能是普通视频或主播主页）。请粘贴直播间分享链接。",
            status="invalid", detail=platform_errors.clean_detail(final)[:300],
        )
    raise DouyinLiveError(
        "douyin_live_invalid",
        "无法解析的链接，请输入抖音直播间链接（live.douyin.com/房间号）。",
        status="invalid",
    )


def _web_rid_from_reflow(url: str) -> str | None:
    """v.douyin.com 直播分享常跳到 webcast.amemv.com/.../reflow/<roomId>。

    这个 H5 页面的内嵌数据里带主播的 webRid（live.douyin.com 的房间号）。
    提取不到就返回 None，由调用方给出「不是直播间」的提示。
    """
    try:
        headers = {"User-Agent": UA, "Referer": "https://www.douyin.com/"}
        cookie = cookie_header()
        if cookie:
            headers["Cookie"] = cookie
        request = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(request, timeout=15) as response:
            raw = response.read(1024 * 1024).decode("utf-8", "replace")
        text = raw.replace('\\"', '"')
        for match in re.finditer(r'"webRid"\s*:\s*"([A-Za-z0-9_.-]+)"', text):
            rid = match.group(1)
            if rid and rid.lower() not in RESERVED_ROOM_NAMES:
                return rid
    except Exception:
        pass
    return None


def _thumbnail(room: dict) -> str:
    cover = room.get("cover") or {}
    urls = cover.get("url_list") if isinstance(cover, dict) else None
    if not isinstance(urls, list) or not urls:
        return ""
    url = str(urls[0] or "")
    if url.startswith("//"):
        return "https:" + url
    if url.startswith("http://"):
        return "https://" + url[len("http://"):]
    return url


def _room_meta(room: dict, web_rid: str) -> dict:
    owner = room.get("owner") if isinstance(room.get("owner"), dict) else {}
    viewer_count = 0
    stats = room.get("room_view_stats") if isinstance(room.get("room_view_stats"), dict) else {}
    try:
        viewer_count = int(stats.get("display_value") or 0)
    except (TypeError, ValueError):
        viewer_count = 0
    result = {
        "platform": "douyin",
        "room_id": web_rid,
        "title": str(room.get("title") or "").strip() or f"抖音直播间 {web_rid}",
        "thumbnail": _thumbnail(room),
        "uploader": str(owner.get("nickname") or "").strip(),
        "started_at": None,
        "category": "",
        "canonical_url": canonical_url(web_rid),
    }
    if viewer_count:
        result["viewer_count"] = viewer_count
    return result


def _failure(error: DouyinLiveError) -> dict:
    result = {
        "ok": False,
        "status": error.status,
        "code": error.code,
        "platform": "douyin",
        "message": str(error),
        "detail": error.detail,
    }
    if error.action:
        result["action"] = dict(error.action)
    return result


def check_live(url: str) -> dict:
    """抖音直播预检：与 check_bilibili_live 同样的结果形状。"""
    try:
        room_id, canonical = _resolve_room(url)
        room = _fetch_room(room_id)
    except DouyinLiveError as exc:
        return _failure(exc)
    except Exception as exc:
        return _failure(DouyinLiveError(
            "douyin_live_error", "抖音直播数据解析失败，请稍后重试。",
            detail=platform_errors.clean_detail(str(exc)),
        ))
    if not room:
        return {
            "ok": False, "status": "invalid", "code": "douyin_live_not_found",
            "platform": "douyin", "room_id": room_id, "canonical_url": canonical,
            "message": "抖音没有返回这个直播间的信息，请确认直播间链接是否正确。",
        }
    metadata = _room_meta(room, room_id)
    if str(room.get("status")) == "2":
        return {"ok": True, "status": "live", **metadata, "message": "直播进行中，可以开始采集"}
    return {"ok": False, "status": "not_started", **metadata,
            "message": "当前未开播或已下播，可稍后再试"}


def _ordered_qualities(urls: dict) -> list[tuple[str, str]]:
    out = []
    seen = set()
    for quality in QUALITY_ORDER:
        url = urls.get(quality)
        if isinstance(url, str) and url and quality not in seen:
            out.append((QUALITY_LABEL.get(quality, quality), url))
            seen.add(quality)
    for quality, url in urls.items():
        if quality in seen or not isinstance(url, str) or not url:
            continue
        out.append((QUALITY_LABEL.get(quality, str(quality)), url))
    return out


def _sdk_origin_candidates(stream_url: dict) -> list[tuple[str, str]]:
    """有些房间只在 live_core_sdk_data 里给 origin 地址。"""
    sdk = stream_url.get("live_core_sdk_data")
    if not isinstance(sdk, dict):
        return []
    pull = sdk.get("pull_data") if isinstance(sdk.get("pull_data"), dict) else {}
    raw = pull.get("stream_data") if isinstance(pull, dict) else None
    if not isinstance(raw, str) or not raw:
        return []
    try:
        data = json.loads(raw).get("data") or {}
    except Exception:
        return []
    main = (data.get("origin") or {}).get("main") if isinstance(data, dict) else None
    if not isinstance(main, dict):
        return []
    out = []
    for key in ("flv", "hls"):
        url = main.get(key)
        if isinstance(url, str) and url:
            out.append(("原画", url))
    return out


def _stream_candidates(room: dict) -> list[tuple[str, str]]:
    stream_url = room.get("stream_url") if isinstance(room.get("stream_url"), dict) else {}
    candidates = []
    flv = stream_url.get("flv_pull_url")
    if isinstance(flv, dict):
        candidates.extend(_ordered_qualities(flv))
    hls = stream_url.get("hls_pull_url_map")
    if isinstance(hls, dict):
        candidates.extend(_ordered_qualities(hls))
    plain_hls = stream_url.get("hls_pull_url")
    if isinstance(plain_hls, str) and plain_hls:
        candidates.append(("自动", plain_hls))
    candidates.extend(_sdk_origin_candidates(stream_url))
    seen = set()
    out = []
    for label, url in candidates:
        key = url.split("&sign=", 1)[0]
        if key in seen:
            continue
        seen.add(key)
        out.append((label, url))
    return out


def _playable_url(url: str) -> str:
    # 实测把 CDN 地址从 http 换成 https 可以正常取流。
    if url.startswith("http://"):
        return "https://" + url[len("http://"):]
    return url


def expires_at(url: str) -> float | None:
    """抖音流地址的过期时间。

    一种地址带十六进制 `expire`（绝对时刻）；另一种 CDN 用 `wsTime`（开始
    时刻）+ `keeptime`（持续秒数）两个十六进制值。解析不了就返回 None，
    由默认的 40 分钟刷新兜底。
    """
    try:
        query = urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)
        raw = (query.get("expire") or [None])[0]
        if raw:
            return float(int(str(raw), 16))
        ws_time = (query.get("wsTime") or [None])[0]
        keep = (query.get("keeptime") or [None])[0]
        if ws_time and keep:
            return float(int(str(ws_time), 16) + int(str(keep), 16))
        return None
    except (TypeError, ValueError):
        return None


def get_stream(url: str) -> dict:
    """取抖音直播流：返回 {url, quality, expires_at}，失败抛 DouyinLiveError。"""
    try:
        room_id, _canonical = _resolve_room(url)
        room = _fetch_room(room_id)
    except DouyinLiveError:
        raise
    except Exception as exc:
        raise DouyinLiveError(
            "douyin_live_error", "抖音直播数据解析失败，请稍后重试。",
            detail=platform_errors.clean_detail(str(exc)),
        ) from exc
    if not room:
        raise DouyinLiveError(
            "douyin_live_not_found", "抖音没有返回这个直播间的信息，请确认直播间链接是否正确。",
            status="invalid",
        )
    if str(room.get("status")) != "2":
        raise DouyinLiveError("douyin_not_live", "直播已结束或当前未开播。", status="not_started")
    candidates = _stream_candidates(room)
    if not candidates:
        raise DouyinLiveError(
            "douyin_no_stream",
            "直播间在线，但没有拿到可用的直播流。可能是不支持的直播类型（会员 / 语音 / 连麦等）。",
            status="error",
        )
    quality, raw_url = candidates[0]
    play_url = _playable_url(raw_url)
    return {"url": play_url, "quality": quality, "expires_at": expires_at(play_url)}
