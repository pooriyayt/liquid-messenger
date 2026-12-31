// Offline bundled packs for Liquid Chat Web A (zero external CDN requests):
// - 2 TinyASR language packs + 3 helper models (TelegramMessenger/TinyASR, Apache-2.0)
// - Default Duck sticker pack (12 crisp vector stickers in weba/stickers/)
// - Status emoji icon pack (24 crisp offline SVG emoji badges)
// - 10 built-in Telegram-style wallpapers using bundled pattern.svg
// - 7-color Telegram peer color palette (folders, reply bars, sender names)
// - Rich offline EN/FA/AZ/AZB emoji suggestion keyword dictionary

import { singleEmoji } from './telemoji';
import type {
  ApiDocument,
  ApiSticker,
  ApiStickerSet,
  ApiTranscriptionModel,
  ApiWallpaper,
} from '../types';

import patternSvgUrl from '../../assets/pattern.svg?url';
import {
  LIQUID_ANIMATED_EMOJI_ENTRIES,
  LIQUID_GREETING_TGS_ENTRIES,
  LIQUID_STATUS_TGS_ENTRIES,
} from './generatedAnimatedPacks';
import { registerDirectMediaUrl } from './mediaMap';

export const LIQUID_PATTERN_DOC_ID = 'lc_theme_pattern_svg';
registerDirectMediaUrl(`wallpaper${LIQUID_PATTERN_DOC_ID}`, patternSvgUrl, 'image/svg+xml');
registerDirectMediaUrl(`document${LIQUID_PATTERN_DOC_ID}`, patternSvgUrl, 'image/svg+xml');

const PATTERN_DOC: ApiDocument = {
  mediaType: 'document',
  id: LIQUID_PATTERN_DOC_ID,
  fileName: 'pattern.svg',
  size: 507420,
  mimeType: 'image/svg+xml',
};

// ───────── 2 TinyASR Models + 3 Helpers ─────────
export type LiquidAsrEntry = {
  file: string;
  size: number;
  languages: string[];
};

export const LIQUID_ASR_MODELS: LiquidAsrEntry[] = [
  { file: 'en-fa.tzf.gz', size: 30111631, languages: ['en', 'fa'] },
  { file: 'tr-az.tzf.gz', size: 31313496, languages: ['tr', 'az'] },
  // Service helper models
  { file: 'tinylid.bin.gz', size: 3877996, languages: ['tinylid'] },
  { file: 'silero_vad.onnx.gz', size: 1936861, languages: ['silero-vad'] },
  { file: 'tinypar.tpar.gz', size: 714826, languages: ['tinypar'] },
];

export function getLiquidTranscriptionModels(): ApiTranscriptionModel[] {
  return LIQUID_ASR_MODELS.map((entry) => {
    const documentId = `lc_asr_${entry.file}`;
    registerDirectMediaUrl(
      `document${documentId}`,
      `./asr_model.php?model=${encodeURIComponent(entry.file)}`,
      'application/octet-stream',
    );
    return {
      documentId,
      size: entry.size,
      languages: entry.languages,
    };
  });
}

// ───────── Peer Color Palette (Folders, Names, Reply Bars) ─────────
export const LIQUID_PEER_COLORS: Record<number, { colors: string[]; darkColors: string[] }> = {
  0: { colors: ['#cc5049'], darkColors: ['#ff885e'] },
  1: { colors: ['#d67722'], darkColors: ['#ffcd6a'] },
  2: { colors: ['#955cdb'], darkColors: ['#b588ff'] },
  3: { colors: ['#40a920'], darkColors: ['#a0de7e'] },
  4: { colors: ['#309dba'], darkColors: ['#53edd6'] },
  5: { colors: ['#368ad1'], darkColors: ['#72d5fd'] },
  6: { colors: ['#c7508b'], darkColors: ['#f39ac2'] },
};

