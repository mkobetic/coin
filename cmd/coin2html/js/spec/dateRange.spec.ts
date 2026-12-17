import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildDateRangePresets,
  CUSTOM_PRESET_ID,
  canStepDateRange,
  formatRangeTooltip,
  matchDateRangePreset,
  stepDateRange,
} from "../src/dateRange";
import { dateToString, parseDate } from "../src/utils";

describe("dateRange presets", () => {
  it("single-year journal exposes only All and Custom", () => {
    const presets = buildDateRangePresets(
      parseDate("2024-01-01"),
      parseDate("2024-12-31"),
    );
    assert.deepEqual(
      presets.map((p) => p.id),
      ["all", CUSTOM_PRESET_ID],
    );
  });

  it("multi-year journal includes applicable relative windows and years descending", () => {
    const presets = buildDateRangePresets(
      parseDate("2018-01-01"),
      parseDate("2024-12-31"),
    );
    assert.deepEqual(
      presets.map((p) => [p.id, p.label]),
      [
        ["all", "All"],
        ["last-2y", "Last 2Y"],
        ["last-3y", "Last 3Y"],
        ["last-5y", "Last 5Y"],
        ["year-2024", "2024"],
        ["year-2023", "2023"],
        ["year-2022", "2022"],
        ["year-2021", "2021"],
        ["year-2020", "2020"],
        ["year-2019", "2019"],
        ["year-2018", "2018"],
        [CUSTOM_PRESET_ID, "Custom"],
      ],
    );

    const last3 = presets.find((p) => p.id === "last-3y");
    assert.ok(last3?.range);
    assert.equal(dateToString(last3.range.start), "2022-01-01");
    assert.equal(dateToString(last3.range.end), "2024-12-31");

    const y2020 = presets.find((p) => p.id === "year-2020");
    assert.ok(y2020?.range);
    assert.equal(dateToString(y2020.range.start), "2020-01-01");
    assert.equal(dateToString(y2020.range.end), "2020-12-31");
  });

  it("includes Last 10Y when journal spans more than 10 years", () => {
    const presets = buildDateRangePresets(
      parseDate("2010-01-01"),
      parseDate("2024-12-31"),
    );
    const last10 = presets.find((p) => p.id === "last-10y");
    assert.ok(last10?.range);
    assert.equal(dateToString(last10.range.start), "2015-01-01");
    assert.equal(dateToString(last10.range.end), "2024-12-31");
  });

  it("matchDateRangePreset identifies exact preset or custom", () => {
    const presets = buildDateRangePresets(
      parseDate("2020-01-01"),
      parseDate("2024-12-31"),
    );
    assert.equal(
      matchDateRangePreset(
        parseDate("2020-01-01"),
        parseDate("2024-12-31"),
        presets,
      ),
      "all",
    );
    assert.equal(
      matchDateRangePreset(
        parseDate("2022-01-01"),
        parseDate("2024-12-31"),
        presets,
      ),
      "last-3y",
    );
    assert.equal(
      matchDateRangePreset(
        parseDate("2021-01-01"),
        parseDate("2021-12-31"),
        presets,
      ),
      "year-2021",
    );
    assert.equal(
      matchDateRangePreset(
        parseDate("2021-03-01"),
        parseDate("2021-09-30"),
        presets,
      ),
      CUSTOM_PRESET_ID,
    );
  });
});

