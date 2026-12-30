/**
 * Built-in settings for the Triton TA pilot, so students only need to sign in.
 *
 * Everything here is public by design: the server's address, the Supabase
 * project's address, and its publishable key (the same values the website
 * sends to every visitor's browser). Never put a secret key here.
 *
 * For local development, override these in the popup under "Developer settings".
 */
export const PILOT = Object.freeze({
  apiBase:         "https://triton-ta-api.onrender.com",
  supabaseUrl:     "https://taifajkljygotusqjkya.supabase.co",
  supabaseAnonKey: "sb_publishable_04A1zvXDH9jKp2wKX2jUag_SVMqvF7g",
});