// ───────── Authentic Animated Telegram Utya Duck & Friends .tgs Pack (weba/stickers/) ─────────
export const DUCK_STICKER_SET_ID = 'lc_pack_duck';
const DUCK_TGS_DEFS: Array<{ slug: string; emoji: string; size: number }> = [
  { slug: 'tg_ducks_hi', emoji: '👋', size: 14488 },
  { slug: 'tg_duck_cake', emoji: '🎂', size: 11491 },
  { slug: 'tg_duck_search', emoji: '🤔', size: 11826 },
  { slug: 'tg_duck_shrug', emoji: '🤷', size: 8590 },
  { slug: 'tg_duck_banned', emoji: '🚫', size: 8635 },
  { slug: 'tg_utya_poof', emoji: '👻', size: 17191 },
  { slug: 'tg_congrats', emoji: '🎉', size: 21615 },
  { slug: 'tg_party', emoji: '🎊', size: 14103 },
  { slug: 'tg_flame', emoji: '🔥', size: 4985 },
  { slug: 'tg_hand_stop', emoji: '✋', size: 24726 },
  { slug: 'tg_hand_wave', emoji: '🙋', size: 9578 },
  { slug: 'tg_invite', emoji: '💌', size: 29706 },
  { slug: 'tg_monkey_peek', emoji: '🙈', size: 18008 },
  { slug: 'tg_monkey_idle', emoji: '🐵', size: 6088 },
  { slug: 'tg_star', emoji: '⭐', size: 5734 },
  { slug: 'tg_diamond', emoji: '💎', size: 13340 },
];

export const LIQUID_DUCK_STICKERS: ApiSticker[] = DUCK_TGS_DEFS.map((def) => {
  const id = `lc_stk_${def.slug}`;
  const url = `./stickers/${def.slug}.tgs`;
  registerDirectMediaUrl(`sticker${id}`, url, 'application/x-tgsticker');
  registerDirectMediaUrl(`document${id}`, url, 'application/x-tgsticker');
  return {
    mediaType: 'sticker',
    id,
    stickerSetInfo: { id: DUCK_STICKER_SET_ID, accessHash: '0', shortName: 'liquid_duck' },
    emoji: def.emoji,
    isLottie: true,
    isVideo: false,
    size: def.size,
    width: 512,
    height: 512,
    blobUrl: url,
    isFree: true,
  };
});

// Keep legacy SVG duck definitions resolvable for previously sent messages
const LEGACY_DUCK_SVG_DEFS: Array<{ slug: string; emoji: string }> = [
  { slug: 'duck_wave', emoji: '👋' },
  { slug: 'duck_laugh', emoji: '😂' },
  { slug: 'duck_love', emoji: '😍' },
  { slug: 'duck_kiss', emoji: '😘' },
  { slug: 'duck_cool', emoji: '😎' },
  { slug: 'duck_cry', emoji: '😭' },
  { slug: 'duck_angry', emoji: '😡' },
  { slug: 'duck_party', emoji: '🎉' },
  { slug: 'duck_thumbsup', emoji: '👍' },
  { slug: 'duck_think', emoji: '🤔' },
  { slug: 'duck_sleep', emoji: '😴' },
  { slug: 'duck_fire', emoji: '🔥' },
];

const LEGACY_DUCK_STICKERS: ApiSticker[] = LEGACY_DUCK_SVG_DEFS.map((def) => {
  const id = `lc_stk_${def.slug}`;
  const url = `./stickers/${def.slug}.svg`;
  registerDirectMediaUrl(`sticker${id}`, url, 'image/svg+xml');
  registerDirectMediaUrl(`document${id}`, url, 'image/svg+xml');
  return {
    mediaType: 'sticker',
    id,
    stickerSetInfo: { id: DUCK_STICKER_SET_ID, accessHash: '0', shortName: 'liquid_duck' },
    emoji: def.emoji,
    isLottie: false,
    isVideo: false,
    width: 256,
    height: 256,
    blobUrl: url,
    isFree: true,
  };
});

export const LIQUID_DUCK_STICKER_SET: ApiStickerSet = {
  id: DUCK_STICKER_SET_ID,
  accessHash: '0',
  shortName: 'liquid_duck',
  title: 'Utya Duck',
  count: LIQUID_DUCK_STICKERS.length,
  stickers: LIQUID_DUCK_STICKERS,
  installedDate: 1700000000,
};

