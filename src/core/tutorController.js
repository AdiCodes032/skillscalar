import { APP_VERSION, EventLogger } from './eventLogger.js';
import { LiveTutorSession } from './liveSession.js';
import { DRAW_MS } from './highlightConfig.js';
import { PROMPT_VERSION } from './promptLoader.js';
import { createSessionState, logSessionEvent } from './sessionState.js';
import { handleTutorToolCall } from './toolHandlers.js';

export class TutorController {
  /**
   * @param {Object} deps
   * @param {import('../ports/audioIn.js').AudioIn} deps.audioIn
   * @param {import('../ports/audioOut.js').AudioOut} deps.audioOut
   * @param {import('../ports/screenSource.js').ScreenSource} deps.screenSource
   * @param {import('../ports/guideUI.js').GuideUI} deps.guideUI
   * @param {import('../ports/overlay.js').Overlay} [deps.overlay]
   * @param {import('../ports/memory.js').MemoryPort} [deps.memory]
   * @param {import('../ports/tokenClient.js').TokenClient} deps.tokenClient
   * @param {import('../ports/storage.js').Storage} [deps.storage]
   * @param {import('../ports/logSink.js').LogSink} [deps.logSink]
   * @param {(err: any, kind: 'audio'|'mic'|'screen') => string} [deps.mapError]
   * @param {() => void} [deps.onRender]
   */
  constructor({
    audioIn,
    audioOut,
    screenSource,
    guideUI,
    overlay,
    memory,
    tokenClient,
    storage,
    logSink,
    mapError,
    onRender,
  }) {
    this.audioIn = audioIn;
    this.audioOut = audioOut;
    this.screenSource = screenSource;
    this.guideUI = guideUI;
    this.overlay = overlay;
    this.memory = memory;
    this.tokenClient = tokenClient;
    this.storage = storage;
    this.logSink = logSink || null;
    this.mapError = mapError || ((err, kind) => err?.message || `Could not start ${kind}. Please try again.`);
    this.onRender = onRender;

    this.state = createSessionState();
    this.liveSession = null;
    this.eventLogger = null;
    this.lastSpeechEndAt = null;
    this.completionTimer = null;
    this.highlightFrameTimer = null;
    this.isCompleting = false;
  }

  async init() {
    this.onRender?.();

    try {
      if (this.memory) {
        this.state.memoryText = (await this.memory.getMemory()) || '';
      }
    } catch {
      this.state.memoryText = '';
    }

    try {
      const cfg = await this.tokenClient.getConfig();
      if (cfg) {
        this.state.serverKeyConfigured = Boolean(cfg.serverKeyConfigured);
        if (cfg.model) {
          this.state.model = cfg.model;
        }
        if (this.state.phase === 'home') {
          this.onRender?.();
        }
      }
    } catch {
      // Keep default no-key state if config endpoint is unreachable.
    }

    if (this.state.phase === 'home') {
      this.onRender?.();
    }
  }

  async saveMemory(text) {
    if (!this.memory) {
      return;
    }
    await this.memory.setMemory(text);
    this.state.memoryText = text;
  }

  syncGuide() {
    this.guideUI.setState(this.state);
  }

  handleRepeat() {
    if (!this.liveSession || this.state.phase !== 'active') {
      return;
    }
    this.audioOut.flush();
    this.state.micState = 'thinking';
    this.syncGuide();
    this.liveSession.sendRepeatRequest();
  }

  handleAskFamily() {
    this.state.familyNotified = true;
    logSessionEvent(this.state, 'family_help_demo', { reason: this.state.helpReason });
    this.syncGuide();
  }

  _scheduleCompletionFinalize(delayMs = 12000) {
    if (this.completionTimer !== null) {
      clearTimeout(this.completionTimer);
    }
    this.completionTimer = setTimeout(() => {
      this.completionTimer = null;
      void this.stopSession({ nextPhase: 'recap', reason: 'idle' });
    }, delayMs);
  }

  _beginTaskCompletion() {
    if (this.isCompleting) {
      return;
    }
    this.isCompleting = true;

    // Stop capturing screen immediately so the session winds down cleanly.
    this.screenSource.stop();
    this.state.watchingScreen = false;
    this.syncGuide();

    // Give enough time for a final spoken wrap-up and any memory-save confirmation.
    this._scheduleCompletionFinalize(this.audioOut.isPlaying() ? 15000 : 12000);
  }

