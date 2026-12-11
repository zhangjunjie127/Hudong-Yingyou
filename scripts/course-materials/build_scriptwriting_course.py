from __future__ import annotations

import argparse
import hashlib
import json
import shutil
from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor


ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "docs" / "assets" / "user-manual"
REFERENCE: Path
TMP: Path
OUTPUT: Path

NAVY = "19324A"
TEAL = "168A88"
PALE = "EAF3F4"
GRAY = "5A6670"
LIGHT_GRAY = "D9E0E5"
WHITE = "FFFFFF"


def set_cell_shading(cell, fill: str) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = tc_pr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tc_pr.append(shd)
    shd.set(qn("w:fill"), fill)


def set_cell_margins(cell, top=120, start=150, bottom=120, end=150) -> None:
    tc = cell._tc
    tc_pr = tc.get_or_add_tcPr()
    margins = tc_pr.first_child_found_in("w:tcMar")
    if margins is None:
        margins = OxmlElement("w:tcMar")
        tc_pr.append(margins)
    for name, value in (("top", top), ("start", start), ("bottom", bottom), ("end", end)):
        node = margins.find(qn(f"w:{name}"))
        if node is None:
            node = OxmlElement(f"w:{name}")
            margins.append(node)
        node.set(qn("w:w"), str(value))
        node.set(qn("w:type"), "dxa")


def set_cell_border(cell, color=LIGHT_GRAY, size="6") -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    borders = tc_pr.first_child_found_in("w:tcBorders")
    if borders is None:
        borders = OxmlElement("w:tcBorders")
        tc_pr.append(borders)
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        tag = qn(f"w:{edge}")
        element = borders.find(tag)
        if element is None:
            element = OxmlElement(f"w:{edge}")
            borders.append(element)
        element.set(qn("w:val"), "single")
        element.set(qn("w:sz"), size)
        element.set(qn("w:color"), color)


def set_font(run, size=11, bold=False, color="20272D", name="Microsoft YaHei") -> None:
    run.font.name = name
    run._element.get_or_add_rPr().rFonts.set(qn("w:eastAsia"), name)
    run._element.get_or_add_rPr().rFonts.set(qn("w:ascii"), name)
    run._element.get_or_add_rPr().rFonts.set(qn("w:hAnsi"), name)
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = RGBColor.from_string(color)


def set_paragraph_spacing(paragraph, before=0, after=6, line=1.15) -> None:
    fmt = paragraph.paragraph_format
    fmt.space_before = Pt(before)
    fmt.space_after = Pt(after)
    fmt.line_spacing = line
    fmt.widow_control = True


def add_text(paragraph, text, *, bold=False, color="20272D", size=11):
    run = paragraph.add_run(text)
    set_font(run, size=size, bold=bold, color=color)
    return run


def add_body(doc, text, *, bold_lead=None):
    paragraph = doc.add_paragraph()
    set_paragraph_spacing(paragraph, after=5)
    if bold_lead and text.startswith(bold_lead):
        add_text(paragraph, bold_lead, bold=True, color=NAVY)
        add_text(paragraph, text[len(bold_lead):])
    else:
        add_text(paragraph, text)
    return paragraph


def add_section_heading(doc, text, level=1):
    p = doc.add_paragraph(style=f"Heading {level}")
    p.paragraph_format.keep_with_next = True
    add_text(p, text, bold=True, color=NAVY if level == 1 else TEAL, size=17 if level == 1 else 13)
    return p


def add_label_line(doc, label, text):
    p = doc.add_paragraph()
    p.paragraph_format.keep_with_next = True
    set_paragraph_spacing(p, before=3, after=3)
    add_text(p, label, bold=True, color=TEAL, size=10)
    add_text(p, text, color=GRAY, size=10)
    return p


def add_screenshot(doc, filename, caption, width=5.1):
    image_path = ASSETS / filename
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.keep_together = True
    p.paragraph_format.keep_with_next = True
    p.paragraph_format.space_before = Pt(3)
    p.paragraph_format.space_after = Pt(2)
    p.add_run().add_picture(str(image_path), width=Inches(width))
    cap = doc.add_paragraph()
    cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
    cap.paragraph_format.keep_with_next = False
    set_paragraph_spacing(cap, after=7)
    add_text(cap, caption, color=GRAY, size=9)


