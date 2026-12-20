# Reading sample sources

This file records the origin and license of each sample book in `files/` and each cover in `covers/` made from one.
The readers open these files in fixtures and tests. Each work is in the public domain in the United States.

## Contract

| File | Work | Source | License | Changes |
| --- | --- | --- | --- | --- |
| `files/alice-in-wonderland.epub` | Lewis Carroll, *Alice's Adventures in Wonderland* (1865) | [Project Gutenberg eBook #11](https://www.gutenberg.org/ebooks/11), EPUB 3 with images, downloaded 2026-12-19 | Public domain in the USA. The file carries the Project Gutenberg License, which permits redistribution of the unchanged file. | None |
| `files/gift-of-the-magi.pdf` | O. Henry, "The Gift of the Magi" (1905) | Text of [Project Gutenberg eBook #7256](https://www.gutenberg.org/ebooks/7256) | Public domain in the USA. The PDF holds only the story text, without the Project Gutenberg name or license text. | Typeset for this project as 9 A5 pages with headless Chrome. |
| `files/little-nemo-1905.cbz` | Winsor McCay, *Little Nemo in Slumberland*, Sunday pages of 1905-10-15, 10-22, 10-29, 11-05, 11-12, 11-19, 11-26 and 12-10 (*New York Herald*) | [Wikimedia Commons, Little Nemo in Slumberland, 1905](https://commons.wikimedia.org/wiki/Category:Little_Nemo_in_Slumberland,_1905) | Public domain (published in 1905) | Commons' 1280-pixel copies scaled to 860 pixels wide as JPEG. Added a `ComicInfo.xml`. |
| `covers/alice-in-wonderland.jpg` | The cover image of the EPUB above | `OEBPS/7402354833213361015_cover.jpg` in the EPUB | Public domain | Scaled to 300 pixels wide. |
| `covers/gift-of-the-magi.jpg` | The title page of the PDF above | Page 1 of the PDF | Public domain text | Drawn with `sips` and scaled to 300 pixels wide. |
| `covers/little-nemo-1905.jpg` | The top of the 1905-10-15 page | Page 1 of the CBZ | Public domain | Cropped and scaled to 300 pixels wide. |

The Commons pages of the comic files are:

1. [Little_Nemo_1905-10-15.jpg](https://commons.wikimedia.org/wiki/File:Little_Nemo_1905-10-15.jpg)
2. [Little_Nemo_in_Slumberland_(1905-10-22).jpeg](https://commons.wikimedia.org/wiki/File:Little_Nemo_in_Slumberland_(1905-10-22).jpeg)
3. [Little_Nemo_1905-10-29.jpg](https://commons.wikimedia.org/wiki/File:Little_Nemo_1905-10-29.jpg)
4. [Little_Nemo_1905-11-05.jpg](https://commons.wikimedia.org/wiki/File:Little_Nemo_1905-11-05.jpg)
5. [Little_Nemo_1905-11-12.jpg](https://commons.wikimedia.org/wiki/File:Little_Nemo_1905-11-12.jpg)
6. [Little_Nemo_1905-11-19.jpg](https://commons.wikimedia.org/wiki/File:Little_Nemo_1905-11-19.jpg)
7. [Little_Nemo_1905-11-26.jpg](https://commons.wikimedia.org/wiki/File:Little_Nemo_1905-11-26.jpg)
8. [Little_Nemo_1905-12-10.jpg](https://commons.wikimedia.org/wiki/File:Little_Nemo_1905-12-10.jpg)

## Defaults

The three files total about 1.9 MB.
The fixture books `book-alice-in-wonderland`, `book-gift-of-the-magi` and `book-little-nemo-1905` in `index.ts` name them in their `file` field.

## Failure modes

| Condition | Response |
| --- | --- |
| A file is missing from the checkout | The reader shows the book's excerpt with the reason. The Rust sample tests skip that file. |
| The build cannot draw PDF pages (the web, headless tests on other systems) | The reader shows the excerpt and says that PDF pages show in the macOS app. |

## Source

The Project Gutenberg License: <https://www.gutenberg.org/policy/license.html>.
The Commons category above lists the public-domain status of each comic page.
