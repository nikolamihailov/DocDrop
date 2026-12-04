// Translate a finished summary into another language.
//
// When the user switches the UI language after a summary was made, translating it is one
// quick call: much cheaper (and kinder to free-tier rate limits) than summarizing the
// whole document again.
import { chat, defaultProvider, getProvider } from './llm.js';
import { LANGUAGE_NAMES } from './languages.js';
import { HEADINGS } from './summarize.js';
import { LANGS, type Lang, type TranslateResponse } from './types.js';

// The summary's section headings, translated exactly like a fresh summary in that
// language would have them ("Overview" -> "Общ преглед", not just any translation).
function headingRules(lang: Lang): string {
  const target = HEADINGS[lang];
  return LANGS.filter((l) => l !== lang)
    .flatMap((from) =>
      (Object.keys(target) as (keyof typeof target)[]).map((key) => `"${HEADINGS[from][key]}" -> "${target[key]}"`),
    )
    .join(', ');
}

// Tuning notes (gpt-oss-20b): "keep the **bold** parts" made it leave the bold phrases in
// English, and it sometimes skipped whole lines. Hence: say that bold text IS translated,
// and that no English may remain.
const systemPrompt = (lang: Lang) => `You are a translator. Translate the user's Markdown text into ${LANGUAGE_NAMES[lang]}.
- Translate EVERYTHING: every heading, sentence and bullet point, including the words inside **bold** markers. When you're done, no words of the original language may remain (except names).
- Keep the Markdown formatting: the same headings, bullet points, line breaks, and ** markers around the translated bold words.
- For these headings, use exactly: ${headingRules(lang)}.
- Keep names, numbers, dates and code as they are.
- Reply with the translation only: no introduction, no notes.`;

/** Translate with the default model, falling back to the large one. */
export async function translateText(text: string, lang: Lang): Promise<TranslateResponse> {
  const providers = [defaultProvider(), getProvider('large')].filter((p) => p !== null);
  for (const [i, provider] of providers.entries()) {
    try {
      const translated = await chat(
        [
          { role: 'system', content: systemPrompt(lang) },
          { role: 'user', content: text },
        ],
        { provider, temperature: 0.2, maxRetries: 2 },
      );
      return { text: translated, model: provider.model };
    } catch (err) {
      if (i === providers.length - 1) throw err;
      console.warn(`[translate] ${provider.model} failed, trying ${providers[i + 1].model}:`, err);
    }
  }
  throw new Error('No model available to translate.');
}
