import { Behavior, Type } from '@google/genai';

export const TUTOR_TOOLS = [
  {
    functionDeclarations: [
      {
        name: 'report_step',
        behavior: Behavior.NON_BLOCKING,
        description:
          'Call silently every time you give a new single-step instruction to the user (status="instructed") or after inspecting the screen to verify the result of a step (status="completed", "wrong_screen", or "unclear"). Never call this without updating status accurately based on what is actually visible on the screen.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            goal: {
              type: Type.STRING,
              description: 'Short description of the user task goal, e.g. "Send an email in Gmail".',
            },
            step_index: {
              type: Type.INTEGER,
              description: '1-based index of the current step in the task.',
            },
            status: {
              type: Type.STRING,
              format: 'enum',
              enum: ['instructed', 'completed', 'wrong_screen', 'unclear'],
              description:
                'Use "instructed" when giving a step, "completed" only when the screen confirms the action worked, "wrong_screen" if the screen shows an unexpected page/popup, and "unclear" if the screen did not visibly change or is ambiguous.',
            },
            hint_level: {
              type: Type.INTEGER,
              description:
                'Hint escalation level from 0 to 3: 0 = plain instruction, 1 = rephrased simpler instruction, 2 = landmark/position cue, 3 = very explicit colour/label/location cue.',
            },
            language: {
              type: Type.STRING,
              description:
                'Detected spoken language of the user, e.g. "English", "Hindi", "Bengali", "Marathi", or "Hinglish".',
            },
          },
          required: ['goal', 'step_index', 'status', 'hint_level', 'language'],
        },
      },
      {
        name: 'request_help',
        behavior: Behavior.NON_BLOCKING,
        description:
          'Call silently when the user needs human assistance or a safety intervention: "stuck" after hint_level 3 still fails; "sensitive_info_on_screen" immediately when a password, OTP, card number, PIN, or bank detail is visible; "unreadable_screen" when text is too small or blurry to verify; "unsafe_task" if the task looks like a scam or coercive payment/OTP request.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            reason: {
              type: Type.STRING,
              format: 'enum',
              enum: ['stuck', 'sensitive_info_on_screen', 'unreadable_screen', 'unsafe_task'],
              description: 'Why help or safety warning is triggered.',
            },
          },
          required: ['reason'],
        },
      },
      {
        name: 'complete_task',
        behavior: Behavior.NON_BLOCKING,
        description:
          'Call silently only once the shared screen visibly confirms the user has successfully finished their whole task.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            goal: {
              type: Type.STRING,
              description: 'The task the user just completed.',
            },
            total_steps: {
              type: Type.INTEGER,
              description: 'Total number of steps completed in this task.',
            },
            hints_used: {
              type: Type.INTEGER,
              description: 'Total number of extra hints (hint_level > 0) given during the task.',
            },
          },
          required: ['goal', 'total_steps', 'hints_used'],
        },
      },
      {
        name: 'highlight',
        behavior: Behavior.NON_BLOCKING,
        description:
          'Call silently to draw a temporary outline around an on-screen target you are telling the user to click or find. Pass box = [ymin, xmin, ymax, xmax] as four integers normalised 0-1000 relative to the full shared screen frame.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            box: {
              type: Type.ARRAY,
              items: { type: Type.INTEGER },
              description:
                'Normalized bounding box [ymin, xmin, ymax, xmax] with four integers from 0 to 1000 relative to the full shared frame.',
            },
          },
          required: ['box'],
        },
      },
      {
        name: 'save_memory',
        behavior: Behavior.NON_BLOCKING,
        description:
          'Call silently only after the user says a clear yes to remembering a helpful note. Pass one short English line (max 150 characters, no sensitive info, numbers, links, or emails).',
        parameters: {
          type: Type.OBJECT,
          properties: {
            line: {
              type: Type.STRING,
              description: 'One concise English sentence/note about the user (max 150 characters).',
            },
          },
          required: ['line'],
        },
      },
      {
        name: 'compress_memory',
        behavior: Behavior.NON_BLOCKING,
        description:
          'Call silently when tidying full memory or removing something the user asked to forget (after their spoken yes). Pass the whole rewritten memory in English (at most 1000 characters, non-empty).',
        parameters: {
          type: Type.OBJECT,
          properties: {
            text: {
              type: Type.STRING,
              description: 'The complete rewritten memory notes in English (1 to 1000 characters).',
            },
          },
          required: ['text'],
        },
      },
    ],
  },
];
