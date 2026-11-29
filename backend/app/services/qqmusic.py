"""QQ音乐业务服务——歌曲搜索、私人FM、歌单收藏、用户歌单、歌曲链接"""
import asyncio
import random
from dataclasses import replace
from urllib.parse import parse_qs, urlparse

import httpx
from qqmusic_api.core.exceptions import CredentialExpiredError, CredentialInvalidError, RatelimitedError
from qqmusic_api.models.request import Credential
from qqmusic_api.modules.song import SongFileInfo, SongFileType
from qqmusic_api.modules.search import SearchType

from app.credential.get_credential import get_credential
from app.qqmusic.client import get_client
from app.schemas.common import ErrorCode
from app.schemas.qqmusic import (
    AlbumImgResponse,
    AlbumInfo,
    FmSongItem,
    FmTracksResponse,
    LikedSongsResponse,
    PlaylistSongsResponse,
    QMPlaylistItem,
    SearchResponse,
    SongDownloadBundleResponse,
    SongItem,
    SongUrlInfo,
    SongUrlItem,
    SongUrlResponse,
    UserPlaylistsResponse,
)
from app.utils import ensure_https
from app.utils.exception import ServiceException
from app.utils.logger import setup_logger

logger = setup_logger(__name__)

ALBUM_COVER_TEMPLATE = "https://y.gtimg.cn/music/photo_new/T002R300x300M000{mid}.jpg"
CDN_DOMAIN = "https://isure.stream.qqmusic.qq.com/"
RESOLVE_URL_TIMEOUT_SECONDS = 10
SONGLIST_MAX_PAGES = 50
# SDK 自身上限为 100，按 50 首一批切分，控制单次请求规模
SONG_URL_MAX_BATCH = 50
# 分批取播放链接时的并发上限，避免一次性打满上游
SONG_URL_BATCH_CONCURRENCY = 5
# 上游取链接口对整批请求的拒绝码（平台/身份不符时整批返回）
SONG_URL_REJECT_CODE = 104009
# 雷达种子池与采样数：先取最近喜欢的歌曲作池，再随机采样入口种子，保证每次会话取流不同
FM_RADAR_SEED_POOL_SIZE = 50
FM_RADAR_SEED_SIZE = 5


# ========== 公共入口函数 ==========


async def resolve_search_url(url_type, search_url):
    """解析 QQ 音乐分享链接重定向，返回歌曲/歌单 ID"""
    try:
        async with httpx.AsyncClient(timeout=RESOLVE_URL_TIMEOUT_SECONDS) as http_client:
            response = await http_client.get(search_url, follow_redirects=False)
    except Exception as exc:
        logger.error(f"分享链接请求失败: url={search_url} error={exc}", exc_info=True)
        raise ServiceException(ErrorCode.AI_SERVICE_ERROR, "链接请求失败") from exc

    if response.status_code != 302:
        raise ServiceException(ErrorCode.PARAM_ERROR, "链接无法解析，请检查URL")

    location = response.headers.get("location")
    if not location:
        raise ServiceException(ErrorCode.PARAM_ERROR, "重定向响应缺少Location头")

    logger.info(f"分享链接重定向到: {location}")
    params = parse_qs(urlparse(location).query)

    param_key = "songid" if url_type == "song" else "id"
    if param_key not in params:
        raise ServiceException(ErrorCode.PARAM_ERROR, "未找到歌曲ID" if url_type == "song" else "未找到歌单ID")

    try:
        return int(params[param_key][0])
    except (ValueError, TypeError) as exc:
        raise ServiceException(ErrorCode.PARAM_ERROR, "链接参数无效") from exc


async def get_song_detail(song_id, request_id=""):
    """获取单曲详情"""
    client = await get_client()

    try:
        detail = await client.execute(client.song.get_detail(song_id))
    except ServiceException:
        raise
    except (CredentialExpiredError, CredentialInvalidError, RatelimitedError) as exc:
        raise _convert_credential_error(exc) from exc
    except Exception:
        logger.error(f"获取歌曲详情失败: song_id={song_id}", exc_info=True)
        raise ServiceException(ErrorCode.AI_SERVICE_ERROR, "服务调用失败，请稍后重试")

    item = _build_single_song_item(song_id, detail)
    return SearchResponse(result=[item], total=1, requestId=request_id)