def add_step_title(doc, number, title):
    p = doc.add_paragraph()
    p.paragraph_format.keep_with_next = True
    set_paragraph_spacing(p, before=9, after=4)
    add_text(p, f"{number:02d}  ", bold=True, color=TEAL, size=16)
    add_text(p, title, bold=True, color=NAVY, size=15)
    return p


def add_step(doc, number, title, screen, narration, screenshot=None, note=None):
    step_title = add_step_title(doc, number, title)
    if number in (4, 10):
        step_title.paragraph_format.page_break_before = True
    add_label_line(doc, "【画面】", screen)
    narration_paragraph = add_label_line(doc, "【讲解】", narration)
    if screenshot:
        filename, caption, *size = screenshot
        add_screenshot(doc, filename, caption, width=size[0] if size else 5.1)
    else:
        narration_paragraph.paragraph_format.keep_with_next = False
    if note:
        add_body(doc, f"提醒：{note}", bold_lead="提醒：")


def build_artifact_contract() -> None:
    TMP.mkdir(parents=True, exist_ok=True)
    import hashlib as _hashlib

    digest = _hashlib.sha256(REFERENCE.read_bytes()).hexdigest()
    contract = f"""# Artifact contract

- Reference: `{REFERENCE}`
- SHA-256: `{digest}`
- Reference evidence: section audit `{TMP / 'reference-section-audit.txt'}`, style lint `{TMP / 'reference-style-evidence.json'}`, extracted structure `{TMP / 'reference-structure.txt'}`.
- Reference page system: one portrait section, 8.268 x 11.693 inches, margins left/right 1.25 inches and top/bottom 1 inch. Rendered reference unavailable because LibreOffice/soffice.exe is not installed and Word is not available in this environment.
- Reference typography: Normal (Web) 12 pt; Heading 1 24 pt bold; Heading 2 18 pt bold. The source text extraction is corrupted by an encoding mismatch, so wording and screenshots cannot be safely reused. Preserve its demonstrated lecture-script structure only.
- Content flow: opening, numbered demonstration sections with 【画面】 and spoken narration, then a closing recap.
- Allowed content: current product's screenplay-only workflow, using verified screenshots from the current user manual. Do not imply unavailable visual/video generation features.
- Layout deviation: use a clean, similarly structured 8.5 x 11 inch portrait handout with 1 inch margins, readable heading hierarchy, and real interface screenshots because the template's detailed visual pattern could not be reliably inspected.
- QA: render final DOCX with packaged renderer if a renderer is available; otherwise inspect all generated page images with an available OOXML/PDF-compatible path. Do not modify the retained reference.
"""
    (TMP / "artifact.md").write_text(contract, encoding="utf-8")


