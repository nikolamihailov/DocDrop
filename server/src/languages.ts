// The languages the app speaks (see Lang in types.ts). The browser sends the user's
// choice with each request; the prompts tell the model which language to write in.
import { LANGS, type Lang } from './types.js';

/** Language names as the model should read them in an (English) prompt. */
export const LANGUAGE_NAMES: Record<Lang, string> = {
  en: 'English',
  bg: 'Bulgarian',
};

/** Validate a `lang` from a request body. Anything unknown falls back to English. */
export function parseLang(value: unknown): Lang {
  return LANGS.includes(value as Lang) ? (value as Lang) : 'en';
}
