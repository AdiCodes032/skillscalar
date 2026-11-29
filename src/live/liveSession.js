import {
  EndSensitivity,
  FunctionResponseScheduling,
  GoogleGenAI,
  MediaResolution,
  Modality,
  StartSensitivity,
} from '@google/genai';
import { TUTOR_TOOLS } from './tools.js';

const KICKOFF_PROMPT =
  "[Session started. Greet the user warmly in one short sentence in English and Hindi, and ask what they'd like to learn to do today.]";

const REPEAT_PROMPT =
  '[The user pressed Repeat. Please say the last instruction again gently in different, simpler words.]';

const INPUT_LANGUAGE_HINTS = ['hi', 'bn', 'mr', 'en'];
const CONTEXT_TRIGGER_TOKENS = '50000';
const CONTEXT_TARGET_TOKENS = '15000';
const VAD_SILENCE_MS = 1500;
const VAD_PREFIX_PADDING_MS = 200;

export class LiveTutorSession {
  constructor({
    model,
    manualApiKey = '',
    onAudioOut,
    onInterrupted,
    onOutputTranscript,
    onInputTranscript,
    onTurnComplete,
    onToolCall,
    onStatusChange,
    onError,
  }) {
    this.model = model || 'gemini-3.8-live';
    this.manualApiKey = manualApiKey.trim();

    this.onAudioOut = onAudioOut;
    this.onInterrupted = onInterrupted;
    this.onOutputTranscript = onOutputTranscript;
    this.onInputTranscript = onInputTranscript;
    this.onTurnComplete = onTurnComplete;
    this.onToolCall = onToolCall;
    this.onStatusChange = onStatusChange;
    this.onError = onError;

    this.session = null;
    this.systemPrompt = '';
    this.activeToken = null;
    this.latestResumptionHandle = null;

    this.active = false;
    this.userStopped = false;
    this.reconnecting = false;
    this.attemptingResume = false;
    this.consecutiveFailures = 0;

    this.currentOutputText = '';
  }

  async start() {
    this.active = true;
    this.userStopped = false;
    this.latestResumptionHandle = null;
    this.consecutiveFailures = 0;

    this.systemPrompt = await this._loadSystemPrompt();
    await this._openConnection({ isResume: false });

    if (this.session && this.active) {
      this._sendKickoff();
    }
  }

  async _loadSystemPrompt() {
    const res = await fetch('/prompts/system.md', { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`Failed to load system prompt (${res.status})`);
    }
    return res.text();
  }

  async _mintEphemeralToken() {
    const res = await fetch('/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Token request failed (${res.status})`);
    }
    if (!data.name) {
      throw new Error('Server returned an empty ephemeral token');
    }
    if (data.model) {
      this.model = data.model;
    }
    return data.name;
  }

  async _resolveCredential({ forceNewToken = false } = {}) {
    if (this.manualApiKey) {
      return this.manualApiKey;
    }
    if (!this.activeToken || forceNewToken) {
      this.activeToken = await this._mintEphemeralToken();
    }
    return this.activeToken;
  }

