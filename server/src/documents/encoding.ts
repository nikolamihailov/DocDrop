// Repairs Cyrillic that comes out of a PDF as "Ãàðàíöèÿ" instead of "Гаранция".
//
// Older software stores Cyrillic as Windows-1251: one byte per letter (0xC3 = "Г"). If the
// PDF doesn't say so, the parser assumes the Western encoding, where 0xC3 is "Ã". The page
// still LOOKS right (the font draws "Г" for that byte), but the extracted text is garbled.
// No information is lost: each wrong character still has the original byte as its code.

const windows1251 = new TextDecoder('windows-1251');

export function repairCyrillic(text: string): string {
  return isGarbledCyrillic(text)
    ? text.replace(/[\u0080-\u00ff]+/g, (run) => windows1251.decode(Uint8Array.from(run, (c) => c.charCodeAt(0))))
    : text;
}

/**
 * Real Western text has accented letters one or two at a time ("été", "Größe"), while in
 * garbled Cyrillic whole words are made of them. So: are most of them in runs of 4 or more?
 * (÷ and × sit among the letters in this range: they're the garbled "ч" and "Ч".)
 */
function isGarbledCyrillic(text: string): boolean {
  const all = text.match(/[À-ÿ]/g)?.length ?? 0;
  const inLongRuns = (text.match(/[À-ÿ]{4,}/g) ?? []).join('').length;
  return inLongRuns > all / 2;
}
