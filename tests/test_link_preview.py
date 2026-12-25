"""Chat apps read these tags to show a link. A wrong picture address only shows once it's online."""

import re
import struct
from pathlib import Path

import pytest

WEB = Path(__file__).parents[1] / "web"
SITE = "https://llmle.pages.dev/"


@pytest.mark.parametrize("page", ["index.html", "fr.html"])
def test_link_preview_picture(page):
    html = (WEB / page).read_text(encoding="utf-8")
    tags = dict(re.findall(r'property="og:([\w:]+)"\s+content="([^"]*)"', html))
    assert tags["title"] and tags["description"]
    assert tags["image"].startswith(SITE)
    picture = (WEB / tags["image"].removeprefix(SITE)).read_bytes()
    size = struct.unpack(">II", picture[16:24])  # where a PNG keeps its width and height
    assert size == (int(tags["image:width"]), int(tags["image:height"]))
