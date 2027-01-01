# PDF editor

Change the text that is already in a PDF, right in your browser. No upload, no account, no limits on pages or files per hour.

**[Open the editor](https://easy-pdf-text-editor.netlify.app)**

![Typing in a paragraph of a PDF](docs/editing.png)

Your PDF never leaves your computer. There is no server that could receive it: the whole editor is a page that runs in your browser.

## Compared with Sejda

[Sejda](https://www.sejda.com/pdf-editor) is a good and much bigger set of PDF tools. This editor does fewer things, and aims to do one of them especially well: changing existing text so that the page still looks as if nobody touched it.

| | This editor | Sejda online, free plan |
|---|---|---|
| Where your file goes | Stays in your browser | Uploaded, "automatically deleted after 2 hours" |
| Limits | None built in, only your computer's memory | "up to 200 pages or 50 MB and 3 tasks per hour" |
| Changing text in a scan | Yes: reads English, Telugu and Hindi, then you edit the words | "Changing existing text within scanned documents is not supported" |
| Works offline | Yes, after the first visit (the scan reader and the Telugu and Hindi fonts once you have used them) | Sejda Desktop, a separate program |
| Price | Free | Free with limits, or paid |

Quotes are from Sejda's own pages, read on 1 January 2027. They may have changed since.

**Sejda is the better choice if you need to** convert to Word, Excel or PowerPoint, create new form fields, add or edit links, add comments, number pages, add watermarks or process many files at once. This editor has none of that.

## Examples

**A number gets longer.** In a deed, change `550` to `55,000`. The number keeps its font and size, and in a table it stays lined up on the right.

**A paragraph gets longer.** Add a sentence in the middle. The words wrap through the whole paragraph, and justified text stays justified. If the paragraph now needs another line, the editor offers **Move the rest down**: everything below makes room, while the footer stays where it is.

**A paragraph is deleted.** The editor offers **Move the rest up** and closes the gap. Table rows and boxes shrink along with it.

**Something is in the wrong place.** Drag any text to move it. A paragraph moves as one block, and the line under a title goes with it.

**A name occurs forty times.** Find and replace lists every match with the words around it. Untick the ones to keep. It also finds phrases that run over the end of a line, or from bold into normal text.

**A scanned paper has a wrong date.** Let the editor read the page, then click the date and type. The patch behind it takes the colour of the paper, also in uneven light.

**A form on a website must be under 200 KB.** Choose *A size I choose* when downloading and enter `200 KB`. If that can't be reached, it says so.

**A photo of a paper must become a PDF.** Choose *Photos to PDF*. The editor finds the sheet, straightens it and takes out the shadows.

**Something must really be gone.** Text you change, delete or white out is taken out of the file, not just covered. If something under it can't be taken out separately, the editor tells you and offers to save that page as a picture.

## Everything it can do

- **Text:** edit, add, move, bold, italic, size, colour, copy the style of other text, find and replace
- **Telugu and Hindi:** type them into a PDF as real text that can be searched and copied
- **Photos:** move, resize, crop, turn, replace, delete
- **Mark and draw:** highlight, white out, pen, rectangle, ellipse, line, arrow, tick, cross
- **Sign:** draw, type or upload a signature
- **Forms:** fill in the fields that a PDF already has
- **Pages:** add, delete, duplicate, turn, reorder, and join several PDFs
- **Scans:** read English, Telugu and Hindi
- **Passwords:** open locked PDFs with their password, and lock your own
- **Download:** all pages or some, as PDF or JPG, smaller if you like
- **Safety net:** undo and redo, automatic backup in your browser, and *Compare* to see the original
- **Phones:** zoom with two fingers; hold text for a moment to drag it

## Good to know

- If the PDF's own font lacks a letter you type, a similar font is used, and the editor says so.
- Reading scans makes mistakes. Check names and numbers.
- Backups are only in the browser you work in, and are removed after 30 days.
- It is tested mainly in Chrome, a little in Firefox, and not yet on real phones.
- Only edit documents you are allowed to change.

## Run it yourself

Download this repository and open `index.html`. There is nothing to install or build.

To use it on a phone in the same Wi-Fi:

```bash
npm run phone
```

To run the tests, you need Node 22 and Chrome:

```bash
npm test
```

The expected results were made on Linux. On a Mac, some tests currently fail, partly because the fonts there are slightly wider.

## Built with

[pdf.js](https://mozilla.github.io/pdf.js/), [pdf-lib](https://pdf-lib.js.org/), [qpdf](https://qpdf.org/), [HarfBuzz](https://harfbuzz.github.io/), [Tesseract](https://github.com/tesseract-ocr/tesseract) and the [Noto fonts](https://fonts.google.com/noto). Their licences are in [lib/licenses](lib/licenses).

This project is not connected with Sejda.
