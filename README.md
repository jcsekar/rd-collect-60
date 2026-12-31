# RD Collect 120 — Android Mobile App (PWA)

An offline-first **Android mobile app** built to track **120-month Recurring Deposit (RD)** collections for **50+ clients**.

## Features
- **50 Ready-to-Use Client Slots** (`Client 01` to `Client 50`), pre-configured with varied monthly RD amounts and due days across the month.
- **Easy Renaming ("Name will change")**:
  - Tap the **pencil icon** in the top bar for **Quick Edit All Clients** (rename all 50 names, monthly RD amounts, and due days on one scrollable screen and save all at once).
  - Or tap any client → **Edit Name / RD** to change name, monthly amount, due day, phone number, account number, start date, or notes.
- **Different Monthly RD Amount per Client**: Set any ₹ amount per client (and override any individual payment if needed).
- **120-Month Interactive Passbook** per client:
  - Toggle between **Grid View (M1–M120)** and **List View**.
  - Color-coded status: **Paid**, **Due**, **Overdue**, **Upcoming**.
  - Progress bar, maturity date, and **Bulk Pay Months** helper.
- **Collection Date Tracking**:
  - Monthly due day (1st–31st) per client.
  - Exact **Collection Date** recorded on every payment, with payment mode (`Cash`, `UPI`, `Bank`, `Other`) and optional note/reference.
  - Dedicated **Collect** tab for fast monthly checklist collection and **History** tab for date-wise / month-wise registers.
- **Total Amount Pending**:
  - Prominently displayed on every client card (`Total Pending (120 Mo) = Monthly RD × 120 − Total Collected`).
  - Also shows **Due Now / Overdue** amount separately and portfolio totals in the header.
- **Add New Clients Anytime**:
  - Floating **+ Add Client** button with optional **"Already Paid Months"** field so existing clients can be added mid-tenure with accurate pending balances.
- **Android Mobile Ready & Offline**:
  - Material 3 mobile layout, bottom navigation, touch-friendly controls, Dark Mode toggle, and **Undo** toast after payments.
  - Works offline via Service Worker (`sw.js`) and saves data locally on your device.
- **Family Head Grouping & Single-Entry Receipt**:
  - Group multiple accounts under the same **Family Head Name** — each member keeps their own name, account number, RD amount, due day, and start date.
  - Record **one single receipt** under the Family Head name (from **Collect → Family Receipt**, Family cards, Client cards, or Client Detail) to credit every selected account at once, with proportional discount allocation, grouped single-line display in **History**, and single-tap **Undo**.
- **Delete Completed & Discontinued Accounts**:
  - Mark accounts as **Active** or **Discontinued** (in **Edit Client** or **Quick Edit All Clients**). Discontinued accounts stop appearing in active monthly due checklists while preserving payment history.
  - One-tap **Delete** on Completed (`120/120`) and Discontinued cards/detail pages, plus bulk **Delete All Completed** / **Delete All Discontinued** actions with **Undo**.
- **Yearly Excel Statement Backup (`.xlsx`)**: Multi-sheet Excel workbook for any **Calendar Year (Jan–Dec)**, **Financial Year (Apr–Mar)**, or **All Years Combined** with 6 formatted sheets: `Yearly Summary`, `Client Statements`, `Date-Wise Register`, `All Entries`, `120-Mo Collection Dates` (all clients × M1–M120 collection dates), and `Passbook Grid` (4×30 color-coded M1–M120 passbook cards for every client).
- **Individual Client Passbook Excel (`.xlsx`)**: Download a 2-sheet `.xlsx` per client (`Passbook Grid` in a 4×30 color-coded card layout matching the app screen + `Installment Details`).
- **Export & Import Website Data (JSON)**: Save all clients, 120-month payment records, theme, and app preferences into a single `.json` file (`RD-Collect-Website-Data-YYYY-MM-DD.json`) to transfer across phones/browsers or restore anytime (supports both v1 and v2 backup files).
- **One-tap CSV Exports** (Monthly GPay/Cash, Client Summary, Full 120-Month Ledger, Individual Passbook), and **WhatsApp Reminder / Receipt** text sharing.

## Use on Android Mobile — NO Server Needed (Recommended)
1. Copy the single self-contained file **[`RD-Collect-60-Standalone.html`](./RD-Collect-60-Standalone.html)** (~194 KB) to your Android phone via **WhatsApp, USB cable, Bluetooth, or Google Drive**.
2. Tap the file on your phone and choose **Open with Chrome** (or Samsung Internet / Firefox / Kiwi Browser).
3. Tap **⋮ (Menu)** → **Add to Home screen** / **Bookmark** for one-tap access.
4. It runs **100% offline with zero server, zero internet, and zero hosting**!

> **Optional Real `.apk` (Still Zero Server):** This PC does not have Android Studio / Java / Node installed, so an `.apk` cannot be compiled here. To convert `RD-Collect-60-Standalone.html` into an installable `.apk` that runs 100% offline inside Android with no server, load the file into a free offline wrapper such as **Website 2 APK Builder** (Windows) or an **Android Studio WebView** project (`loadUrl("file:///android_asset/RD-Collect-60-Standalone.html")`).

> **Important Backup Tip:** Because some Android browsers restrict or clear local storage on `file://` pages when browser cache is cleared, use **Summary → Download Backup File (JSON)** regularly and save it to Google Drive or WhatsApp yourself so you can restore anytime.

To rebuild the standalone file after editing `index.html`, `styles.css`, or `app.js`, run:
```powershell
python build_standalone.py
```

## Optional: Run Locally or Host as Installable PWA
```powershell
cd C:\Users\Admin\.gemini\antigravity\scratch\rd-collection-app
python -m http.server 8080
```
Open `http://localhost:8080` in Chrome.

To install as a full-screen PWA (with Service Worker + automatic app icon), upload the folder to any free HTTPS static host (**Netlify Drop**, **GitHub Pages**, **Cloudflare Pages**, or **Vercel**), open in Chrome on Android, and tap **⋮ (Menu)** → **"Install app"**.
