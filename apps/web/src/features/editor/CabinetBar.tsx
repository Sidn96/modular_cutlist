import { useState } from 'react';
import { CABINET_PRESETS, cabinetFromPreset, cabinetsOf, MAX_CABINETS, type CabinetPresetId, type PlanInput, type ValidationError } from '@panelura/contracts';
import { addCabinet, canAddCabinet, duplicateCabinet, removeCabinet } from '../../lib/cabinets';
import { Button } from '../../components/common/ui';

interface Props {
  inputs: PlanInput;
  selected: number;
  errors: ValidationError[];
  readOnly?: boolean;
  onSelect: (index: number) => void;
  onChange: (update: (i: PlanInput) => PlanInput) => void;
}

/** The cabinets in a project: pick one to edit, add from a type, duplicate or remove. */
export function CabinetBar({ inputs, selected, errors, readOnly, onSelect, onChange }: Props) {
  const cabinets = cabinetsOf(inputs);
  const [preset, setPreset] = useState<CabinetPresetId>('base');
  const hasErrors = (i: number) => cabinets.length > 1 && errors.some((e) => e.field.startsWith(`cabinets.${i}.`));

  return (
    <div className="border-b border-line px-3 py-2 text-sm">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted">Cabinets ({cabinets.length})</span>
      </div>
      <ul className="mb-2 flex flex-wrap gap-1" role="listbox" aria-label="Cabinets in this project">
        {cabinets.map((c, i) => (
          <li key={i}>
            <button type="button" role="option" aria-selected={i === selected} onClick={() => onSelect(i)}
              className={`rounded-md border px-2 py-0.5 text-xs ${i === selected ? 'border-accent bg-accent/10 text-fg' : 'border-line text-muted hover:text-fg'} ${hasErrors(i) ? 'text-danger' : ''}`}
              title={c.name}>
              C{i + 1} · {c.name.length > 18 ? `${c.name.slice(0, 17)}…` : c.name}{hasErrors(i) ? ' !' : ''}
            </button>
          </li>
        ))}
      </ul>
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-1">
          <select className="w-full rounded-md border border-line bg-bg px-1.5 py-1 text-xs" value={preset} aria-label="Type of cabinet to add"
            onChange={(e) => setPreset(e.target.value as CabinetPresetId)}>
            {CABINET_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
          <Button variant="ghost" disabled={!canAddCabinet(inputs)} title={canAddCabinet(inputs) ? undefined : `A project holds up to ${MAX_CABINETS} cabinets`}
            onClick={() => { onChange((i) => addCabinet(i, cabinetFromPreset(preset, cabinetsOf(i)[selected]))); onSelect(cabinets.length); }}>+ Add</Button>
          <Button variant="ghost" disabled={!canAddCabinet(inputs)} onClick={() => { onChange((i) => duplicateCabinet(i, selected)); onSelect(cabinets.length); }}>Duplicate</Button>
          <Button variant="ghost" disabled={cabinets.length <= 1}
            onClick={() => {
              if (!confirm(`Remove ${cabinets[selected]?.name ?? 'this cabinet'} from the project?`)) return;
              onChange((i) => removeCabinet(i, selected));
              onSelect(Math.max(0, selected - 1));
            }}>Remove</Button>
        </div>
      )}
    </div>
  );
}
