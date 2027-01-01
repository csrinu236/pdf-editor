<div align="center">

# PDF editor

**Change the text that is already in a PDF. Free, in your browser, and your file never leaves your computer.**

### [▶ Open the editor](https://easy-pdf-text-editor.netlify.app)

No account · No upload · No page limit · Works offline after the first visit

![Changing a number, typing in a paragraph, making room below it and dragging the title](docs/demo.png)

</div>

## Why another PDF editor?

Many free tools only let you put new text *on top* of a PDF. This one changes the text that is *in* it, and takes care of what happens next:

- **It keeps the look.** Same font, size, spacing and alignment.
- **Paragraphs behave like paragraphs.** Words wrap to the next line, and what is below makes room.
- **Old text is really gone.** It is taken out of the file, not hidden under a white box.
- **Nobody else sees your file.** There is no server that could receive it.

## See it work

### Change a word in a scan

Scans are only pictures. The editor reads them (English, Telugu and Hindi), and then you click a word and type. Here the survey number and the price were changed:

| Before | After |
|---|---|
| ![The scan before](docs/scan-before.png) | ![The scan with two changed numbers](docs/scan-after.png) |

### Replace a name everywhere, but not blindly

Every match is listed with the words around it. Untick the ones you want to keep.

![Find and replace, with a list of all matches](docs/find.png)

### More things people need

| You want to… | What you do |
|---|---|
| Remove a whole paragraph | Delete it, then click **Move the rest up**. The gap closes |
| Get a PDF under 200 KB for an upload form | Download → *A size I choose* → `200 KB` |
| Turn a photo of a paper into a clean page | *Photos to PDF* finds the sheet, straightens it and removes shadows |
| Write Telugu or Hindi into a PDF | Just type. It is real text that can be searched and copied |
| Make one line look like another | *Copy style*, then click the other line |
| Check what you changed | *Compare* shows the original with your changes marked |
| Go on tomorrow | Your work is backed up in your browser |

## Compared with Sejda

[Sejda](https://www.sejda.com/pdf-editor) is a good and much bigger set of PDF tools. The difference in short:

| | This editor | Sejda online, free plan |
|---|---|---|
| Your file | ✅ Stays in your browser | Uploaded, "automatically deleted after 2 hours" |
| Limits | ✅ None built in, only your computer's memory | "up to 200 pages or 50 MB and 3 tasks per hour" |
| Change text in a scan | ✅ English, Telugu, Hindi | "not supported" |
| Use it offline | ✅ In the browser ¹ | With a separate program, Sejda Desktop |
| Convert to Word, Excel, PowerPoint | ❌ | ✅ |
| Create form fields, edit links, comments | ❌ | ✅ |
| Page numbers, watermarks | ❌ | ✅ |

<sub>¹ The scan reader and the Telugu and Hindi fonts work offline once you have used them. Quotes are from Sejda's own pages, read on 1 January 2027, and may have changed. This project is not connected with Sejda.</sub>

## Everything it can do

<details>
<summary><b>Show the full list</b></summary>

- **Text:** edit, add, drag, bold, italic, size, colour, copy style, find and replace
- **Photos:** move, resize, crop, turn, replace, delete
- **Mark and draw:** highlight, white out, pen, rectangle, ellipse, line, arrow, tick, cross
- **Sign:** draw, type or upload a signature
- **Forms:** fill in the fields that a PDF already has
- **Pages:** add, delete, duplicate, turn, reorder, and join several PDFs
- **Scans:** read English, Telugu and Hindi
- **Passwords:** open locked PDFs with their password, and lock your own
- **Download:** all pages or some, as PDF or JPG, in the size you need
- **Safety net:** undo and redo, automatic backup, compare with the original
- **Phones:** zoom with two fingers; hold text for a moment to drag it

</details>

## Good to know

- If the PDF's font lacks a letter you type, a similar font is used, and the editor tells you.
- Reading scans makes mistakes. Check names and numbers.
- If something under a white-out can't be taken out of the file separately, the editor says so and offers to save that page as a picture.
- Backups are only in the browser you work in, and are removed after 30 days.
- It is tested mainly in Chrome, a little in Firefox, and not yet on real phones.
- Only change documents that you are allowed to change.

## Why does it ask for a password?

Some PDFs, such as payslips, bank statements and certificates, are locked by whoever made them. A PDF can have two passwords:

| Password | What it allows | Who has it |
|---|---|---|
| To open it | Reading the file | You, usually |
| To change it | Editing the file | Whoever made it, such as the payroll team or the bank |

If a PDF is locked against changes, the editor asks for the second one. The password that only opens the file is not enough. This is on purpose: the editor respects the lock and does not get around it.

**What you can do instead**

- **Something in it is wrong:** ask whoever made it for a corrected version. That is also the only one that others will accept.
- **You want to hide details before you share it:** ask them for a version without those details.
- **You want to add a note or a signature:** put it on a separate page and send both files.

Passing off a changed payslip, statement or certificate as the original can be forgery.

### Locking your own PDF against editing

On **Download** you can set two passwords:

- **Password to open it** &mdash; nobody can open the file without it (real encryption).
- **Password to change it** &mdash; anyone can open and read it, but editing needs the password.

If you set only a password to change it and later open that same file here to fix one more thing, the editor asks you for that password before you can edit &mdash; other PDF apps may block editing altogether. Use **Remove the lock from the download** in the Download window to take the lock off again. A password to change it only stops casual editing; it is not strong protection.

## Run it yourself

Download this repository and open `index.html`. There is nothing to install or build.

| Command | What it does |
|---|---|
| `npm run phone` | Opens the editor to phones in the same Wi-Fi |
| `npm test` | Runs 149 tests in a real Chrome (needs Node 22 and Chrome) |
| `npm run pictures` | Makes the pictures on this page again |

It is plain HTML, CSS and JavaScript, without a framework, and stands on [pdf.js](https://mozilla.github.io/pdf.js/), [pdf-lib](https://pdf-lib.js.org/), [qpdf](https://qpdf.org/), [HarfBuzz](https://harfbuzz.github.io/), [Tesseract](https://github.com/tesseract-ocr/tesseract) and the [Noto fonts](https://fonts.google.com/noto).

## Licence

[MIT](LICENSE): use it, change it and share it, as long as the copyright notice stays with it. The libraries and fonts in `lib` keep their own licences, see [lib/licenses](lib/licenses).
