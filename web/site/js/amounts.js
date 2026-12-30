// Amounts: durations, batch scaling and unit conversion. Ported from Durations.kt, IngredientScaler.kt and
// UnitConverter.kt in the Android app. Same rules, same rounding; tests/logic.js holds the same tests.

// ---------------------------------------------------------------- Durations

const ISO = /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i;

/** "PT1H30M" becomes "1 hr 30 min". Text that already reads well is passed through. */
export function humanizeDuration(raw) {
  const text = (raw ?? "").trim();
  if (!text) return null;
  const iso = ISO.exec(text);
  if (!iso) return /\d/.test(text) && text.length <= 40 ? text : null;
  const [d, h, m, s] = iso.slice(1).map((part) => Number(part ?? 0));
  const minutes = Math.round(d * 1440 + h * 60 + m + s / 60);
  if (minutes <= 0) return null;
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  return [days && (days === 1 ? "1 day" : `${days} days`), hours && `${hours} hr`, minutes % 60 && `${minutes % 60} min`].filter(Boolean).join(" ");
}

// ------------------------------------------------------------------ Scaling

const VULGAR = { "½": 1 / 2, "⅓": 1 / 3, "⅔": 2 / 3, "¼": 1 / 4, "¾": 3 / 4, "⅕": 1 / 5, "⅖": 2 / 5, "⅗": 3 / 5, "⅘": 4 / 5, "⅙": 1 / 6, "⅚": 5 / 6, "⅛": 1 / 8, "⅜": 3 / 8, "⅝": 5 / 8, "⅞": 7 / 8 };
const GLYPHS = Object.keys(VULGAR).join("");
// A comma only counts as a decimal mark for 1 or 2 digits, so "1,000 g" is left alone.
const NUMBER = String.raw`(?:\d+\s+\d+\s*/\s*\d+|\d+\s*/\s*\d+|\d+(?:\.\d+|,\d{1,2}(?!\d))?\s*[${GLYPHS}]?|[${GLYPHS}])`;
const LEADING = new RegExp(String.raw`^\s*(${NUMBER})(?:\s*(?:-|–|—|to)\s*(${NUMBER}))?(?=\s|$|[a-zA-Z(])`);
const MIXED = /^(\d+)\s+(\d+)\s*\/\s*(\d+)$/;
const FRACTION = /^(\d+)\s*\/\s*(\d+)$/;
const DECIMAL = new RegExp(String.raw`^(\d+(?:\.\d+)?)\s*([${GLYPHS}])?$`);

// Fractions cooks measure with.
const NICE = [[0, ""], [1 / 8, "⅛"], [1 / 4, "¼"], [1 / 3, "⅓"], [3 / 8, "⅜"], [1 / 2, "½"], [5 / 8, "⅝"], [2 / 3, "⅔"], [3 / 4, "¾"], [7 / 8, "⅞"], [1, ""]];

/** "1½ cups flour" becomes {quantity: "1½", rest: "cups flour"}. */
export function splitQuantity(line) {
  const match = LEADING.exec(line);
  return match ? { quantity: match[0].trim(), rest: line.slice(match[0].length).trim() } : { quantity: "", rest: line.trim() };
}

/** Scales only the leading amount, so "1 (14 oz) can" keeps its 14 oz. */
export function scaleIngredient(line, factor) {
  const match = factor === 1 ? null : LEADING.exec(line);
  const first = match && parseAmount(match[1]);
  if (first == null) return line;
  const decimal = /[.,]/.test(match[0]);
  const second = match[2] ? parseAmount(match[2]) : null;
  const amount = formatAmount(first * factor, decimal) + (second == null ? "" : `–${formatAmount(second * factor, decimal)}`);
  const rest = line.slice(match[0].length);
  return amount + (rest && !/^\s/.test(rest) ? " " : "") + rest;
}

/** "Serves 4" twice over becomes "Serves 8". */
export function scaleServings(servings, factor) {
  if (factor === 1) return servings;
  return servings.replace(/\d+(?:\.\d+)?/, (number) => {
    const value = Number(number) * factor;
    return Number.isInteger(value) ? String(value) : formatAmount(value, false);
  });
}

