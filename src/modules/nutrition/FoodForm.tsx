import { useEffect, useState, type FormEvent } from 'react';
import { nutritionService } from '@/app/services';
import type { Food, FoodPortion } from '@/core/db/schemas';
import { Button } from '@/ui/components';
import { AUTO_FOCUS, DecimalInput, Field, TextInput } from '@/ui/forms';
import { parseDecimal } from '../profile/validation';
import { kcalConsistency } from './calc';

const str = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v).replace('.', ','));

/** Форма своего продукта: КБЖУ на 100 г + порции. Используется в окне добавления еды и в разделе «Мои продукты». */
export function FoodForm({
  userId,
  food,
  portions = [],
  initialName = '',
  onSaved,
  onCancel,
}: {
  userId: string;
  food?: Food;
  portions?: FoodPortion[];
  initialName?: string;
  onSaved: (food: Food | null) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(food?.name ?? initialName);
  const [brand, setBrand] = useState(food?.brand ?? '');
  const [kcal, setKcal] = useState(str(food?.kcal100));
  const [p, setP] = useState(str(food?.protein100));
  const [f, setF] = useState(str(food?.fat100));
  const [c, setC] = useState(str(food?.carbs100));
  const [portionRows, setPortionRows] = useState(portions.map((x) => ({ name: x.name, grams: str(x.grams) })));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // ошибка относится к прошлой попытке: как только поля поменялись, она устарела
  useEffect(() => setError(null), [name, kcal, p, f, c, portionRows]);

  const values = { kcal100: parseDecimal(kcal), protein100: parseDecimal(p), fat100: parseDecimal(f), carbs100: parseDecimal(c) };
  const allNumbers = Object.values(values).every(Number.isFinite);
  const consistency = allNumbers ? kcalConsistency(values) : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError('Введите название');
    if (!allNumbers) return setError('Заполните калории, белки, жиры и углеводы числами');
    if (values.protein100 + values.fat100 + values.carbs100 > 100) return setError('Белков, жиров и углеводов вместе не может быть больше 100 г на 100 г');
    const cleanPortions = portionRows
      .filter((r) => r.name.trim() || r.grams.trim())
      .map((r) => ({ name: r.name.trim(), grams: parseDecimal(r.grams) }));
    if (cleanPortions.some((r) => !r.name || !(r.grams > 0))) return setError('У каждой порции нужны название и вес в граммах');
    setBusy(true);
    setError(null);
    try {
      const input = { name, brand: brand || null, ...values, fiber100: null, portions: cleanPortions };
      if (food) {
        await nutritionService.updateFood(userId, food.id, input);
        onSaved(null);
      } else {
        const res = await nutritionService.createFood(userId, input);
        onSaved(res.food);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить');
      setBusy(false);
    }
  }

  return (
    <form className="sheet-form" onSubmit={submit} noValidate>
      <Field label="Название">{(fp) => <TextInput {...fp} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus={AUTO_FOCUS} />}</Field>
      <Field label="Производитель (необязательно)">{(fp) => <TextInput {...fp} value={brand} onChange={(e) => setBrand(e.target.value)} maxLength={80} />}</Field>
      <p className="field-label">На 100 г продукта</p>
      <div className="field-row four">
        <Field label="Ккал">{(fp) => <DecimalInput {...fp} value={kcal} onChange={(e) => setKcal(e.target.value)} />}</Field>
        <Field label="Белки">{(fp) => <DecimalInput {...fp} suffix="г" value={p} onChange={(e) => setP(e.target.value)} />}</Field>
        <Field label="Жиры">{(fp) => <DecimalInput {...fp} suffix="г" value={f} onChange={(e) => setF(e.target.value)} />}</Field>
        <Field label="Углеводы">{(fp) => <DecimalInput {...fp} suffix="г" value={c} onChange={(e) => setC(e.target.value)} />}</Field>
      </div>
      {consistency && !consistency.ok && (
        <p className="field-hint warn" role="status">
          По БЖУ выходит ≈{consistency.expected} ккал, а указано {values.kcal100}. Проверьте этикетку — сохранить всё равно можно.
        </p>
      )}
      <div className="field">
        <span className="field-label">Порции (необязательно)</span>
        {portionRows.map((row, i) => (
          <div className="portion-row" key={i}>
            <TextInput aria-label={`Порция ${i + 1}: название`} placeholder="1 шт" value={row.name} onChange={(e) => setPortionRows((rows) => rows.map((r, j) => (j === i ? { ...r, name: e.target.value } : r)))} />
            <DecimalInput aria-label={`Порция ${i + 1}: вес`} suffix="г" value={row.grams} onChange={(e) => setPortionRows((rows) => rows.map((r, j) => (j === i ? { ...r, grams: e.target.value } : r)))} />
            <button type="button" className="icon-btn small" aria-label="Убрать порцию" onClick={() => setPortionRows((rows) => rows.filter((_, j) => j !== i))}>
              ×
            </button>
          </div>
        ))}
        <Button variant="ghost" onClick={() => setPortionRows((r) => [...r, { name: '', grams: '' }])}>
          + Добавить порцию
        </Button>
      </div>
      {error && (
        <p className="msg msg-error" role="alert">
          {error}
        </p>
      )}
      <div className="btn-row">
        <Button type="submit" disabled={busy}>
          {food ? 'Сохранить' : 'Создать продукт'}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Отмена
        </Button>
      </div>
    </form>
  );
}