async def get_songlist_detail(songlist_id, page, page_size, request_id=""):
    """获取歌单歌曲列表（单页）"""
    client = await get_client()

    try:
        result = await client.execute(
            client.songlist.get_detail(songlist_id, num=page_size, page=page)
        )
    except ServiceException:
        raise
    except (CredentialExpiredError, CredentialInvalidError, RatelimitedError) as exc:
        raise _convert_credential_error(exc) from exc
    except Exception:
        logger.error(f"获取歌单详情失败: songlist_id={songlist_id}", exc_info=True)
        raise ServiceException(ErrorCode.AI_SERVICE_ERROR, "服务调用失败，请稍后重试")

    items = [_build_songlist_item(song) for song in result.songs]
    return PlaylistSongsResponse(result=items, total=result.total, requestId=request_id)


async def get_songlist_detail_all(songlist_id, request_id=""):
    """获取歌单全部歌曲（自动迭代所有页码，一次性返回元数据，播放链接由前端异步补齐）"""
    client = await get_client()

    logger.info(f"开始获取歌单全部歌曲: songlist_id={songlist_id}")

    all_songs = []
    total = 0
    page_count = 0

    try:
        pager = client.songlist.get_detail(songlist_id, num=100).paginate()

        async for page in pager:
            page_count += 1
            if page_count > SONGLIST_MAX_PAGES:
                logger.warning(
                    f"歌单页数超过上限，截断返回: songlist_id={songlist_id} max_pages={SONGLIST_MAX_PAGES}"
                )
                break
            for song in page.songs:
                all_songs.append(_build_songlist_item(song))
            total = page.total or total
    except ServiceException:
        raise
    except (CredentialExpiredError, CredentialInvalidError, RatelimitedError) as exc:
        raise _convert_credential_error(exc) from exc
    except Exception:
        logger.error(f"获取歌单全部歌曲失败: songlist_id={songlist_id}", exc_info=True)
        raise ServiceException(ErrorCode.AI_SERVICE_ERROR, "服务调用失败，请稍后重试")

    # 播放 URL 不随列表同步返回，由前端经 /song/song-url 渐进补齐，避免首屏等待全量链接
    return PlaylistSongsResponse(
        result=all_songs,
        total=total or len(all_songs),
        requestId=request_id,
    )


async def search_by_keyword(keyword, page, page_size, request_id=""):
    """通过关键词搜索歌曲"""
    client = await get_client()

    try:
        result = await client.execute(
            client.search.search_by_type(
                keyword=keyword,
                search_type=SearchType.SONG,
                num=page_size,
                page=page,
            )
        )
    except ServiceException:
        raise
    except (CredentialExpiredError, CredentialInvalidError, RatelimitedError) as exc:
        raise _convert_credential_error(exc) from exc
    except Exception:
        logger.error(f"关键词搜索失败: keyword={keyword}", exc_info=True)
        raise ServiceException(ErrorCode.AI_SERVICE_ERROR, "服务调用失败，请稍后重试")

    items = [_build_from_search_song(song) for song in result.song]
    return SearchResponse(result=items, total=result.total_num, requestId=request_id)


def get_album_covers(album_mid_list, request_id=""):
    """获取专辑封面 URL 列表"""
    urls = [ALBUM_COVER_TEMPLATE.format(mid=mid) for mid in album_mid_list]
    return AlbumImgResponse(requestId=request_id, result=urls)


async def get_song_url_list_v2(song_mid_list, request_id=""):
    """获取歌曲链接，有凭证→FLAC，缺失部分→ACC_96 试听补齐"""
    try:
        credential = get_credential()
    except ServiceException:
        credential = None

    if credential is None:
        items = [SongUrlItem(url="", urlType="mp3") for _ in song_mid_list]
    else:
        items, rejected = await _try_get_flac_urls(song_mid_list, credential)
        if rejected:
            # 上游整批拒绝时继续请求只会加深风控，不再走试听降级
            return SongUrlResponse(requestId=request_id, result=items)

    # 部分歌曲 FLAC 不可用时降级为试听
    missing_indexes = [index for index, item in enumerate(items) if not item.url]
    if missing_indexes:
        trial_items = await _try_get_trial_urls(
            [song_mid_list[index] for index in missing_indexes], credential
        )
        for index, trial_item in zip(missing_indexes, trial_items):
            items[index] = trial_item

    return SongUrlResponse(requestId=request_id, result=items)


