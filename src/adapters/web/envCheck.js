export function checkWebEnvironment() {
  const issues = [];

  if (!window.isSecureContext) {
    issues.push(
      'This page needs a secure connection (https:// or http://localhost) before Chrome can use your microphone and screen.'
    );
  }

  const ua = navigator.userAgent || '';
  const isMobile =
    Boolean(navigator.userAgentData?.mobile) || /Android|iPhone|iPad|iPod/i.test(ua);
  const brands = navigator.userAgentData?.brands || [];
  const hasChromiumBrand = brands.some((b) => /Chrom(e|ium)|Microsoft Edge/i.test(b.brand));
  const hasChromiumWindow = typeof window.chrome !== 'undefined' || /Chrome|Chromium|Edg/i.test(ua);

  if (isMobile) {
    issues.push('SkillScalar is designed for desktop Chrome only (not mobile phones or tablets).');
  } else if (!hasChromiumBrand && !hasChromiumWindow) {
    issues.push('Please open SkillScalar in Google Chrome on a desktop computer.');
  }

  if (!navigator.mediaDevices?.getUserMedia || !navigator.mediaDevices?.getDisplayMedia) {
    issues.push('Your browser does not support microphone or window sharing.');
  }

  return issues;
}

export function mapWebMediaError(err, kind) {
  const name = err?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    if (kind === 'mic') {
      return 'Microphone permission was denied. Please click the camera/mic icon in Chrome’s address bar to allow your microphone, then try again.';
    }
    return 'Screen sharing was cancelled or denied. Please click Start and choose the window you want help with.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return kind === 'mic'
      ? 'No microphone was found. Please check that your microphone is plugged in.'
      : 'No screen or window was available to share.';
  }
  if (name === 'NotReadableError') {
    return kind === 'mic'
      ? 'Your microphone is busy in another app. Please close the other app and try again.'
      : 'Could not read the selected window. Please try sharing a different window.';
  }
  return err?.message || `Could not start ${kind}. Please try again.`;
}
