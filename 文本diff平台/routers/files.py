from fastapi import APIRouter, HTTPException, Query
from services import svn_service, diff_parser, xlsx_service
import logging
import os

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/files", tags=["files"])

@router.get("/search")
def search(q: str = Query(..., min_length=1)):
    try:
        return svn_service.search_files(q)
    except Exception as e:
        logger.exception("search failed")
        raise HTTPException(status_code=500, detail="搜索失败")

@router.get("/tree")
def tree(path: str = Query("")):
    try:
        return svn_service.list_dir(path)
    except Exception as e:
        logger.exception("tree failed")
        raise HTTPException(status_code=500, detail="加载目录失败")

@router.get("/log")
def log(path: str = Query(...)):
    try:
        return svn_service.get_log(path)
    except Exception as e:
        logger.exception("log failed")
        raise HTTPException(status_code=500, detail="获取提交历史失败")

@router.get("/diff")
def diff(
    path: str = Query(...),
    r1: str = Query(...),
    r2: str = Query(...),
    full: bool = Query(False),
):
    try:
        ext = os.path.splitext(path)[1].lower()
        if ext == ".xlsx":
            return _diff_xlsx(path, r1, r2)
        raw = svn_service.get_diff(path, r1, r2, full_context=full)
        lines = diff_parser.parse_diff(raw)
        return {"lines": lines, "raw": raw}
    except Exception as e:
        logger.exception("diff failed")
        raise HTTPException(status_code=500, detail="获取Diff失败")


def _diff_xlsx(path: str, r1: str, r2: str):
    """处理 xlsx 二进制文件的对比（逐 Sheet）"""
    try:
        old_bytes = svn_service.get_file_content_bytes(path, r1)
    except RuntimeError:
        old_bytes = b""
    try:
        new_bytes = svn_service.get_file_content_bytes(path, r2)
    except RuntimeError:
        new_bytes = b""

    sheet_results = xlsx_service.diff_xlsx(old_bytes, new_bytes)

    # 将各 Sheet 的 diff 组装成统一的 lines 列表
    lines = []
    idx = 0
    for sr in sheet_results:
        # 插入 Sheet 标题行
        lines.append({
            "index": idx, "old_no": None, "new_no": None,
            "type": "sheet_header",
            "content": sr["sheet"],
            "sheet_status": sr["status"],
        })
        idx += 1

        if sr["status"] == "unchanged" or not sr.get("diff"):
            continue

        # 解析该 Sheet 的 unified diff
        sheet_lines = diff_parser.parse_diff(sr["diff"])
        for sl in sheet_lines:
            sl["index"] = idx
            idx += 1
            lines.append(sl)

    raw = "\n".join(sr.get("diff", "") for sr in sheet_results if sr.get("diff"))
    return {"lines": lines, "raw": raw, "file_type": "xlsx"}

@router.get("/content")
def content(path: str = Query(...), rev: str = Query(...)):
    try:
        return {"content": svn_service.get_file_content(path, rev)}
    except Exception as e:
        logger.exception("content failed")
        raise HTTPException(status_code=500, detail="获取文件内容失败")