async def get_user_playlists():
    """获取当前登录用户创建的歌单列表"""
    credential = get_credential()

    if not credential.musicid:
        raise ServiceException(ErrorCode.NOT_LOGGED_IN, "未登录")

    client = await get_client()

    try:
        result = await client.execute(
            client.user.get_created_songlist(uin=credential.musicid)
        )
    except ServiceException:
        raise
    except (CredentialExpiredError, CredentialInvalidError, RatelimitedError) as exc:
        raise _convert_credential_error(exc) from exc
    except Exception:
        logger.error("获取用户歌单失败", exc_info=True)
        raise ServiceException(ErrorCode.AI_SERVICE_ERROR, "服务调用失败，请稍后重试")

    playlists = [
        QMPlaylistItem(
            id=pl.id,
            dirid=pl.dirid,
            title=pl.title,
            coverUrl=ensure_https(pl.picurl),
            songCount=pl.songnum,
            createTime=str(pl.create_time or ""),
        )
        for pl in result.playlists
    ]
    return UserPlaylistsResponse(playlists=playlists, total=result.total)


async def get_user_liked_songs(page=1, page_size=20):
    """获取当前登录用户喜欢的歌曲列表"""
    credential = get_credential()

    if not credential.encrypt_uin:
        raise ServiceException(ErrorCode.NOT_LOGGED_IN, "未登录")

    client = await get_client()

    try:
        result = await client.execute(
            client.user.get_fav_song(euin=credential.encrypt_uin, page=page, num=page_size)
        )
    except ServiceException:
        raise
    except (CredentialExpiredError, CredentialInvalidError, RatelimitedError) as exc:
        raise _convert_credential_error(exc) from exc
    except Exception:
        logger.error("获取用户喜欢歌曲失败", exc_info=True)
        raise ServiceException(ErrorCode.AI_SERVICE_ERROR, "服务调用失败，请稍后重试")

    items = [_build_songlist_item(song) for song in result.songs]
    return LikedSongsResponse(result=items, total=result.total)


async def _get_radar_seed(credential):
    """随机采样喜欢歌曲作雷达入口种子（EntranceSongs）

    官方刷歌入口每次进入种子都不同，这里同样每次会话随机采样，避免固定入口重复；
    采样失败退化为空种子，不阻塞取流，由上游按账号画像兜底。
    """
    client = await get_client()

    try:
        result = await client.execute(
            client.user.get_fav_song(euin=credential.encrypt_uin, page=1, num=FM_RADAR_SEED_POOL_SIZE)
        )
    except Exception:
        logger.warning("私人FM 雷达种子采样失败，退化为空种子", exc_info=True)
        return []

    song_ids = [song.id for song in result.songs if song.id > 0]
    if len(song_ids) <= FM_RADAR_SEED_SIZE:
        return song_ids
    return random.sample(song_ids, FM_RADAR_SEED_SIZE)


async def get_fm_tracks(page=1):
    """获取私人FM 推荐歌曲（雷达模式，按页续流）

    取流走 QQ 音乐“刷歌/雷达”接口（TrackRelationServer.GetRadarSong），
    与官方刷歌入口一致：EntranceSongs 种子 + Page 递增，响应 has_more 标记流是否耗尽。
    SDK 未暴露种子参数，执行前直接改写请求 param。
    """
    credential = get_credential()

    if not credential.musicid:
        raise ServiceException(ErrorCode.NOT_LOGGED_IN, "请先登录")

    seed = await _get_radar_seed(credential)
    client = await get_client()

    try:
        request_data = client.recommend.get_radar_recommend(page=page)
        request_data.param["EntranceSongs"] = seed
        result = await client.execute(request_data)
    except ServiceException:
        raise
    except (CredentialExpiredError, CredentialInvalidError, RatelimitedError) as exc:
        raise _convert_credential_error(exc) from exc
    except Exception:
        logger.error(f"获取私人FM推荐失败: page={page}", exc_info=True)
        raise ServiceException(ErrorCode.AI_SERVICE_ERROR, "服务调用失败，请稍后重试")

    return FmTracksResponse(
        result=[_build_fm_item(song) for song in result.songs],
        hasMore=result.has_more,
    )


