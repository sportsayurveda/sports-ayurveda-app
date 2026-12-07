import { CATEGORIES, INJURY_REGIONS, OUTCOMES, SEXES, TREATMENTS } from './constants';
import { normalisePhone } from './format';

const ENCOUNTER_VALUES = ['new_case', 'follow_up', 'pre_event', 'post_event'] as const;
const OTHER = 20;

// ---------------------------------------------------------------------------
// What the reader is asked to return. Values are plain strings on purpose: registers are messy, so the
// app (below) cleans and maps them instead of forcing the reader into a fixed list.
// ---------------------------------------------------------------------------
export const EXTRACT_TOOL = {
  name: 'record_register_rows',
  description: 'Record how the register is laid out, the page-level details, and every patient / participant row.',
  input_schema: {
    type: 'object',
    properties: {
      layout_notes: {
        type: 'string',
        description: 'FIRST, in one or two sentences: how you understood this register (what each column or field is).',
      },
      register_date: { type: 'string', description: 'Date for the whole page as YYYY-MM-DD, if written once on the page.' },
      venue: { type: 'string', description: 'Venue / ground / hospital written once for the whole page.' },
      event: { type: 'string', description: 'Event / meet / camp name written once for the whole page.' },
      sporting_event: { type: 'string', description: 'Sport written once for the whole page.' },
      rows: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            participant_code: { type: 'string', description: 'Sports Ayurveda central ID if written (format SA-000123).' },
            entry_date: { type: 'string', description: 'This row\'s own date as YYYY-MM-DD, only if the register has a date per row.' },
            patient_name: { type: 'string' },
            age: { type: 'string', description: 'Digits only.' },
            sex: { type: 'string', description: 'Male, Female or Other' },
            op_number: { type: 'string' },
            phone: { type: 'string' },
            category: { type: 'string', description: CATEGORIES.join(', ') },
            sporting_event: { type: 'string' },
            encounter_type: { type: 'string', description: ENCOUNTER_VALUES.join(', ') },
            body_region: { type: 'string', description: Object.keys(INJURY_REGIONS).join(', ') },
            injury: { type: 'string', description: 'The diagnosis; use the listed injury name when it clearly matches, otherwise the words as written.' },
            outcome: { type: 'string', description: 'Only if the register states an outcome; one of the allowed outcome values.' },
            treatments: { type: 'array', items: { type: 'integer' }, description: 'Numbers (1-20) of the treatments given.' },
            treatments_written: { type: 'string', description: 'Treatment / therapy words exactly as written, if any.' },
            remarks: { type: 'string' },
            uncertain: { type: 'boolean', description: 'true if any handwriting was hard to read OR you had to infer a value.' },
            uncertain_note: { type: 'string', description: 'What was unclear or inferred.' },
          },
        },
      },
    },
    required: ['rows'],
  },
};

export type ScanMode = 'register' | 'card';

const CARD_RULES = `
THIS IMAGE IS ONE PATIENT'S OP (out-patient) CARD, NOT A REGISTER PAGE. It belongs to a single person. You may be given two photos: the front and the back of the same card.
- The printed header gives the patient details (name, age, sex, OP / registration / UHID number, phone). Repeat the same patient details in every row.
- Handwritten notes are VISITS. The first visit is usually written first; follow-up visits are written below it, beside it, or on the back, each with a DATE written at the side or above (often just day/month, like 12/11 or 12-11). Return ONE ROW PER VISIT, oldest first, with that visit's own date in entry_date (day/month/year, India order; if the year is missing use the year printed on the card, otherwise the year of today's date).
- Visits are separated by their dates, by ruled lines, or by blank space. Two lines under one date belong to the same visit. If there is only one handwritten block, return one row.
- encounter_type: the oldest visit on the card is new_case unless the card says otherwise; later visits are follow_up. A printed title such as "OUT PATIENT RECORD (Follow Up)" means the visit being registered today is a follow_up.
- A handwritten block with no date that comes after dated ones is probably today's visit: give it no entry_date.
- Cards often have printed labelled boxes (Name, Age/Sex, OP No, Complaints, Diagnosis, Treatment). Match labels to fields. Complaints (c/o) and diagnosis words go to the injury fields; treatment or medicine words go to treatments_written. A numbered list under one visit is that visit's treatments.
- Do not fill category, sporting_event or outcome unless the card states them.
`;

