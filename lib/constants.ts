// The 20 treatment options. Position in this list (1-based) is the stored code.
// Same list is used for injury visits AND pre/post-event conditioning.
export const TREATMENTS = [
  'Abhyanga (oil massage)',
  'Special oil massage',
  'Lepa (herbal paste)',
  'Sarc special lepam bandage',
  'Murivenna application',
  'Bandage with Murivenna',
  'Upanaha (poultice)',
  'Swedana (fomentation)',
  'Kizhi (pottali sweda)',
  'Marma therapy',
  'Trigger point release',
  'Taping / bandaging',
  'Wound cleaning / dressing',
  'Cold application',
  'Stretching / mobility',
  'Pain-relief oil / spray',
  'Oral Ayurvedic medicine',
  'Hydration / ORS',
  'Advice / counselling',
  'Other',
] as const;

export const OTHER_TREATMENT_CODE = 20;

// Encounter types. Pre/post-event conditioning are encounter types, NOT treatments.
export const ENCOUNTERS = [
  { value: 'new_case', label: 'New case' },
  { value: 'follow_up', label: 'Follow-up' },
  { value: 'pre_event', label: 'Pre-event conditioning' },
  { value: 'post_event', label: 'Post-event conditioning' },
] as const;

export type EncounterType = (typeof ENCOUNTERS)[number]['value'];

export const ENCOUNTER_LABEL: Record<string, string> = Object.fromEntries(
  ENCOUNTERS.map((e) => [e.value, e.label])
);

export const isConditioning = (e: string) => e === 'pre_event' || e === 'post_event';

// Optional "tick suggested" shortcuts (treatment codes). Never auto-applied.
export const SUGGESTED: Record<'pre_event' | 'post_event', number[]> = {
  pre_event: [1, 15, 12, 19], // Abhyanga, Stretching/mobility, Taping/bandaging, Advice/counselling
  post_event: [1, 8, 15, 18, 14], // Abhyanga, Swedana, Stretching/mobility, Hydration/ORS, Cold application
};

export const CATEGORIES = [
  'State player',
  'National player',
  'International player',
  'College',
  'School',
  'Other',
  'Coach',
] as const;

export const SEXES = ['Male', 'Female', 'Other'] as const;

// The eight treatment outcome classifications, exact wording of the reporting template.
export const OUTCOMES = [
  'CURED',
  'PARTIALLY RESPONDED - TREATMENT COMPLETED',
  'PARTIALLY RESPONDED - TREATMENT COMPLETED; REHABILITATION/FOLLOW-UP REQUIRED',
  'PARTIALLY RESPONDED - TREATMENT NOT COMPLETED DUE TO PERSONAL REASONS',
  'NOT AT ALL RESPONDED - TREATMENT COMPLETED',
  'NOT AT ALL RESPONDED - TREATMENT COMPLETED; REHABILITATION/FOLLO-UP REQUIRED',
  'NOT AT ALL RESPONDED - TREATMENT NOT COMPLETED DUE TO PERSONAL REASONS',
  'REFERRED TO KISAR',
] as const;

export const COMMON_SPORTS = [
  'Athletics', 'Football', 'Cricket', 'Volleyball', 'Basketball', 'Handball', 'Hockey', 'Kabaddi', 'Kho-Kho',
  'Badminton', 'Table Tennis', 'Tennis', 'Swimming', 'Boxing', 'Wrestling', 'Judo', 'Taekwondo', 'Karate',
  'Weightlifting', 'Gymnastics', 'Cycling', 'Rugby', 'Fencing', 'Archery', 'Shooting', 'Rowing', 'Yoga',
];

// Region headings as they appear on the Injury-wise data sheet
export const REGION_TITLES: Record<string, string> = {
  Face: 'FACE',
  Neck: 'NECK',
  Shoulder: 'SHOULDER',
  Elbow: 'ELBOW',
  'Hand & Wrist': 'HAND & WRIST',
  'Low Back': 'LOW BACK',
  'Hip & Groin': 'HIP & GROIN',
  Thigh: 'THIGH',
  Knee: 'KNEE',
  Leg: 'LEG',
  'Ankle & Foot': 'ANKLE AND FOOT INJURIES',
  Fracture: 'FRACTURE',
  'Others if any': 'OTHERS IF ANY',
};

// Body region -> injury dropdown. Taken from the Injury-wise data sheet taxonomy.
// "Follow-up" is intentionally not listed here: it is an encounter type in this app.
export const INJURY_REGIONS: Record<string, string[]> = {
  Face: ['Contusion', 'Others'],
  Neck: ['Cervical Pain', 'Trapezious', 'Others'],
  Shoulder: [
    'Rotator Cuff Injuries',
    'SLAP Tear',
    'Recurrent Dislocation',
    'Dislocation',
    'AC Joint Injury',
    'Biceps Tendinitis',
    'Others',
  ],
  Elbow: ['Medial Epicondylitis', 'Lateral Epicondylitis', 'Dislocation', 'Bursitis', 'Tendinitis', 'Others'],
  'Hand & Wrist': [
    'CTS',
    'Mallet Finger',
    'DQT',
    'Radial Tunnel Syndrome',
    'TFCC Injury',
    'Trigger Finger',
    'MCP Joint Injury',
    'IP Joint Injury',
    'Others',
  ],
  'Low Back': [
    'Iliotibial Band Syndrome',
    'LBA Including IVDP',
    'Sacro Iliac Joint Injury',
    'Inter Spinal Ligament Injury',
    'Coccydynia',
    'Paraspinal Muscle Spasm',
    'Spondylolisthesis',
    'Others',
  ],
  'Hip & Groin': ['Adductor Strain', 'Sacro Iliac Strain', 'Sports Hernia', 'Ilio Psoas Strain', 'Others'],
  Thigh: ['Hamstring Strain', 'Quadriceps Strain', 'Others'],
  Knee: [
    'ACL Acute Injury',
    'ACL Chronic Injury',
    'Meniscal Injury Acute',
    'Meniscal Injury Chronic',
    'IT Band Friction Syndrome / Tightness',
    'MCL',
    'LCL',
    'Patellar Dislocation',
    'Supra Patellar Bursitis',
    'Infra Patellar Bursitis',
    'PCL',
    'RSI Ligamentum Patellae',
    'Chondromalacia Patellae',
    'OSD',
    'Popliteal Bursitis',
    'Others',
  ],
  Leg: ['Medial Tibial Pain', 'Calf Strain', 'Stress Fracture', 'Others'],
  'Ankle & Foot': [
    'Achilles Tendinitis',
    'Plantar Facitis',
    'Peroneus Longus Tendonitis',
    'Retro Calcaneal Bursitis',
    'CFL Injury',
    'ATFL Injury',
    'Deltoid Ligament Injury',
    'Tibialis Anterior Tendinitis',
    'IP Joint Injury',
    'MTP Joint Injury',
    'Stress Fracture',
    'Others',
  ],
  Fracture: ['Fracture'],
  'Others if any': ['Others if any'],
};