async def add_song_to_playlist(playlist_id, tid, song_id, song_type):
    """收藏歌曲到指定歌单（“我喜欢的音乐”传 dirid=201）"""
    credential = get_credential()

    if not credential.musicid:
        raise ServiceException(ErrorCode.NOT_LOGGED_IN, "请先登录")

    client = await get_client()

    try:
        succeeded = await client.songlist.add_songs(
            dirid=playlist_id,
            song_info=[(song_id, song_type)],
            tid=tid,
        )
    except ServiceException:
        raise
    except (CredentialExpiredError, CredentialInvalidError, RatelimitedError) as exc:
        raise _convert_credential_error(exc) from exc
    except Exception:
        logger.error(
            f"收藏歌曲到歌单失败: playlist_id={playlist_id} song_id={song_id}",
            exc_info=True,
        )
        raise ServiceException(ErrorCode.AI_SERVICE_ERROR, "收藏失败，请稍后重试")

    if not succeeded:
        raise ServiceException(ErrorCode.AI_SERVICE_ERROR, "收藏失败，请稍后重试")


async def dislike_fm_song(song_id):
    """将私人FM 当前歌曲标记为不喜欢"""
    credential = get_credential()

    if not credential.musicid:
        raise ServiceException(ErrorCode.NOT_LOGGED_IN, "请先登录")

    client = await get_client()

    try:
        succeeded = await client.user.add_dislike(1, [song_id])
    except ServiceException:
        raise
    except (CredentialExpiredError, CredentialInvalidError, RatelimitedError) as exc:
        raise _convert_credential_error(exc) from exc
    except Exception:
        logger.error(f"标记私人FM歌曲不喜欢失败: song_id={song_id}", exc_info=True)
        raise ServiceException(ErrorCode.AI_SERVICE_ERROR, "操作失败，请稍后重试")

    if not succeeded:
        raise ServiceException(ErrorCode.AI_SERVICE_ERROR, "操作失败，请稍后重试")


async def get_song_download_bundle(song_mid, request_id=""):
    """获取歌曲下载元数据包（详情+歌词+下载链接，三段网络请求并行）"""
    client = await get_client()

    detail, lyrics, song_url = await asyncio.gather(
        _fetch_bundle_detail(client, song_mid),
        _fetch_bundle_lyrics(client, song_mid),
        _fetch_bundle_song_url(song_mid, request_id),
    )

    track = detail.track
    album_info = _build_album_info(track)

    return SongDownloadBundleResponse(
        songMid=song_mid,
        songName=track.title or "",
        singer=_build_singer(track),
        album=AlbumInfo(**album_info),
        trackNumber=track.index_album or 0,
        genre=_safe_get_genre(detail),
        year=track.time_public or "",
        duration=track.interval or 0,
        lyrics=lyrics,
        songUrl=song_url,
    )


"""辅助函数"""


def _convert_credential_error(exc):
    """将 SDK 凭证/限流异常转换为对应错误码的业务异常"""
    if isinstance(exc, CredentialExpiredError):
        return ServiceException(ErrorCode.TOKEN_EXPIRED, "登录已过期，请重新扫码登录")
    if isinstance(exc, CredentialInvalidError):
        return ServiceException(ErrorCode.NOT_LOGGED_IN, "请先登录")
    return ServiceException(ErrorCode.RATE_LIMITED, "操作过于频繁，请稍后重试")


async def _fetch_bundle_detail(client, song_mid):
    """获取下载包所需的歌曲详情，失败抛业务异常"""
    try:
        return await client.execute(client.song.get_detail(song_mid))
    except ServiceException:
        raise
    except (CredentialExpiredError, CredentialInvalidError, RatelimitedError) as exc:
        raise _convert_credential_error(exc) from exc
    except Exception:
        logger.error(f"获取歌曲详情失败: song_mid={song_mid}", exc_info=True)
        raise ServiceException(ErrorCode.AI_SERVICE_ERROR, "获取歌曲详情失败")


