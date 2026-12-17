import type { ReactNode } from 'react';
import {
  CABINET_PRESETS, cabinetErrorField, cabinetFromPreset, cabinetsOf, capNestLevel, NEST_LEVELS,
  type CabinetConfig, type CabinetPresetId, type HardwarePrices, type NestLevel, type PlanInput, type SheetMaterial, type ValidationError,
} from '@panelura/contracts';
import { cabinetAt, updateCabinet } from '../lib/cabinets';

type NumericNestKey = 'kerfMm' | 'trimMm' | 'minOffcutLengthMm' | 'minOffcutWidthMm';

interface Props {
  inputs: PlanInput;
  /** Which cabinet of the project to edit (0 = the first). */
  index?: number;
  materials: SheetMaterial[];
  errors: ValidationError[];
  readOnly?: boolean;
  /** Highest nesting level the plan allows; omit to hide the control. */
  allowedLevel?: NestLevel;
  onChange: (update: (i: PlanInput) => PlanInput) => void;
}

export function ConfigForm({ inputs, index = 0, materials, errors, readOnly, allowedLevel, onChange }: Props) {
  const config = cabinetAt(inputs, index);
  const count = cabinetsOf(inputs).length;
  const nest = inputs.nest;
  const messages = (field: string) => errors.filter((e) => e.field === field).map((e) => e.message).join(' ');
  // Cabinet fields carry a "cabinets.<i>." prefix in multi-cabinet projects; nesting fields never do.
  const errorFor = (field: string) => messages(cabinetErrorField(index, count, field));
  const set = <K extends keyof CabinetConfig>(key: K, value: CabinetConfig[K]) =>
    onChange((i) => updateCabinet(i, index, (c) => ({ ...c, [key]: value })));
  const setHw = (key: keyof HardwarePrices, value: number) =>
    onChange((i) => updateCabinet(i, index, (c) => ({ ...c, hardware: { ...c.hardware, [key]: value } })));
  const hwNum = (key: keyof HardwarePrices, label: string) => (
    <NumberField key={key} label={label} step={1} value={config.hardware[key]} error={errorFor(`hardware.${key}`)} disabled={readOnly}
      onChange={(v) => setHw(key, v)} />
  );
  const num = (key: keyof CabinetConfig, label: string, step = 1) => (
    <NumberField key={key} label={label} step={step} value={config[key] as number} error={errorFor(key)} disabled={readOnly}
      onChange={(v) => set(key, v as never)} />
  );
  const nestNum = (key: NumericNestKey, label: string) => (
    <NumberField key={key} label={label} step={0.5} value={nest[key]} error={messages(key)} disabled={readOnly}
      onChange={(v) => onChange((i) => ({ ...i, nest: { ...i.nest, [key]: v } }))} />
  );
  // Keep the project's own copy of a material visible even if it was removed from the catalog.
  const options = (current: SheetMaterial) => (materials.some((m) => m.id === current.id) ? materials : [current, ...materials]);

  return (
    <form className="config" onSubmit={(e) => e.preventDefault()}>
      <fieldset disabled={readOnly}>
        <legend>Cabinet</legend>
        <label className="field">
          <span>Name</span>
          <input value={config.name} onChange={(e) => set('name', e.target.value)} />
        </label>
        <label className="field">
          <span>Start from a type</span>
          <select value="" aria-label="Start from a type"
            onChange={(e) => e.target.value && onChange((i) => updateCabinet(i, index, (c) => cabinetFromPreset(e.target.value as CabinetPresetId, c)))}>
            <option value="">Choose to replace sizes…</option>
            {CABINET_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
      </fieldset>

      <Section title="Size (mm)" disabled={readOnly}>
        {num('widthMm', 'Width')}
        {num('heightMm', 'Height (incl. toe kick)')}
        {num('depthMm', 'Depth')}
        {num('toeKickHeightMm', 'Toe kick height')}
        {num('toeKickSetbackMm', 'Toe kick setback')}
      </Section>

      <Section title="Materials" disabled={readOnly}>
        <MaterialSelect label="Carcass & doors" value={config.carcassMaterial} options={options(config.carcassMaterial)} error={errorFor('carcassMaterial')}
          onChange={(m) => set('carcassMaterial', m)} />
        <MaterialSelect label="Back" value={config.backMaterial} options={options(config.backMaterial)} error={errorFor('backMaterial')}
          onChange={(m) => set('backMaterial', m)} />
      </Section>

      <Section title="Back" disabled={readOnly}>
        <label className="field">
          <span>Back fixing</span>
          <select value={config.backType} onChange={(e) => set('backType', e.target.value as CabinetConfig['backType'])}>
            <option value="grooved">Grooved (slides into grooves)</option>
            <option value="overlay">Overlay (fixed to rear edges)</option>
          </select>
        </label>
        {config.backType === 'grooved' && (
          <>
            {num('grooveDepthMm', 'Groove depth', 0.5)}
            {num('backSetbackMm', 'Groove from rear edge', 0.5)}
          </>
        )}
      </Section>

      <Section title="Interior" disabled={readOnly}>
        {num('partitionCount', 'Partitions (vertical)')}
        <label className={`field check${errorFor('hangingRail') ? ' invalid' : ''}`}>
          <input type="checkbox" checked={config.hangingRail} onChange={(e) => set('hangingRail', e.target.checked)} />
          <span>Hanging rail in the left bay</span>
          {errorFor('hangingRail') && <em className="err">{errorFor('hangingRail')}</em>}
        </label>
        {num('shelfCount', config.partitionCount > 0 ? 'Shelves per bay' : 'Shelves')}
        {num('shelfFrontSetbackMm', 'Shelf front setback')}
        {num('shelfClearanceMm', 'Shelf side clearance (total)', 0.5)}
      </Section>

      <Section title="Doors & drawers" disabled={readOnly}>
        <label className={`field${errorFor('doorCount') ? ' invalid' : ''}`}>
          <span>Doors</span>
          <select value={config.doorCount} onChange={(e) => set('doorCount', Number(e.target.value))}>
            {[0, 1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n === 0 ? 'None' : n === 1 ? '1 door' : `${n} doors`}</option>)}
          </select>
          {errorFor('doorCount') && <em className="err">{errorFor('doorCount')}</em>}
        </label>
        {num('drawerCount', config.doorCount > 0 ? 'Drawers (above the doors)' : 'Drawers')}
        {config.drawerCount > 0 && config.doorCount > 0 && num('drawerFrontHeightMm', 'Drawer front height')}
        {config.drawerCount > 0 && num('drawerSideClearanceMm', 'Runner space per side', 0.5)}
        {(config.doorCount > 0 || config.drawerCount > 0) && num('doorGapMm', 'Gap between fronts', 0.5)}
      </Section>

      <Section title="Edge banding" disabled={readOnly}>
        {num('edgeBandThicknessMm', 'Thickness', 0.5)}
        <label className="field check">
          <input type="checkbox" checked={config.edgeBandDeductFromCut} onChange={(e) => set('edgeBandDeductFromCut', e.target.checked)} />
          <span>Take band thickness off the cut size</span>
        </label>
        {num('edgeBandAllowanceMm', 'Trim allowance per edge')}
        {num('edgeBandPricePerMeter', 'Price per metre (₹)')}
      </Section>

      <Section title="Hardware prices (₹)" disabled={readOnly}>
        {hwNum('hinge', 'Hinge, each')}
        {hwNum('drawerRunnerPair', 'Drawer runner, per pair')}
        {hwNum('handle', 'Handle, each')}
        {hwNum('shelfSupport', 'Shelf pin, each')}
        {hwNum('hangingRailPerMeter', 'Hanging rail, per metre')}
      </Section>

      <Section title={count > 1 ? 'Cutting (whole project)' : 'Cutting'} disabled={readOnly}>
        {nestNum('kerfMm', 'Saw kerf (mm)')}
        {nestNum('trimMm', 'Sheet edge trim (mm)')}
        {nestNum('minOffcutLengthMm', 'Keep offcuts longer than (mm)')}
        {nestNum('minOffcutWidthMm', 'and wider than (mm)')}
        {allowedLevel && (
          <div className="field">
            <label htmlFor="nest-level">Nesting depth</label>
            <select id="nest-level" value={capNestLevel(nest.level, allowedLevel)} disabled={readOnly}
              onChange={(e) => onChange((i) => ({ ...i, nest: { ...i.nest, level: e.target.value as NestLevel } }))}>
              {NEST_LEVELS.map((l) => (
                <option key={l} value={l} disabled={capNestLevel(l, allowedLevel) !== l}>
                  {{ basic: 'Basic: 1 strategy', standard: 'Optimized: 6 strategies', advanced: 'Advanced: 30 strategies' }[l]}{capNestLevel(l, allowedLevel) !== l ? ' (upgrade)' : ''}
                </option>
              ))}
            </select>
          </div>
        )}
      </Section>
    </form>
  );
}

