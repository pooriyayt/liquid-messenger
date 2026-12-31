// Offline per-emoji animation resolver for large frameless single-emoji messages (zero external CDN).

const EMOJI_ANIM_MAP: Record<string, string> = {
  '😂': 'lc-anim-laugh',
  '🤣': 'lc-anim-laugh',
  '😁': 'lc-anim-laugh',
  '😄': 'lc-anim-laugh',
  '😅': 'lc-anim-laugh',
  '😆': 'lc-anim-laugh',
  '😹': 'lc-anim-laugh',
  '😘': 'lc-anim-kiss',
  '😗': 'lc-anim-kiss',
  '😙': 'lc-anim-kiss',
  '😚': 'lc-anim-kiss',
  '💋': 'lc-anim-kiss',
  '❤️': 'lc-anim-heart',
  '❤': 'lc-anim-heart',
  '😍': 'lc-anim-heart',
  '🥰': 'lc-anim-heart',
  '💖': 'lc-anim-heart',
  '💕': 'lc-anim-heart',
  '💗': 'lc-anim-heart',
  '💓': 'lc-anim-heart',
  '💘': 'lc-anim-heart',
  '💜': 'lc-anim-heart',
  '💙': 'lc-anim-heart',
  '💚': 'lc-anim-heart',
  '🧡': 'lc-anim-heart',
  '🤍': 'lc-anim-heart',
  '🔥': 'lc-anim-fire',
  '⚡': 'lc-anim-fire',
  '💥': 'lc-anim-fire',
  '😡': 'lc-anim-shake',
  '🤬': 'lc-anim-shake',
  '😠': 'lc-anim-shake',
  '😱': 'lc-anim-shake',
  '🤯': 'lc-anim-shake',
  '👎': 'lc-anim-shake',
  '🚀': 'lc-anim-rocket',
  '✈️': 'lc-anim-rocket',
  '🎉': 'lc-anim-party',
  '🎊': 'lc-anim-party',
  '🥳': 'lc-anim-party',
  '✨': 'lc-anim-pop',
  '💯': 'lc-anim-pop',
  '🤩': 'lc-anim-pop',
  '😎': 'lc-anim-pop',
  '👍': 'lc-anim-clap',
  '👌': 'lc-anim-pop',
  '👏': 'lc-anim-clap',
  '🙌': 'lc-anim-clap',
  '🙏': 'lc-anim-clap',
  '👋': 'lc-anim-wave',
  '😭': 'lc-anim-cry',
  '😢': 'lc-anim-cry',
  '🥺': 'lc-anim-cry',
  '😔': 'lc-anim-cry',
  '🤔': 'lc-anim-think',
  '🧐': 'lc-anim-think',
  '😴': 'lc-anim-sleep',
  '🥱': 'lc-anim-sleep',
};

export function getSingleEmojiAnimationClass(text?: string): string | undefined {
  if (!text) return undefined;
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 16) return undefined;
  if (EMOJI_ANIM_MAP[trimmed]) return EMOJI_ANIM_MAP[trimmed];
  if (/^\p{Extended_Pictographic}[\uFE0F\u200D\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}]*$/u.test(trimmed)) {
    const segs = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(trimmed));
    if (segs.length === 1) {
      return 'lc-anim-pop';
    }
  }
  return undefined;
}
