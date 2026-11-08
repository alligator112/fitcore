import { useId, type InputHTMLAttributes, type ReactNode } from 'react';

/** Поле формы: подпись, подсказка и ошибка связаны с полем для экранных дикторов. */
export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: (props: { id: string; 'aria-invalid': boolean; 'aria-describedby'?: string }) => ReactNode;
}) {
  const id = useId();
  const describedBy = error ? `${id}-err` : hint ? `${id}-hint` : undefined;
  return (
    <div className={`field ${error ? 'has-error' : ''}`}>
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      {children({ id, 'aria-invalid': Boolean(error), 'aria-describedby': describedBy })}
      {error ? (
        <p id={`${id}-err`} className="field-error" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="field-hint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/**
 * На телефоне поле активирует сам человек нажатием. iOS внутри встроенной страницы показывает
 * курсор и клавиатуру при автофокусе, но нажатия до поля не доходят (нашли коллеги на iPhone).
 */
export const AUTO_FOCUS = typeof matchMedia === 'function' && !matchMedia('(pointer: coarse)').matches;

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input className="input" {...props} />;
}

/** Числовое поле: принимает и «82,5», и «82.5»; хранит строку, разбор — у владельца формы. */
export function DecimalInput({ suffix, ...props }: { suffix?: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="input-wrap">
      <input className="input" inputMode="decimal" autoComplete="off" {...props} />
      {suffix && <span className="input-suffix">{suffix}</span>}
    </div>
  );
}

/** Выбор одного варианта карточками (радиокнопки). */
export function ChoiceCards<T extends string>({
  name,
  value,
  options,
  onChange,
  label,
  columns = 1,
  error,
}: {
  name: string;
  value: T | null;
  options: { value: T; label: string; hint?: string }[];
  onChange: (v: T) => void;
  label: string;
  columns?: 1 | 2 | 3;
  error?: string;
}) {
  return (
    <fieldset className="choice-set">
      <legend className="field-label">{label}</legend>
      <div className={`choice-grid cols-${columns}`}>
        {options.map((o) => (
          <label key={o.value} className={`choice ${value === o.value ? 'selected' : ''}`}>
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              onChange={() => onChange(o.value)}
            />
            <span className="choice-label">{o.label}</span>
            {o.hint && <span className="choice-hint">{o.hint}</span>}
          </label>
        ))}
      </div>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}

/** Выбор нескольких вариантов «таблетками». */
export function Chips<T extends string>({
  values,
  options,
  onChange,
  label,
}: {
  values: T[];
  options: { value: T; label: string }[];
  onChange: (v: T[]) => void;
  label: string;
}) {
  const toggle = (v: T) => onChange(values.includes(v) ? values.filter((x) => x !== v) : [...values, v]);
  return (
    <fieldset className="choice-set">
      <legend className="field-label">{label}</legend>
      <div className="chips">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            className={`chip ${values.includes(o.value) ? 'selected' : ''}`}
            aria-pressed={values.includes(o.value)}
            onClick={() => toggle(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** Выбор целого числа кнопками − / + (например, тренировок в неделю). */
export function Stepper({
  value,
  min,
  max,
  onChange,
  label,
  format = String,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  label: string;
  format?: (v: number) => string;
}) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="stepper" role="group" aria-label={label}>
        <button type="button" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} aria-label="Меньше">
          −
        </button>
        <output aria-live="polite">{format(value)}</output>
        <button type="button" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label="Больше">
          +
        </button>
      </div>
    </div>
  );
}