export const EXTRA_PACKS: ApiStickerSet[] = [
  {
    "id": "lc_pack_utyan",
    "title": "Utyan",
    "entries": [
      {
        "slug": "utyan_cache",
        "emoji": "🧹",
        "size": 9474
      },
      {
        "slug": "utyan_call",
        "emoji": "📞",
        "size": 11829
      },
      {
        "slug": "utyan_change_number",
        "emoji": "☎️",
        "size": 12761
      },
      {
        "slug": "utyan_draw",
        "emoji": "🎨",
        "size": 15444
      },
      {
        "slug": "utyan_empty",
        "emoji": "🔍",
        "size": 11826
      },
      {
        "slug": "utyan_empty2",
        "emoji": "🧐",
        "size": 10465
      },
      {
        "slug": "utyan_gallery",
        "emoji": "🖼️",
        "size": 31593
      },
      {
        "slug": "utyan_gigagroup",
        "emoji": "👥",
        "size": 15735
      },
      {
        "slug": "utyan_newborn",
        "emoji": "🐣",
        "size": 8939
      },
      {
        "slug": "utyan_passcode",
        "emoji": "🔐",
        "size": 15444
      },
      {
        "slug": "utyan_private",
        "emoji": "🤫",
        "size": 17188
      },
      {
        "slug": "utyan_saved_messages",
        "emoji": "🔖",
        "size": 13320
      },
      {
        "slug": "utyan_schedule",
        "emoji": "📅",
        "size": 13742
      },
      {
        "slug": "utyan_streaming",
        "emoji": "📺",
        "size": 34608
      }
    ]
  },
  {
    "id": "lc_pack_monkey",
    "title": "Monkey",
    "entries": [
      {
        "slug": "tg_monkey_idle",
        "emoji": "🙈",
        "size": 6088
      },
      {
        "slug": "tg_monkey_peek",
        "emoji": "🙉",
        "size": 18008
      },
      {
        "slug": "tsv_monkey_close",
        "emoji": "🙊",
        "size": 27931
      },
      {
        "slug": "tsv_setup_monkey_close_and_peek",
        "emoji": "🐵",
        "size": 28107
      },
      {
        "slug": "tsv_setup_monkey_close_and_peek_to_idle",
        "emoji": "🐒",
        "size": 28225
      },
      {
        "slug": "tsv_setup_monkey_idle1",
        "emoji": "👀",
        "size": 4627
      },
      {
        "slug": "tsv_setup_monkey_idle2",
        "emoji": "👋",
        "size": 4409
      }
    ]
  }
].map(({ id, title, entries }) => {
  const stickers: ApiSticker[] = entries.map(({ slug, emoji, size }) => {
    const key = `lc_stk_${slug}`;
    const url = `./stickers/${slug}.tgs`;
    registerDirectMediaUrl(`sticker${key}`, url, 'application/x-tgsticker');
    registerDirectMediaUrl(`document${key}`, url, 'application/x-tgsticker');
    return {
      mediaType: 'sticker', id: key, emoji, size, width: 512, height: 512, blobUrl: url,
      stickerSetInfo: { id, accessHash: '0', shortName: id }, isLottie: true, isVideo: false, isFree: true,
    };
  });
  return { id, title, stickers, accessHash: '0', shortName: id, installedDate: 1700000001, count: stickers.length };
});

export function findLiquidStickerById(id: string): ApiSticker | undefined {
  return EXTRA_PACKS.flatMap((pack) => pack.stickers || []).find((s) => s.id === id)
    || LIQUID_DUCK_STICKERS.find((s) => s.id === id)
    || LEGACY_DUCK_STICKERS.find((s) => s.id === id)
    || LIQUID_GREETING_STICKERS.find((s) => s.id === id)
    || LIQUID_ANIMATED_EMOJIS.find((s) => s.id === id)
    || LIQUID_STATUS_EMOJIS.find((s) => s.id === id);
}

