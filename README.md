# VELIEV — Label printing website (100×76 mm)

A web version of `Etiketlər_100x76_tam.xlsm`:

- **`index.html`**: the label page for operators. Pick a series, profile, body colour, lamination (outside/inside), length, pieces per pack, shift and number of copies, then press **Çap et**. The date and time are added when you print, like Excel's `NOW()`.
- **`admin.html`**: the admin panel. You can edit profiles (names, English name, code, kg/m, rubber type, drawing), series, body colours, lamination colours, rubber types, shifts, phone/website/logo/QR (it can make a new QR code from a URL), label captions, default length and pieces, and the label size and highlight colour.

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

## Notes from the conversion

- `ÇƏRÇİVƏ (B6)`, `ORTA BAĞLANTI (B6)`, `PƏNCƏRƏ QANAD (B6)` and `QAPI QANAD (B6)` get TPE 2 rubber. All glazing beads (ştapik), boru, incəbağ, genişbağ and qutu profiles get no rubber (YOXDUR). Everything else gets TPE 3, the same as the Excel formula. You can now change the rubber for each profile.
- Gross weight = kg/m × length × pieces, rounded (for example 1.07 × 24 = 26 kq). The Excel file always used 6 × 4, so total length is now an input.
- 22 profiles had no drawing and some have no kg/m in the Excel file. The label page shows a warning for these, and you can add the missing values in the admin panel.
- The English captions are copied exactly from Excel, including “RUBBER TYUPE” and “QUANTİTY” under gross weight. You can correct them under *Şirkət və etiket → Etiket mətnləri*.
- The whole lamination colour list (14 colours) is offered. The Excel drop-down only showed the first 4.
