import { ASSAM_SCHOOLS } from '../data/schools.ts';
import {
  AdmissionClassOption,
  BoardType,
  CityName,
  MediumType,
  School,
  SchoolTypeTag,
  StreamType,
} from '../types/school.ts';

const TOTAL_CATALOG_SIZE = 1000;

const CAMPUS_IMAGES = [
  '/src/assets/images/campus_faculty_guwahati_1796824804160.jpg',
  '/src/assets/images/campus_sarala_birla_1796824804488.jpg',
  '/src/assets/images/campus_jorhat_heritage_1796824804197.jpg',
  '/src/assets/images/campus_dibrugarh_academy_1796824805642.jpg',
] as const;

const CITY_LOCALITIES: Record<CityName, string[]> = {
  Guwahati: [
    'Panbazar',
    'Beltola',
    'Dispur',
    'Six Mile',
    'Kahilipara',
    'Uzan Bazar',
    'Chandmari',
    'Zoo Road',
    'Jalukbari',
    'Hatigaon',
    'Amingaon',
    'Betkuchi',
    'Birkuchi',
    'Silpukhuri',
    'Barsapara',
    'Narangi',
    'Chenikuthi',
    'Bhetapara',
    'Ganeshguri',
    'Maligaon',
  ],
  Nagaon: [
    'Haibargaon',
    'Dhing Gate',
    'Raha',
    'Kaliabor',
    'Hojai Road',
    'Amolapatty',
    'Morikolong',
    'Fauzdaripatty',
    'Panigaon',
    'Nagaon Town',
  ],
  Tezpur: [
    'Solmara',
    'Mission Chariali',
    'Balipara',
    'Mahabhairab',
    'Ketekibari',
    'Dekargaon',
    'Paruwa',
    'Kacharigaon',
    'Napaam',
    'Tezpur Town',
  ],
  Jorhat: [
    'Baghchung',
    'Tarajan',
    'Rowriah',
    'Gar-Ali',
    'Cinnamara',
    'Lichubari',
    'Titabor Road',
    'Malow Ali',
    'Atilagaon',
    'Jorhat Town',
  ],
  Dibrugarh: [
    'Boiragimoth',
    'Bokel',
    'Graham Bazar',
    'Chowkidinghee',
    'Mancotta',
    'Chabua Road',
    'Khalihamari',
    'Jalan Nagar',
    'Paltan Bazar',
    'Dibrugarh Town',
  ],
};

const CITIES: CityName[] = ['Guwahati', 'Nagaon', 'Tezpur', 'Jorhat', 'Dibrugarh'];

const NAME_PREFIXES = [
  'Brahmaputra',
  'Kamrup',
  'Kaziranga',
  'Lachit',
  'Sankardev',
  'Pragjyotish',
  'Dispur',
  'Udayachal',
  'Arunodoi',
  'Navodaya',
  'Srimanta',
  'Kanchenjunga',
  'Northeastern',
  'Assam Valley',
  'Greenfield',
  'Heritage',
  'St. Xavier’s',
  'St. Joseph’s',
  'Holy Cross',
  'Sacred Heart',
  'Springdale',
  'Little Flower',
  'Modern',
  'Crescent',
  'Pinewood',
  'Luit',
  'Dikhow',
  'Kolong',
  'Subansiri',
  'Dehing',
  'Nilachal',
  'Chitrachal',
  'Manas',
  'Pobitora',
  'Nameri',
];

const NAME_SUFFIXES = [
  'Public School',
  'Academy',
  'Higher Secondary School',
  'International School',
  'Vidya Niketan',
  'High School',
  'Convent School',
  'Model School',
  'Memorial School',
  'Senior Secondary School',
  'Global School',
  'Vidyalaya',
];

const BOARDS: BoardType[] = ['CBSE', 'SEBA / AHSEC', 'ICSE / ISC', 'IB'];
const MEDIUMS: MediumType[] = ['English', 'Assamese', 'Hindi', 'Bilingual'];

const ALL_ADMISSION_CLASSES: Exclude<AdmissionClassOption, 'All classes'>[] = [
  'Nursery',
  'Class 1',
  'Class 6',
  'Class 9',
  'Class 11',
  'Class 12',
];

function formatInr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}

