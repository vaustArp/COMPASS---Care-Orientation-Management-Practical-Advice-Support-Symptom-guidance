import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'id.compass.paliatif',
  appName: 'COMPASS',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    allowNavigation: [
      '*.supabase.co',
      '*.vercel.app',
      'wa.me',
    ],
  },
  plugins: {
    LocalNotifications: {
      smallIcon: 'ic_stat_compass',
      iconColor: '#0b6e99',
      sound: 'compass_alarm_ring.wav',
    },
  },
};

export default config;
