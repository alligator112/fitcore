import { useEffect, useState, type FormEvent } from 'react';
import { useDbQuery } from '@/app/useDbQuery';
import { nutritionService } from '@/app/services';
import { formatNumber } from '@/core/calc/units';
import { Button, Sheet } from '@/ui/components';
import { AUTO_FOCUS, DecimalInput, Field, Stepper, TextInput } from '@/ui/forms';
import { parseDecimal } from '../profile/validation';
import { recipePer100, scale, sum, type Per100 } from './calc';

interface Row {
  foodId: string;
  name: string;
  per100: Per100;
  grams: string;
}

/** Создание/правка рецепта: ингредиенты из базы, вес готового блюда, число порций. */
export function RecipeSheet({ open, onClose, userId, recipeId }: { open: boolean; onClose: () => void; userId: string; recipeId: string | null }) {
  if (!open) return null;
  return <RecipeForm onClose={onClose} userId={userId} recipeId={recipeId} />;
}

function RecipeForm({ onClose, userId, recipeId }: { onClose: () => void; userId: string; recipeId: string | null }) {
  const [name, setName] = useState('');
  const [servings, setServings] = useState(2);
  const [cooked, setCooked] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(recipeId === null);

  useEffect(() => {
    if (!recipeId) return;
    void nutritionService.getRecipe(userId, recipeId).then((r) => {
      setName(r.recipe.name);
      setServings(r.recipe.servings);
      setCooked(r.recipe.totalWeightG ? String(r.recipe.totalWeightG) : '');
      setRows(r.ingredients.filter((i) => i.food).map((i) => ({ foodId: i.foodId, name: i.food!.name, per100: i.food!, grams: String(i.grams).replace('.', ',') })));
      setLoaded(true);
    });
  }, [recipeId, userId]);

  const results = useDbQuery(async () => (query.trim() ? (await nutritionService.search(userId, query, 8)).filter((r) => r.kind === 'food') : []), [userId, query]);

  const valid = rows.map((r) => ({ food: r.per100, grams: parseDecimal(r.grams) })).filter((r) => r.grams > 0);
  const cookedG = cooked.trim() ? parseDecimal(cooked) : null;
  const total = sum(valid.map((v) => scale(v.food, v.grams)));
  const totalWeight = cookedG && cookedG > 0 ? cookedG : valid.reduce((a, v) => a + v.grams, 0);
  const per100 = recipePer100(valid, cookedG && cookedG > 0 ? cookedG : null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (rows.some((r) => !(parseDecimal(r.grams) > 0))) return setError('У каждого ингредиента укажите вес');
    if (cooked.trim() && !(cookedG! > 0)) return setError('Вес готового блюда — число больше нуля');
    const input = { name, servings, totalWeightG: cookedG, ingredients: rows.map((r) => ({ foodId: r.foodId, grams: parseDecimal(r.grams) })) };
    try {
      if (recipeId) await nutritionService.updateRecipe(userId, recipeId, input);
      else await nutritionService.createRecipe(userId, input);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить');
    }
  }

  return (
    <Sheet open onClose={onClose} title={recipeId ? 'Рецепт' : 'Новый рецепт'}>
      {!loaded ? (
        <p className="muted">Загрузка…</p>
      ) : (
        <form className="sheet-form sheet-scroll" onSubmit={submit} noValidate>
          <Field label="Название">{(fp) => <TextInput {...fp} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus={AUTO_FOCUS} />}</Field>

          <div className="field">
            <span className="field-label">Ингредиенты</span>
            {rows.map((r, i) => (
              <div className="portion-row" key={`${r.foodId}-${i}`}>
                <span className="ingredient-name">{r.name}</span>
                <DecimalInput aria-label={`${r.name}: вес`} suffix="г" value={r.grams} onChange={(e) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, grams: e.target.value } : x)))} />
                <button type="button" className="icon-btn small" aria-label={`Убрать ${r.name}`} onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>
                  ×
                </button>
              </div>
            ))}
            <input className="input" type="search" placeholder="Найти ингредиент…" aria-label="Поиск ингредиента" value={query} onChange={(e) => setQuery(e.target.value)} />
            {results && results.length > 0 && (
              <ul className="food-list compact">
                {results.map((f) => (
                  <li key={f.id}>
                    <button
                      type="button"
                      className="food-option"
                      onClick={() => {
                        setRows((rs) => [...rs, { foodId: f.id, name: f.name, per100: f.per100, grams: '' }]);
                        setQuery('');
                      }}
                    >
                      <span className="food-name">{f.name}</span>
                      <span className="food-meta">{formatNumber(f.per100.kcal100)} ккал/100 г</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="field-row">
            <Field label="Вес готового блюда (необяз.)" hint="После варки/жарки. Пусто — сумма ингредиентов.">
              {(fp) => <DecimalInput {...fp} suffix="г" value={cooked} onChange={(e) => setCooked(e.target.value)} />}
            </Field>
            <Stepper label="Порций" value={servings} min={1} max={30} onChange={setServings} />
          </div>

          {valid.length > 0 && (
            <div className="amount-preview">
              <strong>
                {formatNumber(per100.kcal100)} ккал / 100 г · порция {formatNumber(totalWeight / servings)} г = {formatNumber(total.kcal / servings)} ккал
              </strong>
              <span>
                Всего {formatNumber(totalWeight)} г, {formatNumber(total.kcal)} ккал · Б {formatNumber(total.proteinG)} · Ж {formatNumber(total.fatG)} · У {formatNumber(total.carbsG)}
              </span>
            </div>
          )}
          {error && (
            <p className="msg msg-error" role="alert">
              {error}
            </p>
          )}
          <div className="btn-row">
            <Button type="submit">Сохранить рецепт</Button>
            <Button variant="ghost" onClick={onClose}>
              Отмена
            </Button>
          </div>
        </form>
      )}
    </Sheet>
  );
}
