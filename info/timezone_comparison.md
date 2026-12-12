# Timezone Comparison & UTC Offset Analyzer

Tool: [timezone_comparison.html](../tools/timezone_comparison.html)

This page compares two timezone lists and shows UTC offset details.

## Supported functionality

- **Input**: paste or upload a baseline list and a target list, or load the browser's built-in (runtime) IANA list.
- **Matching**: by exact name or canonical IANA ID. Each entry is marked Matched, Extra, Missing or Invalid.
- **Offset details**: standard and DST UTC offsets, DST transition schedules, a live local clock, and `time.now` references.
- **Filters**: by UTC offset and by current offset state (fixed, standard active or DST active).
- **Timezone catalog**: IANA timezones; cities, states and countries; DST-observing zones; fixed-offset zones; and a flat list by continent.
- **Exports**: Excel (`.xlsx`, including an all-sheets workbook) and CSV. Timezone lists can be copied with or without offsets.
