// Translations. The texts live in one JSON file per language (src/locales/*.json), in
// the format most i18n tools use (i18next, Crowdin, Lokalise…):
//
//   nested keys     "summary": { "copy": "Copy" }               → t('summary.copy')
//   placeholders    "Summarizing part {part} of {total}…"       → t('progress.summarizingPart', { part: 2, total: 5 })
//   plurals         "chunks_one": "{count} chunk",
//                   "chunks_other": "{count} chunks"            → t('summary.chunks', { count: 3 })
//   context         "title": "Chat about this document",
//                   "title_video": "Chat about this video"      → t('chat.title', { context: 'video' })
//
// en.json is the source: its keys are the type of `t()`, so a typo in a key is a
// TypeScript error, and so is a key missing from another language's file.
//
// To add a language: copy en.json to xx.json, translate it, add 'xx' to Lang/LANGS
// in both types/api.ts files, and add it to LOCALES below.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { LANGS, type ErrorCode, type ErrorParams, type Lang } from '../types/api';
import en from './locales/en.json';
import bg from './locales/bg.json';

export type Messages = typeof en;

// `bg` must have the same keys as `en`: a missing key fails the type check here.
const LOCALES: Record<Lang, Messages> = { en, bg };

// Every error code needs a message: a missing one in en.json fails the type check here.
en.errors satisfies Record<ErrorCode, string>;

// --- Keys -------------------------------------------------------------------------------
// All "a.b.c" paths to a string in en.json, with plural suffixes removed:
// { summary: { copy: '', chunks_one: '', chunks_other: '' } } → 'summary.copy' | 'summary.chunks'
type Leaves<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Leaves<T[K], `${Prefix}${K}.`>;
}[keyof T & string];
type WithoutPlural<K extends string> = K extends `${infer Base}_${'one' | 'other'}` ? Base : K;
export type MessageKey = WithoutPlural<Leaves<Messages>>;

export type TranslateFn = (key: MessageKey, params?: ErrorParams) => string;

// --- Looking up and filling in a text ----------------------------------------------------

/** Follow "a.b.c" into the nested object. */
function lookup(messages: Messages, path: string): string | undefined {
  const value = path.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], messages);
  return typeof value === 'string' ? value : undefined;
}

/**
 * Find the text for a key in one language. With a numeric `count`, the plural form comes
 * from Intl.PluralRules: it knows each language's rules ("one"/"other" for English and
 * Bulgarian; others have "few", "many"…), so new languages need no code changes.
 */
function findText(lang: Lang, key: string, params: ErrorParams): string | undefined {
  const messages = LOCALES[lang];
  // With a `context`, "chat.title_video" wins over "chat.title" (i18next calls this context).
  const bases = typeof params.context === 'string' ? [`${key}_${params.context}`, key] : [key];
  for (const base of bases) {
    const text =
      typeof params.count === 'number'
        ? // A key without plural forms (e.g. "~{count} tokens") is used as it is.
          (lookup(messages, `${base}_${new Intl.PluralRules(lang).select(params.count)}`) ??
          lookup(messages, `${base}_other`) ??
          lookup(messages, base))
        : lookup(messages, base);
    if (text !== undefined) return text;
  }
  return undefined;
}

/** Replace {name} with params.name. Numbers are formatted for the language (1,234.5 vs 1 234,5). */
function interpolate(text: string, lang: Lang, params: ErrorParams): string {
  const numbers = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
  return text.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    if (value === undefined) return match;
    return typeof value === 'number' ? numbers.format(value) : value;
  });
}

/** Translate a key. Falls back to English, then to the key itself, so nothing ever shows blank. */
export function translate(lang: Lang, key: MessageKey, params: ErrorParams = {}): string {
  const text = findText(lang, key, params) ?? findText('en', key, params);
  if (text === undefined) {
    console.warn(`[i18n] missing text: ${key}`);
    return key;
  }
  return interpolate(text, lang, params);
}

// --- Errors ------------------------------------------------------------------------------

/**
 * An error with a code, so it can be shown in the user's language.
 * Its `message` is the English text (handy in the console).
 */
export class CodedError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly params: ErrorParams = {},
    message = translate('en', `errors.${code}`, params),
  ) {
    super(message);
  }
}

/** The text to show for any error: translated if it has a code, else its own message. */
export function errorText(t: TranslateFn, err: unknown): string {
  if (err instanceof CodedError) return t(`errors.${err.code}`, err.params);
  return err instanceof Error ? err.message : String(err);
}

// --- Which language? ---------------------------------------------------------------------
// The user's last choice (remembered in localStorage), else the browser's main language.
const STORAGE_KEY = 'docdrop:lang';

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (LANGS.includes(saved as Lang)) return saved as Lang;
  } catch {
    // localStorage can be blocked (private mode, strict settings): just don't remember.
  }
  // e.g. "bg", "bg-BG" or "en-US"
  const browser = navigator.language?.toLowerCase().split('-')[0];
  return LANGS.includes(browser as Lang) ? (browser as Lang) : 'en';
}

interface LangContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  /** Translate a key into the current language. */
  t: TranslateFn;
}

const LangContext = createContext<LangContextValue | null>(null);

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(initialLang);

  useEffect(() => {
    document.documentElement.lang = lang; // screen readers, hyphenation, spell check
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      // see initialLang
    }
  }, [lang]);

  const t = useCallback<TranslateFn>((key, params) => translate(lang, key, params), [lang]);
  const value = useMemo(() => ({ lang, setLang, t }), [lang, t]);
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

/** In any component: `const { t, lang } = useLang();` then `{t('upload.summarize')}`. */
export function useLang(): LangContextValue {
  const value = useContext(LangContext);
  if (!value) throw new Error('useLang() must be used inside <LangProvider>');
  return value;
}

// --- Checking the files (development only) -----------------------------------------------
// The type check catches missing keys. This also catches what types can't see: extra keys
// and placeholders that don't match ("{model}" in English but "{modle}" in Bulgarian).
if (import.meta.env.DEV) {
  const flatten = (node: object, prefix = ''): [string, string][] =>
    Object.entries(node).flatMap(([k, v]) =>
      typeof v === 'string' ? [[prefix + k, v] as [string, string]] : flatten(v as object, `${prefix}${k}.`),
    );
  const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
  const source = new Map(flatten(en));

  for (const lang of LANGS.filter((l) => l !== 'en')) {
    for (const [key, text] of flatten(LOCALES[lang])) {
      const english = source.get(key);
      // Plural forms may differ ("its only passage" has no {count}): compare only plain keys.
      if (english === undefined) console.warn(`[i18n] ${lang}.json has a key en.json doesn't: ${key}`);
      else if (!/_(one|other)$/.test(key) && placeholders(text) !== placeholders(english)) {
        console.warn(`[i18n] ${lang}.json "${key}": placeholders {${placeholders(text)}} ≠ en {${placeholders(english)}}`);
      }
    }
  }
}
