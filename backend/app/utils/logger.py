"""统一日志配置"""
import logging
import os
from logging.handlers import TimedRotatingFileHandler

from app.core.config import settings
from app.core.paths import LOG_DIR, RUNTIME_LOG_PATH

_LOG_FORMAT = "[%(asctime)s] [%(filename)s:%(lineno)d] [%(name)s] [%(levelname)s] %(message)s"
_DATE_FORMAT = "%Y-%m-%d %H:%M:%S"

# 所有模块共用同一组 handler，避免同一文件被多个 handler 重复写入或并发滚动
_handlers: list[logging.Handler] | None = None


def _build_handlers() -> list[logging.Handler]:
    """构建控制台与按天滚动的运行日志文件 handler。"""
    formatter = logging.Formatter(_LOG_FORMAT, datefmt=_DATE_FORMAT)

    console_handler = logging.StreamHandler()
    console_handler.setFormatter(formatter)
    handlers: list[logging.Handler] = [console_handler]

    try:
        os.makedirs(LOG_DIR, exist_ok=True)
        file_handler = TimedRotatingFileHandler(
            RUNTIME_LOG_PATH,
            when="midnight",
            backupCount=settings.runtime_log_retention_days,
            encoding="utf-8",
        )
        file_handler.suffix = "%Y-%m-%d"
        file_handler.setFormatter(formatter)
        handlers.append(file_handler)
    except OSError:
        # 目录不可写时降级为仅控制台输出，不阻塞应用启动
        logging.getLogger(__name__).warning("运行日志文件初始化失败，仅输出到控制台", exc_info=True)

    return handlers


def setup_logger(name):
    """创建带统一格式的模块级 logger（重复调用同一 name 安全）"""
    global _handlers
    if _handlers is None:
        _handlers = _build_handlers()

    logger = logging.getLogger(name)
    logger.setLevel(settings.log_level.upper())
    for handler in _handlers:
        if handler not in logger.handlers:
            logger.addHandler(handler)
    logger.propagate = False
    return logger
