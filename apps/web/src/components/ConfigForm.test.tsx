import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultPlanInput, STARTER_MATERIALS, type PlanInput } from '@panelura/contracts';
import { ConfigForm, nonFiniteErrors } from './ConfigForm';

afterEach(cleanup);

describe('ConfigForm', () => {
  it('sends a numeric edit through the updater', async () => {
    const onChange = vi.fn();
    const inputs = defaultPlanInput();
    render(<ConfigForm inputs={inputs} materials={STARTER_MATERIALS} errors={[]} onChange={onChange} />);
    const width = screen.getByLabelText('Width');
    await userEvent.clear(width);
    const update = onChange.mock.calls.at(-1)![0] as (i: PlanInput) => PlanInput;
    expect(Number.isNaN(update(inputs).cabinet.widthMm)).toBe(true);
  });

  it('shows the engine error next to its field', () => {
    render(<ConfigForm inputs={defaultPlanInput()} materials={STARTER_MATERIALS} errors={[{ field: 'shelfCount', message: 'Too many shelves.' }]} onChange={() => {}} />);
    expect(screen.getByText('Too many shelves.')).toBeTruthy();
  });

  it('disables every input when read-only', () => {
    render(<ConfigForm inputs={defaultPlanInput()} materials={STARTER_MATERIALS} errors={[]} readOnly onChange={() => {}} />);
    expect((screen.getByLabelText('Width') as HTMLInputElement).disabled).toBe(true);
  });

  it('keeps a project material that is no longer in the catalog selectable', () => {
    const inputs = defaultPlanInput();
    render(<ConfigForm inputs={inputs} materials={STARTER_MATERIALS.slice(1)} errors={[]} onChange={() => {}} />);
    expect(screen.getAllByRole('option', { name: new RegExp(inputs.cabinet.carcassMaterial.name) }).length).toBeGreaterThan(0);
  });
});

describe('nonFiniteErrors', () => {
  it('reports blank number fields that JSON cannot carry', () => {
    const i = defaultPlanInput();
    i.cabinet.depthMm = Number.NaN;
    i.nest.kerfMm = Number.NaN;
    expect(nonFiniteErrors(i).map((e) => e.field).sort()).toEqual(['depthMm', 'kerfMm']);
  });
});
