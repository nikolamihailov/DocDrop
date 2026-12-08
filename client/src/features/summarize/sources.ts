import { FileText, SquarePlay, type LucideIcon } from 'lucide-react';
import type { MessageKey } from '../../i18n';
import type { SourceKind } from '../../types/api';

/**
 * The ways to get a summary, with their icon and texts. Used by the start screen, the
 * menu, the history list and the header above the input, so a new source (e.g. a web
 * page) is added in one place.
 */
export const SOURCE_OPTIONS: { kind: SourceKind; icon: LucideIcon; title: MessageKey; text: MessageKey; hint: MessageKey }[] = [
  { kind: 'file', icon: FileText, title: 'choose.fileTitle', text: 'choose.fileText', hint: 'menu.fileHint' },
  { kind: 'video', icon: SquarePlay, title: 'choose.videoTitle', text: 'choose.videoText', hint: 'menu.videoHint' },
];

export function sourceOption(kind: SourceKind) {
  return SOURCE_OPTIONS.find((o) => o.kind === kind)!;
}
