import { create } from 'zustand';
import type { PlanInput } from '@panelura/contracts';

const HISTORY_LIMIT = 100;

export type SaveState = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict';

export interface EditorState {
  projectId: string | null;
  name: string;
  inputs: PlanInput | null;
  /** Server revision the current inputs are based on (sent as If-Match). */
  revision: number;
  saveState: SaveState;
  saveError: string | null;
  past: PlanInput[];
  future: PlanInput[];

  load(p: { id: string; name: string; inputs: PlanInput; currentRevision: number }): void;
  edit(update: (inputs: PlanInput) => PlanInput): void;
  undo(): void;
  redo(): void;
  saving(): void;
  saved(revision: number, savedInputs: PlanInput): void;
  failed(message: string, conflict?: boolean): void;
  rename(name: string): void;
}

export const useEditor = create<EditorState>((set, get) => ({
  projectId: null,
  name: '',
  inputs: null,
  revision: 0,
  saveState: 'saved',
  saveError: null,
  past: [],
  future: [],

  load: (p) => set({ projectId: p.id, name: p.name, inputs: p.inputs, revision: p.currentRevision, saveState: 'saved', saveError: null, past: [], future: [] }),

  edit: (update) => {
    const { inputs, past } = get();
    if (!inputs) return;
    const next = update(inputs);
    if (next === inputs) return;
    set({ inputs: next, past: [...past, inputs].slice(-HISTORY_LIMIT), future: [], saveState: 'dirty' });
  },

  undo: () => {
    const { inputs, past, future } = get();
    const prev = past[past.length - 1];
    if (!inputs || !prev) return;
    set({ inputs: prev, past: past.slice(0, -1), future: [inputs, ...future], saveState: 'dirty' });
  },

  redo: () => {
    const { inputs, past, future } = get();
    const next = future[0];
    if (!inputs || !next) return;
    set({ inputs: next, past: [...past, inputs], future: future.slice(1), saveState: 'dirty' });
  },

  saving: () => set({ saveState: 'saving', saveError: null }),

  // Stay dirty if the user kept editing while the save was in flight.
  saved: (revision, savedInputs) => set({ revision, saveState: get().inputs === savedInputs ? 'saved' : 'dirty' }),

  failed: (message, conflict = false) => set({ saveState: conflict ? 'conflict' : 'error', saveError: message }),

  rename: (name) => set({ name }),
}));
