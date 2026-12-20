/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: ["class"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Outfit', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono', 'Courier New', 'Courier', 'monospace'],
      },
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
        border: 'rgba(255, 255, 255, 0.05)',
        input: 'rgba(255, 255, 255, 0.03)',
        ring: '#00E5FF',
        // Icon colors
        'icon-cyan': '#00E5FF',
        'icon-blue': '#2962FF',
        'icon-purple': '#7C3AED',
        'icon-green': '#00FF88',
        'icon-amber': '#FFBB00',
        'icon-violet': '#AA00FF',
        'icon-bg': '#030304',
        elevated: '#0F1116',
      },
      borderRadius: {
        lg: '12px',
        md: '8px',
        sm: '6px',
        xl: '16px',
        '2xl': '24px',
      },
      boxShadow: {
        'glow-cyan': '0 0 25px rgba(0, 229, 255, 0.25)',
        'glow-purple': '0 0 25px rgba(124, 58, 237, 0.25)',
        'glow-blue': '0 0 25px rgba(41, 98, 255, 0.25)',
        'inner-glow': 'inset 0 0 10px rgba(0, 229, 255, 0.1)',
        'glow-cyan-sm': '0 0 10px rgba(0, 229, 255, 0.3)',
        'glow-purple-sm': '0 0 10px rgba(124, 58, 237, 0.3)',
        'glow-blue-sm': '0 0 10px rgba(41, 98, 255, 0.3)',
        'glow-green-sm': '0 0 10px rgba(0, 255, 136, 0.3)',
        'saas-border': '0 0 0 1px rgba(255, 255, 255, 0.05), 0 8px 30px rgba(0, 0, 0, 0.8)',
        'saas-card': '0 0 0 1px rgba(255, 255, 255, 0.04), 0 4px 20px rgba(0, 0, 0, 0.5)',
        'saas-glow': '0 0 40px rgba(0, 229, 255, 0.08), 0 0 80px rgba(124, 58, 237, 0.03)',
      },
      animation: {
        'pulse-slow': 'pulse 4s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'spin-slow': 'spin 4s linear infinite',
        'bounce-slow': 'bounce 3s infinite',
        'glow-pulse': 'glow-pulse 2.5s ease-in-out infinite',
        'fade-in-up': 'fade-in-up 0.4s cubic-bezier(0.16, 1, 0.3, 1)',
        'fade-in-down': 'fade-in-down 0.4s cubic-bezier(0.16, 1, 0.3, 1)',
        'slide-in-right': 'slide-in-right 0.4s cubic-bezier(0.16, 1, 0.3, 1)',
        'slide-in-left': 'slide-in-left 0.4s cubic-bezier(0.16, 1, 0.3, 1)',
        'scale-in': 'scale-in 0.25s cubic-bezier(0.34, 1.56, 0.64, 1)',
        'ripple': 'ripple 0.6s linear',
        'shimmer': 'shimmer 2.5s linear infinite',
        'float-slow': 'float 4s ease-in-out infinite',
      },
      keyframes: {
        'glow-pulse': {
          '0%, 100%': { boxShadow: '0 0 15px rgba(0, 229, 255, 0.15)' },
          '50%': { boxShadow: '0 0 25px rgba(0, 229, 255, 0.35)' },
        },
        'fade-in-up': {
          '0%': { opacity: '0', transform: 'translateY(12px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'fade-in-down': {
          '0%': { opacity: '0', transform: 'translateY(-12px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'slide-in-right': {
          '0%': { opacity: '0', transform: 'translateX(16px)' },
          '100%': { opacity: '1', transform: 'translateX(0)' },
        },
        'slide-in-left': {
          '0%': { opacity: '0', transform: 'translateX(-16px)' },
          '100%': { opacity: '1', transform: 'translateX(0)' },
        },
        'scale-in': {
          '0%': { opacity: '0', transform: 'scale(0.96)' },
          '100%': { opacity: '1', transform: 'scale(1)' },
        },
        'ripple': {
          '0%': { transform: 'scale(0)', opacity: '1' },
          '100%': { transform: 'scale(4)', opacity: '0' },
        },
        'shimmer': {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        'float': {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-4px)' },
        }
      },
      backgroundImage: {
        'gradient-radial': 'radial-gradient(var(--tw-gradient-stops))',
        'gradient-conic': 'conic-gradient(from 180deg at 50% 50%, var(--tw-gradient-stops))',
      },
    },
  },
  plugins: [],
}