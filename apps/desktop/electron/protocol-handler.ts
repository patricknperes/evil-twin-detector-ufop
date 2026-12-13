/** Native deep-link entry point. No Electron imports so launch handling is testable. */
export const DEV_RENDERER_FLAG = '--etd-dev-renderer=127.0.0.1:5173';
export const DEV_RENDERER_URL = 'http://127.0.0.1:5173/';

export interface ProtocolLaunch {
  executable: string;
  args: string[];
}

/** In Windows development, Electron.exe needs the compiled main.js BEFORE the URL. */
export function protocolLaunch(
  platform: string,
  isPackaged: boolean,
  electronExecutable: string,
  compiledMain: string,
  developmentRendererUrl?: string,
): ProtocolLaunch | null {
  if (platform !== 'win32' || isPackaged) return null;
  if (!electronExecutable || !compiledMain) throw new Error('AUTH_PROTOCOL_REGISTRATION_FAILED');
  // An OS-launched callback does not inherit ETD_RENDERER_URL from npm dev.
  // The flag contains NO credentials and opts into the single trusted dev origin.
  return { executable: electronExecutable, args: [compiledMain,
    ...(developmentRendererUrl === DEV_RENDERER_URL ? [DEV_RENDERER_FLAG] : [])] };
}

/** A deep link can arrive as a launch argument or through the second-instance event. */
export function authRedirectFromArguments(args: readonly string[]): string | null {
  const matches = args.filter(arg => arg.startsWith('eviltd://auth/callback?') && arg.length <= 8192);
  return matches.length === 1 ? matches[0] : null;
}

/** Only a genuine custom-scheme launch may restore the trusted development URL.
 * An arbitrary startup argument alone must never enable a remote renderer. */
export function developmentRendererFromCallbackLaunch(
  args: readonly string[], isPackaged: boolean,
): string | null {
  return !isPackaged && args.includes(DEV_RENDERER_FLAG) && authRedirectFromArguments(args)
    ? DEV_RENDERER_URL : null;
}