function buildGeneratedSchool(index: number): School {
  // Deterministic pseudo-random mixer so server restarts produce identical rows & IDs
  const seed = (index * 2654435761) >>> 0;
  const city = CITIES[index % CITIES.length];
  const localities = CITY_LOCALITIES[city];
  const locality = localities[(seed + index) % localities.length];

  const prefix = NAME_PREFIXES[index % NAME_PREFIXES.length];
  const suffix = NAME_SUFFIXES[Math.floor(index / NAME_PREFIXES.length) % NAME_SUFFIXES.length];
  const campusNumber = Math.floor(index / (NAME_PREFIXES.length * NAME_SUFFIXES.length));
  const name =
    campusNumber === 0
      ? `${prefix} ${suffix} ${locality}`
      : `${prefix} ${suffix} ${locality} Campus ${campusNumber + 1}`;

  // Board distribution: ~52% CBSE, ~30% SEBA / AHSEC, ~13% ICSE / ISC, ~5% IB
  const boardRoll = seed % 100;
  const board: BoardType =
    boardRoll < 52
      ? 'CBSE'
      : boardRoll < 82
        ? 'SEBA / AHSEC'
        : boardRoll < 95
          ? 'ICSE / ISC'
          : 'IB';

  const medium: MediumType =
    board === 'SEBA / AHSEC'
      ? MEDIUMS[(seed >>> 3) % MEDIUMS.length]
      : (seed >>> 3) % 5 === 0
        ? 'Bilingual'
        : 'English';

  const hasSeniorSecondary = (seed >>> 5) % 4 !== 0;
  const startsAtNursery = (seed >>> 6) % 2 === 0;
  const admissionClasses = ALL_ADMISSION_CLASSES.filter((cls) => {
    if (cls === 'Nursery' && !startsAtNursery) return false;
    if ((cls === 'Class 11' || cls === 'Class 12') && !hasSeniorSecondary) return false;
    return true;
  });

  const classesRange = startsAtNursery
    ? hasSeniorSecondary
      ? 'Nursery–Class 12'
      : 'Nursery–Class 10'
    : hasSeniorSecondary
      ? 'Classes 1–12'
      : 'Classes 1–10';

  const streams: StreamType[] = !hasSeniorSecondary
    ? []
    : (seed >>> 7) % 3 === 0
      ? ['Science', 'Commerce', 'Arts']
      : (seed >>> 7) % 3 === 1
        ? ['Science', 'Commerce']
        : ['Science', 'Arts'];

  // Tuition distribution across all 4 brackets plus ~10% unpublished fees
  const feeRoll = (seed >>> 9) % 20;
  let annualTuitionMin: number | null = null;
  let annualTuitionMax: number | null = null;
  let tuitionLabel = 'Fee schedule unpublished';

  if (feeRoll >= 2) {
    if (board === 'IB') {
      annualTuitionMin = 215000 + ((seed >>> 11) % 8) * 15000;
      annualTuitionMax = annualTuitionMin + 45000;
    } else if (feeRoll < 7) {
      annualTuitionMin = 22000 + ((seed >>> 11) % 6) * 4000;
      annualTuitionMax = annualTuitionMin + 10000;
    } else if (feeRoll < 13) {
      annualTuitionMin = 52000 + ((seed >>> 11) % 8) * 5000;
      annualTuitionMax = annualTuitionMin + 16000;
    } else if (feeRoll < 18) {
      annualTuitionMin = 104000 + ((seed >>> 11) % 10) * 8000;
      annualTuitionMax = annualTuitionMin + 24000;
    } else {
      annualTuitionMin = 205000 + ((seed >>> 11) % 7) * 18000;
      annualTuitionMax = annualTuitionMin + 38000;
    }
    tuitionLabel = `${formatInr(annualTuitionMin)} – ${formatInr(annualTuitionMax)} / yr`;
  }

  const admissionsOpenFor: Exclude<AdmissionClassOption, 'All classes'>[] =
    (seed >>> 13) % 5 === 0
      ? []
      : admissionClasses.filter((_, idx) => ((seed >>> (14 + idx)) & 1) === 1 || idx === 0);

  const genderTag: SchoolTypeTag =
    (seed >>> 19) % 10 === 0 ? 'Girls' : (seed >>> 19) % 10 === 1 ? 'Boys' : 'Co-ed';
  const boardingTag: SchoolTypeTag[] =
    (seed >>> 21) % 6 === 0
      ? ['Day school', 'Boarding']
      : (seed >>> 21) % 14 === 0
        ? ['Boarding']
        : ['Day school'];
  const schoolTypes: SchoolTypeTag[] = [genderTag, ...boardingTag];

  const facilities = {
    bus: ((seed >>> 22) & 1) === 1 || city === 'Guwahati',
    sports: ((seed >>> 23) & 3) !== 0,
    scienceLabs: hasSeniorSecondary || ((seed >>> 25) & 1) === 1,
    computerLabs: ((seed >>> 26) & 7) !== 0,
    accessibility: ((seed >>> 28) & 1) === 1,
  };

  const established = 1954 + ((seed >>> 4) % 68);
  const ratioNum = 12 + ((seed >>> 10) % 14);
  const img = CAMPUS_IMAGES[index % CAMPUS_IMAGES.length];
  const paddedRank = String(index + 1).padStart(4, '0');

  return {
    id: `assam-school-${paddedRank}`,
    name,
    locality,
    city,
    board,
    classesLabel: `${board} · ${classesRange}`,
    admissionClasses,
    medium,
    streams,
    annualTuitionMin,
    annualTuitionMax,
    tuitionLabel,
    admissionsOpenFor,
    schoolTypes,
    facilities,
    established,
    studentTeacherRatio: `${ratioNum}:1`,
    summary: `${board}-affiliated ${genderTag.toLowerCase()} campus in ${locality}, ${city} offering ${medium.toLowerCase()}-medium instruction with dedicated labs, library resources, and student mentoring.`,
    imageUrl: img,
    fallbackImageUrl: img,
    relevanceRank: index + 1,
  };
}

let cachedCatalog: School[] | null = null;
let cachedCatalogMap: Map<string, School> | null = null;

export function getAssamSchoolsCatalog(): School[] {
  if (!cachedCatalog) {
    const curated = ASSAM_SCHOOLS.map((school, idx) => ({
      ...school,
      relevanceRank: idx + 1,
    }));
    const generated: School[] = [];
    for (let i = curated.length; i < TOTAL_CATALOG_SIZE; i += 1) {
      generated.push(buildGeneratedSchool(i));
    }
    cachedCatalog = [...curated, ...generated];
    cachedCatalogMap = new Map(cachedCatalog.map((s) => [s.id, s]));
  }
  return cachedCatalog;
}

export function getSchoolFromCatalogById(id: string): School | null {
  getAssamSchoolsCatalog();
  return cachedCatalogMap?.get(id) ?? null;
}

export function getSchoolsFromCatalogByIds(ids: string[]): School[] {
  getAssamSchoolsCatalog();
  const result: School[] = [];
  for (const id of ids) {
    const match = cachedCatalogMap?.get(id);
    if (match) result.push(match);
  }
  return result;
}
