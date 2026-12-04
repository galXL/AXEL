# Axel: setup guide

Axel is a free personal app for money, car expenses, fuel and service intervals.

- **On the iPhone:** an installable web app (PWA). It works offline.
- **The data:** a Google Sheet you own. It syncs through a small free Google Apps Script.
- **Beinleumi + Amex:** imported automatically twice a day by Moneyman, a free open-source tool that runs on GitHub.
- **On the computer:** open the Google Sheet. **File → Download → Microsoft Excel** gives you an .xlsx file. Its **Summary** tab has monthly, category and account totals.

All you need is a Google account and a GitHub account, both free. The whole setup takes about 30–40 minutes on a computer.

---

## Step 1: Google Sheet + script (10 min)

1. Go to <https://sheets.new> and name the sheet **Axel**.
2. **Extensions → Apps Script.** Delete everything in the editor and paste the contents of `Code.gs`.
3. On the line `const TOKEN = 'CHANGE-ME-to-a-long-secret';`, replace the text inside the quotes with your own secret.
   - Use only letters and digits, 30+ characters, for example `k3f9Qx72LmA0pZt8vB1nW4yR6sE5uJ2h`.
   - Save it somewhere: you'll need it twice.
4. Click 💾 **Save**. In the function dropdown at the top, choose **setup** and press **▶ Run**.
   - Google asks for permission: **Review permissions →** your account **→ Advanced → Go to (unsafe) → Allow**.
   - Google shows "unsafe" because it's your own script that Google hasn't reviewed.
   - When it finishes, the sheet has these tabs: Summary, Transactions, Vehicles, Maintenance, Rules, Recurring, Budgets.
5. **Deploy → New deployment →** ⚙️ **Web app**.
   - Execute as: **Me**
   - Who has access: **Anyone** (the token is what protects it)
   - **Deploy**, then copy the **Web app URL**. It ends with `/exec`.

> If you ever edit `Code.gs`: **Deploy → Manage deployments → ✏️ → Version: New version → Deploy.** The URL stays the same.

## Step 2: Put the app online with GitHub Pages (10 min)

1. Create a free account at <https://github.com>.
2. Click **+ → New repository**, name it `axel`, set it to **Public**, and click **Create**.
   - Public is required for free Pages. Only the app code is public; your data lives in the Sheet.
3. Click **uploading an existing file**. Drag in everything from the `axel` folder **except** `Code.gs` and `moneyman-config.example.json`: `index.html`, `manifest.webmanifest`, `sw.js`, `README.md` and the `icons` folder. Click **Commit**.
4. **Settings → Pages →** Branch: `main`, folder `/ (root)` **→ Save**.
5. Wait about a minute. Your app is at `https://<your-username>.github.io/axel/`.

## Step 3: Install on your iPhone (2 min)

1. Open the link in **Safari**. It has to be Safari, not Chrome.
2. Tap **Share ⬆︎ → Add to Home Screen → Add**.
3. Open **Axel** from the home screen. Go to **More → Google Sheet sync**, paste the Web app URL and your token, and tap **Save & sync**. The header shows a green **Synced** dot.

On the computer, you can open the same link in a browser, or just use the Google Sheet.

## Step 4: Automatic Beinleumi + Amex import (15 min)

Moneyman logs into Beinleumi and Amex with your details and posts new transactions to your script. Access is read-only: it can see transactions but can't move money. It runs about twice a day on GitHub's free servers, so you don't need a computer on.

> ⚠️ **Read this first.** Your bank and Amex login details will be stored as **encrypted GitHub Secrets** in your copy of Moneyman. Only the GitHub Actions jobs in your repo can use them, and nobody can read them back, including you. Still, protect your GitHub account with **two-factor authentication** before doing this. Moneyman is a community project, not something the bank provides.

1. Turn on 2FA: GitHub → **Settings → Password and authentication → Two-factor authentication**.
2. Open <https://github.com/daniel-hauser/moneyman> and click **Fork**.
3. In your fork, go to **Settings → Secrets and variables → Actions → New repository secret**.
   - Name: `MONEYMAN_CONFIG`
   - Value: the contents of `moneyman-config.example.json`, with your details filled in:
     - **Beinleumi:** `username` and `password`, the same as on the Beinleumi website.
     - **Amex:** `id` (your teudat zehut), `card6Digits` (the last 6 digits of the card) and `password`.
     - **url:** your Web app URL with `?token=YOURTOKEN` added at the end.
4. Go to the **Actions** tab and click **I understand my workflows, go ahead and enable them**.
5. Follow the "How to run → Cloud (GitHub Actions)" section of the Moneyman README. Today that means running the **build** workflow once, then running the **scrape** workflow by hand to test.
6. Within a few minutes, Axel shows a **"New from bank & Amex"** banner. Tap it and pick a category for each business, with **"Always use this for…"** ticked. Axel remembers your choice, so the next purchase from the same business (Shufersal, Paz…) is categorized automatically.

### Good to know
- **No double counting:** the monthly Amex charge on your Beinleumi account is detected and marked as a **Transfer**, so it isn't counted. Individual Amex purchases are counted instead.
- **Field names:** the credential field names come from the israeli-bank-scrapers library that Moneyman uses. If a login fails, check the current names in that README: <https://github.com/eshaham/israeli-bank-scrapers>
- **If GitHub runs get blocked:** card sites sometimes block logins from servers abroad. If Amex keeps failing on GitHub, run Moneyman on your own computer with Docker (see its README). It posts to the same URL.
- **Keeping it on:** GitHub pauses scheduled jobs in a repo with no activity for 60 days. If it emails you about this, click the link to keep the workflow enabled.
- **Notifications (optional):** Moneyman can send its run log to Telegram. See its README if you want that.

---

## Using Axel

| Tab | What's there |
|---|---|
| **Home** | Net for the month, bank/Amex inbox, car service alerts, budgets, spending by category |
| **Money** | Every entry by month. Filter by type or account, and search |
| **Car** | Odometer, km/L, service intervals with **Done** buttons, fuel log, car spending |
| **More** | Sync, budgets, recurring entries, learned categories, vehicles, export/backup |

- **+ button:** add an expense, income, car expense or transfer. On the Car tab it opens straight in car mode.
- **Fuel economy:** log fuel with the **odometer** reading and **liters**, and tick **Filled to full**. km/L is calculated between full tanks.
- **Service:** when you log a Service or Repair expense, tick the items that were done. They reset automatically.
  - A new vehicle starts with a standard service list. The intervals are generic, so set them to your owner's manual and enter when each item was last done.
- **Recurring entries:** only for things that *don't* come through the bank or Amex, such as cash payments. Otherwise they'd be counted twice.
- **Offline:** changes are saved on the phone and sync when you're back online. The dot in the header shows the status.

## Files

| File | Where it goes |
|---|---|
| `index.html`, `manifest.webmanifest`, `sw.js`, `icons/` | GitHub Pages repo |
| `Code.gs` | Google Sheet → Extensions → Apps Script |
| `moneyman-config.example.json` | Template for the `MONEYMAN_CONFIG` secret (don't upload it with your passwords in it) |

When you update the app files, change `VERSION` in `sw.js` (for example to `axel-v2`) so the phone picks up the new version.
