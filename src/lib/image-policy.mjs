/** Shared by article rendering and the final static-output gate. */
const credentialKeys = new Set(['signature', 'sig', 'token', 'auth', 'access_token', 'key-pair-id']);

/** Known temporary credentials, not a guarantee against arbitrary query names.
 * @param {string} value
 */
export function hasTemporaryImageCredentials(value) {
  try {
    const url = new URL(value, 'https://khamiruf.com');
    return [...url.searchParams.keys()].some(key => {
      key = key.toLowerCase();
      return key.startsWith('x-amz-') || key.startsWith('x-goog-') || credentialKeys.has(key);
    });
  } catch { return false; }
}

/** Never introduce a protocol-relative, executable or credential-bearing URL.
 * @param {string} value
 */
export function isSafeImageSource(value) {
  if (/[\\\u0000-\u0020\u007f]/.test(value)) return false;
  if (value.startsWith('/')) return !value.startsWith('//');
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch { return false; }
}