// ───────── Authentic Telegram Animated .tgs Emoji Set (124 local files, zero CDN) ─────────
export const ANIMATED_EMOJI_SET_ID = 'lc_pack_animated_emojis';

export const LIQUID_ANIMATED_EMOJIS: ApiSticker[] = singleEmoji.map((entry) => {
  const id = `lc_single_${entry.slug}`;
  registerDirectMediaUrl(`sticker${id}`, entry.file, 'application/x-tgsticker');
  registerDirectMediaUrl(`document${id}`, entry.file, 'application/x-tgsticker');
  return {
    mediaType: 'sticker',
    id,
    stickerSetInfo: { id: ANIMATED_EMOJI_SET_ID, accessHash: '0', shortName: 'liquid_animated_emojis' },
    emoji: entry.emoji,
    isLottie: true,
    isVideo: false,
    size: entry.size,
    width: 512,
    height: 512,
    blobUrl: entry.file,
    isFree: true,
  };
});

export const LIQUID_ANIMATED_EMOJI_SET: ApiStickerSet = {
  id: ANIMATED_EMOJI_SET_ID,
  accessHash: '0',
  shortName: 'liquid_animated_emojis',
  title: 'Animated Emojis',
  count: LIQUID_ANIMATED_EMOJIS.length,
  stickers: LIQUID_ANIMATED_EMOJIS,
  installedDate: 1700000000,
};

export const LIQUID_ANIMATED_EMOJI_EFFECTS_SET: { set: ApiStickerSet; stickers: ApiSticker[] } = {
  set: {
    id: 'lc_pack_emoji_effects',
    accessHash: '0',
    shortName: 'liquid_emoji_effects',
    title: 'Emoji Effects',
    count: 0,
    stickers: [],
  },
  stickers: [],
};

// ───────── Authentic Telegram Greeting Stickers (shown in empty DM chats) ─────────
export const GREETING_STICKER_SET_ID = 'lc_pack_greeting';

export const LIQUID_GREETING_STICKERS: ApiSticker[] = [
  ...LIQUID_DUCK_STICKERS.filter((s) => s.id === 'lc_stk_tg_ducks_hi'),
  ...LIQUID_GREETING_TGS_ENTRIES.map((entry) => {
    const id = `lc_greet_${entry.slug}`;
    registerDirectMediaUrl(`sticker${id}`, entry.file, 'application/x-tgsticker');
    registerDirectMediaUrl(`document${id}`, entry.file, 'application/x-tgsticker');
    return {
      mediaType: 'sticker' as const,
      id,
      stickerSetInfo: { id: GREETING_STICKER_SET_ID, accessHash: '0', shortName: 'liquid_greeting' },
      emoji: entry.emoji,
      isLottie: true,
      isVideo: false,
      size: entry.size,
      width: 512,
      height: 512,
      blobUrl: entry.file,
      isFree: true,
    };
  }),
];

// ───────── Authentic Telegram Animated .tgs Status Emoji Pack (70 icons) ─────────
export const STATUS_EMOJI_SET_ID = 'lc_pack_status_emojis';

export const LIQUID_STATUS_EMOJIS: ApiSticker[] = [
  ...LIQUID_STATUS_TGS_ENTRIES,
  ...LIQUID_ANIMATED_EMOJI_ENTRIES
    .filter((entry) => !LIQUID_STATUS_TGS_ENTRIES.some((status) => status.file === entry.file))
    .map((entry) => ({ ...entry, id: `lc_status_${entry.slug}` })),
  {"id": "lc_status_star_premium_2", "emoji": "⭐", "file": "./stickers/star_premium_2.tgs", "size": 1675},
  {"id": "lc_status_premium_gift", "emoji": "🎁", "file": "./stickers/premium_gift.tgs", "size": 53808}
].map((entry) => {
  registerDirectMediaUrl(`sticker${entry.id}`, entry.file, 'application/x-tgsticker');
  registerDirectMediaUrl(`document${entry.id}`, entry.file, 'application/x-tgsticker');
  return {
    mediaType: 'sticker',
    id: entry.id,
    stickerSetInfo: { id: STATUS_EMOJI_SET_ID, accessHash: '0', shortName: 'liquid_status' },
    emoji: entry.emoji,
    isCustomEmoji: true,
    isLottie: true,
    isVideo: false,
    size: entry.size,
    width: 512,
    height: 512,
    blobUrl: entry.file,
    isFree: true,
  };
});

