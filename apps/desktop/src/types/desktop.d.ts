export {};

declare global {
  interface Window {
    desktop?: {
      readonly platform: string;
      readonly versions: {
        readonly electron: string;
        readonly chrome: string;
      };
    };
  }
}
