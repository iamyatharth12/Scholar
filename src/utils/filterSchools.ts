import type {
  School,
  SchoolFilters,
  SortOption,
  TuitionBracket,
} from '../types/school.ts';

export const DEFAULT_FILTERS: SchoolFilters = {
  query: '',
  city: '',
  locality: '',
  boards: [],
  admissionClass: 'All classes',
  medium: '',
  streams: [],
  tuitionBrackets: [],
  includeUnpublishedFees: true,
  admissionsOpenOnly: false,
  schoolTypes: [],
  facilities: [],
};

function matchesTuitionBracket(school: School, bracket: TuitionBracket): boolean {
  if (school.annualTuitionMin === null || school.annualTuitionMax === null) {
    return false;
  }
  const avg = (school.annualTuitionMin + school.annualTuitionMax) / 2;
  switch (bracket) {
    case 'Under ₹50,000':
      return avg < 50000;
    case '₹50,000 – ₹1,00,000':
      return avg >= 50000 && avg <= 100000;
    case '₹1,00,000 – ₹2,00,000':
      return avg > 100000 && avg <= 200000;
    case 'Above ₹2,00,000':
      return avg > 200000;
  }
}

export function filterSchools(schools: School[], filters: SchoolFilters): School[] {
  const q = filters.query.trim().toLowerCase();
  const loc = filters.locality.trim().toLowerCase();

  return schools.filter((school) => {
    if (q) {
      const haystack = `${school.name} ${school.locality} ${school.city} ${school.board}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    if (filters.city && school.city !== filters.city) {
      return false;
    }

    if (loc) {
      const locMatch =
        school.locality.toLowerCase().includes(loc) ||
        school.city.toLowerCase().includes(loc);
      if (!locMatch) return false;
    }

    if (filters.boards.length > 0 && !filters.boards.includes(school.board)) {
      return false;
    }

    if (
      filters.admissionClass !== 'All classes' &&
      !school.admissionClasses.includes(filters.admissionClass)
    ) {
      return false;
    }

    if (filters.medium && school.medium !== filters.medium) {
      return false;
    }

    if (
      (filters.admissionClass === 'Class 11' || filters.admissionClass === 'Class 12') &&
      filters.streams.length > 0
    ) {
      const hasAnyStream = filters.streams.some((s) => school.streams.includes(s));
      if (!hasAnyStream) return false;
    }

    if (filters.tuitionBrackets.length > 0) {
      if (school.annualTuitionMin === null) {
        if (!filters.includeUnpublishedFees) return false;
      } else {
        const matchesAnyBracket = filters.tuitionBrackets.some((b) =>
          matchesTuitionBracket(school, b),
        );
        if (!matchesAnyBracket) return false;
      }
    } else if (!filters.includeUnpublishedFees && school.annualTuitionMin === null) {
      return false;
    }

    if (filters.admissionsOpenOnly) {
      if (filters.admissionClass !== 'All classes') {
        if (!school.admissionsOpenFor.includes(filters.admissionClass)) {
          return false;
        }
      } else if (school.admissionsOpenFor.length === 0) {
        return false;
      }
    }

    if (filters.schoolTypes.length > 0) {
      const hasAnyType = filters.schoolTypes.some((t) =>
        school.schoolTypes.includes(t),
      );
      if (!hasAnyType) return false;
    }

    if (filters.facilities.length > 0) {
      const hasAllFacilities = filters.facilities.every(
        (f) => school.facilities[f],
      );
      if (!hasAllFacilities) return false;
    }

    return true;
  });
}

export function sortSchools(schools: School[], sortBy: SortOption): School[] {
  const copy = [...schools];
  switch (sortBy) {
    case 'name':
      return copy.sort((a, b) => a.name.localeCompare(b.name));
    case 'city':
      return copy.sort(
        (a, b) => a.city.localeCompare(b.city) || a.name.localeCompare(b.name),
      );
    case 'tuition-asc':
      return copy.sort((a, b) => {
        const aVal = a.annualTuitionMin ?? Number.MAX_SAFE_INTEGER;
        const bVal = b.annualTuitionMin ?? Number.MAX_SAFE_INTEGER;
        return aVal - bVal || a.relevanceRank - b.relevanceRank;
      });
    case 'relevance':
    default:
      return copy.sort((a, b) => a.relevanceRank - b.relevanceRank);
  }
}

export interface ActiveFilterChip {
  id: string;
  label: string;
  onRemove: (prev: SchoolFilters) => SchoolFilters;
}

export function getActiveFilterChips(filters: SchoolFilters): ActiveFilterChip[] {
  const chips: ActiveFilterChip[] = [];

  if (filters.city) {
    chips.push({
      id: `city-${filters.city}`,
      label: filters.city,
      onRemove: (prev) => ({ ...prev, city: '' }),
    });
  }

  if (filters.locality.trim()) {
    chips.push({
      id: `locality-${filters.locality}`,
      label: filters.locality.trim(),
      onRemove: (prev) => ({ ...prev, locality: '' }),
    });
  }

  filters.boards.forEach((board) => {
    chips.push({
      id: `board-${board}`,
      label: board,
      onRemove: (prev) => ({
        ...prev,
        boards: prev.boards.filter((b) => b !== board),
      }),
    });
  });

  if (filters.admissionClass !== 'All classes') {
    chips.push({
      id: `class-${filters.admissionClass}`,
      label: filters.admissionClass,
      onRemove: (prev) => ({ ...prev, admissionClass: 'All classes', streams: [] }),
    });
  }

  if (filters.medium) {
    chips.push({
      id: `medium-${filters.medium}`,
      label: `${filters.medium} medium`,
      onRemove: (prev) => ({ ...prev, medium: '' }),
    });
  }

  filters.streams.forEach((stream) => {
    chips.push({
      id: `stream-${stream}`,
      label: stream,
      onRemove: (prev) => ({
        ...prev,
        streams: prev.streams.filter((s) => s !== stream),
      }),
    });
  });

  filters.tuitionBrackets.forEach((bracket) => {
    chips.push({
      id: `tuition-${bracket}`,
      label: bracket,
      onRemove: (prev) => ({
        ...prev,
        tuitionBrackets: prev.tuitionBrackets.filter((b) => b !== bracket),
      }),
    });
  });

  if (!filters.includeUnpublishedFees) {
    chips.push({
      id: 'exclude-unpublished',
      label: 'Published fees only',
      onRemove: (prev) => ({ ...prev, includeUnpublishedFees: true }),
    });
  }

  if (filters.admissionsOpenOnly) {
    chips.push({
      id: 'admissions-open',
      label:
        filters.admissionClass !== 'All classes'
          ? `Open for ${filters.admissionClass}`
          : 'Admissions open',
      onRemove: (prev) => ({ ...prev, admissionsOpenOnly: false }),
    });
  }

  filters.schoolTypes.forEach((type) => {
    chips.push({
      id: `type-${type}`,
      label: type,
      onRemove: (prev) => ({
        ...prev,
        schoolTypes: prev.schoolTypes.filter((t) => t !== type),
      }),
    });
  });

  const facilityLabels: Record<string, string> = {
    bus: 'Bus transport',
    sports: 'Sports',
    scienceLabs: 'Science labs',
    computerLabs: 'Computer labs',
    accessibility: 'Accessibility features',
  };

  filters.facilities.forEach((fac) => {
    chips.push({
      id: `facility-${fac}`,
      label: facilityLabels[fac] || fac,
      onRemove: (prev) => ({
        ...prev,
        facilities: prev.facilities.filter((f) => f !== fac),
      }),
    });
  });

  return chips;
}
