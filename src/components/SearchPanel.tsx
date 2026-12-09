import React, { useState } from 'react';
import { CityName } from '../types/school';

interface SearchPanelProps {
  query: string;
  city: CityName | '';
  onSearchSubmit: (query: string, city: CityName | '') => void;
  onSelectCityChip: (city: CityName) => void;
}

const ALL_CITIES: CityName[] = ['Guwahati', 'Nagaon', 'Tezpur', 'Jorhat', 'Dibrugarh'];
const DESKTOP_CITY_CHIPS: CityName[] = ['Guwahati', 'Nagaon', 'Tezpur'];

export const SearchPanel: React.FC<SearchPanelProps> = ({
  query,
  city,
  onSearchSubmit,
  onSelectCityChip,
}) => {
  const [draftQuery, setDraftQuery] = useState(query);
  const [draftCity, setDraftCity] = useState<CityName | ''>(city);

  React.useEffect(() => {
    setDraftQuery(query);
  }, [query]);

  React.useEffect(() => {
    setDraftCity(city);
  }, [city]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSearchSubmit(draftQuery, draftCity);
  };

  return (
    <div className="relative">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-x-6 -inset-y-4 rounded-[30px] bg-gradient-to-r from-[#8CB8FF]/25 via-[#A5C8FF]/20 to-[#7AA8FF]/25 blur-2xl"
      />
      <section
        aria-label="Search schools"
        className="relative scholr-glass-search rounded-[22px] p-3.5 md:p-4 flex flex-col gap-2.5 md:gap-3"
      >
        <form
          onSubmit={handleSubmit}
          className="flex flex-col md:grid md:grid-cols-12 gap-2.5 md:gap-3 md:items-center"
        >
          <label className="md:col-span-6 relative flex items-center w-full">
            <span className="sr-only">School name or locality</span>
            <span
              className="material-symbols-outlined absolute left-3 md:left-3.5 text-light-on-surface-variant text-[20px] pointer-events-none"
              aria-hidden="true"
            >
              search
            </span>
            <input
              type="search"
              value={draftQuery}
              onChange={(e) => {
                const next = e.target.value;
                setDraftQuery(next);
                onSearchSubmit(next, draftCity);
              }}
              placeholder="School name or locality"
              className="w-full pl-10 md:pl-11 pr-3 md:pr-gutter-md py-2.5 rounded-[14px] bg-white/75 backdrop-blur-sm border border-[#CBD8F0] text-light-on-surface font-body text-body-md placeholder:text-light-on-surface-variant focus:bg-white focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none"
            />
          </label>

          <div className="md:col-span-4">
            <label htmlFor="city-select" className="sr-only">
              Select city
            </label>
            <select
              id="city-select"
              value={draftCity}
              onChange={(e) => {
                const nextCity = e.target.value as CityName | '';
                setDraftCity(nextCity);
                onSearchSubmit(draftQuery, nextCity);
              }}
              className="w-full px-3.5 py-2.5 rounded-[14px] bg-white/75 backdrop-blur-sm border border-[#CBD8F0] text-light-on-surface font-body text-body-md focus:bg-white focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none"
            >
              <option value="">Select city</option>
              {ALL_CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center px-gutter-md py-2.5 rounded-[14px] bg-light-primary text-light-on-primary font-label text-label-lg shadow-[0_6px_16px_-4px_rgba(23,82,209,0.45)] hover:opacity-95 active:scale-[0.98] transition-[transform,opacity] duration-[120ms] ease-out"
            >
              <span>Search</span>
            </button>
          </div>
        </form>

        {/* City Shortcuts: 3 on desktop, scrollable 5 on mobile */}
        <div className="hidden md:flex items-center gap-2">
          {DESKTOP_CITY_CHIPS.map((c) => {
            const active = city === c;
            return (
              <button
                key={c}
                type="button"
                onClick={() => onSelectCityChip(c)}
                aria-pressed={active}
                className={`px-3.5 py-1 rounded-full font-label text-label-sm border backdrop-blur-sm transition-[transform,background-color,border-color] duration-150 active:scale-95 whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-mint-glass border-mint-border text-light-primary shadow-xs'
                    : 'bg-white/65 border-[#CBD8F0] text-light-on-surface hover:bg-mint-glass hover:border-mint-border'
                }`}
              >
                {c}
              </button>
            );
          })}
        </div>

        <div className="flex md:hidden items-center gap-2 overflow-x-auto no-scrollbar pt-0.5">
          {ALL_CITIES.map((c) => {
            const active = city === c;
            return (
              <button
                key={c}
                type="button"
                onClick={() => onSelectCityChip(c)}
                aria-pressed={active}
                className={`shrink-0 px-3.5 py-1 rounded-full font-label text-label-sm border backdrop-blur-sm transition-[transform,background-color,border-color] duration-150 active:scale-95 whitespace-nowrap ${
                  active
                    ? 'bg-mint-glass border-mint-border text-light-primary'
                    : 'bg-white/65 border-[#CBD8F0] text-light-on-surface'
                }`}
              >
                {c}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