def create_document() -> None:
    TMP.mkdir(parents=True, exist_ok=True)
    shutil.copy2(REFERENCE, TMP / "reference-copy-untouched.docx")
    before_hash = hashlib.sha256(REFERENCE.read_bytes()).hexdigest()
    build_artifact_contract()

    doc = Document()
    section = doc.sections[0]
    section.page_width = Inches(8.5)
    section.page_height = Inches(11)
    section.top_margin = Inches(0.75)
    section.bottom_margin = Inches(0.75)
    section.left_margin = Inches(0.82)
    section.right_margin = Inches(0.82)
    section.header_distance = Inches(0.35)
    section.footer_distance = Inches(0.35)

    normal = doc.styles["Normal"]
    normal.font.name = "Microsoft YaHei"
    normal._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
    normal.font.size = Pt(10.5)
    normal.font.color.rgb = RGBColor.from_string("20272D")
    normal.paragraph_format.space_after = Pt(5)
    normal.paragraph_format.line_spacing = 1.15
    for name, size, color in (("Heading 1", 17, NAVY), ("Heading 2", 13, TEAL)):
        style = doc.styles[name]
        style.font.name = "Microsoft YaHei"
        style._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
        style.font.size = Pt(size)
        style.font.bold = True
        style.font.color.rgb = RGBColor.from_string(color)
        style.paragraph_format.space_before = Pt(10)
        style.paragraph_format.space_after = Pt(4)
        style.paragraph_format.keep_with_next = True

    header = section.header.paragraphs[0]
    header.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    add_text(header, "互动影游  /  完整制作流程", color=GRAY, size=8)
    footer = section.footer.paragraphs[0]
    footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
    add_text(footer, "PuTeng Game  ·  互动影游制作", color=GRAY, size=8)

    p = doc.add_paragraph(style="Title")
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(36)
    p.paragraph_format.space_after = Pt(8)
    add_text(p, "互动影游工具完整流程", bold=True, color=NAVY, size=27)
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_paragraph_spacing(p, after=18)
    add_text(p, "从创意与剧本到节点、视频、试玩和交付", color=TEAL, size=13)

    add_body(
        doc,
        "本课件按一部互动影游的完整制作顺序，讲解如何从创意和剧本开始，生成剧情节点、导入场景视频、配置互动、调试试玩并导出作品。"
        "AI 协助整理和起草，作者负责确认故事与路线；画面素材由创作者自行准备并导入，本工具不负责文生图或文生视频。",
    )
    add_section_heading(doc, "完整制作顺序")
    for item in (
        "打开互动故事项目，检查账户、界面和模型设置",
        "整理创作需求并生成、审阅剧本",
        "按需分析、续写、翻译剧本并下载文本",
        "校对剧情树，生成或更新场景节点",
        "导入已有剧本，检查结构并保存",
        "导入视频素材并自动匹配到场景",
        "编辑场景播放方式、互动和按钮",
        "从单个场景调试，再完整试玩分支",
        "选择交付格式，导出并复查成品",
    ):
        p = doc.add_paragraph(style="List Number")
        set_paragraph_spacing(p, after=2)
        add_text(p, item, size=10.5)

    add_section_heading(doc, "录制前准备", level=1)
    add_body(doc, "准备一段故事创意、若干集剧本，以及合法可用的视频或图片素材。AI 写作、分析、续写和翻译需要可用的语言模型；素材导入和手动编辑不依赖 AI。抖音 ZIP 和 Windows EXE 等导出能力按项目设置中的实际选项演示。")

    doc.add_page_break()

    add_step(
        doc, 1, "进入项目并确认 AI 可用",
        "展示用户头像/姓名菜单、账户页、设置页和项目工作区中的语言模型状态。",
        "点击头像或姓名可以进入独立账户页，按当前登录方式修改显示名称、邮箱或密码；在设置页可以切换浅色/深色主题和界面语言。进入要创作的互动故事项目后，确认已经连接可用的语言模型。模型没有配置好时，普通聊天、写作引导、剧本分析和续写都无法正常请求 AI。",
        note="本演示以已打开的项目为起点；项目创建不属于剧本写作步骤。",
    )
    add_step(
        doc, 2, "选择普通聊天或写作引导",
        "在对话区展示“小说写作引导”开关关闭与开启的状态。",
        "对话区有两种使用方式。不打开小说写作引导时，就是普通聊天，可以自由讨论创意、提问或修改意见。打开引导后，AI 会一步步整理创作需求，适合还不熟悉剧本结构、希望有人带着开始的作者。引导是可选的，不会改变普通聊天的使用方式。",
        screenshot=("06-novel-guide.png", "小说写作引导已开启"),
        note="引导开启后，先整理需求；在确认之前不会要求 AI 直接写完整剧本。",
    )
    add_step(
        doc, 3, "整理并确认创作需求",
        "展示引导问题，依次填写剧本类型、故事想法、主角、风格与基调、篇幅、互动分支与结局；最后展示需求清单。",
        "引导会按步骤询问：想写什么类型、故事大概讲什么、主角是谁、希望故事是什么感觉、这次写多少集，以及互动分支和结局怎么设计。每一步都可以选择参考答案，也可以自己填写；没有想法的部分可以让 AI 帮忙构思。世界观、配角关系和其他特殊要求，可以写在补充要求里。整理完成后先检查需求清单，确认无误，再点击“确认需求并开始创作”。",
        note="题材、主角等是引导问题；世界观和主题等可放入补充要求，不要把补充描述说成固定表单字段。",
    )
    add_step(
        doc, 4, "等待生成并审阅剧本",
        "显示 AI 对话中的编写状态，然后切换至“剧本”栏，展开篇章、集数和场景正文。",
        "确认之后，AI 会按创作简报和集数范围写作。对话区只显示正在编写或已完成等状态提示；剧本正文会写入剧本栏，并同步整理到剧情树。完成后不要只看状态提示，要进入剧本栏，从第一集开始核对场景顺序、正文、人物说话方式和每集的选择或操作。",
        screenshot=("03-script-and-tree.png", "剧本按篇章、集数和场景整理", 3.25),
        note="AI 生成的剧本是待审稿，不代表内容已经人工确认。",
    )
    add_step(
        doc, 5, "编辑、导入或修改剧本",
        "展示剧本栏右上角的导入按钮、Word/TXT 文件选择窗口、追加/更新选择，以及篇章、集数、场景列表。",
        "点击剧本栏右上角的导入按钮，选择 Word（.docx）或 TXT 文件。已有剧本时，选择“追加新集数”或“更新整部剧本”：追加会保留现有内容并把新集接在后面；更新会用新文件对照整部剧本，并标出新文件中缺少的场景。接着按篇章、集数和场景顺序检查识别结果与正文，确认没有错分、漏段或顺序错误，再保存。没有合适素材的场景可以先留空，完成节点后再匹配视频。平时也可以逐场编辑，或用 AI 起草、续写和修改；AI 草稿先预览再采用，重复的选项或操作会被拦截。",
        note="更新整部剧本前先确认选择正确文件，并逐项核对标记为缺少的场景，避免误把有用内容当作删除。",
    )
    add_step(
        doc, 6, "分析剧本",
        "在剧本区域点击“AI 分析剧本”，切换到“分析”页查看世界观、剧情概要、人物与线索等内容。",
        "剧本区域现在分为“剧本”和“分析”两个页签。点击“AI 分析剧本”会进入分析页；查看完后可以切回剧本。分析结果会整理世界观、剧情概要、人物、冲突、线索和结局方向，并区分证据或推断，作者仍需要回到正文核实。编辑、续写、分析与下载、保存按钮集中在同一行。对分支选择和剧情去向，请直接对照剧本与剧情树人工检查。",
        note="AI 分析是创作辅助，不能替代作者对剧情因果和分支结果的判断。",
    )
    add_step(
        doc, 7, "续写后续集数并保持连续",
        "点击“续写剧本”，展示工作区切换到 AI 对话并提出续写问题。",
        "已有前几集后，点击“续写剧本”会把续写任务交给 AI 对话，而不是在剧本面板里直接选择集数并生成。AI 会先读取当前剧本和已有分析，优先确认续写范围，再逐步询问尚未明确的剧情要求。作者确认后，AI 才逐集续写并追加到剧本，不改写已有内容。长篇续写要同时核对全剧设定、人物认知、线索和最近集数；完成后回到剧本页逐集校对，并检查剧情树中的对应内容。",
        note="续写前要确认 AI 对话可以使用；如果对话正忙或有待处理消息，先等待完成再开始。",
    )
    add_step(
        doc, 8, "翻译整份剧本",
        "打开完整剧本编辑器，在翻译工具中切换中文转英文或英文转中文，展示译文预览与采用前检查。",
        "剧本翻译支持中文转英文和英文转中文，处理范围包括标题、动作说明和对白。翻译规则已内置在功能中：英文译稿会兼顾自然的北美表达与校对，不需要作者另外粘贴一套翻译提示词。先生成译稿并检查人物语气、原意和格式，再把译稿放入编辑草稿；核对无误后预览结构并保存。翻译不会静默覆盖原剧本。",
        note="原场景编号、顺序和互动行需要保留，才能对应已有剧情树和画布节点。",
    )
    add_step(
        doc, 9, "按需更新画布并下载剧本",
        "先完成剧本和剧情树校对，再分别演示生成节点和修改剧本后的更新节点。",
        "剧本和剧情树确认后，在剧情树区域使用“生成节点”，把场景结构和连线放到画布。剧本后续有修改时，使用“更新节点”，先看差异，再确认应用，避免无意覆盖画布里的人工调整。此时每个场景已经对应一个可打开编辑的节点。",
        screenshot=("04-canvas.png", "由剧情树生成的场景节点和分支连线"),
        note="节点未生成、路线待补或节点差异未确认时，视频匹配可能不可用；先处理这些状态。",
    )

    add_step(
        doc, 10, "导入已有视频并自动匹配场景",
        "展示素材库中已有的视频，再回到剧本/剧情树区域，点击底部“匹配对应视频”；展示自动匹配结果、待确认候选和未匹配数量。",
        "先将已有视频素材导入项目素材库。确认剧本已保存、全部场景节点已生成、剧情去向已补全后，点击底部“匹配对应视频”。工具会根据场景名和集数等信息扫描素材库：唯一明确的匹配会自动关联；存在多个候选时，逐项选择对应视频后确认；没有候选的场景会显示为未匹配。结束后逐场打开节点，检查视频画面是否确实对应剧本。自动匹配看的是名称等信息，不会理解视频画面；没有合适素材时可跳过，或在场景编辑器中手动选择本地/素材库视频。",
        screenshot=("07-asset-library.png", "素材库中的视频、图片等分类"),
    )
    add_step(
        doc, 12, "编辑场景与互动",
        "在场景编辑器中展示按钮风格下拉框、同风格按键预设，以及“应用外观到相同类型按钮”；再演示点击、长按或滑动互动并查看实时预览。",
        "每个节点代表一个场景。先确认背景视频或图片和播放方式，再配置玩家的互动与按钮去向。按钮外观按这三步设置：第一，在“按钮风格”中选择系统、古风或现代；第二，在下方的按键预设中挑选该风格的效果，应用到当前按钮并看实时预览；第三，当前按钮满意后，点击“应用外观到相同类型按钮”，一键把外观应用到其他节点中同类按钮。工具会区分选项按钮和普通点击按钮，不会把两类混在一起；这样不用逐个节点重复调整。最后核对按钮文字、互动方式和出口是否与剧本一致。",
        screenshot=("10-button-style-global-apply.png", "先选按钮风格和预设，再一键应用到相同类型按钮", 5.4),
        note="如果节点没有背景，按钮效果可能不会按预期呈现；优先先设置场景画面。",
    )
    add_step(
        doc, 13, "从单个场景调试",
        "选中一个节点，在场景编辑器的预览区域播放背景、触发互动；再使用“从这里开始试玩”检查该节点出口。",
        "先做局部调试：确认视频能播放、画面比例合适、互动反馈正常，按钮出口连接到预期的下一个场景。可以从当前场景开始试玩，这样不用每次都从头走完整条故事。遇到错误时先判断是素材、播放方式、按钮设置还是节点连线，再回到对应位置修改。",
        screenshot=("04-canvas-detail.png", "检查节点选项和对应的分支连线"),
        note="工具中的“调试”主要通过场景预览、从此场景试玩和错误提示完成，不是独立的调试模块。",
    )
    add_step(
        doc, 14, "完整试玩整部作品",
        "点击工作区顶部“试玩”，在试玩预览中从头开始，分别选择不同分支并走到结局。",
        "局部调试通过后，再做完整试玩。检查开场、每集衔接、所有选择分支、视频结束后的推进方式和各个结局。每条路线至少实际走一遍。剧本或画布改动后，更新试玩预览再复测；当前试玩窗口支持从头重玩，也可按手机竖屏或横屏检查。",
        screenshot=("08-playtest.png", "在试玩预览中操作剧情选项"),
        note="正式导出前，确认所有计划发布的剧情出口都已连接到后续场景。",
    )
    add_step(
        doc, 15, "选择导出格式",
        "打开项目设置，展示导出格式选择；依次指出视频资源、美术资源、全部资源、番茄交付准备包和抖音小程序 ZIP。",
        "项目设置里的导出按用途区分：导出视频资源用于取出项目视频；美术资源用于整理 UI 相关文件；全部资源用于打包项目素材；番茄互动剧交付准备包用于整理剧本、剧情树、互动场景图、素材和预检报告，它不是官方上传包；抖音小程序 ZIP 则用于抖音方向的后续配置和测试。先选对目标，再按页面提示完成导出。",
        screenshot=("09-export.png", "项目设置中的导出选项"),
        note="只有界面中实际提供的导出目标可直接导出；其他平台如无对应格式，不要把交付准备包误说成平台官方发布包。",
    )
    add_step(
        doc, 16, "检查导出预览与成品",
        "演示抖音导出选项对应的手机模拟器；若存在未连接出口，展示预检提示与预览导出入口；最后展示导出文件下载完成。",
        "选择抖音 ZIP 时可以使用手机模拟器先看当前作品。系统若发现没有连接的剧情出口，会指出具体位置；正式发布包需要先补好连线。仍在制作中的作品可以选择预览工程，保留未连接出口用于内部试玩。导出完成后，按页面提示查看下载文件；将 ZIP 解压或导入目标工具后，再实际打开成品检查画面、视频和分支。",
        note="抖音真机播放还需要按说明配置已验证的 HTTPS 业务域名；填写 AppID 或网址不是本地模拟器试玩的前置条件。",
    )

    add_section_heading(doc, "结束")
    add_label_line(doc, "【画面】", "依次回到剧本、剧情树、画布、场景编辑器和项目导出窗口，快速回顾完整流程。")
    add_label_line(doc, "【讲解】", "互动影游的完整制作链条是：先整理创作需求并完成剧本，再核对剧情树、生成场景节点；接着为节点导入视频和其他素材，配置互动，逐场调试并完整试玩，最后按用途导出和检查成品。AI 协助创作，素材由作者准备，故事逻辑和最终交付由作者把关。")

    add_section_heading(doc, "讲解时要记住")
    for item in (
        "普通聊天不依赖写作引导；引导开启后先整理需求，确认后才开始创作。",
        "AI 生成、续写、分析和翻译的结果都需要人工核对。",
        "先保存并校对剧本和剧情树，再生成节点；修改后先审阅差异，再更新节点。",
        "视频可以从本地导入，也可以从素材库匹配；自动匹配和 AI 输出都要人工确认。",
        "先从单场景调试，再完整试玩每条分支；正式导出前补齐剧情出口。",
        "番茄交付准备包是整理材料，不等同于平台官方上传包。",
        "本工具不负责文生图或文生视频，画面素材由创作者自行准备。",
    ):
        p = doc.add_paragraph(style="List Bullet")
        set_paragraph_spacing(p, after=2)
        add_text(p, item, size=10)

    # Set a readable default table style in case Word inserts a TOC or list edits later.
    for table in doc.tables:
        for row in table.rows:
            for cell in row.cells:
                cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
                set_cell_margins(cell)
                set_cell_border(cell)

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    doc.save(OUTPUT)
    after_hash = hashlib.sha256(REFERENCE.read_bytes()).hexdigest()
    if before_hash != after_hash:
        raise RuntimeError("Reference DOCX changed during authoring")
    summary = {
        "output": str(OUTPUT),
        "reference_sha256": before_hash,
        "pages_expected": "render required; see renderer availability",
        "screenshots": [
        "06-novel-guide.png",
        "03-script-and-tree.png",
        "04-canvas.png",
        "04-canvas-detail.png",
        "05-scene-editor-settings.png",
        "07-asset-library.png",
        "10-button-style-global-apply.png",
        "08-playtest.png",
        "09-export.png",
        ],
    }
    (TMP / "build-summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Generate the interactive story course handout.")
    parser.add_argument("--reference", type=Path, required=True, help="Reference DOCX (not modified)")
    parser.add_argument("--output", type=Path, required=True, help="New output DOCX path")
    parser.add_argument("--work-dir", type=Path, required=True, help="Directory for audit artifacts")
    args = parser.parse_args()
    REFERENCE, OUTPUT, TMP = args.reference.resolve(), args.output.resolve(), args.work_dir.resolve()
    if OUTPUT.exists():
        parser.error("output already exists; choose a new path")
    if OUTPUT == REFERENCE:
        parser.error("output must differ from reference")
    if TMP.exists() and any(TMP.iterdir()):
        parser.error("work directory must be empty")
    create_document()