function parseAmount(token) {
  const text = token.trim().replace(",", ".");
  if (text in VULGAR) return VULGAR[text];
  let match;
  if ((match = MIXED.exec(text))) return Number(match[3]) === 0 ? null : Number(match[1]) + match[2] / match[3];
  if ((match = FRACTION.exec(text))) return Number(match[2]) === 0 ? null : match[1] / match[2];
  if ((match = DECIMAL.exec(text))) return Number(match[1]) + (VULGAR[match[2]] ?? 0);
  return null;
}

function formatAmount(value, decimal) {
  return decimal ? plain(value) : fraction(value, NICE);
}

/** The nearest whole and fraction. A real amount is never rounded down to nothing. */
function fraction(value, steps) {
  let whole = Math.floor(value);
  const rest = value - whole;
  let best = steps[0];
  for (const step of steps) if (Math.abs(step[0] - rest) < Math.abs(best[0] - rest)) best = step;
  if (best[0] === 1) whole += 1;
  if (whole === 0) return best[1] || steps[1][1];
  return `${whole}${best[1]}`;
}

const plain = (value) => String(Math.round(value * 100) / 100);

// -------------------------------------------------------------------- Units

/** Units as offered in the app. */
export const UNIT_SYSTEMS = { original: "Original", us: "US", metric: "Metric" };

const unit = (kind, family, base, singular, plural, pattern) => ({ kind, family, base, singular, plural, pattern, whole: new RegExp(`^(?:${pattern})$`, "i") });
// base is ml for volume and g for weight.
const UNITS = [
  unit("volume", "us", 29.5735, "fl oz", "fl oz", String.raw`fl\.?\s*oz\.?|fluid\s+ounces?`),
  unit("volume", "both", 14.7868, "tbsp", "tbsp", String.raw`tablespoons?|tbsps?\.?|tbs\.?|tbl\.?`),
  unit("volume", "both", 4.92892, "tsp", "tsp", String.raw`teaspoons?|tsps?\.?`),
  // The US labeling cup (240 ml), which is what recipe sites use when they give both.
  unit("volume", "us", 240, "cup", "cups", "cups?"),
  unit("volume", "us", 473.176, "pint", "pints", String.raw`pints?|pts?\.?`),
  unit("volume", "us", 946.353, "qt", "qt", String.raw`quarts?|qts?\.?`),
  unit("volume", "us", 3785.41, "gal", "gal", String.raw`gallons?|gal\.?`),
  unit("volume", "metric", 1, "ml", "ml", "millilit(?:er|re)s?|mls?"),
  unit("volume", "metric", 100, "dl", "dl", "decilit(?:er|re)s?|dl"),
  unit("volume", "metric", 1000, "l", "l", "lit(?:er|re)s?|l"),
  unit("mass", "us", 453.592, "lb", "lb", String.raw`pounds?|lbs?\.?`),
  unit("mass", "us", 28.3495, "oz", "oz", String.raw`ounces?|oz\.?`),
  unit("mass", "metric", 1000, "kg", "kg", "kilograms?|kilos?|kgs?"),
  unit("mass", "metric", 1, "g", "g", String.raw`grams?|gr\.?|g`),
];
const U = Object.fromEntries(UNITS.map((u) => [u.singular, u]));
const MEASURE = new RegExp(String.raw`(?<![\w.])(${NUMBER})(?:\s*(?:-|–|—|to)\s*(${NUMBER}))?\s*-?\s*(${UNITS.map((u) => u.pattern).join("|")})(?![A-Za-z])`, "gi");
const fits = (u, system) => u.family === "both" || u.family === system;

/** Scales an ingredient line and rewrites its measurements into the chosen units. */
export function convertIngredient(line, factor, system) {
  const measures = findMeasures(line);
  const leads = measures.length > 0 && !line.slice(0, measures[0].start).trim();
  if (leads) return rewrite(line, measures, factor, system, gramsPerCup(line));
  // A bare count ("2 eggs", "1 (14 oz) can") is scaled first; any package size stays as it is.
  const scaled = scaleIngredient(line, factor);
  return rewrite(scaled, findMeasures(scaled), 1, system);
}

