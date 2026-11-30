"""Assemble one persona storybook with linked contents and continuous page numbers."""

import json
import re
import sys
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import TypedDict

from pypdf import PdfReader, PdfWriter
from pypdf.annotations import Link
from pypdf.generic import ArrayObject


class Step(TypedDict):
    actor: str
    heading: str
    url: str


class Chapter(TypedDict):
    slug: str
    title: str
    steps: list[Step]
    firstPage: int
    pageCount: int


class ContentsLink(TypedDict):
    page: int
    rect: tuple[float, float, float, float]


def combine(
    directory: Path,
    filename: str,
    title: str,
    chapters: list[Chapter],
    links: dict[str, ContentsLink],
) -> None:
    writer = PdfWriter()
    writer.add_metadata(
        {
            "/Title": f"Spring 2027 · {title}",
            "/Creator": "CSXL Playwright hiring stories",
        }
    )
    writer.append(PdfReader(directory / "contents.pdf"), import_outline=False)
    front_count = len(writer.pages)
    assert front_count == chapters[0]["firstPage"] - 1
    writer.add_outline_item(title="Contents", page_number=1)
    for chapter in chapters:
        reader = PdfReader(directory / (chapter["slug"] + ".pdf"))
        steps = chapter["steps"]
        first = len(writer.pages)
        assert chapter["firstPage"] == first + 1
        assert len(reader.pages) == chapter["pageCount"] == len(steps) + 1
        # Chromium can wrap a hyphenated title directly after the hyphen.
        title_text = "".join(reader.pages[0].extract_text().split())
        assert "".join(chapter["title"].split()) in title_text, chapter["slug"]
        writer.append(reader, import_outline=False)
        parent = writer.add_outline_item(
            title=chapter["title"], page_number=first, is_open=False
        )
        link = links[chapter["slug"]]
        contents_index = link["page"]
        assert 0 < contents_index < front_count
        contents = writer.pages[contents_index].mediabox
        left, bottom, right, top = link["rect"]
        assert 0 <= left < right <= 1 and 0 <= bottom < top <= 1
        writer.add_annotation(
            contents_index,
            Link(
                rect=(
                    left * contents.width,
                    bottom * contents.height,
                    right * contents.width,
                    top * contents.height,
                ),
                target_page_index=first,
            ),
        )
        for idx, step in enumerate(steps, start=1):
            text = reader.pages[idx].extract_text()
            assert step["url"] in text
            for label in (step["actor"], step["heading"]):
                assert "".join(label.split()) in "".join(text.split()), label
            writer.add_outline_item(
                title=step["heading"], page_number=first + idx, parent=parent
            )
    with NamedTemporaryFile(dir=directory, suffix=".tmp", delete=False) as out:
        temp = Path(out.name)
        try:
            writer.write(out)
            out.flush()
            book = PdfReader(temp)
            for number, page in enumerate(book.pages, 1):
                assert re.search(rf"\bPage {number}\b", page.extract_text()), number
            link_count = 0
            for contents_page in book.pages[1:front_count]:
                annotations = contents_page["/Annots"]
                assert isinstance(annotations, ArrayObject)
                link_count += len(annotations)
            assert link_count == len(chapters)
            temp.replace(directory / filename)
        finally:
            temp.unlink(missing_ok=True)
    writer.close()


if __name__ == "__main__":
    combine(Path(sys.argv[1]), sys.argv[2], **json.load(sys.stdin))
