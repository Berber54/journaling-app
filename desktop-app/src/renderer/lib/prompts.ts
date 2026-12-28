import { escapeHtml } from '../../shared/entryHtml';
import { dayNumber } from './dates';

/**
 * Writing prompts, in the spirit of Journal's reflection suggestions — but
 * written by hand and chosen on this computer, with no AI involved. The choice
 * depends on the time of day and on whether the entry has photos, and changes
 * from day to day.
 */

const GENERAL = [
  'What made today different from yesterday?',
  'What’s something small that went right today?',
  'What are you looking forward to this week?',
  'Who made a difference to your day, and how?',
  'What’s been on your mind that you haven’t said out loud?',
  'What did you learn recently that surprised you?',
  'Describe a moment today you’d like to remember in ten years.',
  'What are you grateful for right now?',
  'What would you tell yourself from a year ago?',
  'What’s a decision you’re weighing at the moment?',
  'When did you last feel completely at ease? What were you doing?',
  'What’s something you’re proud of that no one else noticed?',
  'What drained your energy today, and what gave it back?',
  'Write about a conversation that stayed with you.',
  'What’s a habit you’d like to start — or stop?',
  'Describe where you are right now, using all five senses.',
  'What’s a worry you can let go of tonight?',
  'Who do you miss, and what would you say to them?',
  'What made you laugh recently?',
  'What does a good day look like for you right now?',
  'What’s a place that feels like home, and why?',
  'What did you do today just for yourself?',
  'What’s something you changed your mind about?',
  'Write a thank-you note you’ll never send.',
  'What’s the best thing you ate this week?',
  'What are you curious about lately?',
  'What would make tomorrow a little better?',
  'Describe a kindness you gave or received.',
  'What song, book or show has been with you this week?',
  'What’s a memory that came back to you unexpectedly?',
  'What are you avoiding, and what’s one small step toward it?',
  'If today had a title, what would it be?',
];

const MORNING = [
  'How did you sleep, and what’s the first thing on your mind?',
  'What’s one thing you want to make time for today?',
  'How do you want to feel by the end of today?',
  'What are you looking forward to this morning?',
];

const EVENING = [
  'What was the high point of your day? The low point?',
  'What do you want to remember about today?',
  'What did today teach you?',
  'What can you leave behind before you sleep?',
];

const PHOTOS = [
  'What was happening just before this photo was taken?',
  'Who were you with here, and what were you talking about?',
  'What doesn’t the photo show that you want to remember?',
  'Why did you want to capture this moment?',
  'How did this place feel — the sounds, the smells, the weather?',
];

const PLACE = [
  'What brought you here?',
  'What will you remember most about this place?',
];

/** Small, seeded shuffle: the same day gives the same order. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(list: T[], rand: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export interface PromptContext {
  hasPhotos: boolean;
  hasPlace: boolean;
  /** Shuffles again each time it changes. */
  round: number;
  now?: Date;
}

/** A handful of prompts for this entry, most fitting first. */
export function pickPrompts({ hasPhotos, hasPlace, round, now = new Date() }: PromptContext, count = 5): string[] {
  const rand = seeded(dayNumber(now) * 31 + round * 7919);
  const hour = now.getHours();
  const timely = hour >= 5 && hour < 11 ? MORNING : hour >= 18 ? EVENING : [];
  const special = [...(hasPhotos ? PHOTOS : []), ...(hasPlace ? PLACE : [])];
  const lead = shuffle(special, rand).slice(0, 2);
  const rest = shuffle([...timely, ...GENERAL], rand);
  const out: string[] = [];
  for (const p of [...lead, ...rest]) {
    if (!out.includes(p)) out.push(p);
    if (out.length >= count) break;
  }
  return out;
}

/** The prompt of the day, for Suggestions. */
export function promptOfTheDay(now = new Date()): string {
  return pickPrompts({ hasPhotos: false, hasPlace: false, round: 0, now }, 1)[0];
}

/** Prompts are written into an entry in the accent colour, as Journal shows them. */
const PROMPT_STYLE = 'color: rgb(123, 104, 238); font-weight: 600;';

/** A prompt as entry HTML: the prompt on its own line, then an empty line to write on. */
export function promptHtml(prompt: string): string {
  return `<div><span style="${PROMPT_STYLE}">${escapeHtml(prompt)}</span></div><div><br></div>`;
}