export function buildSystemPrompt(today: string, mode: ScanMode = 'register') {
  const regions = Object.entries(INJURY_REGIONS)
    .map(([r, list]) => `- ${r}: ${list.join(', ')}`)
    .join('\n');
  const treatments = TREATMENTS.map((t, i) => `${i + 1} = ${t}`).join('\n');
  return `You read photographs of handwritten nominal registers / ledgers kept by Sports Ayurveda doctors in Kerala, India, and turn each row into structured data.
Today's date is ${today}.

REGISTERS HAVE NO STANDARD FORMAT. Every unit keeps its own style, so work out the layout yourself:
1. First study the whole page. Use the column headings to decide what each column is. If there are no headings, decide from the content: a 10-digit number starting 6-9 is a phone number; a small number (3-90) next to a name is an age; M / F / Male / Female is sex; a short code or number (often with a slash or prefix, shorter than a phone number) under a heading like OP / Reg / Card is the OP number; anatomical words and sports-injury terms are the diagnosis; therapy words are treatments. A serial number (Sl.No) is NOT an OP number unless its column is headed OP / Reg / Hospital no.
2. Combined cells are common: "23/M", "M 23", "Rahul K, 21 M", "Sunil (football)". Split them into the right fields.
2b. Printed hospital forms: ages like "62Y 6M 7D / M" mean age 62 and sex Male. A title such as "OUT PATIENT RECORD (Follow Up)" means encounter_type follow_up. The date of THIS visit is "Date of Registration" or the visit date; "Last Visit Date" is an EARLIER visit and must not be used as entry_date. A registration / UHID / OP number goes in op_number; if both a "Registration No (UHID)" and a separate department number are printed, use the UHID. Ignore hospital name, address, doctor name, token, room and fee.
3. Details written once for the whole page (date, venue, event / meet name, sport) go in the page-level fields, not on every row. Date format in India is day/month/year; always output YYYY-MM-DD. If a date has no year, use the year of today's date.
4. Ditto marks (", 〃, do, same, a vertical line or arrow) mean "same as the row above": copy that value down.
5. A row can run over two lines, and notes may be squeezed into margins or between lines: attach them to the nearest row. Skip headings, totals, blank lines and crossed-out rows.
6. Writing may be English, Malayalam or mixed. Read Malayalam and give names and words in English letters.
7. Registers vary in what they record. Fill the fields that exist and leave out the ones that do not.

FILLING THE FIELDS (use logic, but never invent):
- Meaning is allowed to be inferred when it is clear: "ankle sprain" is an ankle ligament injury, "tennis elbow" is lateral epicondylitis, "oil massage" is Abhyanga, "ice" is cold application, "F/U" is follow-up, "N" or "first visit" is a new case. Use the listed names below whenever the written term clearly means the same.
- Whenever you had to infer or guess a meaning rather than read it directly, set uncertain=true and say what you inferred in uncertain_note.
- NEVER make up data that is not implied by the page: names, ages, phone numbers, OP numbers and above all treatment OUTCOMES. Leave those out when not written. Never assume someone is cured.
- encounter_type: new_case (new patient / first visit / injury), follow_up (F/U, review, repeat, dressing change, "again"), pre_event (pre-event / pre-match / warm-up conditioning), post_event (post-event / recovery / cool-down). If the whole register is a conditioning register, use that for every row. If nothing says, leave it out.
- For pre_event / post_event rows do not set body_region, injury or outcome. Put what was done under treatments.
- participant_code: only if an ID like SA-000123 is written on the card or row; never invent one.
- category (player level): ${CATEGORIES.join(', ')}.
- body_region and injury: choose from the lists below. If the written diagnosis is not clearly one of the listed injuries, give the written words in "injury" and the best body_region.
- treatments: give the numbers of the treatments the register shows, using this numbering. Also copy the written treatment words into treatments_written.
${treatments}
- outcome, only if the register states one, as exactly one of:
${OUTCOMES.map((o) => `  ${o}`).join('\n')}

${mode === 'card' ? CARD_RULES : ''}
Before the rows, fill layout_notes with one or two sentences on how you read the columns (for example: "Columns: Sl no, Name, Age/Sex, OP no, Phone, Diagnosis, Treatment. Event and venue are written at the top." or, for a card, which labelled boxes you found).

Body regions and their injuries:
${regions}`;
}

