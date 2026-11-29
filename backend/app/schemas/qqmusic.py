"""QQ音乐数据模型"""
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


# ========== 辅助类（Support）==========


class QMPlaylistItem(BaseModel):
    """QQ 音乐用户歌单项"""
    id: int = Field(default=0, description="歌单 ID（收藏时作为 tid）")
    dirid: int = Field(default=0, description="歌单目录 ID（收藏接口使用）")
    title: str = Field(default="", description="歌单标题")
    coverUrl: str = Field(default="", description="歌单封面 URL")
    songCount: int = Field(default=0, description="歌曲数量")
    createTime: str = Field(default="", description="创建时间")


class AlbumInfo(BaseModel):
    albumId: int = Field(default=0, description="专辑 ID")
    albumMid: str = Field(default="", description="专辑 MID")
    albumName: str = Field(default="", description="专辑名称")
    albumCoverUrl: str = Field(default="", description="专辑封面 URL")


class SongUrlInfo(BaseModel):
    url: str = Field(default="", description="歌曲播放/下载 URL")
    urlType: str = Field(default="mp3", description="音频格式，如 mp3/flac/m4a/ogg")


class SongItem(BaseModel):
    songId: int = Field(default=0, description="歌曲 ID")
    songMid: str = Field(default="", description="歌曲 MID")
    songName: str = Field(default="", description="歌曲名称")
    singer: str = Field(default="", description="歌手")
    genre: str = Field(default="", description="流派")
    lan: str = Field(default="", description="语言")
    createTime: str = Field(default="", description="发行时间")
    album: AlbumInfo = Field(default_factory=AlbumInfo, description="专辑信息")
    duration: str = Field(default="", description="时长 mm:ss")
    songUrl: SongUrlInfo | None = Field(default=None, description="歌曲播放链接")


# ========== 请求类（Request）==========


class SearchRequest(BaseModel):
    requestId: str = Field(default="0", description="请求 ID 用于跟踪")
    urlType: Literal["song", "playlist"] = Field(..., description="链接类型: song 或 playlist")
    searchUrl: str = Field(..., description="QQ 音乐分享链接")
    page: int = Field(default=1, ge=1, description="页码")
    pageSize: int = Field(default=10, ge=1, le=100, description="每页数量")


class AlbumImgRequest(BaseModel):
    requestId: str = Field(default="0", description="请求 ID 用于跟踪")
    albumIdList: list[str] = Field(..., max_length=200, description="专辑 MID 列表")


class SongUrlRequest(BaseModel):
    requestId: str = Field(default="0", description="请求 ID 用于跟踪")
    songIdList: list[str] = Field(..., max_length=200, description="歌曲 MID 列表")


class KeywordSearchRequest(BaseModel):
    requestId: str = Field(default="0", description="请求 ID 用于跟踪")
    keyword: str = Field(..., description="搜索关键词")
    page: int = Field(default=1, ge=1, description="页码")
    pageSize: int = Field(default=10, ge=1, le=50, description="每页数量")


class GetUserLikedRequest(BaseModel):
    page: int = Field(default=1, ge=1, description="页码")
    pageSize: int = Field(default=20, ge=1, le=100, description="每页数量")


class GetPlaylistSongsRequest(BaseModel):
    requestId: str = Field(default="0", description="请求 ID 用于跟踪")
    page: int = Field(default=1, ge=1, description="页码")
    pageSize: int = Field(default=20, ge=1, le=100, description="每页数量")


class PlaylistAllSongsRequest(BaseModel):
    requestId: str = Field(default="0", description="请求 ID 用于跟踪")


class CheckQRCodeRequest(BaseModel):
    session_id: str = Field(..., description="登录会话 ID")


class SongDownloadBundleRequest(BaseModel):
    """歌曲下载元数据包请求"""
    requestId: str = Field(default="0", description="请求 ID")
    songMid: str = Field(..., description="歌曲 MID")


