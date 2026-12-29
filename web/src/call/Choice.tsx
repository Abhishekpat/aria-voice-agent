interface Props<T extends string> {
  name: string;
  label: string;
  options: readonly T[];
  value: T;
  /** "list": one row each, with a description. "cells": side by side. */
  look: "list" | "cells";
  /** Put the label beside the options to save height. */
  inline?: boolean;
  describe: (option: T) => { title: string; detail?: string };
  onChange: (option: T) => void;
}

/** Pick one. Real radio buttons underneath, so arrow keys and screen readers work without extra code. */
export function Choice<T extends string>({ name, label, options, value, look, inline, describe, onChange }: Props<T>) {
  return (
    <fieldset className={inline ? "field field-inline" : "field"}>
      <legend className="field-name">{label}</legend>
      <div className={`choice choice-${look}`}>
        {options.map((option) => {
          const { title, detail } = describe(option);
          return (
            <label key={option} className="option">
              <input type="radio" name={name} checked={option === value} onChange={() => onChange(option)} />
              <b>{title}</b>
              {detail && <span>{detail}</span>}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
