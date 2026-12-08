import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Forma app configuration.
 *
 * Before building for a device, set these (see README › "Configure"):
 *  - IOS_BUNDLE_IDENTIFIER — your reverse-DNS bundle id registered in your Apple Developer account
 *  - EAS_PROJECT_ID — created by `npx eas-cli@latest init`
 *  - EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY — optional; without them the app runs in on-device mode
 *
 * The Supabase anon key is a public, RLS-restricted key and is safe to ship. Secret keys
 * (USDA API key, service role) live only in Supabase Edge Function secrets.
 */
const BUNDLE_ID = process.env.IOS_BUNDLE_IDENTIFIER ?? 'com.yourcompany.forma';
const EAS_PROJECT_ID = process.env.EAS_PROJECT_ID;
/** Web-app build only (npm run build:web-app): the sub-path it is hosted under, e.g. /forma. */
const WEB_BASE_URL = process.env.WEB_BASE_URL;

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'Forma',
  slug: 'forma',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  scheme: 'forma',
  userInterfaceStyle: 'automatic',
  ios: {
    bundleIdentifier: BUNDLE_ID,
    buildNumber: '1',
    supportsTablet: false,
    icon: './assets/images/icon.png',
    config: { usesNonExemptEncryption: false },
    infoPlist: {
      NSCameraUsageDescription: 'Forma uses the camera to scan food barcodes and, if you choose, to take private progress photos.',
      NSPhotoLibraryUsageDescription: 'Forma lets you choose progress photos from your library. They stay private to you.',
      NSHealthShareUsageDescription: 'Forma reads the data types you enable (weight, steps, active energy and workouts) to show your activity and weight trend.',
      NSHealthUpdateUsageDescription: 'Forma saves workouts and weigh-ins you log to Apple Health when you turn this on.',
      CFBundleAllowMixedLocalizations: true,
      CFBundleLocalizations: ['en', 'ar'],
    },
    privacyManifests: {
      NSPrivacyTracking: false,
      NSPrivacyAccessedAPITypes: [
        // AsyncStorage / SecureStore use UserDefaults for app-private data.
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryUserDefaults', NSPrivacyAccessedAPITypeReasons: ['CA92.1'] },
        // File timestamps of the app's own private files (progress photos).
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryFileTimestamp', NSPrivacyAccessedAPITypeReasons: ['C617.1'] },
      ],
    },
  },
  android: {
    package: BUNDLE_ID,
    adaptiveIcon: {
      backgroundColor: '#F2542D',
      foregroundImage: './assets/images/android-icon-foreground.png',
      backgroundImage: './assets/images/android-icon-background.png',
      monochromeImage: './assets/images/android-icon-monochrome.png',
    },
    permissions: ['android.permission.CAMERA'],
    predictiveBackGestureEnabled: false,
  },
  web: {
    output: 'single',
    favicon: './assets/images/favicon.png',
  },
  plugins: [
    'expo-router',
    [
      'expo-splash-screen',
      {
        image: './assets/images/splash-icon.png',
        imageWidth: 120,
        backgroundColor: '#FFFFFF',
        dark: { image: './assets/images/splash-icon.png', backgroundColor: '#000000' },
      },
    ],
    'expo-secure-store',
    'expo-localization',
    'expo-sharing',
    [
      'expo-camera',
      {
        cameraPermission: 'Forma uses the camera to scan food barcodes and, if you choose, to take private progress photos.',
        microphonePermission: false,
        recordAudioAndroid: false,
      },
    ],
    [
      'expo-image-picker',
      {
        photosPermission: 'Forma lets you choose progress photos from your library. They stay private to you.',
        cameraPermission: 'Forma uses the camera to take private progress photos.',
        microphonePermission: false,
      },
    ],
    ['expo-notifications', { color: '#F2542D' }],
    [
      '@kingstinct/react-native-healthkit',
      {
        NSHealthShareUsageDescription: 'Forma reads the data types you enable (weight, steps, active energy and workouts) to show your activity and weight trend.',
        NSHealthUpdateUsageDescription: 'Forma saves workouts and weigh-ins you log to Apple Health when you turn this on.',
        background: false,
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
    ...(WEB_BASE_URL ? { baseUrl: WEB_BASE_URL } : {}),
  },
  extra: {
    supportsRTL: true,
    ...(EAS_PROJECT_ID ? { eas: { projectId: EAS_PROJECT_ID } } : {}),
  },
  ...(EAS_PROJECT_ID
    ? { updates: { url: `https://u.expo.dev/${EAS_PROJECT_ID}` }, runtimeVersion: { policy: 'appVersion' } }
    : {}),
});
