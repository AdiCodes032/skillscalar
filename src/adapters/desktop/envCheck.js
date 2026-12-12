export function checkDesktopEnvironment() {
  const issues = [];

  if (!navigator.mediaDevices?.getUserMedia || !navigator.mediaDevices?.getDisplayMedia) {
    issues.push('This desktop runtime does not support microphone or screen capture.');
  }

  return issues;
}

export function mapDesktopMediaError(err, kind) {
  const platform = window.skillscalarDesktop?.platform || '';
  const name = err?.name || '';

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    if (err?.message && (err.message.includes('System Settings') || err.message.includes('Privacy'))) {
      return err.message;
    }
    if (kind === 'mic') {
      if (platform === 'darwin') {
        return 'Microphone permission was denied. Open System Settings -> Privacy & Security -> Microphone, enable SkillScalar, and try again.';
      }
      return 'Microphone permission was denied. Please allow microphone access in Windows Settings -> Privacy & security -> Microphone, then try again.';
    }
    if (platform === 'darwin') {
      return 'Screen recording permission was denied. Open System Settings -> Privacy & Security -> Screen & System Audio Recording, enable SkillScalar, and restart the app.';
    }
    return 'Screen sharing was cancelled or denied. Please click Start to share your primary display.';
  }

  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return kind === 'mic'
      ? 'No microphone was found. Please check that your microphone is plugged in.'
      : 'No display was available to share.';
  }

  if (name === 'NotReadableError') {
    return kind === 'mic'
      ? 'Your microphone is busy in another app. Please close the other app and try again.'
      : 'Could not read the primary display. Please try again.';
  }

  return err?.message || `Could not start ${kind}. Please try again.`;
}