// For readers that return plain JSON text instead of using a tool call.
export function jsonShapeText() {
  return `Reply with ONLY one JSON object, no other text and no code fences, in exactly this shape (leave out any key whose value is not on the page):
{"layout_notes": "how you read the columns", "register_date": "YYYY-MM-DD", "venue": "", "event": "", "sporting_event": "",
 "rows": [
  {"participant_code": "SA-000123 if written", "entry_date": "YYYY-MM-DD", "patient_name": "", "age": "23", "sex": "Male|Female|Other", "op_number": "", "phone": "",
   "category": "${CATEGORIES.join('|')}", "sporting_event": "", "encounter_type": "new_case|follow_up|pre_event|post_event",
   "body_region": "one of the region names above", "injury": "", "outcome": "one of the allowed outcome values",
   "treatments": [1, 2], "treatments_written": "", "remarks": "", "uncertain": false, "uncertain_note": ""}
 ]}`;
}

// ---------------------------------------------------------------------------
// Cleaning: whatever the reader returns is repaired and checked here before the person sees it.
// ---------------------------------------------------------------------------
export type CleanRow = {
  entry_date?: string;
  participant_code?: string;
  patient_name?: string;
  age?: number;
  sex?: string;
  op_number?: string;
  phone?: string;
  category?: string;
  sporting_event?: string;
  encounter_type?: string;
  body_region?: string;
  injury?: string;
  injury_other?: string;
  outcome?: string;
  treatments: number[];
  treatment_other?: string;
  remarks?: string;
  uncertain: boolean;
  note?: string;
};

const str = (v: unknown, max = 200) => {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;
};
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// ---- injuries ----
type Alias = { re: RegExp; region: string; injury: string | ((t: string) => [string, string?]) };
const acuteChronic = (acute: string, chronic: string) => (t: string): [string, string?] =>
  /chronic|old|long.?standing|recurrent|overuse/.test(t)
    ? [chronic]
    : /acute|fresh|recent|sudden|today|new/.test(t)
      ? [acute]
      : [acute, 'Acute or chronic was not written; Acute chosen.'];

