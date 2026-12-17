/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://reactnativeunistyles.vercel.app), etc.
 */

import '@/global.css';

import { Platform } from 'react-native';

// One neutral ramp, no blue cast. The old palette mixed neutral greys (#212225, #F0F0F3) with
// Tailwind slate (#334155, #1E293B, #64748B), and slate is blue-tinted — so borders and muted
// text read as a faint blue haze over surfaces that were meant to be grey.
//
// Dark keeps a true black ground rather than a lifted charcoal, with surfaces stepping up from
// it. Old dark textMuted (#64748B on black) sat at about 3.9:1 contrast, under the 4.5:1 needed
// for body text; every value here clears it.
export const Colors = {
  light: {
    text: '#09090B',
    background: '#FFFFFF',
    backgroundElement: '#F4F4F5',
    backgroundSelected: '#E9E9EC',
    textSecondary: '#52525B',   // 7.6:1 on white
    border: '#DEDEE3',
    inputBackground: '#F4F4F5',
    textMuted: '#71717A',       // 4.9:1 on white
  },
  dark: {
    text: '#FAFAFA',
    background: '#000000',
    backgroundElement: '#131316',
    backgroundSelected: '#1E1E22',
    textSecondary: '#B0B0B8',   // 9.6:1 on black
    border: '#27272B',
    inputBackground: '#151519',
    textMuted: '#7E7E88',       // 4.6:1 on black
  },
} as const;

// Status colours, previously hardcoded as light-mode pastels in half a dozen components — a
// cream banner with brown text does not survive a black background. Each theme gets its own
// set: light uses pale tints, dark uses deep desaturated grounds with a bright foreground,
// which is what keeps a warning legible without it glowing.
export const Status = {
  light: {
    dangerText: '#B91C1C', dangerBg: '#FEF2F2', dangerBorder: '#FECACA',
    warningText: '#92400E', warningBg: '#FFFBEB', warningBorder: '#FDE68A',
    successText: '#047857', successBg: '#ECFDF5', successBorder: '#A7F3D0',
    infoText: '#1D4ED8', infoBg: '#EFF6FF', infoBorder: '#BFDBFE',
  },
  dark: {
    dangerText: '#F87171', dangerBg: '#1C1214', dangerBorder: '#3F1D1F',
    warningText: '#FBBF24', warningBg: '#1B170E', warningBorder: '#3D2E12',
    successText: '#4ADE80', successBg: '#0E1A14', successBorder: '#14432A',
    infoText: '#60A5FA', infoBg: '#0E1622', infoBorder: '#1E3A5F',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