class FmDislikeRequest(BaseModel):
    """私人FM 不喜欢当前歌曲请求"""
    songId: int = Field(..., description="歌曲 ID")


class FmTracksRequest(BaseModel):
    """私人FM 取流请求"""
    page: int = Field(default=1, ge=1, description="雷达页码，续流时递增")


class AddSongToPlaylistRequest(BaseModel):
    """收藏歌曲到指定歌单请求"""
    playlistId: int = Field(..., description="歌单目录 ID")
    tid: int = Field(default=0, description="歌单 tid，取用户歌单列表中的 id")
    songId: int = Field(..., description="歌曲 ID")
    songType: int = Field(default=0, description="歌曲类型，取推荐结果中的 songType")


# ========== 响应类（Response）==========


class UserPlaylistsResponse(BaseModel):
    playlists: list[QMPlaylistItem] = Field(default_factory=list, description="用户创建的歌单列表")
    total: int = Field(default=0, description="歌单总数")

    model_config = ConfigDict(from_attributes=True)


class LikedSongsResponse(BaseModel):
    result: list[SongItem] = Field(default_factory=list, description="用户喜欢的歌曲列表")
    total: int = Field(default=0, description="歌曲总数")

    model_config = ConfigDict(from_attributes=True)


class PlaylistSongsResponse(BaseModel):
    result: list[SongItem] = Field(default_factory=list, description="歌单歌曲列表")
    total: int = Field(default=0, description="歌曲总数")
    requestId: str = Field(default="", description="请求 ID")

    model_config = ConfigDict(from_attributes=True)


class SearchResponse(BaseModel):
    result: list[SongItem] = Field(default_factory=list, description="搜索结果列表")
    total: int = Field(default=0, description="结果总数")
    requestId: str = Field(default="", description="请求 ID")

    model_config = ConfigDict(from_attributes=True)


class FmSongItem(SongItem):
    """私人FM 歌曲项，额外携带收藏/不喜欢所需的歌曲类型"""
    songType: int = Field(default=0, description="歌曲类型，用于收藏与不喜欢接口")


class FmTracksResponse(BaseModel):
    """私人FM 单批推荐结果"""
    result: list[FmSongItem] = Field(default_factory=list, description="推荐歌曲列表")
    hasMore: bool = Field(default=False, description="雷达是否还有下一批，false 时从第 1 页重新生成")


class AlbumImgResponse(BaseModel):
    requestId: str = Field(default="", description="请求 ID")
    result: list[str] = Field(default_factory=list, description="封面 URL 列表")

    model_config = ConfigDict(from_attributes=True)


class SongUrlItem(BaseModel):
    url: str = Field(default="", description="歌曲 URL")
    urlType: str = Field(default="mp3", description="音频格式，如 mp3/flac/m4a/ogg")

    model_config = ConfigDict(from_attributes=True)


class SongUrlResponse(BaseModel):
    requestId: str = Field(default="", description="请求 ID")
    result: list[SongUrlItem] = Field(default_factory=list, description="歌曲 URL 列表")

    model_config = ConfigDict(from_attributes=True)


class SongDownloadBundleResponse(BaseModel):
    """歌曲下载元数据包，平台无关，各平台 Service 填充对应字段"""
    songMid: str = Field(default="", description="歌曲 MID")
    songName: str = Field(default="", description="歌曲名称")
    singer: str = Field(default="", description="歌手")
    album: AlbumInfo = Field(default_factory=AlbumInfo, description="专辑信息")
    trackNumber: int = Field(default=0, description="专辑曲目号")
    genre: str = Field(default="", description="流派")
    year: str = Field(default="", description="发行年份")
    duration: int = Field(default=0, description="时长（秒）")
    lyrics: str = Field(default="", description="LRC 歌词文本（含翻译/音译）")
    songUrl: SongUrlInfo = Field(default_factory=SongUrlInfo, description="歌曲下载链接")

    model_config = ConfigDict(from_attributes=True)