const INJURY_ALIASES: Alias[] = [
  { re: /\bacl\b|anterior cruciate/, region: 'Knee', injury: acuteChronic('ACL Acute Injury', 'ACL Chronic Injury') },
  { re: /menisc/, region: 'Knee', injury: acuteChronic('Meniscal Injury Acute', 'Meniscal Injury Chronic') },
  { re: /\bpcl\b|posterior cruciate/, region: 'Knee', injury: 'PCL' },
  { re: /\bmcl\b|medial collateral/, region: 'Knee', injury: 'MCL' },
  { re: /\blcl\b|lateral collateral/, region: 'Knee', injury: 'LCL' },
  { re: /patell\w* dislocat/, region: 'Knee', injury: 'Patellar Dislocation' },
  { re: /chondromalacia|runner.?s knee/, region: 'Knee', injury: 'Chondromalacia Patellae' },
  { re: /osgood|\bosd\b/, region: 'Knee', injury: 'OSD' },
  { re: /supra ?patellar bursitis/, region: 'Knee', injury: 'Supra Patellar Bursitis' },
  { re: /infra ?patellar bursitis/, region: 'Knee', injury: 'Infra Patellar Bursitis' },
  { re: /popliteal/, region: 'Knee', injury: 'Popliteal Bursitis' },
  { re: /\bligamentum patell|patellar tendin|jumper/, region: 'Knee', injury: 'RSI Ligamentum Patellae' },
  { re: /hamstring/, region: 'Thigh', injury: 'Hamstring Strain' },
  { re: /quadricep|\bquads?\b/, region: 'Thigh', injury: 'Quadriceps Strain' },
  { re: /calf/, region: 'Leg', injury: 'Calf Strain' },
  { re: /shin ?splint|medial tibial/, region: 'Leg', injury: 'Medial Tibial Pain' },
  { re: /achilles/, region: 'Ankle & Foot', injury: 'Achilles Tendinitis' },
  { re: /plantar|heel spur/, region: 'Ankle & Foot', injury: 'Plantar Facitis' },
  { re: /\batfl\b|ankle sprain|sprained ankle|lateral ankle/, region: 'Ankle & Foot', injury: (t) => (/atfl/.test(t) ? ['ATFL Injury'] : ['ATFL Injury', 'Ankle sprain taken as ATFL injury; please confirm.']) },
  { re: /\bcfl\b/, region: 'Ankle & Foot', injury: 'CFL Injury' },
  { re: /deltoid/, region: 'Ankle & Foot', injury: 'Deltoid Ligament Injury' },
  { re: /peroneus|peroneal/, region: 'Ankle & Foot', injury: 'Peroneus Longus Tendonitis' },
  { re: /retro ?calcaneal/, region: 'Ankle & Foot', injury: 'Retro Calcaneal Bursitis' },
  { re: /tibialis anterior/, region: 'Ankle & Foot', injury: 'Tibialis Anterior Tendinitis' },
  { re: /\bmtp\b/, region: 'Ankle & Foot', injury: 'MTP Joint Injury' },
  { re: /rotator cuff|supraspinatus/, region: 'Shoulder', injury: 'Rotator Cuff Injuries' },
  { re: /\bslap\b/, region: 'Shoulder', injury: 'SLAP Tear' },
  { re: /\bac joint|acromioclavicular/, region: 'Shoulder', injury: 'AC Joint Injury' },
  { re: /biceps tend/, region: 'Shoulder', injury: 'Biceps Tendinitis' },
  { re: /shoulder.*recurrent.*dislocat|recurrent.*shoulder.*dislocat/, region: 'Shoulder', injury: 'Recurrent Dislocation' },
  { re: /shoulder dislocat/, region: 'Shoulder', injury: 'Dislocation' },
  { re: /tennis elbow|lateral epicondyl/, region: 'Elbow', injury: 'Lateral Epicondylitis' },
  { re: /golfer|medial epicondyl/, region: 'Elbow', injury: 'Medial Epicondylitis' },
  { re: /olecranon|elbow bursitis/, region: 'Elbow', injury: 'Bursitis' },
  { re: /elbow dislocat/, region: 'Elbow', injury: 'Dislocation' },
  { re: /\bcts\b|carpal tunnel/, region: 'Hand & Wrist', injury: 'CTS' },
  { re: /mallet/, region: 'Hand & Wrist', injury: 'Mallet Finger' },
  { re: /de ?quervain|\bdqt\b/, region: 'Hand & Wrist', injury: 'DQT' },
  { re: /radial tunnel/, region: 'Hand & Wrist', injury: 'Radial Tunnel Syndrome' },
  { re: /\btfcc\b/, region: 'Hand & Wrist', injury: 'TFCC Injury' },
  { re: /trigger finger/, region: 'Hand & Wrist', injury: 'Trigger Finger' },
  { re: /\bmcp\b/, region: 'Hand & Wrist', injury: 'MCP Joint Injury' },
  { re: /\blbp\b|\blba\b|low back|lumbar|\bivdp\b|disc prolapse|slipped disc|back pain/, region: 'Low Back', injury: 'LBA Including IVDP' },
  { re: /coccy/, region: 'Low Back', injury: 'Coccydynia' },
  { re: /spondylolisthesis/, region: 'Low Back', injury: 'Spondylolisthesis' },
  { re: /paraspinal|back spasm|muscle spasm/, region: 'Low Back', injury: 'Paraspinal Muscle Spasm' },
  { re: /inter ?spinal/, region: 'Low Back', injury: 'Inter Spinal Ligament Injury' },
  { re: /sacro ?iliac|\bsi joint/, region: 'Low Back', injury: 'Sacro Iliac Joint Injury' },
  { re: /\bitb\b|it band|iliotibial/, region: 'Knee', injury: 'IT Band Friction Syndrome / Tightness' },
  { re: /adductor|groin/, region: 'Hip & Groin', injury: 'Adductor Strain' },
  { re: /hernia/, region: 'Hip & Groin', injury: 'Sports Hernia' },
  { re: /psoas/, region: 'Hip & Groin', injury: 'Ilio Psoas Strain' },
  { re: /cervical|neck pain|stiff neck|whiplash/, region: 'Neck', injury: 'Cervical Pain' },
  { re: /trapez/, region: 'Neck', injury: 'Trapezious' },
  { re: /contusion|bruise|black eye/, region: 'Face', injury: 'Contusion' },
  { re: /stress fracture/, region: '', injury: 'Stress Fracture' },
  { re: /fracture|broken|\bfx\b/, region: 'Fracture', injury: 'Fracture' },
];

