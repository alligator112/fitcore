import { useState, type FormEvent } from 'react';
import { nutritionService } from '@/app/services';
import type { MealItem } from '@/core/db/schemas';
import { formatNumber } from '@/core/calc/units';
import { Button, Segmented, Sheet } from '@/ui/components';
import { AUTO_FOCUS, DecimalInput, Field } from '@/ui/forms';
import { parseDecimal } from '../profile/validation';
import { MAX_GRAMS } from './service';
import { MEAL_LABEL, MEAL_ORDER, rescale, type MealTypeKey } from './calc';

/** Правка записи дневника: вес порции, приём пищи, удаление. */
export function EntrySheet({ item, mealType, userId, onClose }: { item: MealItem | null; mealType: MealTypeKey; userId: string; onClose: () => void }) {
  if (!item) return null;
  return <EntryForm item={item} initialMeal={mealType} userId={userId} onClose={onClose} />;
}

function EntryForm({ item, initialMeal, userId, onClose }: { item: MealItem; initialMeal: MealTypeKey; userId: string; onClose: () => void }) {
  const [grams, setGrams] = useState(String(item.grams).replace('.', ','));
  const [mealType, setMealType] = useState(initialMeal);
  const [error, setError] = useState<string | null>(null);
  const g = parseDecimal(grams);
  const tooMuch = g > MAX_GRAMS;
  const preview = Number.isFinite(g) && g > 0 && !tooMuch ? rescale(item, item.grams, g) : null;

  async function run(fn: () => Promise<void>) {
    try {
      await fn();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка');
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (tooMuch) return setError(`Не больше ${MAX_GRAMS} г за раз`);
    if (!preview) return setError('Укажите вес больше нуля');
    void run(() => nutritionService.updateEntry(userId, item.id, { grams: g, mealType }));
  }

  return (
    <Sheet open onClose={onClose} title={item.nameSnapshot}>
      <form className="sheet-form" onSubmit={submit} noValidate>
        <Field label="Количество" error={error ?? undefined}>
          {(fp) => <DecimalInput {...fp} suffix="г" value={grams} onChange={(e) => { setGrams(e.target.value); setError(null); }} autoFocus={AUTO_FOCUS} />}
        </Field>
        <Segmented label="Приём пищи" value={mealType} onChange={setMealType} options={MEAL_ORDER.map((m) => ({ value: m, label: MEAL_LABEL[m] }))} />
        <div className="amount-preview">
          <strong>{preview ? formatNumber(preview.kcal) : '—'} ккал</strong>
          <span>
            Б {preview ? formatNumber(preview.proteinG, 1) : '—'} · Ж {preview ? formatNumber(preview.fatG, 1) : '—'} · У {preview ? formatNumber(preview.carbsG, 1) : '—'}
          </span>
        </div>
        <div className="btn-row">
          <Button type="submit">Сохранить</Button>
          <Button variant="ghost" className="text-danger" onClick={() => run(() => nutritionService.removeEntry(userId, item.id))}>
            Удалить
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