/** Rewrites measurements and oven temperatures in steps and notes. Nothing is scaled. */
export function convertText(text, system) {
  return system === "original" ? text : temperatures(rewrite(text, findMeasures(text), 1, system), system);
}

function findMeasures(text) {
  const found = [];
  for (const match of text.matchAll(MEASURE)) {
    const low = parseAmount(match[1]);
    const which = UNITS.find((u) => u.whole.test(match[3]));
    if (low == null || !which) continue;
    found.push({ start: match.index, end: match.index + match[0].length, text: match[0], low, high: match[2] ? parseAmount(match[2]) : null, unit: which, decimal: /[.,]/.test(match[1] + (match[2] ?? "")) });
  }
  return found;
}

function rewrite(text, measures, factor, system, perCup = null) {
  if (!measures.length || (factor === 1 && system === "original")) return text;
  const edits = [];
  for (let i = 0; i < measures.length; i++) {
    const m = measures[i];
    // Only the leading amount, and the same amount stated a second way, is multiplied by the batch.
    const leading = i === 0 && !text.slice(0, m.start).trim();
    const by = leading ? factor : 1;
    const density = leading ? perCup : null;
    const next = measures[i + 1];
    const pairEnd = next ? equivalentEnd(text, m, next) : null;
    if (pairEnd == null) edits.push([m.start, m.end, render(m, by, system, false, density)]);
    else {
      if (system === "original") edits.push([m.start, m.end, render(m, by, system)], [next.start, next.end, render(next, by, system)]);
      else edits.push([m.start, pairEnd, render(fits(next.unit, system) && !fits(m.unit, system) ? next : m, by, system, true, density)]);
      i++;
    }
  }
  return apply(text, edits);
}

function apply(text, edits) {
  for (const [start, end, replacement] of edits.reverse()) text = text.slice(0, start) + replacement + text.slice(end);
  return text;
}

/** "1 cup (240 ml)" or "1 cup / 240 ml" is one amount stated twice. Returns where the pair ends, or null. */
function equivalentEnd(text, a, b) {
  const between = text.slice(a.end, b.start);
  if (/^\s*\/\s*$/.test(between)) return b.end;
  const close = /^\s*\(\s*$/.test(between) && /^\s*\)/.exec(text.slice(b.end));
  return close ? b.end + close[0].length : null;
}

function render(m, factor, system, normalize = false, perCup = null) {
  const keep = system === "original" || fits(m.unit, system);
  if (factor === 1 && keep && !normalize) return m.text;
  const low = m.low * factor;
  const high = m.high == null ? null : m.high * factor;
  if (keep) return named(m.unit, range(low, high, (v) => formatAmount(v, m.decimal)));
  // Metric cooks weigh dry goods, so cups of flour, sugar or butter become grams.
  if (system === "metric" && perCup != null && m.unit === U.cup) return convert(low * perCup, high == null ? null : high * perCup, "mass", system);
  return convert(low * m.unit.base, high == null ? null : high * m.unit.base, m.unit.kind, system);
}

