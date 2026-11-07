import { useEffect, useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { nutritionService } from '@/app/services';
import { formatNumber } from '@/core/calc/units';
import { Button, Segmented, Sheet } from '@/ui/components';
import { DecimalInput, Field } from '@/ui/forms';
import { parseDecimal } from '../profile/validation';
import { MEAL_LABEL, MEAL_ORDER, defaultMealType, scale, type MealTypeKey } from './calc';
import { FoodForm } from './FoodForm';
import type { FoodOption } from './service';
import { FOOD_CATEGORIES } from './seed/foods';

const MEAL_OPTIONS = MEAL_ORDER.map((m) => ({ value: m, label: MEAL_LABEL[m] }));

/** Окно добавления еды: поиск → количество → добавить. Остаётся открытым, чтобы добавить несколько продуктов подряд. */
export function AddFoodSheet({
  open,
  onClose,
  userId,
  date,
  mealType,
}: {
  open: boolean;
  onClose: () => void;
  userId: string;
  date: string;
  mealType?: MealTypeKey;
}) {
  if (!open) return null;
  return <AddFood onClose={onClose} userId={userId} date={date} initialMeal={mealType ?? defaultMealType(new Date().getHours())} />;
}

function AddFood({ onClose, userId, date, initialMeal }: { onClose: () => void; userId: string; date: string; initialMeal: MealTypeKey }) {
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [selected, setSelected] = useState<FoodOption | null>(null);
  const [creating, setCreating] = useState(false);
  const [mealType, setMealType] = useState<MealTypeKey>(initialMeal);
  const [added, setAdded] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 150);
    return () => clearTimeout(t);
  }, [query]);

  const results = useLiveQuery(
    () => (debounced.trim() ? nutritionService.search(userId, debounced) : nutritionService.recent(userId)),
    [userId, debounced],
  );

  const title = creating ? 'Новый продукт' : selected ? selected.name : 'Добавить еду';

  return (
    <Sheet open onClose={onClose} title={title}>
      {creating ? (
        <FoodForm
          userId={userId}
          initialName={query}
          onCancel={() => setCreating(false)}
          onSaved={(food) => {
            setCreating(false);
            if (food) setSelected({ kind: 'food', id: food.id, name: food.name, brand: food.brand, category: null, per100: food, own: true });
          }}
        />
      ) : selected ? (
        <AmountStep
          option={selected}
          mealType={mealType}
          onMealType={setMealType}
          onBack={() => setSelected(null)}
          onAdd={async (grams) => {
            await nutritionService.addEntry(userId, { date, mealType, ref: { kind: selected.kind, id: selected.id }, grams });
            setAdded(`Добавлено: ${selected.name}, ${formatNumber(grams, 1)} г → ${MEAL_LABEL[mealType].toLowerCase()}`);
            setSelected(null);
            setQuery('');
          }}
        />
      ) : (
        <div className="sheet-form">
          <input
            className="input"
            type="search"
            placeholder="Поиск: гречка, творог, яблоко…"
            aria-label="Поиск продукта"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
          {added && (
            <p className="msg msg-ok" role="status">
              {added}
            </p>
          )}
          <p className="list-caption">{debounced.trim() ? 'Результаты' : 'Недавние'}</p>
          <ul className="food-list" aria-label={debounced.trim() ? 'Результаты поиска' : 'Недавние продукты'}>
            {results?.map((r) => (
              <li key={`${r.kind}:${r.id}`}>
                <button type="button" className="food-option" onClick={() => setSelected(r)}>
                  <span className="food-name">
                    {r.name}
                    {r.kind === 'recipe' && <span className="badge">рецепт</span>}
                    {r.kind === 'food' && r.own && <span className="badge">мой</span>}
                  </span>
                  <span className="food-meta">
                    {formatNumber(r.per100.kcal100)} ккал/100 г
                    {r.lastGrams ? ` · обычно ${formatNumber(r.lastGrams)} г` : r.category ? ` · ${FOOD_CATEGORIES[r.category as keyof typeof FOOD_CATEGORIES] ?? ''}` : ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {results && results.length === 0 && (
            <p className="muted small">{debounced.trim() ? 'Ничего не найдено.' : 'Здесь появятся продукты, которые вы вносите. Начните с поиска.'}</p>
          )}
          <div className="btn-row">
            <Button variant="secondary" onClick={() => setCreating(true)}>
              {debounced.trim() ? `Создать «${debounced.trim()}»` : 'Создать свой продукт'}
            </Button>
            <Button variant="ghost" onClick={onClose}>
              Готово
            </Button>
          </div>
        </div>
      )}
    </Sheet>
  );
}

function AmountStep({
  option,
  mealType,
  onMealType,
  onBack,
  onAdd,
}: {
  option: FoodOption;
  mealType: MealTypeKey;
  onMealType: (m: MealTypeKey) => void;
  onBack: () => void;
  onAdd: (grams: number) => Promise<void>;
}) {
  const portions = useLiveQuery(() => (option.kind === 'food' ? nutritionService.getPortions(option.id) : Promise.resolve([])), [option.id]);
  const [grams, setGrams] = useState(option.lastGrams ? String(option.lastGrams).replace('.', ',') : '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [prefilled, setPrefilled] = useState(Boolean(option.lastGrams));

  // Один раз подставляем вес по умолчанию: первая порция или 100 г.
  // Только один раз — иначе пользователь не сможет стереть поле и ввести своё число.
  // Если пользователь уже начал вводить (порции ещё грузились) — его ввод не трогаем.
  useEffect(() => {
    if (prefilled || portions === undefined) return;
    setGrams(String(portions[0]?.grams ?? 100).replace('.', ','));
    setPrefilled(true);
  }, [portions, prefilled]);

  const typeGrams = (v: string) => {
    setPrefilled(true);
    setGrams(v);
  };

  const g = parseDecimal(grams);
  const preview = Number.isFinite(g) && g > 0 ? scale(option.per100, g) : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!preview) return setError('Укажите вес больше нуля');
    setBusy(true);
    setError(null);
    try {
      await onAdd(g);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось добавить');
      setBusy(false);
    }
  }

  return (
    <form className="sheet-form" onSubmit={submit} noValidate>
      <p className="muted small">
        На 100 г: {formatNumber(option.per100.kcal100)} ккал · Б {formatNumber(option.per100.protein100, 1)} · Ж {formatNumber(option.per100.fat100, 1)} · У{' '}
        {formatNumber(option.per100.carbs100, 1)}
      </p>
      <Field label="Количество" error={error ?? undefined}>
        {(fp) => <DecimalInput {...fp} suffix="г" value={grams} onChange={(e) => typeGrams(e.target.value)} autoFocus />}
      </Field>
      {portions && portions.length > 0 && (
        <div className="chips" aria-label="Порции">
          {portions.map((p) => (
            <button key={p.id} type="button" className="chip" onClick={() => typeGrams(String(p.grams).replace('.', ','))}>
              {p.name} · {formatNumber(p.grams)} г
            </button>
          ))}
        </div>
      )}
      <Segmented label="Приём пищи" value={mealType} onChange={onMealType} options={MEAL_OPTIONS} />
      <div className="amount-preview" data-testid="amount-preview">
        <strong>{preview ? formatNumber(preview.kcal) : '—'} ккал</strong>
        <span>
          Б {preview ? formatNumber(preview.proteinG, 1) : '—'} · Ж {preview ? formatNumber(preview.fatG, 1) : '—'} · У {preview ? formatNumber(preview.carbsG, 1) : '—'}
        </span>
      </div>
      <div className="btn-row">
        <Button type="submit" disabled={busy || !preview}>
          Добавить
        </Button>
        <Button variant="ghost" onClick={onBack}>
          Назад к поиску
        </Button>
      </div>
    </form>
  );
}
