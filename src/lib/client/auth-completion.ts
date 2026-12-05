import { completeAnalyticsLogin, flowError, startAnalyticsLogin } from './analytics';

interface AuthCompletionOptions {
  target: Window;
  channel: BroadcastChannel | null;
  confirm: () => Promise<boolean>;
  onConfirmed: () => void | Promise<void>;
  onRejected: () => void;
  once?: boolean;
}

/** Signals only request a session check; the authenticated session remains authoritative. */
export function listenForAuthCompletion({ target, channel, confirm, onConfirmed, onRejected, once = true }: AuthCompletionOptions) {
  let disposed = false;
  let completing = false;
  let completed = false;
  async function complete(data: unknown) {
    if (disposed || completing || completed || (data as { type?: string } | null)?.type !== 'clearmark-auth-complete') return;
    completing = true;
    try {
      const authenticated = await confirm();
      if (disposed) return;
      if (!authenticated) { flowError('auth', 'session_not_confirmed'); onRejected(); return; }
      completed = once;
      completeAnalyticsLogin();
      await onConfirmed();
    } catch {
      if (!disposed) onRejected();
    } finally {
      completing = false;
    }
  }
  const windowMessage = (event: MessageEvent) => { if (event.origin === target.location.origin) void complete(event.data); };
  const channelMessage = (event: MessageEvent) => { void complete(event.data); };
  target.addEventListener('message', windowMessage);
  channel?.addEventListener('message', channelMessage);
  return () => {
    disposed = true;
    target.removeEventListener('message', windowMessage);
    channel?.removeEventListener('message', channelMessage);
    channel?.close();
  };
}

interface GoogleSignInClient {
  signIn: {
    social(input: {
      provider: 'google';
      callbackURL: string;
      disableRedirect?: boolean;
    }): Promise<{ error?: unknown; data?: { url?: string } | null }>;
  };
  getSession(): Promise<{ data?: { user?: unknown } | null }>;
}

interface GooglePopupSignInOptions {
  authClient: GoogleSignInClient;
  target?: Window;
  windowName?: string;
  channelName?: string;
  onConfirmed: () => void | Promise<void>;
  onRejected?: () => void;
  fallbackToRedirect?: boolean;
}

/** Starts popup-first Google OAuth with a same-tab redirect fallback when popups are blocked. */
export async function startGooglePopupSignIn({
  authClient,
  target = window,
  windowName = 'clearmark-google-auth',
  channelName = 'clearmark-auth',
  onConfirmed,
  onRejected = () => {},
  fallbackToRedirect = true,
}: GooglePopupSignInOptions): Promise<{ outcome: 'popup' | 'redirect' | 'blocked'; cancel: () => void }> {
  startAnalyticsLogin();
  const popup = target.open('about:blank', windowName, 'popup=yes,width=520,height=680');
  if (!popup) {
    if (!fallbackToRedirect) return { outcome: 'blocked', cancel: () => {} };
    await authClient.signIn.social({ provider: 'google', callbackURL: target.location.href });
    return { outcome: 'redirect', cancel: () => {} };
  }
  let stopListening = () => {};
  try {
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(channelName);
    stopListening = listenForAuthCompletion({
      target,
      channel,
      once: true,
      confirm: async () => Boolean((await authClient.getSession()).data?.user),
      onConfirmed: async () => {
        stopListening();
        await onConfirmed();
      },
      onRejected: () => {
        stopListening();
        onRejected();
      },
    });
    const response = await authClient.signIn.social({
      provider: 'google',
      callbackURL: `${target.location.origin}/auth/popup`,
      disableRedirect: true,
    });
    if (response.error || !response.data?.url) {
      throw new Error('Unable to start Google sign-in. Please try again.');
    }
    popup.location.href = response.data.url;
    return { outcome: 'popup', cancel: stopListening };
  } catch (cause) {
    stopListening();
    popup.close();
    flowError('auth', 'sign_in_failed');
    throw cause;
  }
}
