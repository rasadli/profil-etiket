# VELIEV — Label printing website (100×76 mm)

A web version of `Etiketlər_100x76_tam.xlsm`:

- **`index.html`**: the label page for operators. Pick a series, profile, body colour, lamination (outside/inside), length, pieces per pack, shift and number of copies, then press **Çap et**. The date and time are added when you print, like Excel's `NOW()`.
- **`admin.html`**: the admin panel. You can edit profiles (names, English name, code, kg/m, rubber type, drawing), series, body colours, lamination colours, rubber types, shifts, phone/website/logo/QR (it can make a new QR code from a URL), label captions, and default length and pieces. In **Etiket dizaynı** (label designer) you can change the label layout itself, the same way you could in Excel (see section 4).

The site has no server. All data is in `data/data.json` and all pictures are in `images/`.

## 1. Put it on GitHub Pages

1. Create a repository on GitHub, for example `etiket`.
2. Upload **everything in this folder** to the root of the repository (keep `.nojekyll`).
3. In the repository, go to **Settings → Pages → Build and deployment**, set Source to *Deploy from a branch*, Branch to `main`, folder `/ (root)`, and save.
4. After about a minute the site is at `https://<your-user>.github.io/etiket/`.

> Free GitHub Pages needs a **public** repository, so anyone can read `data.json` (profile names, weights, colours). Nobody can change it without your token. If you don't want the data to be readable, you need a paid GitHub plan with a private repository, or a different host.

## 2. Use the admin panel safely

The admin panel saves changes by making a commit in your repository through the GitHub API. You log in with a **GitHub fine-grained token**, not a password that's built into the site. A password built into a static site would be visible to anyone who opens the page source.

To create the token:

1. Go to https://github.com/settings/personal-access-tokens/new
2. Under **Repository access**, choose *Only select repositories* and pick this repository.
3. Under **Permissions → Repository permissions**, set **Contents** to *Read and write*. Nothing else is needed.
4. Set an expiry date, create the token and paste it into `admin.html`.

How it works:

- The token is stored only in that browser and is sent only to `api.github.com`. Tick “Bu kompüterdə yadda saxla” (remember on this computer) only on your own PC. **Çıxış** (log out) removes it.
- Changes stay local until you press **Yayımla** (publish). Publishing makes one commit with the data and any new pictures, and removes pictures that are no longer used. The site updates in 1–2 minutes.
- If two admins edit at the same time, the second one is warned and nothing gets overwritten.
- **JSON ixrac / idxal** (export/import) makes and restores backups. GitHub also keeps every old version in the commit history.
- If a token leaks, delete it on GitHub. It stops working right away.

## 3. Printing on the Argox iX4-240

- In Windows, give the Argox driver a paper size of **100 × 76 mm**, then choose the Argox in Chrome's print dialog. Set margins to *None* and turn **Background graphics** on (this prints the highlighted cells). Chrome remembers these settings.
- Each copy is printed as its own page, so “Çap sayı = 5” gives 5 labels. After printing, the count goes back to 0, like the Excel macro.
- To print with **no dialog** (one click, like the macro), make the Argox the Windows default printer and start Chrome on the label PC with `--kiosk-printing`. For example, create a shortcut with this target:
  `"C:\Program Files\Google\Chrome\Application\chrome.exe" --kiosk-printing https://<your-user>.github.io/etiket/`

## 4. Label designer (Etiket dizaynı)

The label's layout is stored in `data/data.json` under `layout`, not in the code. Open **Admin paneli → Etiket dizaynı** on a computer. Phones get a message instead, because the designer needs a screen at least 1100 px wide.

**The sheet.** The label is shown at its true proportions with sample data. You can choose the sample profile at the top. Above and to the left are column letters (A, B, …) and row numbers, each with its size in mm.

- **Select:** click a cell. Shift+click or drag selects a range. Clicking a column letter or row number selects the whole column or row. Arrow keys move the selection.
- **Resize:** drag the border between two column letters or row numbers. The sizes in mm are shown while you drag. To type an exact size, use “Sütun … eni” and “Sətir … hündürlüyü” in the panel on the right. The label size stays the same, so the difference is taken from the neighbouring column or row. Tick **0,5 mm-ə yapış** to snap to 0.5 mm.
- **Merge and split:** **Birləşdir** merges cells and keeps the top-left content. **Ayır** splits them again.
- **Rows and columns:** **+ Sətir ↑/↓** and **+ Sütun ←/→** split the selected row or column in two. **− Sətir / − Sütun** delete them, and their space goes to the neighbour.
- **Grid lines:** **Şəbəkə xətləri** shows the dashed grid lines (they are never printed).