// Standard cup weights from King Arthur Baking's ingredient chart.
const CUP_WEIGHTS = [
  [/almond (?:flour|meal)/i, 96], [/whole[- ]wheat flour/i, 113], [/\bflour\b/i, 120], [/powdered sugar|confectioners'?s? sugar|icing sugar/i, 113],
  [/brown sugar/i, 213], [/\bsugar\b(?! snap)/i, 198], [/peanut butter/i, 270], [/\bbutter\b(?! ?beans?)/i, 227], [/cocoa/i, 84], [/\boats\b/i, 89],
  [/chocolate chips/i, 170], [/\brice\b(?! vinegar| wine)/i, 198], [/cornmeal/i, 138],
];
const gramsPerCup = (line) => CUP_WEIGHTS.find(([name]) => name.test(line))?.[1] ?? null;

const QUARTERS = [[0, ""], [0.25, "¼"], [0.5, "½"], [0.75, "¾"], [1, ""]];
const HALVES = [[0, ""], [0.5, "½"], [1, ""]];
const TSP_STEPS = [[0, ""], [0.125, "⅛"], [0.25, "¼"], [0.5, "½"], [0.75, "¾"], [1, ""]];
const CUP_STEPS = [[0, ""], [0.25, "¼"], [1 / 3, "⅓"], [0.5, "½"], [2 / 3, "⅔"], [0.75, "¾"], [1, ""]];

function convert(base, baseHigh, kind, system) {
  let to;
  let format;
  if (system === "metric") {
    const big = base >= 1000;
    to = kind === "volume" ? (big ? U.l : U.ml) : big ? U.kg : U.g;
    format = big ? (v) => plain(roundTo(v, kind === "volume" ? 0.1 : 0.05)) : (v) => plain(roundMetric(v));
  } else if (kind === "volume") {
    if (base < 14.2) [to, format] = [U.tsp, (v) => fraction(v, TSP_STEPS)];
    else if (base < 59) [to, format] = [U.tbsp, (v) => fraction(v, HALVES)];
    else if (base < 1890) [to, format] = [U.cup, (v) => fraction(v, CUP_STEPS)];
    else [to, format] = [U.qt, (v) => fraction(v, QUARTERS)];
  } else if (base < 0.95 * U.lb.base) [to, format] = [U.oz, (v) => fraction(v, v < 2 ? QUARTERS : HALVES)];
  else [to, format] = [U.lb, (v) => fraction(v, QUARTERS)];
  return named(to, range(base / to.base, baseHigh == null ? null : baseHigh / to.base, format));
}

function range(low, high, format) {
  const a = format(low);
  const b = high == null ? a : format(high);
  return a === b ? a : `${a}–${b}`;
}

/** Singular for "1" and plain fractions ("½ cup"). A range goes by its top end. */
function named(u, amount) {
  const top = amount.slice(amount.indexOf("–") + 1);
  return `${amount} ${top === "1" || [...top].every((c) => GLYPHS.includes(c)) ? u.singular : u.plural}`;
}

const roundTo = (value, step) => Math.round(value / step) * step;
const roundMetric = (v) => (v < 20 ? Math.max(1, Math.round(v)) : roundTo(v, v < 100 ? 5 : 10));

// ------------------------------------------------------------- Temperatures

const TEMPERATURE = /(?<![\d.])(\d{2,3})\s*(?:°|º|degrees?\s+)\s*(F|C|Fahrenheit|Celsius)\b|(?<![\d.])(\d{3})(F|C)\b/g;

function temperatures(text, system) {
  const temps = [...text.matchAll(TEMPERATURE)].map((m) => ({ start: m.index, end: m.index + m[0].length, value: Number(m[1] ?? m[3]), celsius: (m[2] ?? m[4]).startsWith("C") }));
  const want = system === "metric";
  const edits = [];
  for (let i = 0; i < temps.length; i++) {
    const t = temps[i];
    const next = temps[i + 1];
    const pairEnd = next && next.celsius !== t.celsius ? equivalentEnd(text, t, next) : null;
    if (pairEnd != null) {
      edits.push([t.start, pairEnd, formatTemperature(next.celsius === want ? next : t, want)]);
      i++;
    } else if (t.celsius !== want) edits.push([t.start, t.end, formatTemperature(t, want)]);
  }
  return apply(text, edits);
}

function formatTemperature(t, celsius) {
  if (t.celsius === celsius) return `${t.value}°${celsius ? "C" : "F"}`;
  if (celsius) {
    const c = ((t.value - 32) * 5) / 9;
    return `${c >= 100 ? roundTo(c, 10) : Math.round(c)}°C`;
  }
  const f = (t.value * 9) / 5 + 32;
  return `${f >= 200 ? roundTo(f, 25) : Math.round(f)}°F`; // ovens are set in 25°F steps
}