async def _fetch_bundle_lyrics(client, song_mid):
    """获取歌词文本（含翻译/音译），失败降级为空字符串"""
    try:
        lyric_result = await client.execute(client.lyric.get_lyric(song_mid, trans=True, roma=True))
        if not lyric_result:
            return ""
        lyrics = lyric_result.lyric or ""
        if lyric_result.trans:
            lyrics += "\n\n" + lyric_result.trans
        if lyric_result.roma:
            lyrics += "\n\n" + lyric_result.roma
        return lyrics
    except Exception:
        logger.warning(f"获取歌词失败: song_mid={song_mid}")
        return ""


async def _fetch_bundle_song_url(song_mid, request_id):
    """获取歌曲下载链接，失败降级为空链接"""
    try:
        url_items = await get_song_url_list_v2([song_mid], request_id)
        if url_items and url_items.result and url_items.result[0]:
            return SongUrlInfo(
                url=url_items.result[0].url or "",
                urlType=url_items.result[0].urlType or "mp3",
            )
    except Exception:
        logger.warning(f"获取下载链接失败: song_mid={song_mid}")
    return SongUrlInfo()


async def _try_get_flac_urls(song_mid_list, credential):
    """尝试获取 FLAC 无损链接，返回（有序结果, 是否被上游整批拒绝）

    单批失败只影响该批，其余批次已获取的链接保留。
    """
    return await _fetch_song_urls(song_mid_list, SongFileType.FLAC, credential, "FLAC")


async def _try_get_trial_urls(song_mid_list, credential):
    """获取 ACC_96 试听链接，凭证可用时带凭证请求，仅无凭证时匿名"""
    items, _ = await _fetch_song_urls(
        song_mid_list, SongFileType.ACC_96, credential or Credential(), "ACC_96"
    )
    return items


async def _fetch_song_urls(song_mid_list, file_type, credential, tag):
    """分批并发取链，逐批记录失败码并保留成功批次"""
    client = await get_client()
    semaphore = asyncio.Semaphore(SONG_URL_BATCH_CONCURRENCY)
    url_map = {}
    stats = {}
    rejected = False

    async def fetch_batch(batch):
        async with semaphore:
            request = client.song.get_song_urls(
                file_info=[SongFileInfo(mid=mid) for mid in batch],
                file_type=file_type,
                credential=credential,
            )
            # ANDROID comm 会携带设备会话 uid/sid，与登录音乐号不一致时上游整批拒绝（104009）；
            # 清空这两个字段后服务端按登录凭证识别会员
            return await client.execute(replace(request, comm={"uid": "", "sid": ""}))

    batches = _chunk_mids(song_mid_list)
    for start in range(0, len(batches), SONG_URL_BATCH_CONCURRENCY):
        if rejected:
            break
        window = batches[start : start + SONG_URL_BATCH_CONCURRENCY]
        outcomes = await asyncio.gather(
            *(fetch_batch(batch) for batch in window),
            return_exceptions=True,
        )
        for outcome in outcomes:
            code = _error_code(outcome)
            if code is None:
                _merge_url_map(url_map, outcome.data, stats)
                continue
            stats[code] = stats.get(code, 0) + 1
            if code == SONG_URL_REJECT_CODE and not rejected:
                detail = getattr(outcome, "data", None)
                message = detail.get("msg") if isinstance(detail, dict) else None
                logger.warning(f"{tag} 上游整批拒绝: code={code} msg={message}")
                rejected = True

    items = _build_ordered_url_items(song_mid_list, url_map)
    success = sum(1 for item in items if item.url)
    if stats:
        logger.warning(f"{tag} 取链部分失败: 请求={len(song_mid_list)} 成功={success} 失败码={stats}")
    else:
        logger.info(f"{tag} 取链完成: 请求={len(song_mid_list)} 成功={success}")
    return items, rejected


def _chunk_mids(song_mid_list: list[str]) -> list[list[str]]:
    """按上游可接受批次（50 首）切分 mid 列表"""
    return [
        song_mid_list[index : index + SONG_URL_MAX_BATCH]
        for index in range(0, len(song_mid_list), SONG_URL_MAX_BATCH)
    ]


