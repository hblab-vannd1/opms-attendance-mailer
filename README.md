# opms-attendance-mailer

Chrome extension to read warning rows from the OPMS `Attendances` page and prepare a Gmail draft for leave/late confirmation emails.

![OPMS Attendance Mailer preview](assets/readme-preview.svg)

## Why this approach

- OPMS data is already visible in the browser, so a Chrome extension can scrape the current page without backend work.
- Opening a Gmail draft is safer than auto-sending.
- The popup lets each user edit the explanation line before sending because the OPMS table alone does not reliably contain the leave reason.

## What it does

1. Reads rows from the OPMS attendance table.
2. Keeps only rows with a warning such as `Late`, `Absent`, `Early Leave`, `Both Late and Early Leave`.
3. Groups them by month.
4. Shows the count against your monthly threshold.
5. Lets you pick a reason for each record and edit the final sentence inline.
6. Builds a Gmail compose URL with:
   - `to`
   - `subject`
   - `body`
7. Adds a `Preview mail` button directly into OPMS so you can preview from checked rows only.

## Install

1. Open `chrome://extensions`.
2. Enable `Developer mode`.
3. Click `Load unpacked`.
4. Select this folder: `opms-attendance-mailer`.

## Use

### Flow 1: from the extension popup

1. Open the OPMS `Working Timesheet > Attendances` page.
2. Click the extension icon.
3. Fill in:
   - PM / attendance bot emails
   - approver name
   - sender name
   - department
4. Click `Load data`.
5. Pick the month.
6. Review each selected line, choose a reason, and edit the text if needed.
7. Click `Open Gmail draft`.

### Flow 2: quick preview from OPMS

1. Open the OPMS `Working Timesheet > Attendances` page.
2. Tick the warning rows you want to use.
3. Click `Preview mail` above the table.
4. The extension opens a preview window with only the checked rows.
5. Review the content and then click `Open Gmail draft`.

## Current UI behavior

- `Cài đặt mail`, `Dữ liệu tháng`, and `Preview` can be collapsed/expanded.
- `Dữ liệu tháng` shows compact stat cards in one row.
- Each record is compact and includes:
  - checkbox
  - date / check in / check out
  - warning badge
  - quick reason selector
  - one-line editable mail content

## Important assumptions

- Current parser expects the table structure shown in the sample page.
- Default working hours are `08:00` to `17:30`.
- For `Late`, the default duration excludes lunch break from `12:00` to `13:00`.
- `Absent` is converted to `Nghỉ 1 ngày` by default.
- The tool does not auto-click Send in Gmail.
- The `Preview mail` button only uses checked rows that also have a warning.

## Files

- `manifest.json`: extension manifest
- `background.js`: opens the preview window from the extension context
- `content.js`: reads OPMS attendance data from the page DOM
- `popup.html`: popup layout
- `popup.css`: popup styles
- `popup.js`: popup logic, filtering, preview, Gmail compose