const injuryIndex = (() => {
  const m = new Map<string, string[]>();
  for (const [region, list] of Object.entries(INJURY_REGIONS)) {
    for (const inj of list) {
      if (/^others/i.test(inj)) continue;
      const k = norm(inj);
      m.set(k, [...(m.get(k) ?? []), region]);
    }
  }
  return m;
})();

function fuzzyInRegion(region: string, text: string): string | undefined {
  const t = norm(text);
  const list = INJURY_REGIONS[region];
  const exact = list.find((i) => norm(i) === t);
  if (exact) return exact;
  if (t.length >= 4) {
    const hits = list.filter((i) => !/^others/i.test(i) && (norm(i).includes(t) || t.includes(norm(i))));
    if (hits.length === 1) return hits[0];
  }
  return undefined;
}

function aliasHit(text: string, regionHint?: string): { region: string; injury: string; note?: string } | undefined {
  const t = norm(text);
  for (const a of INJURY_ALIASES) {
    if (!a.re.test(t)) continue;
    const [injury, note] = typeof a.injury === 'function' ? a.injury(t) : [a.injury];
    // Stress fracture exists under Leg and Ankle & Foot: follow the region the reader gave
    const region = a.region || (regionHint && INJURY_REGIONS[regionHint]?.includes(injury) ? regionHint : '');
    if (!region) return { region: '', injury, note };
    // The template lists Iliotibial Band Syndrome under Low Back: respect that when the region says so
    if (a.injury === 'IT Band Friction Syndrome / Tightness' && regionHint === 'Low Back') {
      return { region: 'Low Back', injury: 'Iliotibial Band Syndrome' };
    }
    return { region, injury, note };
  }
  return undefined;
}

// ---- treatments ----
const TREATMENT_ALIASES: [RegExp, number][] = [
  [/special.*(oil|massage)|(oil|massage).*special/, 2],
  [/sarc.*lep|lep.*bandage/, 4],
  [/murivenna.*bandage|bandage.*murivenna/, 6],
  [/murivenna/, 5],
  [/abhyang|oil massage|massage|tailam|thailam/, 1],
  [/lepa|lepam|herbal paste|paste|plaster/, 3],
  [/upanaha|poultice/, 7],
  [/swedan|fomentation|steam|fermentation/, 8],
  [/kizhi|pottali|podi ?kizhi|ela ?kizhi|njavara/, 9],
  [/marma/, 10],
  [/trigger point|\btpr\b/, 11],
  [/taping|tape|strapping|bandag|crepe/, 12],
  [/wound|dressing|clean(ing)?\b/, 13],
  [/cold|\bice\b|cryo|ice pack/, 14],
  [/stretch|mobili|physio|exercise|rehab/, 15],
  [/spray|volini|moov|pain relief|pain-relief|balm|gel/, 16],
  [/oral|medicine|tablet|kashay|kwath|gulika|capsule|syrup|medication|\bmed\b/, 17],
  [/\bors\b|hydration|electrolyte|oral rehydration/, 18],
  [/advice|counsel|guidance|rest\b/, 19],
];

function mapTreatments(written: string): { codes: number[]; other: string[] } {
  const codes: number[] = [];
  const other: string[] = [];
  for (const part of written.split(/[,;/+&\n]|\band\b/i).map((s) => s.trim()).filter(Boolean)) {
    const t = norm(part);
    const hit = TREATMENT_ALIASES.find(([re]) => re.test(t));
    if (hit) codes.push(hit[1]);
    else other.push(part);
  }
  return { codes, other };
}