describe("dateRange stepping", () => {
  const min = parseDate("2018-01-01");
  const max = parseDate("2024-12-31");

  it("canStepDateRange checks journal boundaries", () => {
    assert.equal(canStepDateRange(min, max, min, max, -1), false);
    assert.equal(canStepDateRange(min, max, min, max, 1), false);
    assert.equal(
      canStepDateRange(
        parseDate("2018-01-01"),
        parseDate("2018-12-31"),
        min,
        max,
        -1,
      ),
      false,
    );
    assert.equal(
      canStepDateRange(
        parseDate("2018-01-01"),
        parseDate("2018-12-31"),
        min,
        max,
        1,
      ),
      true,
    );
    assert.equal(
      canStepDateRange(
        parseDate("2024-01-01"),
        parseDate("2024-12-31"),
        min,
        max,
        1,
      ),
      false,
    );
    assert.equal(
      canStepDateRange(
        parseDate("2024-01-01"),
        parseDate("2024-12-31"),
        min,
        max,
        -1,
      ),
      true,
    );
  });

  it("steps single calendar years backward and forward", () => {
    const prev = stepDateRange(
      parseDate("2024-01-01"),
      parseDate("2024-12-31"),
      min,
      max,
      -1,
    );
    assert.equal(dateToString(prev.start), "2023-01-01");
    assert.equal(dateToString(prev.end), "2023-12-31");

    const next = stepDateRange(prev.start, prev.end, min, max, 1);
    assert.equal(dateToString(next.start), "2024-01-01");
    assert.equal(dateToString(next.end), "2024-12-31");
  });

  it("steps multi-year windows and preserves span when clamping to bounds", () => {
    // 2022-2024 (3Y) -> 2019-2021 (3Y) -> clamped to 2018-2020 (3Y)
    const step1 = stepDateRange(
      parseDate("2022-01-01"),
      parseDate("2024-12-31"),
      min,
      max,
      -1,
    );
    assert.equal(dateToString(step1.start), "2019-01-01");
    assert.equal(dateToString(step1.end), "2021-12-31");

    const step2 = stepDateRange(step1.start, step1.end, min, max, -1);
    assert.equal(dateToString(step2.start), "2018-01-01");
    assert.equal(dateToString(step2.end), "2020-12-31");

    // Stepping forward from 2021-2023 (3Y) clamps cleanly to 2022-2024 (3Y)
    const fwd = stepDateRange(
      parseDate("2021-01-01"),
      parseDate("2023-12-31"),
      min,
      max,
      1,
    );
    assert.equal(dateToString(fwd.start), "2022-01-01");
    assert.equal(dateToString(fwd.end), "2024-12-31");
  });

  it("steps calendar months and quarters preserving month-end boundaries", () => {
    // Leap-year February -> March
    const mar = stepDateRange(
      parseDate("2024-02-01"),
      parseDate("2024-02-29"),
      min,
      max,
      1,
    );
    assert.equal(dateToString(mar.start), "2024-03-01");
    assert.equal(dateToString(mar.end), "2024-03-31");

    // Q1 2024 -> Q4 2023
    const q4 = stepDateRange(
      parseDate("2024-01-01"),
      parseDate("2024-03-31"),
      min,
      max,
      -1,
    );
    assert.equal(dateToString(q4.start), "2023-10-01");
    assert.equal(dateToString(q4.end), "2023-12-31");
  });

  it("steps arbitrary custom day ranges and clamps to bounds", () => {
    // 7-day range: 2024-03-10..2024-03-16 -> 2024-03-17..2024-03-23
    const next = stepDateRange(
      parseDate("2024-03-10"),
      parseDate("2024-03-16"),
      min,
      max,
      1,
    );
    assert.equal(dateToString(next.start), "2024-03-17");
    assert.equal(dateToString(next.end), "2024-03-23");

    // Near end of journal clamps while preserving 7-day span
    const clamped = stepDateRange(
      parseDate("2024-12-22"),
      parseDate("2024-12-28"),
      min,
      max,
      1,
    );
    assert.equal(dateToString(clamped.start), "2024-12-25");
    assert.equal(dateToString(clamped.end), "2024-12-31");
  });

  it("formatRangeTooltip previews target range or bound message", () => {
    assert.equal(
      formatRangeTooltip(
        -1,
        parseDate("2024-01-01"),
        parseDate("2024-12-31"),
        min,
        max,
      ),
      "Previous: 2023-01-01 to 2023-12-31",
    );
    assert.equal(
      formatRangeTooltip(
        1,
        parseDate("2024-01-01"),
        parseDate("2024-12-31"),
        min,
        max,
      ),
      "At latest date",
    );
    assert.equal(
      formatRangeTooltip(-1, min, max, min, max),
      "At earliest date",
    );
  });
});
