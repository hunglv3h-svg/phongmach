#!/usr/bin/env python3
"""Kiểm bản Word (.docx) đã commit còn khớp tệp .md cùng tên.
Dựng lại .docx từ .md trong bộ nhớ bằng md-to-docx.py, rồi so phần chữ theo thứ tự: từng đoạn (kèm kiểu đoạn,
nên bắt được tiêu đề đổi cấp) và từng dòng bảng. Không so byte: .docx sinh lại không giống hệt byte.
Cách chạy (từ thư mục gốc worktree):
    python scripts/check-docx-sync.py                              # docs/ke-hoach-trien-khai.md, trang-thai-chuc-nang.md
    python scripts/check-docx-sync.py docs/ke-hoach-trien-khai.md  # một hay nhiều tệp
Thoát 1 và in chỗ lệch đầu tiên nếu có tệp lệch. Sửa bằng: python scripts/md-to-docx.py <tệp.md>.
"""
from __future__ import annotations
import importlib.util
import sys
from pathlib import Path
from docx import Document
from docx.table import Table
ROOT = Path(__file__).resolve().parent.parent
DEFAULT_MDS = [ROOT / "docs" / "ke-hoach-trien-khai.md", ROOT / "trang-thai-chuc-nang.md"]
_spec = importlib.util.spec_from_file_location("md_to_docx", Path(__file__).with_name("md-to-docx.py"))
md_to_docx = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(md_to_docx)
def text_items(document) -> list[str]:
    """Chữ của tài liệu theo thứ tự thân bài: đoạn thành `kiểu: chữ`, bảng thành từng dòng `| ô | ô |`."""
    items: list[str] = []
    for block in document.iter_inner_content():
        if isinstance(block, Table):
            items.append(f"[bảng {len(block.rows)}×{len(block.columns)}]")
            items.extend("| " + " | ".join(cell.text for cell in row.cells) + " |" for row in block.rows)
        else:
            items.append(f"{block.style.name}: {block.text}")
    return items
def summary(items: list[str]) -> str:
    headings = sum(1 for i in items if i.startswith("Heading"))
    tables = sum(1 for i in items if i.startswith("[bảng"))
    return f"{len(items)} mục, {headings} tiêu đề, {tables} bảng"
def check(md_path: Path) -> bool:
    docx_path = md_path.with_suffix(".docx")
    if not docx_path.exists():
        print(f"LỆCH {md_path}: chưa có {docx_path.name}")
        return False
    want = text_items(md_to_docx.convert(md_path.read_text(encoding="utf-8")))
    have = text_items(Document(str(docx_path)))
    if want == have:
        print(f"Khớp {docx_path.name}: {summary(have)}")
        return True
    k = next((i for i, (a, b) in enumerate(zip(want, have)) if a != b), min(len(want), len(have)))
    print(f"LỆCH {docx_path.name}: dựng từ .md có {summary(want)}; tệp đã commit có {summary(have)}")
    print(f"  mục {k + 1}, theo .md:     {want[k][:200] if k < len(want) else '(hết)'}")
    print(f"  mục {k + 1}, trong .docx:  {have[k][:200] if k < len(have) else '(hết)'}")
    shown = md_path.relative_to(ROOT) if md_path.is_relative_to(ROOT) else md_path
    print(f"  Sửa: python scripts/md-to-docx.py {shown.as_posix()}")
    return False
def main(argv: list[str]) -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    paths = [Path(a).resolve() for a in argv] or DEFAULT_MDS
    missing = [p for p in paths if not p.exists()]
    if missing:
        print(f"Không tìm thấy {missing[0]}", file=sys.stderr)
        return 1
    results = [check(p) for p in paths]
    return 0 if all(results) else 1
if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