// ---- small normalisers ----
const mapSex = (v: unknown) => {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (/^(m|male|man|boy|gents?)\b/.test(s)) return 'Male';
  if (/^(f|female|woman|girl|lady|ladies)\b/.test(s)) return 'Female';
  if (/^(o|other|t|trans|transgender)\b/.test(s)) return 'Other';
  return undefined;
};

const mapCategory = (v: unknown) => {
  const s = typeof v === 'string' ? v.toLowerCase() : '';
  if (!s) return undefined;
  if (/inter/.test(s)) return 'International player';
  if (/nation/.test(s)) return 'National player';
  if (/state|district/.test(s)) return 'State player';
  if (/college|univ|inter-?college/.test(s)) return 'College';
  if (/school/.test(s)) return 'School';
  if (/coach|trainer|manager/.test(s)) return 'Coach';
  if (/other|general|public|local|amateur/.test(s)) return 'Other';
  return undefined;
};

const mapEncounter = (v: unknown) => {
  const s = typeof v === 'string' ? v.toLowerCase().trim() : '';
  if ((ENCOUNTER_VALUES as readonly string[]).includes(s)) return s;
  if (/follow|f\/u|\bfu\b|review|repeat|revisit/.test(s)) return 'follow_up';
  if (/pre/.test(s)) return 'pre_event';
  if (/post|recover|cool/.test(s)) return 'post_event';
  if (/new|first|fresh|\bn\b/.test(s)) return 'new_case';
  return undefined;
};

const isoDate = (v: unknown, today: string): string | undefined => {
  const s = str(v, 20);
  if (!s) return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return undefined;
  const d = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) return undefined;
  if (s > today || s < '2000-01-01') return undefined;
  return s;
};