def _error_code(outcome):
    """提取批次异常中的业务码，正常结果返回 None"""
    if not isinstance(outcome, BaseException):
        return None
    code = getattr(outcome, "code", None)
    return code if isinstance(code, int) else -1


def _merge_url_map(url_map: dict[str, str], url_items, stats: dict[int, int] | None = None) -> None:
    """把单批播放链接结果合并进 mid → url 映射，并统计非 0 结果码"""
    for item in url_items:
        result_code = getattr(item, "result", 0)
        if stats is not None and result_code:
            stats[result_code] = stats.get(result_code, 0) + 1
        url_map[item.mid] = f"{CDN_DOMAIN}{item.purl}" if item.purl and result_code == 0 else ""


def _detect_url_type(url: str) -> str:
    """按链接后缀识别音频格式，无法识别时按 mp3 处理"""
    suffix = urlparse(url).path.rsplit(".", 1)[-1].lower()
    return suffix if suffix in ("flac", "m4a", "mp3", "ogg", "mp4") else "mp3"


def _build_ordered_url_items(song_mid_list: list[str], url_map: dict[str, str]) -> list[SongUrlItem]:
    """按输入顺序构建歌曲 URL 结果列表"""
    items = []
    for mid in song_mid_list:
        url = url_map.get(mid, "")
        items.append(SongUrlItem(url=url or "", urlType=_detect_url_type(url)))
    return items


def _safe_get_genre(detail):
    """安全提取流派信息"""
    try:
        return " / ".join(item.value for item in detail.genre)
    except (AttributeError, TypeError):
        return ""


def _format_duration(seconds):
    """格式化秒数为 mm:ss"""
    return f"{seconds // 60:02d}:{seconds % 60:02d}"


def _build_album_info(track, name_key="name"):
    """从 track 对象提取专辑信息"""
    album_id = getattr(track.album, "id", 0)
    album_mid = getattr(track.album, "mid", "")
    album_name = getattr(track.album, name_key, "")
    album_cover_url = ALBUM_COVER_TEMPLATE.format(mid=album_mid) if album_mid else ""
    return {"albumId": album_id, "albumMid": album_mid, "albumName": album_name, "albumCoverUrl": album_cover_url}


def _build_singer(track):
    """提取歌手名"""
    return " / ".join(s.name for s in track.singer)


def _build_single_song_item(song_id, detail):
    """构建单曲结果"""
    track = detail.track
    return SongItem(
        songId=song_id,
        songMid=track.mid,
        songName=track.title,
        singer=_build_singer(track),
        genre=_safe_get_genre(detail),
        lan=" / ".join(item.value for item in detail.lan) if detail.lan else "",
        createTime=track.time_public,
        album=AlbumInfo(**_build_album_info(track)),
        duration=_format_duration(track.interval),
        songUrl=None,
    )


def _build_from_search_song(song):
    """构建关键词搜索结果"""
    return SongItem(
        songId=song.id,
        songMid=song.mid,
        songName=song.title,
        singer=_build_singer(song),
        genre="",
        lan="",
        createTime=song.time_public,
        album=AlbumInfo(**_build_album_info(song, name_key="name")),
        duration=_format_duration(song.interval),
        songUrl=None,
    )


def _build_songlist_item(song):
    """构建歌单中的歌曲结果"""
    return SongItem(
        songId=song.id,
        songMid=song.mid,
        songName=song.title,
        singer=_build_singer(song),
        genre="",
        lan="",
        createTime=song.time_public,
        album=AlbumInfo(**_build_album_info(song)),
        duration=_format_duration(song.interval),
        songUrl=None,
    )


def _build_fm_item(song):
    """构建私人FM 歌曲结果，附带收藏/不喜欢所需的歌曲类型"""
    return FmSongItem(
        songId=song.id,
        songMid=song.mid,
        songType=song.type,
        songName=song.title,
        singer=_build_singer(song),
        genre="",
        lan="",
        createTime=song.time_public,
        album=AlbumInfo(**_build_album_info(song)),
        duration=_format_duration(song.interval),
        songUrl=None,
    )
