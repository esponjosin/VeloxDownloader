/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        background: '#030304',
        foreground: '#F4F5F6',
        card: {
          DEFAULT: '#08090C',
          foreground: '#F4F5F6',
        },
        primary: {
          DEFAULT: '#00E5FF',
          light: '#33ECFF',
          dark: '#00A3B5',
          foreground: '#000000',
        },
        secondary: {
          DEFAULT: '#0D0E12',
          foreground: '#E2E8F0',
        },
        muted: {
          DEFAULT: '#12141C',
          foreground: '#8A94A6',
        },
        accent: {
          DEFAULT: '#7C3AED',
          foreground: '#FFFFFF',
        },
        destructive: {
          DEFAULT: '#FF334B',
          foreground: '#FFFFFF',
        },
        border: 'rgba(255, 255, 255, 0.06)',
        elevated: '#0F1116',
        'icon-cyan': '#00E5FF',
        'icon-purple': '#7C3AED',
        'icon-green': '#00FF88',
      },
      fontFamily: {
        sans: ['Outfit', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono', 'Courier New', 'Courier', 'monospace'],
      },
      borderRadius: {
        lg: '12px',
        md: '8px',
        sm: '6px',
        xl: '16px',
      },
      boxShadow: {
        'glow-cyan': '0 0 25px rgba(0, 229, 255, 0.25)',
      },
    },
  },
  plugins: [],
}