export const LIQUID_STATUS_EMOJI_SET: ApiStickerSet = {
  id: STATUS_EMOJI_SET_ID,
  accessHash: '0',
  shortName: 'liquid_status',
  title: 'Emoji Status',
  isEmoji: true,
  count: LIQUID_STATUS_EMOJIS.length,
  stickers: LIQUID_STATUS_EMOJIS,
  installedDate: 1700000000,
};

// ───────── Built-in Offline Wallpapers (Telegram-style Doodle Gradients) ─────────
type WallpaperSpec = {
  slug: string;
  isDark: boolean;
  colors: [number, number, number, number];
  intensity: number;
  rotation: number;
};

const WALLPAPER_SPECS: WallpaperSpec[] = [
  { slug: 'lc_wp_mint', isDark: false, colors: [0xdbddbb, 0x6ba587, 0xd5d88d, 0x88b884], intensity: 48, rotation: 30 },
  { slug: 'lc_wp_sky', isDark: false, colors: [0xcfe6fb, 0x8bc3f5, 0xe6f3ff, 0x7cb8ee], intensity: 46, rotation: 120 },
  { slug: 'lc_wp_rose', isDark: false, colors: [0xffdeeb, 0xf8a8c7, 0xfff0f5, 0xee96ba], intensity: 46, rotation: 135 },
  { slug: 'lc_wp_lavender', isDark: false, colors: [0xe6dfff, 0xbdb0ff, 0xf2eeff, 0xa898fa], intensity: 45, rotation: 75 },
  { slug: 'lc_wp_peach', isDark: false, colors: [0xffedd0, 0xf8c97e, 0xfff6e6, 0xefb15b], intensity: 44, rotation: 150 },
  { slug: 'lc_wp_indigo_dark', isDark: true, colors: [0x6c5ce7, 0x4834d4, 0xa29bfe, 0x341f97], intensity: -42, rotation: 30 },
  { slug: 'lc_wp_emerald_dark', isDark: true, colors: [0x2ecc71, 0x1e8449, 0x58d68d, 0x145a32], intensity: -40, rotation: 60 },
  { slug: 'lc_wp_ocean_dark', isDark: true, colors: [0x00b4d8, 0x0077b6, 0x48cae4, 0x023e8a], intensity: -44, rotation: 15 },
  { slug: 'lc_wp_plum_dark', isDark: true, colors: [0x9b59b6, 0x6c3483, 0xc39bd3, 0x4a235a], intensity: -44, rotation: 90 },
  { slug: 'lc_wp_amber_dark', isDark: true, colors: [0xe67e22, 0xa04000, 0xf5b041, 0x6e2c00], intensity: -38, rotation: 150 },
];

export const LIQUID_WALLPAPERS: ApiWallpaper[] = WALLPAPER_SPECS.map((spec) => ({
  slug: spec.slug,
  isDark: spec.isDark,
  isPattern: true,
  isDefault: true,
  document: PATTERN_DOC,
  settings: {
    backgroundColor: spec.colors[0],
    secondBackgroundColor: spec.colors[1],
    thirdBackgroundColor: spec.colors[2],
    fourthBackgroundColor: spec.colors[3],
    intensity: spec.intensity,
    rotation: spec.rotation,
    isBlurred: false,
  },
}));

