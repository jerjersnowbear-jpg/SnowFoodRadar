// Build-time switches for optional features.
//
// metaSignIn: shows the "Sign in to Instagram / Facebook" card in Settings, which
// lets the app read posts that only signed-in people can see. Off by default so
// the app works only from public post data, shared files and map links. Anyone
// already signed in still sees the card so they can sign out.

export const FEATURES = Object.freeze({
  metaSignIn: false,
});
