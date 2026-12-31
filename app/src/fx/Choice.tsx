import './Choice.css';

/* A row of real radio buttons that reads as one control. */
export function Choice<T extends string | number>({ label, value, onChange, options }: {
  label: string; value: T; onChange: (v: T) => void; options: readonly (readonly [T, string])[];
}) {
  return (
    <fieldset className="fx-choice">
      <legend>{label}</legend>
      <div>{options.map(([v, text]) => (
        <label key={v}><input className="vh" type="radio" name={label} checked={v === value} onChange={() => onChange(v)} /><span>{text}</span></label>
      ))}</div>
    </fieldset>
  );
}