  async startSession() {
    if (this.state.phase === 'active') {
      return;
    }

    this.state.errorBanner = '';
    this.state.micState = 'connecting';
    this.state.caption = 'Connecting to your tutor...';
    this.state.language = '';
    this.state.watchingScreen = false;
    this.state.helpReason = null;
    this.state.familyNotified = false;
    this.state.recap = null;
    this.state.currentStepKey = null;
    this.state.highlightTarget = null;
    this.state.sessionLog = [];
    this.isCompleting = false;
    this.lastSpeechEndAt = null;

    this.eventLogger = new EventLogger({ logSink: this.logSink });
    this.eventLogger.emit('session_start', {
      model: this.state.model,
      promptVersion: PROMPT_VERSION,
      appVersion: APP_VERSION,
      language: typeof navigator !== 'undefined' ? navigator.language || '' : '',
    });
    this.eventLogger.startStatsTimer();

    this.audioOut.setCallbacks?.({
      onPlaybackChange: (playing) => {
        if (this.state.phase !== 'active') {
          return;
        }
        if (playing) {
          if (this.isCompleting && this.completionTimer !== null) {
            clearTimeout(this.completionTimer);
            this.completionTimer = null;
          }
          this.state.micState = 'speaking';
          this.syncGuide();
        } else if (this.isCompleting) {
          this._scheduleCompletionFinalize(12000);
        } else {
          this.state.micState = 'listening';
          this.syncGuide();
        }
      },
    });

    // 1. Create/resume AudioContext synchronously inside user gesture.
    try {
      await this.audioIn.init?.();
      await this.audioOut.init?.();
    } catch (err) {
      this.state.errorBanner = this.mapError(err, 'audio');
      this.eventLogger?.emit('error', { message: this.state.errorBanner });
      await this.stopSession({ nextPhase: 'home', preserveError: true, reason: 'error' });
      return;
    }

    // 2. Request microphone access.
    try {
      await this.audioIn.start({
        onAudioChunk: (base64Pcm16) => {
          this.liveSession?.sendAudioChunk(base64Pcm16);
        },
        onLocalSpeechStart: () => {
          this.lastSpeechEndAt = null;
          if (this.isCompleting && this.completionTimer !== null) {
            clearTimeout(this.completionTimer);
            this.completionTimer = null;
          }
          if (this.state.phase === 'active' && !this.audioOut.isPlaying()) {
            this.state.micState = 'listening';
            this.syncGuide();
          }
        },
        onLocalSpeechEnd: () => {
          this.lastSpeechEndAt = performance.now();
          if (this.state.phase === 'active' && !this.audioOut.isPlaying()) {
            this.audioOut.playThinkingChime?.();
            this.state.micState = 'thinking';
            this.syncGuide();
          }
        },
      });
    } catch (err) {
      this.state.errorBanner = this.mapError(err, 'mic');
      this.eventLogger?.emit('error', { message: this.state.errorBanner });
      await this.stopSession({ nextPhase: 'home', preserveError: true, reason: 'error' });
      return;
    }

    // 3. Request shared window / screen.
    const onStreamEnded = () => {
      if (this.state.phase === 'active' && !this.isCompleting) {
        this.state.errorBanner = 'Screen sharing ended. Click Start when you want to continue.';
        void this.stopSession({ nextPhase: 'home', preserveError: true, reason: 'stop' });
      }
    };

    try {
      await this.screenSource.requestShare?.({ onStreamEnded });
      this.state.watchingScreen = true;
    } catch (err) {
      this.state.errorBanner = this.mapError(err, 'screen');
      this.eventLogger?.emit('error', { message: this.state.errorBanner });
      await this.stopSession({ nextPhase: 'home', preserveError: true, reason: 'error' });
      return;
    }

    // 4. Open Guide UI (PiP on web, always-on-top window on desktop, or docked in main page).
    try {
      await this.guideUI.show(this.state, {
        onRepeat: () => this.handleRepeat(),
        onStop: () => void this.stopSession({ nextPhase: 'home' }),
        onAskFamily: () => this.handleAskFamily(),
        onDockToMain: () => {
          if (this.state.phase === 'active' && !this.isCompleting) {
            this.onRender?.();
          }
        },
      });
    } catch {
      // Fall back to main page cleanly if floating guide is blocked or unsupported.
    }

    this.state.phase = 'active';
    this.onRender?.();

    let userNotes = '';
    try {
      userNotes = (await this.memory?.getMemory?.()) || '';
    } catch {
      userNotes = '';
    }

    // 5. Connect Live API session with system prompt and tools.
    this.liveSession = new LiveTutorSession({
      model: this.state.model,
      manualApiKey: this.state.manualApiKey,
      userNotes,
      tokenClient: this.tokenClient,
      eventLogger: this.eventLogger,
      onAudioOut: (base64Pcm24k) => {
        if (this.lastSpeechEndAt !== null) {
          const ms = Math.max(0, Math.round(performance.now() - this.lastSpeechEndAt));
          this.lastSpeechEndAt = null;
          this.eventLogger?.markTurnActivity();
          this.eventLogger?.emit('latency', {
            ms,
            turnId: this.eventLogger.getCurrentTurnId(),
          });
        }
        this.audioOut.enqueue(base64Pcm24k);
      },
      onInterrupted: () => {
        this.lastSpeechEndAt = null;
        this.audioOut.flush();
        if (this.state.phase === 'active') {
          this.state.micState = 'listening';
          this.syncGuide();
        }
      },
      onOutputTranscript: (text) => {
        if (text) {
          this.state.caption = text;
          this.syncGuide();
        }
      },
      onTurnComplete: () => {
        if (this.state.phase === 'active' && !this.audioOut.isPlaying()) {
          this.state.micState = 'listening';
          this.syncGuide();
        }
      },
      onToolCall: (name, args) => {
        return handleTutorToolCall(this.state, name, args, {
          onSyncGuide: () => this.syncGuide(),
          onBeginTaskCompletion: () => this._beginTaskCompletion(),
          onHighlightDrawn: () => this._scheduleHighlightFrame(),
          overlay: this.overlay,
          memory: this.memory,
          eventLogger: this.eventLogger,
        });
      },
      onStatusChange: (status) => {
        if (this.state.phase !== 'active') {
          return;
        }
        if (status === 'connecting' || status === 'reconnecting') {
          this.state.micState = 'connecting';
        } else if (status === 'connected' && !this.audioOut.isPlaying()) {
          this.state.micState = 'listening';
        }
        this.syncGuide();
      },
      onError: (err) => {
        this.state.errorBanner = err?.message || 'The tutor connection closed unexpectedly.';
        void this.stopSession({ nextPhase: 'home', preserveError: true, reason: 'error' });
      },
    });

    try {
      await this.liveSession.start();
      if (this.state.phase === 'active') {
        this.screenSource.start({
          onFrame: (base64Jpeg) => {
            this.liveSession?.sendVideoFrame(base64Jpeg);
          },
          onStreamEnded,
        });
        this.state.micState = 'listening';
        if (this.state.caption === 'Connecting to your tutor...') {
          this.state.caption = 'Starting your session...';
        }
        this.syncGuide();
      }
    } catch (err) {
      this.state.errorBanner = err?.message || 'Failed to connect to Gemini Live.';
      this.eventLogger?.emit('error', { message: this.state.errorBanner });
      await this.stopSession({ nextPhase: 'home', preserveError: true, reason: 'error' });
    }
  }

