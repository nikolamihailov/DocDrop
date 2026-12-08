// The languages the app speaks (see Lang in types/api.ts). The browser sends the user's
// choice with each request; the prompts tell the model which language to write in.
import { defaultProvider, getProvider, type LlmProvider } from './llm.js';
import { LANGS, type Lang } from '../types/api.js';

/** Language names as the model should read them in an (English) prompt. */
export const LANGUAGE_NAMES: Record<Lang, string> = {
  en: 'English',
  bg: 'Bulgarian',
};

// --- Which model writes which language? ----------------------------------------------
// Small, fast models write English well, but not every language: gpt-oss-20b's Bulgarian
// had grammar mistakes ("процентно урон" instead of "процентен урон") and invented words
// ("обиклят"). Big models like Gemini are trained on far more text in each language.
// So for these languages, text is written by the LARGE model first; the default one
// stays as the backup (e.g. when Gemini is overloaded or its daily quota is used up).
const PREFER_LARGE_MODEL: Record<Lang, boolean> = {
  en: false,
  bg: true,
};

/** Whether text in this language should come from the large model first. */
export function prefersLargeModel(lang: Lang): boolean {
  return PREFER_LARGE_MODEL[lang] && getProvider('large') !== null;
}

/** The providers to try, in order, to write text in `lang`. */
export function providersFor(lang: Lang): LlmProvider[] {
  const order = [defaultProvider(), getProvider('large')].filter((p) => p !== null);
  return prefersLargeModel(lang) ? order.reverse() : order;
}

/**
 * The language a chat answer will be written in: the question's own (see services/answer.ts),
 * guessed from its alphabet. No letters at all ("2027?"): the UI language.
 */
export function questionLanguage(question: string, uiLang: Lang): Lang {
  if (/\p{Script=Cyrillic}/u.test(question)) return 'bg';
  if (/\p{L}/u.test(question)) return 'en';
  return uiLang;
}

/** Validate a `lang` from a request body. Anything unknown falls back to English. */
export function parseLang(value: unknown): Lang {
  return LANGS.includes(value as Lang) ? (value as Lang) : 'en';
}
