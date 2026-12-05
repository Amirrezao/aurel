/**
 * Locale and direction: one place that knows the page's language,
 * so prices and numbers are formatted by Intl rather than by hand, and the
 * layout can be mirrored by setting dir="rtl" on <html>.
 *
 * The site ships in British English. A translation adds its own lang and dir
 * on <html>; everything new is written with logical properties
 * (inline-start/end instead of left/right) so it follows the direction.
 */

export const locale = (): string => {
  const lang = typeof document === 'undefined' ? '' : document.documentElement.lang;
  return !lang || lang === 'en' ? 'en-GB' : lang;
};
export const isRtl = (): boolean => getComputedStyle(document.documentElement).direction === 'rtl';

const money = new Map<string, Intl.NumberFormat>();
/** A price in pounds, in the page's locale: £6,400 in English, ۶٬۴۰۰ £ in Persian. */
export function formatMoney(n: number, currency = 'GBP'): string {
  const key = locale() + currency;
  let f = money.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale(), { style: 'currency', currency, maximumFractionDigits: 0 });
    money.set(key, f);
  }
  return f.format(n);
}

/** Make sure <html> states its direction, so :dir() and logical properties resolve. */
export function initDirection(): void {
  const html = document.documentElement;
  if (!html.hasAttribute('dir')) html.dir = 'ltr';
}
