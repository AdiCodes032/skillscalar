import { createWebAudioAdapters } from '../web/audioAdapter.js';

export function createDesktopAudioAdapters() {
  const { audioIn: webAudioIn, audioOut } = createWebAudioAdapters();
  const api = window.skillscalarDesktop;

  /** @type {import('../../ports/audioIn.js').AudioIn} */
  const audioIn = {
    async init() {
      await webAudioIn.init();
    },
    async start(callbacks) {
      if (api?.checkPermissions) {
        const perms = await api.checkPermissions();
        if (perms?.platform === 'darwin' && (perms.micStatus === 'denied' || perms.micStatus === 'restricted')) {
          const err = new Error(
            'Microphone access is denied. Open System Settings -> Privacy & Security -> Microphone, enable SkillScalar, and try again.'
          );
          err.name = 'PermissionDeniedError';
          throw err;
        }
      }
      await webAudioIn.start(callbacks);
    },
    async stop() {
      await webAudioIn.stop();
    },
  };

  return { audioIn, audioOut };
}
