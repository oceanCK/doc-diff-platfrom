"""
xlsx 文件对比服务：逐 Sheet 对比两个版本的 xlsx 文件，返回结构化差异。
"""
import difflib
import io
import openpyxl


def _xlsx_bytes_to_sheets(data: bytes) -> dict[str, list[str]]:
    """将 xlsx 二进制内容解析为 {sheet_name: [行文本, ...]}"""
    if not data:
        return {}
    wb = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    sheets: dict[str, list[str]] = {}
    for sheet_name in wb.sheetnames:
        ws = wb[sheet_name]
        rows = []
        for row in ws.iter_rows(values_only=True):
            cells = [str(c) if c is not None else "" for c in row]
            if not any(cells):
                continue
            rows.append("\t".join(cells))
        sheets[sheet_name] = rows
    wb.close()
    return sheets


def diff_xlsx(old_bytes: bytes, new_bytes: bytes) -> list[dict]:
    """
    逐 Sheet 对比两个 xlsx 文件。
    返回: [{"sheet": str, "status": str, "diff": str}, ...]
      status: "unchanged" | "modified" | "added" | "removed"
      diff: 该 sheet 的 unified diff 文本（unchanged 时为空）
    """
    old_sheets = _xlsx_bytes_to_sheets(old_bytes)
    new_sheets = _xlsx_bytes_to_sheets(new_bytes)

    # 保持出现顺序，去重
    all_names: list[str] = []
    seen: set[str] = set()
    for n in list(old_sheets.keys()) + list(new_sheets.keys()):
        if n not in seen:
            all_names.append(n)
            seen.add(n)

    results: list[dict] = []
    for name in all_names:
        old_lines = old_sheets.get(name, [])
        new_lines = new_sheets.get(name, [])

        if name not in old_sheets:
            status = "added"
        elif name not in new_sheets:
            status = "removed"
        elif old_lines == new_lines:
            results.append({"sheet": name, "status": "unchanged", "diff": ""})
            continue
        else:
            status = "modified"

        diff_iter = difflib.unified_diff(
            old_lines, new_lines,
            lineterm="",
            n=99999,  # 显示完整上下文
        )
        diff_text = "\n".join(diff_iter)
        results.append({"sheet": name, "status": status, "diff": diff_text})

    return results