function Section({ title, disabled, children }: { title: string; disabled?: boolean; children: ReactNode }) {
  return (
    <fieldset disabled={disabled}>
      <legend>{title}</legend>
      {children}
    </fieldset>
  );
}

function NumberField({ label, value, step, error, disabled, onChange }: {
  label: string; value: number; step: number; error: string; disabled?: boolean; onChange: (v: number) => void;
}) {
  return (
    <label className={`field${error ? ' invalid' : ''}`}>
      <span>{label}</span>
      <input type="number" step={step} value={Number.isFinite(value) ? value : ''} disabled={disabled} aria-label={label}
        onChange={(e) => onChange(e.target.value === '' ? Number.NaN : Number(e.target.value))} />
      {error && <em className="err">{error}</em>}
    </label>
  );
}

function MaterialSelect({ label, value, options, error, onChange }: {
  label: string; value: SheetMaterial; options: SheetMaterial[]; error: string; onChange: (m: SheetMaterial) => void;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value.id} onChange={(e) => onChange(options.find((m) => m.id === e.target.value)!)}>
        {options.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name} — {m.sheetLengthMm}×{m.sheetWidthMm}{m.hasGrain ? ', grain' : ''}, ₹{m.pricePerSheet}
          </option>
        ))}
      </select>
      {error && <em className="err">{error}</em>}
    </label>
  );
}

/** Fields the engine cannot receive (JSON has no NaN): report them here instead. */
export function nonFiniteErrors(inputs: PlanInput): ValidationError[] {
  const out: ValidationError[] = [];
  const cabinets = cabinetsOf(inputs);
  const bad = (v: unknown) => typeof v === 'number' && !Number.isFinite(v);
  cabinets.forEach((c, i) => {
    const label = cabinets.length > 1 ? `Cabinet ${i + 1} (${c.name}): ` : '';
    const push = (k: string) => out.push({ field: cabinetErrorField(i, cabinets.length, k), message: `${label}Enter a number.` });
    for (const [k, v] of Object.entries(c)) if (bad(v)) push(k);
    for (const [k, v] of Object.entries(c.hardware ?? {})) if (bad(v)) push(`hardware.${k}`);
  });
  for (const [k, v] of Object.entries(inputs.nest)) if (bad(v)) out.push({ field: k, message: 'Enter a number.' });
  return out;
}
