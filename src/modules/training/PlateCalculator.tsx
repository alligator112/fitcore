import { useEffect, useRef, useState } from 'react';
import { formatNumber } from '@/core/calc/units';
import { Segmented, Sheet } from '@/ui/components';
import { AUTO_FOCUS, DecimalInput, Field } from '@/ui/forms';
import { parseDecimal } from '../profile/validation';
import { BARS, platesPerSide, warmupLadder } from './plates';

const plateText = (plates: number[]) => (plates.length ? plates.map((p) => formatNumber(p, 2)).join(' + ') : 'только гриф');

/** Как нагрузить штангу: блины на сторону (в цветах олимпийских дисков) и подводящие подходы. */
export function PlateCalculator({ name, initialKg, onClose }: { name: string; initialKg: number | null; onClose: () => void }) {
  const [value, setValue] = useState(initialKg !== null ? String(initialKg).replace('.', ',') : '');
  const [bar, setBar] = useState('20');
  // Вес из подхода сохраняется при уходе с поля — окно могло открыться чуть раньше
  const edited = useRef(false);
  useEffect(() => {
    if (!edited.current && initialKg !== null) setValue(String(initialKg).replace('.', ','));
  }, [initialKg]);
  const barKg = Number(bar);
  const target = parseDecimal(value);
  const valid = Number.isFinite(target) && target > 0 && target <= 1000;
  const load = valid ? platesPerSide(target, barKg) : null;
  const ladder = valid ? warmupLadder(target, barKg) : [];

  return (
    <Sheet open onClose={onClose} title="Блины и разминка">
      <div className="sheet-form sheet-scroll" data-testid="plate-calculator">
        <p className="muted small">{name}</p>
        <Field label="Вес на штанге" error={value.trim() && !valid ? 'Введите вес от 1 до 1000 кг' : undefined}>
          {(fp) => <DecimalInput {...fp} suffix="кг" value={value} onChange={(e) => { edited.current = true; setValue(e.target.value); }} autoFocus={AUTO_FOCUS} />}
        </Field>
        <Segmented label="Гриф" value={bar} onChange={setBar} options={BARS.map((b) => ({ value: String(b), label: `${b} кг` }))} />

        {load && target < barKg && <p className="msg msg-error">Вес меньше грифа.</p>}
        {load && target >= barKg && (
          <>
            <div className="barbell" role="img" aria-label={`На каждую сторону: ${plateText(load.plates)}`}>
              <span className="barbell-sleeve" />
              {load.plates.map((p, i) => (
                <span key={i} className={`disc disc-${String(p).replace('.', '_')}`} />
              ))}
              <span className="barbell-collar" />
            </div>
            <p className="plate-line" data-testid="plates-per-side">
              На каждую сторону: <strong>{plateText(load.plates)}</strong>
            </p>
            {load.shortKg > 0 && (
              <p className="muted small" data-testid="plates-short">
                Точно не набрать: ближайший вес {formatNumber(load.loadedKg, 2)} кг.
              </p>
            )}
          </>
        )}

        {ladder.length > 0 && (
          <div>
            <h3 className="report-h">Разминка</h3>
            <ul className="warmup" data-testid="warmup">
              {ladder.map((s) => (
                <li key={s.kg}>
                  <span>
                    {formatNumber(s.kg, 2)} кг × {s.reps}
                  </span>
                  <span className="muted small">{plateText(platesPerSide(s.kg, barKg).plates)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Sheet>
  );
}
