import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.neonmix.dj',
  appName: 'NeonMix DJ',
  webDir: 'dist',
  android: {
    allowMixedContent: true,
  },
  ios: {},
};

export default config;
