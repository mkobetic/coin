import { dateToString } from "./utils";

export type DateRange = {
  start: Date;
  end: Date;
};

export type DateRangePreset = {
  id: string;
  label: string;
  range?: DateRange;
};

export const CUSTOM_PRESET_ID = "custom";
const RELATIVE_YEARS = [2, 3, 5, 10];
const MS_PER_DAY = 1000 * 60 * 60 * 24;

function startOfYear(year: number): Date {
  return new Date(year, 0, 1);
}

function endOfYear(year: number): Date {
  return new Date(year, 11, 31);
}

function endOfMonth(year: number, month: number): Date {
  return new Date(year, month + 1, 0);
}

function isFirstOfMonth(d: Date): boolean {
  return d.getDate() === 1;
}

function isLastOfMonth(d: Date): boolean {
  return d.getDate() === endOfMonth(d.getFullYear(), d.getMonth()).getDate();
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function addDays(d: Date, days: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
}

function daysBetween(start: Date, end: Date): number {
  const utcStart = Date.UTC(
    start.getFullYear(),
    start.getMonth(),
    start.getDate(),
  );
  const utcEnd = Date.UTC(end.getFullYear(), end.getMonth(), end.getDate());
  return Math.round((utcEnd - utcStart) / MS_PER_DAY);
}

export function buildDateRangePresets(
  minDate: Date,
  maxDate: Date,
): DateRangePreset[] {
  const presets: DateRangePreset[] = [
    {
      id: "all",
      label: "All",
      range: { start: new Date(minDate), end: new Date(maxDate) },
    },
  ];

  const firstYear = minDate.getFullYear();
  const lastYear = maxDate.getFullYear();
  const totalYears = lastYear - firstYear + 1;

  for (const years of RELATIVE_YEARS) {
    if (totalYears > years) {
      presets.push({
        id: `last-${years}y`,
        label: `Last ${years}Y`,
        range: {
          start: startOfYear(lastYear - years + 1),
          end: new Date(maxDate),
        },
      });
    }
  }

  if (totalYears > 1) {
    for (let y = lastYear; y >= firstYear; y--) {
      presets.push({
        id: `year-${y}`,
        label: String(y),
        range: {
          start: startOfYear(y),
          end: endOfYear(y),
        },
      });
    }
  }

  presets.push({ id: CUSTOM_PRESET_ID, label: "Custom" });
  return presets;
}

export function matchDateRangePreset(
  start: Date,
  end: Date,
  presets: DateRangePreset[],
): string {
  for (const preset of presets) {
    if (
      preset.range &&
      sameDay(start, preset.range.start) &&
      sameDay(end, preset.range.end)
    ) {
      return preset.id;
    }
  }
  return CUSTOM_PRESET_ID;
}

export function canStepDateRange(
  start: Date,
  end: Date,
  minDate: Date,
  maxDate: Date,
  direction: -1 | 1,
): boolean {
  if (direction < 0) return daysBetween(minDate, start) > 0;
  return daysBetween(end, maxDate) > 0;
}

export function stepDateRange(
  start: Date,
  end: Date,
  minDate: Date,
  maxDate: Date,
  direction: -1 | 1,
): DateRange {
  if (!canStepDateRange(start, end, minDate, maxDate, direction)) {
    return { start: new Date(start), end: new Date(end) };
  }

  const isFullYears =
    start.getMonth() === 0 &&
    start.getDate() === 1 &&
    end.getMonth() === 11 &&
    end.getDate() === 31;

  if (isFullYears) {
    const spanYears = end.getFullYear() - start.getFullYear() + 1;
    let newStartYear = start.getFullYear() + direction * spanYears;
    let newEndYear = end.getFullYear() + direction * spanYears;
    const minYear = minDate.getFullYear();
    const maxYear = maxDate.getFullYear();
    if (newStartYear < minYear) {
      newStartYear = minYear;
      newEndYear = Math.min(minYear + spanYears - 1, maxYear);
    } else if (newEndYear > maxYear) {
      newEndYear = maxYear;
      newStartYear = Math.max(maxYear - spanYears + 1, minYear);
    }
    return {
      start: startOfYear(newStartYear),
      end: endOfYear(newEndYear),
    };
  }

  if (isFirstOfMonth(start) && isLastOfMonth(end)) {
    const startMonthIdx = start.getFullYear() * 12 + start.getMonth();
    const endMonthIdx = end.getFullYear() * 12 + end.getMonth();
    const spanMonths = endMonthIdx - startMonthIdx + 1;
    const minMonthIdx = minDate.getFullYear() * 12 + minDate.getMonth();
    const maxMonthIdx = maxDate.getFullYear() * 12 + maxDate.getMonth();

    let newStartIdx = startMonthIdx + direction * spanMonths;
    let newEndIdx = endMonthIdx + direction * spanMonths;
    if (newStartIdx < minMonthIdx) {
      newStartIdx = minMonthIdx;
      newEndIdx = Math.min(minMonthIdx + spanMonths - 1, maxMonthIdx);
    } else if (newEndIdx > maxMonthIdx) {
      newEndIdx = maxMonthIdx;
      newStartIdx = Math.max(maxMonthIdx - spanMonths + 1, minMonthIdx);
    }
    const sYear = Math.floor(newStartIdx / 12);
    const sMonth = newStartIdx % 12;
    const eYear = Math.floor(newEndIdx / 12);
    const eMonth = newEndIdx % 12;
    return {
      start: new Date(sYear, sMonth, 1),
      end: endOfMonth(eYear, eMonth),
    };
  }

  const spanDays = Math.max(daysBetween(start, end) + 1, 1);
  let newStart = addDays(start, direction * spanDays);
  let newEnd = addDays(end, direction * spanDays);
  if (newStart < minDate) {
    newStart = new Date(minDate);
    newEnd = addDays(minDate, spanDays - 1);
    if (newEnd > maxDate) newEnd = new Date(maxDate);
  } else if (newEnd > maxDate) {
    newEnd = new Date(maxDate);
    newStart = addDays(maxDate, -(spanDays - 1));
    if (newStart < minDate) newStart = new Date(minDate);
  }
  return { start: newStart, end: newEnd };
}

export function formatRangeTooltip(
  direction: -1 | 1,
  start: Date,
  end: Date,
  minDate: Date,
  maxDate: Date,
): string {
  if (!canStepDateRange(start, end, minDate, maxDate, direction)) {
    return direction < 0 ? "At earliest date" : "At latest date";
  }
  const target = stepDateRange(start, end, minDate, maxDate, direction);
  return `${direction < 0 ? "Previous" : "Next"}: ${dateToString(target.start)} to ${dateToString(target.end)}`;
}
