interface Props<T extends string> {
  name: string;
  label: string;
  options: readonly T[];
  value: T;
  nameOf?: (option: T) => string;
  onChange: (option: T) => void;
}

/** Pick one. Real radio buttons underneath, so arrow keys and screen readers work without extra code. */
export function Choice<T extends string>({ name, label, options, value, nameOf = (option) => option, onChange }: Props<T>) {
  return (
    <fieldset className="field">
      <legend className="field-name">{label}</legend>
      <div className="cells">
        {options.map((option) => (
          <label key={option} className="option">
            <input type="radio" name={name} checked={option === value} onChange={() => onChange(option)} />
            {nameOf(option)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