**The right-hand panel** applies to every selected cell:

- **Məzmun** (content) can be:
  - *Boş*: empty.
  - *Sabit mətn*: fixed text.
  - *Etiket mətni*: one of the captions from *Şirkət və etiket → Etiket mətnləri*, in AZ or EN.
  - *Məlumat sahəsi*: data, for example series, profile, code, rubber, colours, length, total length, weight, date, shift, phone, website or *Made in*.
  - *Profil şəkli*, *Loqo*, *QR kod*, or *Yüklənmiş şəkil*: your own PNG/JPG/WEBP picture.
- **Format** for data fields:
  - Numbers: `0`, `0.0`, `0.00`, `#,##0`. Put text in quotes, e.g. `0.0"m"` or `0 "kq"`.
  - Dates: `d.m.yyyy h:mm`, `dd.mm.yy`, …
  - Text: `@` is the value, e.g. `TEL: @`.
  - The panel shows a live example.
- **Font and alignment:** font, size in mm or pt, bold/italic/underline, colour, horizontal and vertical alignment, rotation (0°/90°/270°), line spacing, wrap onto several lines, and shrink to fit.
- **Background, padding, borders:**
  - Background: none, the highlight colour or any colour.
  - Padding on each side in mm.
  - Borders on each side, with width, style and colour.
  - **Hamısı / Xarici / Heç biri** (all / outside / none) for the whole selection.
- **Şablon və etiket ölçüsü** (template and label size): template name, label width and height (locked to the 100×76 mm roll; **Ölçünü dəyiş…** unlocks them after a warning), page margins, outer frame, and the highlight colour. If you change the label size, all columns and rows are scaled.

**Templates.** You can have several templates:

- **+ Yeni** creates a new one, and **Surətini çıxar** makes a copy.
- **★ Əsas et** makes a template the default, which every series uses unless it has its own.
- In **Seriyalar** you can choose a different template for a series. The label page and printing then use that template's size, one label per page.
- **Standarta qaytar** (back to default) brings back the original label design.

**Undo and shortcuts:**

- **Ctrl+Z / Ctrl+Y**: undo / redo (also the ↶ ↷ buttons).
- **Ctrl+Shift+C / Ctrl+Shift+V**: copy / paste format (also the **Formatı kopyala / yapışdır** buttons).
- **Delete**: clears the content.

Designer changes are like any other admin change. They are saved only when you press **Yayımla** (one commit), and they are included in **JSON ixrac / idxal**.

**Tips:**

- Each cell draws its own borders. The default design draws the right and bottom border of each cell. If two neighbouring cells both draw the shared edge, the line looks twice as thick.
- The Argox PC should have the font you pick. Calibri is in Windows.
- A site made before the designer existed (no `layout` in `data.json`) gets the original design automatically, so nothing needs to be published for the label page to keep working.

## 5. Tests (for developers)

`tests/` has browser tests made with Playwright. GitHub Pages ignores this folder. They use a local `http.server` and a fake `api.github.com`, so they never touch the real repository.

```
pip install playwright pillow pypdf
python -m playwright install chromium
python tests/compare.py   # compares the default design pixel-by-pixel with tests/baseline/*.png
python tests/e2e.py       # designer, publish + reload, label page, print PDF size, phones
```

## Notes from the conversion

- `ÇƏRÇİVƏ (B6)`, `ORTA BAĞLANTI (B6)`, `PƏNCƏRƏ QANAD (B6)` and `QAPI QANAD (B6)` get TPE 2 rubber. All glazing beads (ştapik), boru, incəbağ, genişbağ and qutu profiles get no rubber (YOXDUR). Everything else gets TPE 3, the same as the Excel formula. You can now change the rubber for each profile.
- Gross weight = kg/m × length × pieces, rounded (for example 1.07 × 24 = 26 kq). The Excel file always used 6 × 4, so total length is now an input.
- 22 profiles had no drawing and some have no kg/m in the Excel file. The label page shows a warning for these, and you can add the missing values in the admin panel.
- The English captions are copied exactly from Excel, including “RUBBER TYUPE” and “QUANTİTY” under gross weight. You can correct them under *Şirkət və etiket → Etiket mətnləri*.
- The whole lamination colour list (14 colours) is offered. The Excel drop-down only showed the first 4.
