/**
 * Kerala Sports Ayurveda - Google Sheet receiver.
 *
 * Setup (once):
 *  1. Create a Google Sheet. Extensions > Apps Script. Paste this file.
 *  2. Project Settings > Script properties > add  SHARED_SECRET = <long random string>
 *     (same value as APPS_SCRIPT_SECRET in Vercel).
 *  3. Run setup() once and authorise.
 *  4. Deploy > New deployment > type: Web app > Execute as: Me > Who has access: Anyone.
 *     Copy the /exec URL into APPS_SCRIPT_URL in Vercel.
 *  After editing this file later: Deploy > Manage deployments > edit > New version.
 *
 * The request is rejected unless it carries the shared secret.
 * Rows are upserted by id, so retries never create duplicates.
 */

var SHEET_NAME = 'Entries';
var HEADERS = [
  'id', 'entry_date', 'unit', 'doctor', 'venue', 'event', 'sporting_event', 'patient_name', 'age', 'sex',
  'op_number', 'phone', 'category', 'encounter', 'body_region', 'injury', 'injury_other',
  'treatments', 'treatment_other', 'remarks', 'created_at',
  // added in v2 (kept at the end so existing rows stay aligned)
  'outcome', 'deleted', 'updated_at'
];
// Columns forced to text so leading zeros / formats are kept.
var TEXT_COLS = ['op_number', 'phone'];

function setup() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);
  sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold').setBackground('#e8f3ec');
  sh.setFrozenRows(1);
  TEXT_COLS.forEach(function (h) {
    sh.getRange(2, HEADERS.indexOf(h) + 1, sh.getMaxRows() - 1, 1).setNumberFormat('@');
  });
  sh.getRange(2, HEADERS.indexOf('entry_date') + 1, sh.getMaxRows() - 1, 1).setNumberFormat('yyyy-mm-dd');

  // Summary: entries per unit by encounter type (column N = encounter, column C = unit).
  var sum = ss.getSheetByName('Summary') || ss.insertSheet('Summary');
  sum.clear();
  sum.getRange('A1').setFormula(
    "=QUERY(" + SHEET_NAME + "!A:X,\"select C, count(A) where A is not null and A <> 'id' group by C pivot N\",1)"
  );
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(25000);
    var body = JSON.parse(e.postData.contents);
    var secret = PropertiesService.getScriptProperties().getProperty('SHARED_SECRET');
    if (!secret || body.secret !== secret) return out_({ ok: false, error: 'unauthorized' });

    var sh = SpreadsheetApp.getActive().getSheetByName(SHEET_NAME);
    if (!sh) { setup(); sh = SpreadsheetApp.getActive().getSheetByName(SHEET_NAME); }

    var rows = body.rows || [];
    var last = sh.getLastRow();
    var existing = {};
    if (last > 1) {
      sh.getRange(2, 1, last - 1, 1).getValues().forEach(function (r, i) { existing[String(r[0])] = i + 2; });
    }

    var added = 0, updated = 0, toAppend = [];
    rows.forEach(function (r) {
      var values = HEADERS.map(function (h) { return r[h] === undefined || r[h] === null ? '' : r[h]; });
      var at = existing[String(r.id)];
      if (at) {
        sh.getRange(at, 1, 1, HEADERS.length).setValues([values]);
        updated++;
      } else {
        toAppend.push(values);
        added++;
      }
    });
    if (toAppend.length) {
      var start = sh.getLastRow() + 1;
      sh.getRange(start, 1, toAppend.length, HEADERS.length).setValues(toAppend);
    }
    SpreadsheetApp.flush();
    return out_({ ok: true, added: added, updated: updated });
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