  async _openConnection({ isResume, forceNewToken = false }) {
    this.onStatusChange?.(isResume ? 'reconnecting' : 'connecting');
    this.attemptingResume = Boolean(isResume && this.latestResumptionHandle);

    const apiKey = await this._resolveCredential({ forceNewToken });
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { apiVersion: 'v1beta' },
    });

    const sessionResumption = this.attemptingResume
      ? { handle: this.latestResumptionHandle }
      : {};

    let setupCompleted = false;

    const session = await ai.live.connect({
      model: this.model,
      config: {
        responseModalities: [Modality.AUDIO],
        mediaResolution: MediaResolution.MEDIA_RESOLUTION_HIGH,
        systemInstruction: this.systemPrompt,
        tools: TUTOR_TOOLS,
        inputAudioTranscription: {
          languageCodes: INPUT_LANGUAGE_HINTS,
        },
        outputAudioTranscription: {},
        sessionResumption,
        realtimeInputConfig: {
          automaticActivityDetection: {
            disabled: false,
            startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_LOW,
            endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_LOW,
            prefixPaddingMs: VAD_PREFIX_PADDING_MS,
            silenceDurationMs: VAD_SILENCE_MS,
          },
        },
        contextWindowCompression: {
          triggerTokens: CONTEXT_TRIGGER_TOKENS,
          slidingWindow: {
            targetTokens: CONTEXT_TARGET_TOKENS,
          },
        },
      },
      callbacks: {
        onopen: () => {
          setupCompleted = true;
        },
        onmessage: (message) => {
          this._handleServerMessage(message);
        },
        onerror: (err) => {
          if (!this.active || this.userStopped) {
            return;
          }
          const msg = err?.message || 'Live connection error';
          console.error('[LiveTutorSession] WebSocket error:', msg);
        },
        onclose: (event) => {
          if (!this.active || this.userStopped) {
            return;
          }
          // Only reconnect for the currently active socket.
          if (this.session && session !== this.session) {
            return;
          }
          this._handleUnexpectedClose(event, setupCompleted);
        },
      },
    });

    this.session = session;
    this.attemptingResume = false;
    this.consecutiveFailures = 0;
    this.onStatusChange?.('connected');
  }

  _sendKickoff() {
    if (!this.session) {
      return;
    }
    this.session.sendClientContent({
      turns: [{ role: 'user', parts: [{ text: KICKOFF_PROMPT }] }],
      turnComplete: true,
    });
  }

  sendRepeatRequest() {
    if (!this.session || !this.active) {
      return;
    }
    this.currentOutputText = '';
    this.session.sendClientContent({
      turns: [{ role: 'user', parts: [{ text: REPEAT_PROMPT }] }],
      turnComplete: true,
    });
  }

  sendAudioChunk(base64Pcm16) {
    if (!this.session || !this.active || this.reconnecting) {
      return;
    }
    try {
      this.session.sendRealtimeInput({
        audio: {
          data: base64Pcm16,
          mimeType: 'audio/pcm;rate=16000',
        },
      });
    } catch {
      // Ignore send attempts during socket teardown/reconnect.
    }
  }

  sendVideoFrame(base64Jpeg) {
    if (!this.session || !this.active || this.reconnecting) {
      return;
    }
    try {
      this.session.sendRealtimeInput({
        video: {
          data: base64Jpeg,
          mimeType: 'image/jpeg',
        },
      });
    } catch {
      // Ignore send attempts during socket teardown/reconnect.
    }
  }

  _handleServerMessage(message) {
    if (!this.active) {
      return;
    }

    if (message.sessionResumptionUpdate) {
      const { resumable, newHandle } = message.sessionResumptionUpdate;
      if (resumable && newHandle) {
        this.latestResumptionHandle = newHandle;
      }
    }

    if (message.goAway) {
      void this._reconnect({ preferResume: Boolean(this.latestResumptionHandle) });
      return;
    }

    if (message.toolCall?.functionCalls?.length) {
      const responses = [];
      for (const call of message.toolCall.functionCalls) {
        this.onToolCall?.(call.name, call.args || {});
        responses.push({
          id: call.id,
          name: call.name,
          response: { ok: true },
          scheduling: FunctionResponseScheduling.SILENT,
        });
      }
      try {
        this.session?.sendToolResponse({ functionResponses: responses });
      } catch {
        // Ignore if session already closed.
      }
    }

    const content = message.serverContent;
    if (!content) {
      return;
    }

    if (content.interrupted) {
      this.currentOutputText = '';
      this.onInterrupted?.();
    }

    if (content.inputTranscription?.text) {
      this.onInputTranscript?.(content.inputTranscription.text, Boolean(content.inputTranscription.finished));
    }

    if (content.outputTranscription?.text) {
      this.currentOutputText += content.outputTranscription.text;
      this.onOutputTranscript?.(
        this.currentOutputText.trim(),
        Boolean(content.outputTranscription.finished)
      );
    }

    const parts = content.modelTurn?.parts;
    if (Array.isArray(parts)) {
      for (const part of parts) {
        const inlineData = part?.inlineData;
        if (inlineData?.data && (!inlineData.mimeType || inlineData.mimeType.startsWith('audio/'))) {
          this.onAudioOut?.(inlineData.data);
        }
      }
    }

    if (content.turnComplete) {
      const completedText = this.currentOutputText.trim();
      this.currentOutputText = '';
      this.onTurnComplete?.(completedText);
    }
  }

  _handleUnexpectedClose(event, setupCompleted) {
    if (!this.session) {
      return;
    }

    const closeCode = event?.code;
    // Auth / bad request errors should surface immediately instead of retrying endlessly.
    if (!setupCompleted && (closeCode === 1008 || closeCode === 4001 || closeCode === 4003)) {
      this.active = false;
      this.onError?.(
        new Error(event?.reason || `Connection rejected (code ${closeCode}). Please check your API key.`)
      );
      return;
    }

    // If a resume attempt died or returned 1011, discard the handle as potentially poisoned.
    const shouldResume = Boolean(this.latestResumptionHandle) && !this.attemptingResume && closeCode !== 1011;
    if (!shouldResume) {
      this.latestResumptionHandle = null;
    }

    void this._reconnect({ preferResume: shouldResume });
  }

  async _reconnect({ preferResume }) {
    if (!this.active || this.userStopped || this.reconnecting) {
      return;
    }

    this.reconnecting = true;
    this.consecutiveFailures += 1;

    if (this.consecutiveFailures > 3) {
      this.reconnecting = false;
      this.active = false;
      this.onError?.(new Error('Lost connection to Gemini Live after multiple retries.'));
      return;
    }

    const oldSession = this.session;
    this.session = null;
    if (oldSession) {
      try {
        oldSession.close();
      } catch {
        // Ignore close error on stale socket.
      }
    }

    try {
      if (preferResume && this.latestResumptionHandle) {
        try {
          await this._openConnection({ isResume: true, forceNewToken: false });
          this.reconnecting = false;
          return;
        } catch {
          // Resume failed — discard handle and start a fresh session instead of retrying it.
          this.latestResumptionHandle = null;
        }
      }

      await this._openConnection({ isResume: false, forceNewToken: !this.manualApiKey });
      this.reconnecting = false;
      if (this.session && this.active) {
        this._sendKickoff();
      }
    } catch (err) {
      this.reconnecting = false;
      this.active = false;
      this.onError?.(err instanceof Error ? err : new Error('Failed to reconnect Live session'));
    }
  }

  close() {
    this.userStopped = true;
    this.active = false;
    this.reconnecting = false;
    this.latestResumptionHandle = null;
    this.activeToken = null;
    this.currentOutputText = '';

    if (this.session) {
      try {
        this.session.close();
      } catch {
        // Ignore close errors.
      }
      this.session = null;
    }
  }
}
