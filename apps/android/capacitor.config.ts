import type { CapacitorConfig } from '@capacitor/cli';
import '@capgo/capacitor-updater';

const config: CapacitorConfig = {
  appId: 'io.github.danix29.gamebox',
  appName: 'GameBox',
  webDir: '../../packages/ui-web/dist',
  loggingBehavior: 'debug',
  server: { androidScheme: 'https' },
  android: {
    backgroundColor: '#e6eeff',
    // MainActivity places the content itself, also on phones with an old WebView.
    adjustMarginsForEdgeToEdge: 'disable',
  },
  plugins: {
    // Manual and self-hosted: the app asks GitHub Releases, and nobody else hears about it.
    // An empty address switches off the calls that the plugin makes to Capgo by default.
    CapacitorUpdater: {
      autoUpdate: 'off',
      updateUrl: '',
      statsUrl: '',
      channelUrl: '',
      allowModifyUrl: false,
      allowSetDefaultChannel: false,
      allowPreview: false,
      httpsOnly: true,
      http3: false,
      // An interface that does not call notifyAppReady() in this time is rolled back.
      appReadyTimeout: 10_000,
      autoDeleteFailed: true,
      autoDeletePrevious: true,
      // A new APK brings its own interface, which replaces whatever was downloaded.
      resetWhenUpdate: true,
    },
  },
};

export default config;
