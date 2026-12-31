// Built-in offline Telegram Web A style chat themes for Liquid Chat (no external CDN calls).
// Uses real ApiThemeSettings structure: baseTheme, 24-bit integer wallpaper colors,
// outgoingColors gradients, outboxAccentColor, and bundled SVG doodle pattern mask.
import type { ApiChatTheme, ApiDocument } from '../types';

import patternSvgUrl from '../../assets/pattern.svg?url';
import { registerDirectMediaUrl } from './mediaMap';

export const LIQUID_THEME_DESCRIPTION = 'Inspired by Telegram Web A.';

const PATTERN_DOC_ID = 'lc_theme_pattern_svg';
registerDirectMediaUrl(`wallpaper${PATTERN_DOC_ID}`, patternSvgUrl, 'image/svg+xml');

const PATTERN_DOCUMENT: ApiDocument = {
  mediaType: 'document',
  id: PATTERN_DOC_ID,
  fileName: 'pattern.svg',
  size: 507420,
  mimeType: 'image/svg+xml',
};

type ThemeSpec = {
  emoticon: string;
  lightBase: 'day' | 'classic';
  lightAccent: string;
  lightOutboxAccent: string;
  lightBg: [number, number, number, number];
  lightOut: string[];
  lightIntensity: number;
  darkBase: 'night' | 'tinted';
  darkAccent: string;
  darkBg: [number, number, number, number];
  darkOut: string[];
  darkIntensity: number;
  rotation?: number;
};

function makeTheme(spec: ThemeSpec): ApiChatTheme {
  const rotation = spec.rotation ?? 45;
  return {
    emoticon: spec.emoticon,
    settings: [
      {
        baseTheme: spec.lightBase,
        accentColor: spec.lightAccent,
        outboxAccentColor: spec.lightOutboxAccent,
        outgoingColors: spec.lightOut,
        wallpaper: {
          slug: `lc_light_${spec.emoticon}`,
          isDark: false,
          isPattern: true,
          document: PATTERN_DOCUMENT,
          settings: {
            backgroundColor: spec.lightBg[0],
            secondBackgroundColor: spec.lightBg[1],
            thirdBackgroundColor: spec.lightBg[2],
            fourthBackgroundColor: spec.lightBg[3],
            rotation,
            intensity: spec.lightIntensity,
            emoticon: spec.emoticon,
          },
        },
      },
      {
        baseTheme: spec.darkBase,
        accentColor: spec.darkAccent,
        outgoingColors: spec.darkOut,
        wallpaper: {
          slug: `lc_dark_${spec.emoticon}`,
          isDark: true,
          isPattern: true,
          document: PATTERN_DOCUMENT,
          settings: {
            backgroundColor: spec.darkBg[0],
            secondBackgroundColor: spec.darkBg[1],
            thirdBackgroundColor: spec.darkBg[2],
            fourthBackgroundColor: spec.darkBg[3],
            rotation,
            intensity: spec.darkIntensity,
            emoticon: spec.emoticon,
          },
        },
      },
    ],
  };
}

