import argparse
import shutil
import tempfile
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

import xml.etree.ElementTree as ET




def replace_paragraph_text(paragraph: ET.Element, old: str, new: str) -> bool:
    namespace = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    text_nodes = paragraph.findall(f".//{namespace}t")
    current = "".join(node.text or "" for node in text_nodes)
    if current != old:
        return False
    if not text_nodes:
        raise RuntimeError(f"Matched paragraph has no text runs: {old!r}")
    label = next(
        (prefix for prefix in ("【画面】", "【讲解】", "提醒：") if new.startswith(prefix)),
        "",
    )
    body = new[len(label):]
    if label and len(text_nodes) > 1:
        text_nodes[0].text = label
        text_nodes[1].text = body
        text_nodes[1].set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
        remainder = text_nodes[2:]
    else:
        text_nodes[0].text = new
        text_nodes[0].set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
        remainder = text_nodes[1:]
    for node in remainder:
        node.text = ""
    return True


def replace_in_docx(path: Path, replacements: list[tuple[str, str]]) -> None:
    with tempfile.NamedTemporaryFile(dir=path.parent, suffix=".docx", delete=False) as handle:
        temp = Path(handle.name)
    counts = [0] * len(replacements)
    with ZipFile(path, "r") as source, ZipFile(temp, "w", ZIP_DEFLATED) as target:
        for item in source.infolist():
            data = source.read(item.filename)
            if item.filename == "word/document.xml":
                root = ET.fromstring(data)
                paragraphs = root.findall(".//{http://schemas.openxmlformats.org/wordprocessingml/2006/main}p")
                for paragraph in paragraphs:
                    for index, (old, new) in enumerate(replacements):
                        if replace_paragraph_text(paragraph, old, new):
                            counts[index] += 1
                            break
                data = ET.tostring(root, encoding="utf-8", xml_declaration=True)
            target.writestr(item, data)
    missing = [replacements[index][0] for index, count in enumerate(counts) if count != 1]
    if missing:
        temp.unlink(missing_ok=True)
        raise RuntimeError(f"Expected one occurrence for each replacement; missing/duplicate: {missing!r}")
    temp.replace(path)


REPLACEMENTS = [
    (
        "【画面】展示剧本栏中的场景正文编辑；再展示导入剧本入口和完整剧本编辑入口。",
        "【画面】展示剧本栏中的导入按钮、Word/TXT 文件选择窗口，以及导入方式选择和篇章、集数、场景列表。",
    ),
    (
        "【讲解】你可以在剧本栏逐场编辑正文，也可以用 AI 起草、续写或修改单个场景。AI 草稿需要先预览，再选择采用；重复的选项或操作会被拦截。已有 Word 或 TXT 剧本时，可以导入并按篇章、集数、场景整理。导入或修改后，检查结构和文本，再保存剧本。",
        "【讲解】点击剧本栏右上角的导入按钮，选择 Word（.docx）或 TXT 文件。已有剧本时，选择“追加新集数”或“更新整部剧本”：追加会保留现有内容并把新集接在后面；更新会用新文件对照整部剧本，并标出新文件中缺少的场景。接着按篇章、集数和场景顺序检查识别结果与正文，确认没有错分、漏段或顺序错误，再保存。没有合适素材的场景可以先留空，完成节点后再匹配视频。",
    ),
    (
        "提醒：导入时可追加新集数或更新整部剧本；更新时请特别核对被标记的场景变化。",
        "提醒：更新整部剧本前先确认选择正确文件，并逐项核对标记为缺少的场景，避免误把有用内容当作删除。",
    ),
]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Apply the course handout text updates to a copy.")
    parser.add_argument("--input", type=Path, required=True, help="Original DOCX (not modified)")
    parser.add_argument("--output", type=Path, required=True, help="New output DOCX path")
    args = parser.parse_args()
    source, output = args.input.resolve(), args.output.resolve()
    if output.exists() or output == source:
        parser.error("output must be a new path different from input")
    output.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source, output)
    try:
        replace_in_docx(output, REPLACEMENTS)
    except Exception:
        output.unlink(missing_ok=True)
        raise
