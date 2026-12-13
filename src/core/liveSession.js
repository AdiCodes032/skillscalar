import {
  EndSensitivity,
  FunctionResponseScheduling,
  GoogleGenAI,
  MediaResolution,
  Modality,
  StartSensitivity,
} from '@google/genai';
import { TUTOR_TOOLS } from './tools.js';
import { getSystemPrompt, KICKOFF_PROMPT, REPEAT_PROMPT } from './promptLoader.js';

const INPUT_LANGUAGE_HINTS = ['hi', 'bn', 'mr', 'en'];
const CONTEXT_TRIGGER_TOKENS = '50000';
const CONTEXT_TARGET_TOKENS = '15000';
const VAD_SILENCE_MS = 1500;
const VAD_PREFIX_PADDING_MS = 200;

export class LiveTutorSession {
  constructor({
    model,
    manualApiKey = '',
    userNotes = '',
    tokenClient,
    eventLogger = null,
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
    this.userNotes = typeof userNotes === 'string' ? userNotes : '';
    this.tokenClient = tokenClient;
    this.eventLogger = eventLogger;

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

    this.systemPrompt = getSystemPrompt(this.userNotes);
    await this._openConnection({ isResume: false });

    if (this.session && this.active) {
      this._sendKickoff();
    }
  }

  async _mintEphemeralToken() {
    if (!this.tokenClient) {
      throw new Error('TokenClient is required when no manual API key is provided');
    }
    const data = await this.tokenClient.mintToken();
    if (!data?.name) {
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
          this.eventLogger?.emit('error', { message: msg });
        },
        onclose: (event) => {
          if (!this.active || this.userStopped) {
            return;
          }
          // Only reconnect for the currently active socket.
          if (this.session && session !== this.session) {
            return;
          }
          this.eventLogger?.flushTurn();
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
      this.eventLogger?.recordAudioChunk();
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
      this.eventLogger?.recordFrameSent();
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
      this.eventLogger?.emit('goaway', { timeLeft: message.goAway.timeLeft ?? null });
      this.eventLogger?.flushTurn();
      void this._reconnect({ preferResume: Boolean(this.latestResumptionHandle) });
      return;
    }

    if (message.usageMetadata) {
      const turnId = this.eventLogger?.getCurrentTurnId();
      this.eventLogger?.markTurnActivity();
      this.eventLogger?.emit('usage', {
        usageMetadata: message.usageMetadata,
        turnId,
      });
    }

    if (message.toolCall?.functionCalls?.length) {
      void this._handleToolCalls(message.toolCall.functionCalls);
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
      this.eventLogger?.bufferUserText(content.inputTranscription.text);
      this.onInputTranscript?.(content.inputTranscription.text, Boolean(content.inputTranscription.finished));
    }

    if (content.outputTranscription?.text) {
      this.eventLogger?.bufferModelText(content.outputTranscription.text);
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
      this.eventLogger?.flushTurn();
      const completedText = this.currentOutputText.trim();
      this.currentOutputText = '';
      this.onTurnComplete?.(completedText);
    }
  }

  async _handleToolCalls(calls) {
    const responses = [];
    for (const call of calls) {
      const turnId = this.eventLogger?.getCurrentTurnId();
      this.eventLogger?.markTurnActivity();
      this.eventLogger?.emit('tool_call', {
        name: call.name,
        args: call.args || {},
        turnId,
      });

      let result;
      try {
        result = await this.onToolCall?.(call.name, call.args || {});
      } catch (err) {
        console.error(`[LiveTutorSession] Tool ${call.name} failed:`, err);
        result = { ok: false, reason: 'error' };
      }
      if (!this.active) {
        return;
      }
      const normalizedResult = result && typeof result === 'object' ? result : { ok: true };
      this.eventLogger?.emit('tool_result', {
        name: call.name,
        result: normalizedResult,
        turnId,
      });
      responses.push({
        id: call.id,
        name: call.name,
        response: normalizedResult,
        scheduling: FunctionResponseScheduling.SILENT,
      });
    }
    try {
      this.session?.sendToolResponse({ functionResponses: responses });
    } catch {
      // Ignore if session already closed.
    }
  }

  _handleUnexpectedClose(event, setupCompleted) {
    if (!this.session) {
      return;
    }

    const closeCode = event?.code;
    this.eventLogger?.emit('error', {
      code: closeCode ?? null,
      reason: event?.reason || '',
      message: event?.reason || `WebSocket closed (code ${closeCode ?? 'unknown'})`,
    });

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
      const err = new Error('Lost connection to Gemini Live after multiple retries.');
      this.eventLogger?.emit('error', { message: err.message });
      this.onError?.(err);
      return;
    }

    this.eventLogger?.emit('reconnect', {
      preferResume: Boolean(preferResume && this.latestResumptionHandle),
      attempt: this.consecutiveFailures,
    });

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
          // Resume failed - discard handle and start a fresh session instead of retrying it.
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
      const errorObj = err instanceof Error ? err : new Error('Failed to reconnect Live session');
      this.eventLogger?.emit('error', { message: errorObj.message });
      this.onError?.(errorObj);
    }
  }

  close() {
    this.userStopped = true;
    this.active = false;
    this.reconnecting = false;
    this.latestResumptionHandle = null;
    this.activeToken = null;
    this.currentOutputText = '';
    this.eventLogger?.flushTurn();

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