export const LIQUID_CHAT_THEMES: ApiChatTheme[] = [
  makeTheme({
    emoticon: '🏠',
    lightBase: 'classic',
    lightAccent: '#3390ec',
    lightOutboxAccent: '#1f70c1',
    lightBg: [0xdbddbb, 0x6ba587, 0xd5d88d, 0x88b884],
    lightOut: ['#efffde', '#d6f5c2'],
    lightIntensity: 48,
    darkBase: 'night',
    darkAccent: '#8774e1',
    darkBg: [0x6c5ce7, 0x4834d4, 0xa29bfe, 0x341f97],
    darkOut: ['#6f5ec4', '#8774e1'],
    darkIntensity: -42,
    rotation: 30,
  }),
  makeTheme({
    emoticon: '🦆',
    lightBase: 'day',
    lightAccent: '#389956',
    lightOutboxAccent: '#267841',
    lightBg: [0xd2eec4, 0x86c97a, 0xe4f5cf, 0x6eb574],
    lightOut: ['#dcf8cb', '#c2ebb0'],
    lightIntensity: 46,
    darkBase: 'tinted',
    darkAccent: '#52c273',
    darkBg: [0x2ecc71, 0x1e8449, 0x58d68d, 0x145a32],
    darkOut: ['#257a47', '#38995a'],
    darkIntensity: -40,
    rotation: 60,
  }),
  makeTheme({
    emoticon: '⛄',
    lightBase: 'day',
    lightAccent: '#2f80ed',
    lightOutboxAccent: '#1d5fb8',
    lightBg: [0xcfe6fb, 0x8bc3f5, 0xe6f3ff, 0x7cb8ee],
    lightOut: ['#dcefff', '#c2e1ff'],
    lightIntensity: 46,
    darkBase: 'tinted',
    darkAccent: '#5aa6f8',
    darkBg: [0x3498db, 0x1f618d, 0x5dade2, 0x154360],
    darkOut: ['#275c8f', '#3574b0'],
    darkIntensity: -44,
    rotation: 120,
  }),
  makeTheme({
    emoticon: '💎',
    lightBase: 'day',
    lightAccent: '#1c96c5',
    lightOutboxAccent: '#147296',
    lightBg: [0xc2eef7, 0x6ecae3, 0xe0f8fc, 0x58b8d6],
    lightOut: ['#d4f4fb', '#b4e7f4'],
    lightIntensity: 44,
    darkBase: 'tinted',
    darkAccent: '#48bfe3',
    darkBg: [0x00b4d8, 0x0077b6, 0x48cae4, 0x023e8a],
    darkOut: ['#1a6585', '#2581a6'],
    darkIntensity: -42,
    rotation: 15,
  }),
  makeTheme({
    emoticon: '👨',
    lightBase: 'day',
    lightAccent: '#6855e0',
    lightOutboxAccent: '#4d3bb5',
    lightBg: [0xe6dfff, 0xbdb0ff, 0xf2eeff, 0xa898fa],
    lightOut: ['#e8e1ff', '#d4c9ff'],
    lightIntensity: 45,
    darkBase: 'tinted',
    darkAccent: '#9787f5',
    darkBg: [0x7b61ff, 0x4b36b8, 0xa694ff, 0x2d1f73],
    darkOut: ['#5244a8', '#6855cc'],
    darkIntensity: -42,
    rotation: 75,
  }),
  makeTheme({
    emoticon: '🌷',
    lightBase: 'day',
    lightAccent: '#d6417f',
    lightOutboxAccent: '#a82c61',
    lightBg: [0xffdeeb, 0xf8a8c7, 0xfff0f5, 0xee96ba],
    lightOut: ['#ffe3ee', '#ffc8de'],
    lightIntensity: 46,
    darkBase: 'tinted',
    darkAccent: '#ef6ca3',
    darkBg: [0xe84393, 0xa32964, 0xfd79a8, 0x6b173f],
    darkOut: ['#8f335c', '#b54275'],
    darkIntensity: -40,
    rotation: 135,
  }),
  makeTheme({
    emoticon: '💜',
    lightBase: 'day',
    lightAccent: '#7f4de3',
    lightOutboxAccent: '#5f32b8',
    lightBg: [0xecddff, 0xc3a0fa, 0xf6eeff, 0xb188f0],
    lightOut: ['#efe4ff', '#dccaff'],
    lightIntensity: 48,
    darkBase: 'night',
    darkAccent: '#b085f5',
    darkBg: [0x9b59b6, 0x6c3483, 0xc39bd3, 0x4a235a],
    darkOut: ['#663ca6', '#824ecf'],
    darkIntensity: -44,
    rotation: 90,
  }),
  makeTheme({
    emoticon: '🎄',
    lightBase: 'day',
    lightAccent: '#d97706',
    lightOutboxAccent: '#a65704',
    lightBg: [0xffedd0, 0xf8c97e, 0xfff6e6, 0xefb15b],
    lightOut: ['#ffefd2', '#ffdc9e'],
    lightIntensity: 44,
    darkBase: 'tinted',
    darkAccent: '#f0a23c',
    darkBg: [0xe67e22, 0xa04000, 0xf5b041, 0x6e2c00],
    darkOut: ['#8f5519', '#b56e22'],
    darkIntensity: -38,
    rotation: 150,
  }),
];
