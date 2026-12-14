/** @type {import('tailwindcss').Config} */
const forest = {
  50: '#F2F8F4',
  100: '#E1EFE6',
  200: '#C3DFCE',
  300: '#97C6AA',
  400: '#64A681',
  500: '#428A63',
  600: '#2F6E4D',
  700: '#265840',
  800: '#204735',
  900: '#1B3B2D',
  950: '#0D2119',
};

const clay = {
  50: '#FEF6F1',
  100: '#FCE8DC',
  200: '#F8CDB4',
  300: '#F2AA84',
  400: '#EB8655',
  500: '#E2703A',
  600: '#C95A26',
  700: '#A6461E',
  800: '#83391D',
  900: '#6A311B',
  950: '#3A160B',
};

export default {
  content: [
    "./index.html",
    "./src/**/*.{js,jsx,ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        forest,
        // Legacy pages use stock `green-*` / `indigo-*`; alias them to the brand greens.
        green: forest,
        indigo: forest,
        clay,
        // Legacy pages use `orange-*`; point it at the brand accent so they match.
        orange: clay,
        sand: {
          50: '#FBF9F4',
          100: '#F5F1E7',
          200: '#EAE2D0',
          300: '#DCCFB2',
        },
        ink: {
          DEFAULT: '#15211B',
          soft: '#4A5750',
          muted: '#7B867F',
        },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        display: ['Fraunces', 'ui-serif', 'Georgia', 'serif'],
      },
      boxShadow: {
        // Quiet elevation: used for floating things (menus, sticky panels), not for every card
        soft: '0 1px 2px rgba(21,33,27,0.05)',
        lift: '0 1px 2px rgba(21,33,27,0.04), 0 12px 32px -16px rgba(21,33,27,0.22)',
        glow: '0 1px 2px rgba(21,33,27,0.05)',
      },
      // Tighter corners site-wide: large radii read as template-y
      borderRadius: {
        '2xl': '0.75rem',
        '3xl': '0.875rem',
        '4xl': '1rem',
      },
      animation: {
        'ping-slow': 'ping 1s cubic-bezier(0, 0, 0.2, 1) infinite',
        'fade-up': 'fade-up 0.35s ease-out both',
        shimmer: 'shimmer 1.6s linear infinite',
        float: 'float 6s ease-in-out infinite',
      },
      keyframes: {
        ping: {
          '75%, 100%': {
            transform: 'scale(1)',
            opacity: 0.5,
          },
        },
        'fade-up': {
          from: { opacity: 0, transform: 'translateY(4px)' },
          to: { opacity: 1, transform: 'translateY(0)' },
        },
        shimmer: {
          from: { backgroundPosition: '-400px 0' },
          to: { backgroundPosition: '400px 0' },
        },
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-8px)' },
        },
      },
    },
  },
  plugins: [require('tailwind-scrollbar-hide')],
}
