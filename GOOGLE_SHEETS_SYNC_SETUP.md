# Google Sheets → Compliance Mate CRM sync

This integration is one-way: Google Sheets is the source for lead contact/enquiry details; the CRM remains the source for employee workflow.

## What syncs

Every five minutes, the Apps Script checks these sources:

| Spreadsheet | Tab | Default CRM service |
|---|---|---|
| Compliance Mate — Website Leads | `Leads` | Uses the sheet's Service column |
| Compliance Mate – CBG Leads | `cbg` | Biogas |
| Compliance Mate – Restaurant & Café Leads | `restaurant` | Restaurant & Cafe Setup |

The Website Leads spreadsheet ID is already filled in `google-apps-script/Code.gs`. The CBG and Restaurant spreadsheet IDs must be added as Script Properties (`CBG_SHEET_ID` and `RESTAURANT_SHEET_ID`).

The first run imports all non-empty rows. Later runs send only rows whose source data changed. The script adds two hidden technical columns to each tab: `CRM Sync ID` and `CRM Sync Hash`. Do not delete or edit these columns. The ID stays with the row if the sheet is sorted, and the hash prevents unchanged rows from being resent.

### Fields owned by Google Sheets

- Lead name, email, phone
- Original enquiry/message
- Service type
- Source
- Landing page URL
- Lead submission date/time

### Fields owned by the CRM

- Lead status
- Employee assignment
- Follow-ups and their completion status
- Internal client updates/notes
- CRM creator and other workflow fields

Changing a `Status` or `lead_status` column in Google Sheets does not change CRM status. Deleting a spreadsheet row also does not delete its CRM lead. Repeated syncs use the same source key, and Meta lead IDs are used to link existing Meta webhook leads where available.

## 1. Apply the CRM patch

Copy the files from this patch into the matching paths in your existing `compliance-mate-crm` folder. Allow the new files to be added and the listed files to be replaced. **Do not replace or delete your populated `backend/.env` file.**

Add this new private variable to `backend/.env`:

```dotenv
GOOGLE_SHEETS_SYNC_TOKEN=PASTE_A_RANDOM_SECRET_HERE
```

Generate a strong token from the CRM project root with Node.js:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Use the generated 64-character value for `GOOGLE_SHEETS_SYNC_TOKEN`. Keep it private; do not put it in any `VITE_` variable or commit it to GitHub.

Run the local checks:

```powershell
npm test
npm run build
```

Then start the CRM:

```powershell
npm start
```

The sync endpoint is:

```text
POST /crm/backend/integrations/google-sheets/sync
```

It is protected by the dedicated token and does not use an employee login session.

## 2. Deploy the backend endpoint publicly

Google Apps Script cannot reach `localhost`. Deploy the patched CRM backend to your HTTPS Render service (or use your configured `https://compliancemate.co.in` Vercel rewrite after it points to the Render service).

Add the same `GOOGLE_SHEETS_SYNC_TOKEN` value to the Render service's environment variables, then redeploy. Do not expose the token in the website frontend.

Use one of these endpoint formats, depending on your deployment:

```text
https://YOUR-CRM-SERVICE.onrender.com/crm/backend/integrations/google-sheets/sync
```

or, if the `/crm` Vercel rewrite is already live:

```text
https://compliancemate.co.in/crm/backend/integrations/google-sheets/sync
```

The endpoint must be publicly reachable over HTTPS. It is safe to test with the health endpoint and then configure Apps Script; the sync route rejects requests without the secret token.

## 3. Create the Apps Script project

1. Open [Google Apps Script](https://script.google.com/) while signed in to the Google account that can access all three spreadsheets.
2. Create a new project named `Compliance Mate CRM Lead Sync`.
3. Open `Code.gs`, remove the sample function and paste the complete contents of this patch's `google-apps-script/Code.gs`.
4. Open **Project Settings → Script Properties → Add script property**.
5. Add the following properties:

| Property | Value |
|---|---|
| `CRM_SYNC_URL` | Your public HTTPS endpoint from Step 2 |
| `CRM_SYNC_TOKEN` | The same 64-character token configured in backend `.env` / Render |
| `CBG_SHEET_ID` | Spreadsheet ID from the CBG Leads URL |
| `RESTAURANT_SHEET_ID` | Spreadsheet ID from the Restaurant & Café Leads URL |

A spreadsheet ID is the portion between `/d/` and `/edit` in its Google Sheets URL. Do not paste the entire URL into these two ID properties.

The Website Leads source is preconfigured in the script:

- Spreadsheet ID: `1BNz2TAzfu72-bmQSYxsw56-pQ_8m9vVEQbwRb_UFCpQ`
- Tab: `Leads`

The other two configured tabs are exactly `cbg` and `restaurant`. If your actual tab spelling differs, update `sheetName` in `getSources_()` before running the script.

## 4. Run the first import and enable automatic sync

1. In the Apps Script function dropdown, select `setupSyncTrigger`.
2. Click **Run**.
3. Google will ask you to authorize access to the spreadsheets and external requests. Review and approve using the Google account that owns/has access to the sheets.
4. The function creates a five-minute trigger and immediately starts the first sync.
5. Open **Executions** in Apps Script to review logs. Each source logs created, updated, failed and rows checked.
6. Open the CRM as admin and verify the imported leads. Check service type, source, contact details and original enquiry.

If a spreadsheet ID is not yet configured, that source is skipped; the Website Leads source can still sync. Add the missing IDs later and run `syncAllSheets` manually once, or wait for the next five-minute trigger.

## 5. Important safeguards

- Existing CRM lead status, employee assignment, follow-ups and internal notes are never overwritten by sheet sync.
- Existing Meta webhook leads are matched by Meta lead ID where the sheet contains that ID; otherwise each row is tracked by its hidden CRM Sync ID.
- If a row fails validation (for example, it has no lead name), its hash is not marked as synced; it will be retried on the next run. Check Apps Script **Executions** for row errors.
- The script does not delete CRM records when a sheet row is deleted.
- Keep the sync token private. If it is exposed, generate a new one, update the backend environment and Apps Script property, then redeploy.
- Back up MongoDB before the first bulk import. The sync is idempotent for the same sheet rows, but a backup is still recommended before importing existing records.
