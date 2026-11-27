# Makes the Word file the browser tests import (and the screenshots show).
#   uv run --with python-docx --with pillow python make.py
import io
from pathlib import Path

from docx import Document
from docx.shared import Inches
from PIL import Image, ImageDraw

here = Path(__file__).parent


def chart():
    img = Image.new("RGB", (480, 260), "white")
    d = ImageDraw.Draw(img)
    d.line((40, 220, 460, 220), fill="#888", width=2)
    d.line((40, 20, 40, 220), fill="#888", width=2)
    for i, h in enumerate([120, 150, 135, 170, 190, 160, 145]):
        x = 60 + i * 56
        d.rectangle((x, 220 - h, x + 34, 218), fill="#b5532a")
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return buf.getvalue()


def photo():
    img = Image.new("RGB", (480, 300), "#d9e2ec")
    d = ImageDraw.Draw(img)
    d.rectangle((120, 40, 360, 280), fill="#5b6b7a", outline="#2f3a45", width=6)
    for y in range(70, 250, 36):
        d.rectangle((150, y, 330, y + 20), fill="#8fa3b5")
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return buf.getvalue()


doc = Document()
doc.add_heading("逆变器月度巡检报告", level=1)
doc.add_paragraph("本月共巡检 12 台逆变器，未发现严重故障。巡检按 [[逆变器巡检规程]] 执行。")
doc.add_heading("温度趋势", level=2)
doc.add_picture(io.BytesIO(chart()), width=Inches(4.5))
doc.paragraphs[-1].runs[0]._r.xpath(".//wp:docPr")[0].set("descr", "七日机柜温度")
doc.add_paragraph("第五天温度最高，已在当天开启备用风扇。")
doc.add_heading("现场照片", level=2)
doc.add_picture(io.BytesIO(photo()), width=Inches(3.5))
doc.paragraphs[-1].runs[0]._r.xpath(".//wp:docPr")[0].set("descr", "3 号机柜")
t = doc.add_table(rows=3, cols=3)
for r, row in enumerate([["设备", "最高温度", "结论"], ["3 号机柜", "63 ℃", "正常"], ["7 号机柜", "58 ℃", "正常"]]):
    for c, v in enumerate(row):
        t.cell(r, c).text = v
doc.save(here / "逆变器月度巡检报告.docx")
print("ok")