// ───────── Offline Emoji Suggestion Keywords (EN / FA / AZ / AZB) ─────────
export const LIQUID_EMOJI_KEYWORDS: Record<string, string[]> = {
  smile: ['😊', '😄', '😁', '🙂'],
  happy: ['😊', '😄', '🥳', '😁'],
  laugh: ['😂', '🤣', '😆', '😹'],
  lol: ['🤣', '😂', '😆'],
  love: ['❤️', '😍', '🥰', '💕', '💖'],
  heart: ['❤️', '💗', '💓', '💜', '💙'],
  kiss: ['😘', '😗', '😙', '💋'],
  fire: ['🔥', '💥', '⚡', '❤️‍🔥'],
  lit: ['🔥', '💯', '🚀'],
  cool: ['😎', '🔥', '👌', '💯'],
  cry: ['😭', '😢', '🥺'],
  sad: ['😢', '😔', '🥺', '😭'],
  angry: ['😡', '😠', '🤬'],
  wow: ['🤯', '😱', '🤩', '✨'],
  clap: ['👏', '🙌', '🎉'],
  thanks: ['🙏', '❤️', '😊'],
  ok: ['👌', '👍', '✅'],
  good: ['👍', '👌', '✨', '💯'],
  yes: ['👍', '✅', '👌'],
  no: ['👎', '❌'],
  hi: ['👋', '😊', '🙂'],
  hello: ['👋', '😄', '😊'],
  bye: ['👋', '😢'],
  party: ['🎉', '🥳', '🎊', '✨'],
  rocket: ['🚀', '🔥', '✨'],
  star: ['⭐', '🌟', '✨', '🤩'],
  music: ['🎵', '🎶', '🎧'],
  coffee: ['☕', '😴'],
  sleep: ['😴', '🥱', '🌙'],
  think: ['🤔', '🧐'],
  duck: ['🦆', '🐥'],
  flower: ['🌹', '🌷', '🌸', '💐'],
  sun: ['☀️', '🌞'],
  moon: ['🌙', '✨', '🌟'],
  win: ['🏆', '🎉', '🔥'],
  '100': ['💯', '🔥', '✅'],
  // Persian (FA)
  سلام: ['👋', '😊', '🌹'],
  خوبی: ['😊', '❤️', '👋'],
  خنده: ['😂', '🤣', '😆'],
  بخند: ['😂', '🤣'],
  عشق: ['❤️', '😍', '🥰', '💕'],
  قلب: ['❤️', '💗', '💜', '💙'],
  بوس: ['😘', '💋', '😗'],
  آتش: ['🔥', '💥'],
  اتش: ['🔥', '💥'],
  گریه: ['😭', '😢', '🥺'],
  ناراحت: ['😢', '😔', '🥺'],
  عصبانی: ['😡', '😠', '🤬'],
  تشویق: ['👏', '🙌', '🎉'],
  مرسی: ['🙏', '❤️', '😊'],
  ممنون: ['🙏', '❤️', '😊'],
  خوب: ['👍', '👌', '😊'],
  عالی: ['🔥', '💯', '👌', '🤩'],
  باشه: ['👌', '👍', '✅'],
  جشن: ['🎉', '🥳', '🎊'],
  موشک: ['🚀', '🔥'],
  ستاره: ['⭐', '🌟', '✨'],
  موزیک: ['🎵', '🎶', '🎧'],
  قهوه: ['☕'],
  خواب: ['😴', '🌙'],
  فکر: ['🤔', '🧐'],
  گل: ['🌹', '🌷', '🌸'],
  اردک: ['🦆'],
  // Azerbaijani / Tabriz Azerbaijani (AZ / AZB)
  salam: ['👋', '😊', '🌹'],
  gul: ['😂', '🤣', '😄'],
  sevgi: ['❤️', '😍', '🥰'],
  urek: ['❤️', '💗', '💜'],
  op: ['😘', '💋'],
  atash: ['🔥', '💥'],
  agla: ['😭', '😢'],
  tesekkur: ['🙏', '❤️', '😊'],
  sagol: ['🙏', '👍', '❤️'],
  yaxsi: ['👍', '👌', '😊'],
  گولمک: ['😂', '🤣', '😄'],
  اورک: ['❤️', '💗', '💜'],
  سئوگی: ['❤️', '😍', '🥰'],
  آغلاماق: ['😭', '😢'],
  چوخ: ['🔥', '💯'],
  یاخشی: ['👍', '👌', '😊'],
  ساغول: ['🙏', '❤️', '👍'],
  اوپ: ['😘', '💋'],
};
