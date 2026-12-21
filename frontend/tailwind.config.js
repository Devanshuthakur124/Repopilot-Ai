/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: '#F8F8F6',
        surface: '#FFFFFF',
        subtle: '#F1F1ED',
        ink: {
          DEFAULT: '#171717',
          secondary: '#52524E',
          muted: '#787872',
          faint: '#A3A39C',
        },
        line: {
          DEFAULT: '#E4E4DF',
          strong: '#CFCFC8',
        },
        limeaccent: {
          DEFAULT: '#C8F169',
          hover: '#BBE65A',
          soft: '#F2FAD8',
          ink: '#3C4F08',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      boxShadow: {
        subtle: '0 1px 2px rgba(23, 23, 23, 0.04)',
      },
    },
  },
  plugins: [],
};
