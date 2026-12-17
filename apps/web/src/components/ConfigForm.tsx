import type { ReactNode } from 'react';
import { capNestLevel, NEST_LEVELS, type CabinetConfig, type NestLevel, type PlanInput, type SheetMaterial, type ValidationError } from '@panelura/contracts';

type NumericNestKey = 'kerfMm' | 'trimMm' | 'minOffcutLengthMm' | 'minOffcutWidthMm';

interface Props {
  inputs: PlanInput;
  materials: SheetMaterial[];
  errors: ValidationError[];
  readOnly?: boolean;
  /** Highest nesting level the plan allows; omit to hide the control. */
  allowedLevel?: NestLevel;
  onChange: (update: (i: PlanInput) => PlanInput) => void;
}

export function ConfigForm({ inputs, materials, errors, readOnly, allowedLevel, onChange }: Props) {
  const config = inputs.cabinet;
  const nest = inputs.nest;
  const errorFor = (field: string) => errors.filter((e) => e.field === field).map((e) => e.message).join(' ');
  const set = <K extends keyof CabinetConfig>(key: K, value: CabinetConfig[K]) =>
    onChange((i) => ({ ...i, cabinet: { ...i.cabinet, [key]: value } }));
  const num = (key: keyof CabinetConfig, label: string, step = 1) => (
    <NumberField key={key} label={label} step={step} value={config[key] as number} error={errorFor(key)} disabled={readOnly}
      onChange={(v) => set(key, v as never)} />
  );
  const nestNum = (key: NumericNestKey, label: string) => (
    <NumberField key={key} label={label} step={0.5} value={nest[key]} error={errorFor(key)} disabled={readOnly}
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

      <Section title="Shelves & doors" disabled={readOnly}>
        {num('shelfCount', 'Shelves')}
        {num('shelfFrontSetbackMm', 'Shelf front setback')}
        {num('shelfClearanceMm', 'Shelf side clearance (total)', 0.5)}
        <label className="field">
          <span>Doors</span>
          <select value={config.doorCount} onChange={(e) => set('doorCount', Number(e.target.value))}>
            <option value={0}>None</option>
            <option value={1}>1 door</option>
            <option value={2}>2 doors</option>
          </select>
          {errorFor('doorCount') && <em className="err">{errorFor('doorCount')}</em>}
        </label>
        {config.doorCount > 0 && num('doorGapMm', 'Door gap', 0.5)}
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

      <Section title="Cutting" disabled={readOnly}>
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
  for (const [k, v] of Object.entries(inputs.cabinet)) if (typeof v === 'number' && !Number.isFinite(v)) out.push({ field: k, message: 'Enter a number.' });
  for (const [k, v] of Object.entries(inputs.nest)) if (typeof v === 'number' && !Number.isFinite(v)) out.push({ field: k, message: 'Enter a number.' });
  return out;
}