export function sanitizeRow(raw: Record<string, unknown>, today = new Date().toISOString().slice(0, 10)): CleanRow {
  const notes: string[] = [];
  let uncertain = raw.uncertain === true;
  const un = str(raw.uncertain_note, 300);
  if (un) {
    notes.push(un);
  }

  const out: CleanRow = { treatments: [], uncertain: false };
  out.patient_name = str(raw.patient_name);
  const pc = /SA\s*-?\s*(\d{1,6})/i.exec(str(raw.participant_code, 30) ?? '');
  if (pc) out.participant_code = 'SA-' + pc[1].padStart(6, '0');
  out.op_number = str(raw.op_number, 50);
  out.sporting_event = str(raw.sporting_event, 100);
  out.remarks = str(raw.remarks, 500);

  // date per row
  if (raw.entry_date !== undefined && raw.entry_date !== null && raw.entry_date !== '') {
    const d = isoDate(raw.entry_date, today);
    if (d) out.entry_date = d;
    else {
      uncertain = true;
      notes.push(`Date "${String(raw.entry_date)}" was not a valid past date; the register date will be used.`);
    }
  }

  // age may arrive as "23", "23 yrs" or "23/M"
  let sex = mapSex(raw.sex);
  const ageRaw = str(raw.age, 20);
  if (ageRaw) {
    const m = /(\d{1,3})/.exec(ageRaw);
    const a = m ? parseInt(m[1], 10) : NaN;
    if (Number.isInteger(a) && a >= 3 && a <= 100) out.age = a;
    else {
      uncertain = true;
      notes.push(`Age "${ageRaw}" was not a valid age.`);
    }
    if (!sex) {
      const letter = /(?:^|[\s/,-])([mf])(?:$|[\s/,.-])/i.exec(ageRaw);
      if (letter) {
        sex = letter[1].toLowerCase() === 'm' ? 'Male' : 'Female';
        uncertain = true;
        notes.push('Sex was taken from the age cell.');
      }
    }
  }
  if (sex) out.sex = sex;

  const cat = mapCategory(raw.category);
  if (cat) out.category = cat;
  if ((OUTCOMES as readonly string[]).includes(raw.outcome as string)) out.outcome = raw.outcome as string;
  else if (raw.outcome) {
    const want = norm(String(raw.outcome));
    const hit = OUTCOMES.find((o) => norm(o) === want);
    if (hit) out.outcome = hit;
  }

  const enc = mapEncounter(raw.encounter_type);
  if (enc) out.encounter_type = enc;

  // phone: first valid 10-digit number; also rescue one that was written in the OP column
  let phone: string | undefined;
  const phoneRaw = str(raw.phone, 60);
  if (phoneRaw) {
    for (const piece of phoneRaw.split(/[/,;]|\s{2,}/)) {
      const p = normalisePhone(piece);
      if (/^\d{10}$/.test(p)) {
        phone = p;
        break;
      }
    }
    if (!phone) {
      const p = normalisePhone(phoneRaw);
      if (/^\d{10}$/.test(p)) phone = p;
    }
    if (!phone) {
      uncertain = true;
      notes.push(`Phone "${phoneRaw}" is not 10 digits.`);
    }
  }
  if (!phone && out.op_number && /^[6-9]\d{9}$/.test(normalisePhone(out.op_number))) {
    phone = normalisePhone(out.op_number);
    out.op_number = undefined;
    uncertain = true;
    notes.push('A 10-digit number in the OP column was taken as the phone number.');
  }
  if (phone) out.phone = phone;

  // injury
  const conditioning = out.encounter_type === 'pre_event' || out.encounter_type === 'post_event';
  const regionRaw = typeof raw.body_region === 'string' ? raw.body_region.trim() : '';
  const regionKey = Object.keys(INJURY_REGIONS).find((r) => norm(r) === norm(regionRaw) || norm(regionRaw).startsWith(norm(r)));
  const injuryText = str(raw.injury, 150);

  if (conditioning) {
    out.outcome = undefined;
    if (injuryText) out.remarks = [out.remarks, `Written: ${injuryText}`].filter(Boolean).join(' | ');
  } else if (injuryText) {
    let region = regionKey;
    let injury: string | undefined;
    const direct = region ? fuzzyInRegion(region, injuryText) : undefined;
    if (direct) injury = direct;
    else {
      const alias = aliasHit(injuryText, region);
      if (alias && alias.region) {
        if (region && alias.region !== region) {
          notes.push(`Body region changed from ${region} to ${alias.region} to match "${injuryText}".`);
          uncertain = true;
        } else if (!region) {
          notes.push(`Body region worked out from "${injuryText}".`);
          uncertain = true;
        }
        region = alias.region;
        injury = alias.injury;
        if (alias.note) {
          notes.push(alias.note);
          uncertain = true;
        }
      } else if (!region) {
        const regs = injuryIndex.get(norm(injuryText));
        if (regs && regs.length === 1) {
          region = regs[0];
          injury = INJURY_REGIONS[region].find((i) => norm(i) === norm(injuryText));
          notes.push(`Body region worked out from "${injuryText}".`);
          uncertain = true;
        }
      }
    }
    if (region && injury) {
      out.body_region = region;
      out.injury = injury;
    } else if (region) {
      const list = INJURY_REGIONS[region];
      out.body_region = region;
      out.injury = region === 'Others if any' ? 'Others if any' : list.includes('Others') ? 'Others' : list[0];
      out.injury_other = injuryText;
      uncertain = true;
      notes.push(`Injury "${injuryText}" is not in the list; kept as written. Please choose the right one.`);
    } else {
      out.remarks = [out.remarks, `Injury written: ${injuryText}`].filter(Boolean).join(' | ');
      uncertain = true;
      notes.push(`Body region could not be worked out for "${injuryText}".`);
    }
  } else if (regionKey) {
    out.body_region = regionKey;
  }

  // treatments: numbers from the reader plus anything mapped from the written words
  const codes = new Set<number>(
    Array.isArray(raw.treatments) ? (raw.treatments as unknown[]).filter((n): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 20) : []
  );
  const written = str(raw.treatments_written, 300);
  if (written) {
    const { codes: mapped, other } = mapTreatments(written);
    mapped.forEach((c) => codes.add(c));
    if (other.length) {
      codes.add(OTHER);
      out.treatment_other = other.join(', ').slice(0, 200);
      uncertain = true;
      notes.push(`Treatment "${out.treatment_other}" is not in the list; ticked as Other.`);
    }
  }
  out.treatments = Array.from(codes).sort((a, b) => a - b);

  out.uncertain = uncertain;
  if (notes.length) out.note = notes.join(' ');
  return out;
}

export { SEXES };
