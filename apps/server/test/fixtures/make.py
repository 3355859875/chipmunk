# Makes the small Office/PDF files the import tests read.
#   uv run --with python-docx --with python-pptx --with fpdf2 --with pillow python make.py
# The files are committed; rerun only to change them.
import io
from pathlib import Path

from docx import Document
from docx.shared import Inches
from fpdf import FPDF
from PIL import Image, ImageDraw
from pptx import Presentation
from pptx.util import Inches as PInches

here = Path(__file__).parent


def png(color, text, size=(160, 100)):
    img = Image.new("RGB", size, color)
    ImageDraw.Draw(img).text((10, 40), text, fill="white")
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return buf.getvalue()


red, blue, green = png("#b5532a", "chart"), png("#2a62b5", "diagram"), png("#2a8f4a", "photo")
(here / "chart.png").write_bytes(red)

# Word: a heading, text, a list, a table and an image between paragraphs.
d = Document()
d.add_heading("Inverter inspection", level=1)
d.add_paragraph("Check the inverters once a week and record the temperature.")
d.add_paragraph("Before you start:")
d.add_paragraph("Wear gloves", style="List Bullet")
d.add_paragraph("Open the cabinet", style="List Bullet")
d.add_picture(io.BytesIO(red), width=Inches(1.6))
d.add_paragraph("The chart above shows the weekly temperature.")
t = d.add_table(rows=2, cols=2)
t.cell(0, 0).text, t.cell(0, 1).text = "Item", "Limit"
t.cell(1, 0).text, t.cell(1, 1).text = "Temperature", "65 C"
d.save(here / "inspection.docx")

# PowerPoint: two slides with titles, bullets, a picture and speaker notes.
p = Presentation()
s1 = p.slides.add_slide(p.slide_layouts[1])
s1.shapes.title.text = "Quarterly review"
s1.placeholders[1].text = "Output up 12%\nTwo outages"
s1.notes_slide.notes_text_frame.text = "Mention the storm in March."
s2 = p.slides.add_slide(p.slide_layouts[5])
s2.shapes.title.text = "Network diagram"
s2.shapes.add_picture(io.BytesIO(blue), PInches(1), PInches(2), PInches(3))
p.save(here / "review.pptx")

# PDF: two pages of text and one picture on the second.
f = FPDF()
f.add_page()
f.set_font("helvetica", size=14)
f.multi_cell(0, 10, "Safety manual\nAlways isolate the device before work.")
f.add_page()
f.multi_cell(0, 10, "Emergency contacts\nCall the duty manager first.")
f.image(io.BytesIO(green), x=20, y=60, w=60)
f.output(str(here / "manual.pdf"))
print("ok")
