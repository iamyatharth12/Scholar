export type CityName = 'Guwahati' | 'Nagaon' | 'Tezpur' | 'Jorhat' | 'Dibrugarh';

export type BoardType = 'CBSE' | 'SEBA / AHSEC' | 'ICSE / ISC' | 'IB';

export type MediumType = 'English' | 'Assamese' | 'Hindi' | 'Bilingual';

export type StreamType = 'Science' | 'Commerce' | 'Arts';

export type TuitionBracket =
  | 'Under ₹50,000'
  | '₹50,000 – ₹1,00,000'
  | '₹1,00,000 – ₹2,00,000'
  | 'Above ₹2,00,000';

export type SchoolTypeTag = 'Co-ed' | 'Boys' | 'Girls' | 'Day school' | 'Boarding';

export type FacilityKey =
  | 'bus'
  | 'sports'
  | 'scienceLabs'
  | 'computerLabs'
  | 'accessibility';

export type AdmissionClassOption =
  | 'All classes'
  | 'Nursery'
  | 'Class 1'
  | 'Class 6'
  | 'Class 9'
  | 'Class 11'
  | 'Class 12';

export interface SchoolCardSummary {
  id: string;
  name: string;
  locality: string;
  city: CityName;
  board: BoardType;
  classesLabel: string;
  imageUrl: string;
  fallbackImageUrl: string;
}

export interface School extends SchoolCardSummary {
  admissionClasses: Exclude<AdmissionClassOption, 'All classes'>[];
  medium: MediumType;
  streams: StreamType[];
  annualTuitionMin: number | null;
  annualTuitionMax: number | null;
  tuitionLabel: string;
  admissionsOpenFor: Exclude<AdmissionClassOption, 'All classes'>[];
  schoolTypes: SchoolTypeTag[];
  facilities: Record<FacilityKey, boolean>;
  established: number;
  studentTeacherRatio: string;
  summary: string;
  relevanceRank: number;
}

export interface SchoolFilters {
  query: string;
  city: CityName | '';
  locality: string;
  boards: BoardType[];
  admissionClass: AdmissionClassOption;
  medium: MediumType | '';
  streams: StreamType[];
  tuitionBrackets: TuitionBracket[];
  includeUnpublishedFees: boolean;
  admissionsOpenOnly: boolean;
  schoolTypes: SchoolTypeTag[];
  facilities: FacilityKey[];
}

export type SortOption = 'relevance' | 'name' | 'city' | 'tuition-asc';

export type AppTab = 'discover' | 'compare' | 'saved';

export interface UserSession {
  name: string;
  email: string;
}
