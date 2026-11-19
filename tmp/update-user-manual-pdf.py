from io import BytesIO
from pathlib import Path

from pypdf import PdfReader, PdfWriter
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader


ROOT = Path(r"D:\影游工具")
BASE = ROOT / "使用者使用手册_新建项目流程版.pdf"
OUTPUT = ROOT / "tmp" / "pdfs" / "user-manual-revision" / "使用者使用手册_双入口版.pdf"
FINAL = ROOT / "使用者使用手册_新建项目流程版.pdf"
HOME_IMAGE = ROOT / "docs" / "assets" / "user-manual" / "01-interactive-story-entry.png"
PROJECT_IMAGE = ROOT / "docs" / "assets" / "user-manual" / "02-project-create.png"
GUIDE_IMAGE = ROOT / "docs" / "assets" / "user-manual" / "06-novel-guide.png"
PAGE_WIDTH, PAGE_HEIGHT = A4

pdfmetrics.registerFont(
    TTFont("YaHei", r"C:\Windows\Fonts\msyh.ttc", subfontIndex=0)
)
pdfmetrics.registerFont(
    TTFont("YaHei-Bold", r"C:\Windows\Fonts\msyhbd.ttc", subfontIndex=0)
)


def make_page(draw_page):
    buffer = BytesIO()
    page = canvas.Canvas(buffer, pagesize=A4)
    draw_page(page)
    page.save()
    buffer.seek(0)
    return PdfReader(buffer).pages[0]


def draw_footer(page):
    page.setStrokeColor(HexColor("#d5dadd"))
    page.setLineWidth(0.6)
    page.line(40, 42, PAGE_WIDTH - 40, 42)
    page.setFillColor(HexColor("#68727a"))
    page.setFont("YaHei", 8)
    page.drawString(40, 25, "影游工具 | 使用者使用手册")
    page.drawRightString(PAGE_WIDTH - 40, 25, "第 2 页")


def draw_page_two(page):
    page.setFillColor(HexColor("#ffffff"))
    page.rect(0, 0, PAGE_WIDTH, PAGE_HEIGHT, fill=1, stroke=0)
    left = 46
    gap = 12
    column_width = (PAGE_WIDTH - 2 * left - gap) / 2
    right = left + column_width + gap
    image_y = 514
    image_box_height = 178

    page.setFillColor(HexColor("#25292c"))
    page.setFont("YaHei-Bold", 18)
    page.drawString(left, 785, "二、按顺序完成故事")

    page.setFillColor(HexColor("#d84b3f"))
    page.setFont("YaHei-Bold", 13)
    page.drawString(left, 750, "第 1 步：选择进入方式")
    page.setFillColor(HexColor("#39434a"))
    page.setFont("YaHei", 9.3)
    page.drawString(left, 730, "两个入口都能开始新故事或继续已有作品，选择任意一种即可。")

    page.setFillColor(HexColor("#252b2d"))
    page.setFont("YaHei-Bold", 9.2)
    page.drawString(left, 705, "方式一：互动故事")
    page.drawString(right, 705, "方式二：项目")

    for x in (left, right):
        page.setFillColor(HexColor("#f1f4f3"))
        page.setStrokeColor(HexColor("#d6ddda"))
        page.setLineWidth(0.6)
        page.rect(x, image_y, column_width, image_box_height, fill=1, stroke=1)

    home_width = column_width
    home_height = home_width * 665 / 941
    page.drawImage(
        ImageReader(str(HOME_IMAGE)),
        left,
        image_y + (image_box_height - home_height) / 2,
        width=home_width,
        height=home_height,
        preserveAspectRatio=True,
        mask="auto",
    )

    project_width = column_width
    project_height = project_width * 540 / 1280
    page.drawImage(
        ImageReader(str(PROJECT_IMAGE)),
        right,
        image_y + (image_box_height - project_height) / 2,
        width=project_width,
        height=project_height,
        preserveAspectRatio=True,
        mask="auto",
    )

    page.setFillColor(HexColor("#39434a"))
    page.setFont("YaHei", 7.8)
    page.drawString(left, 494, "描述创意开始，或点“新建故事”。")
    page.drawString(left, 482, "继续已有作品，点“最近的项目”卡片。")
    page.drawString(right, 494, "点“新建项目”，填写名称并选择互动故事。")
    page.drawString(right, 482, "点“创建”；继续作品时点对应项目卡片。")

    page.setFillColor(HexColor("#d84b3f"))
    page.setFont("YaHei-Bold", 13)
    page.drawString(left, 451, "第 2 步：选择普通聊天或小说写作引导")
    page.setFillColor(HexColor("#39434a"))
    page.setFont("YaHei", 9.1)
    page.drawString(
        left,
        430,
        "进入项目后，在对话框输入想法并发送。不启用“小说写作引导”就是普通聊天。",
    )
    page.drawString(
        left,
        416,
        "启用后，AI 会依次引导你完成题材与主题、人物、世界观、大纲、分章和正文。",
    )

    guide_width = 390
    guide_height = guide_width * 205 / 500
    page.drawImage(
        ImageReader(str(GUIDE_IMAGE)),
        (PAGE_WIDTH - guide_width) / 2,
        230,
        width=guide_width,
        height=guide_height,
        preserveAspectRatio=True,
        mask="auto",
    )
    page.setFillColor(HexColor("#68727a"))
    page.setFont("YaHei", 8)
    page.drawCentredString(
        PAGE_WIDTH / 2,
        212,
        "小说写作引导只影响写作流程；关闭后仍可正常聊天。",
    )
    draw_footer(page)


base_reader = PdfReader(str(BASE))
writer = PdfWriter()
writer.add_page(base_reader.pages[0])
writer.add_page(make_page(draw_page_two))
for base_page in base_reader.pages[2:]:
    writer.add_page(base_page)
writer.add_metadata(
    {
        "/Title": "影游工具使用者手册",
        "/Subject": "互动故事创作操作步骤",
    }
)
OUTPUT.parent.mkdir(parents=True, exist_ok=True)
with OUTPUT.open("wb") as stream:
    writer.write(stream)

check_reader = PdfReader(str(OUTPUT))
if len(check_reader.pages) != 7:
    raise RuntimeError(f"Expected 7 pages, got {len(check_reader.pages)}")
page_two_text = check_reader.pages[1].extract_text() or ""
if page_two_text.count("方式一：互动故事") != 1:
    raise RuntimeError("The interactive-story entry is missing from page 2")
if page_two_text.count("方式二：项目") != 1:
    raise RuntimeError("The Projects entry is missing from page 2")

FINAL.write_bytes(OUTPUT.read_bytes())