  _scheduleHighlightFrame() {
    if (this.highlightFrameTimer !== null) {
      clearTimeout(this.highlightFrameTimer);
    }
    this.highlightFrameTimer = setTimeout(() => {
      this.highlightFrameTimer = null;
      if (this.state.phase === 'active' && !this.isCompleting) {
        this.screenSource.captureNow?.();
      }
    }, DRAW_MS + 150);
  }

  async stopSession({ nextPhase = 'home', preserveError = false, reason = 'stop' } = {}) {
    if (this.completionTimer !== null) {
      clearTimeout(this.completionTimer);
      this.completionTimer = null;
    }
    if (this.highlightFrameTimer !== null) {
      clearTimeout(this.highlightFrameTimer);
      this.highlightFrameTimer = null;
    }
    this.isCompleting = false;
    this.lastSpeechEndAt = null;

    if (!preserveError) {
      this.state.errorBanner = '';
    }

    const currentLive = this.liveSession;
    this.liveSession = null;
    currentLive?.close();

    if (this.eventLogger) {
      const logger = this.eventLogger;
      this.eventLogger = null;
      logger.stopStatsTimer();
      logger.flushTurn();
      logger.emitStats();
      logger.emit('session_end', { reason });
    }

    this.screenSource.stop();
    await this.audioIn.stop();
    await this.audioOut.stop();
    await this.guideUI.hide();

    this.state.watchingScreen = false;
    this.state.micState = 'idle';
    this.state.phase = nextPhase;
    this.onRender?.();
  }
}
