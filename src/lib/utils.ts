import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

const MONTH_MAP: Record<string, number> = {
  jan: 1, januari: 1, january: 1,
  feb: 2, februari: 2, february: 2,
  mar: 3, maret: 3, march: 3,
  apr: 4, april: 4,
  may: 5, mei: 5,
  jun: 6, juni: 6, june: 6,
  jul: 7, juli: 7, july: 7,
  aug: 8, agu: 8, agustus: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, okt: 10, oktober: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, des: 12, desember: 12, december: 12,
};

interface YearScore {
  isPresent: number;
  endYear: number;
  endMonth: number;
  startYear: number;
}

function parseYearScore(yearStr?: string): YearScore {
  if (!yearStr) {
    return { isPresent: 0, endYear: 0, endMonth: 0, startYear: 0 };
  }

  const isPresent = /\b(present|sekarang|current|now)\b/i.test(yearStr) ? 1 : 0;
  const yearMatches = yearStr.match(/\b\d{4}\b/g);
  const years = yearMatches ? yearMatches.map(Number) : [];

  const currentYear = new Date().getFullYear();
  const endYear = isPresent
    ? Math.max(currentYear, ...years)
    : years.length > 0
      ? Math.max(...years)
      : 0;
  const startYear = years.length > 0 ? Math.min(...years) : 0;

  let endMonth = 0;
  if (!isPresent) {
    const tokens = yearStr.toLowerCase().match(/[a-z]+/g) ?? [];
    for (const token of tokens) {
      if (MONTH_MAP[token] !== undefined) {
        endMonth = MONTH_MAP[token];
      }
    }
  }

  return { isPresent, endYear, endMonth, startYear };
}

/**
 * Sorts items with a `year` string field from latest to oldest.
 */
export function sortByLatestYear<T extends { year?: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const scoreA = parseYearScore(a.year);
    const scoreB = parseYearScore(b.year);

    if (scoreB.isPresent !== scoreA.isPresent) return scoreB.isPresent - scoreA.isPresent;
    if (scoreB.endYear !== scoreA.endYear) return scoreB.endYear - scoreA.endYear;
    if (scoreB.endMonth !== scoreA.endMonth) return scoreB.endMonth - scoreA.endMonth;
    return scoreB.startYear - scoreA.startYear;
  });
}
