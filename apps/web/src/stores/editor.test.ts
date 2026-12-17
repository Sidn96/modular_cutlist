import { beforeEach, describe, expect, it } from 'vitest';
import { defaultPlanInput } from '@panelura/contracts';
import { useEditor } from './editor';

const s = () => useEditor.getState();
const setWidth = (w: number) => s().edit((i) => ({ ...i, cabinet: { ...i.cabinet, widthMm: w } }));

describe('editor store', () => {
  beforeEach(() => s().load({ id: 'p1', name: 'P', inputs: defaultPlanInput(), currentRevision: 3 }));

  it('undoes and redoes edits', () => {
    setWidth(650);
    setWidth(700);
    expect(s().inputs!.cabinet.widthMm).toBe(700);
    s().undo();
    expect(s().inputs!.cabinet.widthMm).toBe(650);
    s().undo();
    expect(s().inputs!.cabinet.widthMm).toBe(600);
    s().undo(); // nothing left
    expect(s().inputs!.cabinet.widthMm).toBe(600);
    s().redo();
    s().redo();
    expect(s().inputs!.cabinet.widthMm).toBe(700);
  });

  it('a new edit clears the redo stack', () => {
    setWidth(650);
    s().undo();
    setWidth(620);
    s().redo();
    expect(s().inputs!.cabinet.widthMm).toBe(620);
  });

  it('tracks save state, including edits made during a save', () => {
    setWidth(650);
    expect(s().saveState).toBe('dirty');
    const sent = s().inputs!;
    s().saving();
    setWidth(660);
    s().saved(4, sent);
    expect(s().revision).toBe(4);
    expect(s().saveState).toBe('dirty');
    const sent2 = s().inputs!;
    s().saving();
    s().saved(5, sent2);
    expect(s().saveState).toBe('saved');
  });

  it('records conflicts', () => {
    s().failed('changed elsewhere', true);
    expect(s().saveState).toBe('conflict');
  });

  it('caps history at 100 steps', () => {
    for (let i = 0; i < 150; i++) setWidth(600 + i);
    expect(s().past).toHaveLength(100);
  });
});
