// A school's exam results, in words.
//
// The build (src/home_school/results.py) gives a mainstream state school
//   results.ks2  the tests at the end of primary:
//                { year, expected, higher, reading, maths, history: [[year, expected], ...] }
//   results.ks4  GCSEs:
//                { year, pupils, attainment8, grade5, grade4, history: [[year, attainment8, grade5], ...],
//                  progress8?: { year, score, low, high } }
// and, for each stage, meta.results[stage] = { year, provisional, median: { ... } }, where the
// medians are London's middle school. Nothing here touches the page, so the tests can import it.

const pct = (v) => `${Math.round(v)}%`;
const score = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`;

export const STAGE_ORDER = ['ks2', 'ks4'];

/** A school's stages, youngest first: `[['ks2', figures], ...]`. */
export const stagesOf = (school) => STAGE_ORDER.filter((stage) => school.results?.[stage]).map((stage) => [stage, school.results[stage]]);

/**
 * The one figure to quote for each stage, for a table cell:
 * `[{ value: '77%', label: 'expected standard, 2025' }]`.
 */
export function resultHeadlines(school) {
  return stagesOf(school).map(([stage, r]) =>
    stage === 'ks2'
      ? { value: pct(r.expected), label: `expected standard, ${r.year}` }
      : { value: score(r.attainment8), label: `Attainment 8, ${r.year}` },
  );
}

/** The same in one line, for a section's summary. */
export function resultGist(school) {
  return stagesOf(school)
    .map(([stage, r]) => (stage === 'ks2' ? `${pct(r.expected)} at the expected standard` : `Attainment 8: ${score(r.attainment8)} · ${pct(r.grade5)} grade 5+`))
    .join(' · ');
}

/**
 * What to show about one stage on a school's page: a title, three tiles, where London's middle
 * school stands, earlier years and anything the reader should know before comparing.
 */
export function resultDetail(stage, r, about = {}) {
  const median = about.median || {};
  if (stage === 'ks2') {
    const scores = [r.reading, r.maths].filter((v) => v != null);
    return {
      title: `End of primary (key stage 2), ${r.year}`,
      tiles: [
        { label: 'Expected standard', value: pct(r.expected), sub: 'in reading, writing and maths' },
        { label: 'Higher standard', value: r.higher == null ? '–' : pct(r.higher), sub: 'in all three' },
        { label: 'Reading · maths', value: scores.length === 2 ? scores.map(score).join(' · ') : '–', sub: 'average score; 100 is the standard' },
      ],
      middle: median.expected == null ? '' : `London's middle state primary: ${pct(median.expected)} at the expected standard${median.higher == null ? '' : `, ${pct(median.higher)} at the higher one`}.`,
      trend: r.history?.length ? `Expected standard in earlier years: ${[...r.history].reverse().map(([year, v]) => `${pct(v)} (${year})`).join(', ')}.` : '',
      notes: [],
    };
  }
  const p8 = r.progress8;
  const third = p8
    ? { label: 'Progress 8', value: signed(p8.score), sub: p8.year === r.year ? 'against similar pupils' : `${p8.year}, the latest published` }
    : { label: 'Grade 4 or above', value: r.grade4 == null ? '–' : pct(r.grade4), sub: 'in English and maths' };
  const notes = [];
  if (about.provisional) notes.push('These are provisional figures; DfE revises them in the new year.');
  if (p8) {
    notes.push(
      `Progress 8 compares pupils' GCSEs with those of pupils across England who did as well at the end of primary: above 0 is more progress than average.${
        p8.year === r.year ? '' : ' DfE cannot work it out for the years since: those pupils missed their primary tests in the pandemic.'
      }`,
    );
  }
  return {
    title: `GCSEs (key stage 4), ${r.year}${about.provisional ? ', provisional' : ''}`,
    tiles: [
      { label: 'Attainment 8', value: score(r.attainment8), sub: 'average points over 8 subjects' },
      { label: 'Grade 5 or above', value: pct(r.grade5), sub: 'in English and maths' },
      third,
    ],
    middle:
      median.attainment8 == null
        ? ''
        : `London's middle state secondary: Attainment 8 of ${score(median.attainment8)}${median.grade5 == null ? '' : `, ${pct(median.grade5)} with grade 5 or above`}.`,
    trend: r.history?.length ? `Earlier years: ${[...r.history].reverse().map(([year, a8, g5]) => `${score(a8)} and ${pct(g5)} (${year})`).join(', ')}.` : '',
    notes,
  };
}
