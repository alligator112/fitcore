import { useState } from 'react';
import { useDbQuery } from '@/app/useDbQuery';
import { nutritionService, profileService } from '@/app/services';
import { useUserId } from '@/app/RequireUser';
import type { Food, MealItem } from '@/core/db/schemas';
import { addDays, formatRuDate } from '@/core/time/dates';
import { formatNumber } from '@/core/calc/units';
import { Button, Card, MacroBar, PageHeader, ProgressRing, Segmented, Sheet } from '@/ui/components';
import { Icon } from '@/ui/icons';
import { AddFoodSheet } from '@/modules/nutrition/AddFoodSheet';
import { EntrySheet } from '@/modules/nutrition/EntrySheet';
import { FoodForm } from '@/modules/nutrition/FoodForm';
import { MealMenuSheet } from '@/modules/nutrition/MealMenuSheet';
import { RecipeSheet } from '@/modules/nutrition/RecipeForm';
import { WeekChart } from '@/modules/nutrition/WeekChart';
import { MEAL_LABEL, defaultMealType, type MealTypeKey } from '@/modules/nutrition/calc';
import { summarizeRange, type DayView } from '@/modules/nutrition/service';

type Tab = 'diary' | 'foods' | 'recipes';

export function NutritionPage() {
  const [tab, setTab] = useState<Tab>('diary');
  return (
    <>
      <PageHeader title="Питание" />
      <div className="tabs-row">
        <Segmented<Tab>
          label="Раздел питания"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'diary', label: 'Дневник' },
            { value: 'foods', label: 'Мои продукты' },
            { value: 'recipes', label: 'Рецепты' },
          ]}
        />
      </div>
      {tab === 'diary' && <Diary />}
      {tab === 'foods' && <OwnFoods />}
      {tab === 'recipes' && <Recipes />}
    </>
  );
}

function dayLabel(date: string, today: string): string {
  if (date === today) return 'Сегодня';
  if (date === addDays(today, -1)) return 'Вчера';
  if (date === addDays(today, 1)) return 'Завтра';
  const s = formatRuDate(date);
  return s[0]!.toUpperCase() + s.slice(1);
}

/** Подсказка, только когда белка реально не хватает и калории ещё есть. */
function ProteinIdeas({ userId, date }: { userId: string; date: string }) {
  const ideas = useDbQuery(() => nutritionService.proteinIdeas(userId, date), [userId, date]);
  if (!ideas?.length) return null;
  return (
    <Card className="span-2" title="Чем добрать белок" testId="protein-ideas">
      <ul className="entries">
        {ideas.map((i) => (
          <li key={i.id} className="idea">
            <span className="entry-name">
              <strong>{i.name}</strong>
              <span className="muted small">
                {formatNumber(i.grams)} г: белок +{i.proteinG} г, {formatNumber(i.kcal)} ккал
              </span>
            </span>
            <Button
              variant="secondary"
              aria-label={`В дневник: ${i.name}`}
              onClick={() => void nutritionService.addEntry(userId, { date, mealType: defaultMealType(new Date().getHours()), ref: { kind: 'food', id: i.id }, grams: i.grams })}
            >
              В дневник
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

// ───────────────────────── Дневник ─────────────────────────

function Diary() {
  const userId = useUserId();
  const today = profileService.today();
  const [date, setDate] = useState(today);
  const [adding, setAdding] = useState<MealTypeKey | null>(null);
  const [menu, setMenu] = useState<MealTypeKey | null>(null);
  const [editing, setEditing] = useState<{ item: MealItem; mealType: MealTypeKey } | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);

  const day = useDbQuery(() => nutritionService.getDay(userId, date), [userId, date]);
  const yesterday = useDbQuery(() => nutritionService.getDay(userId, addDays(date, -1)), [userId, date]);
  const week = useDbQuery(() => nutritionService.getRange(userId, addDays(date, -6), date), [userId, date]);
  const stats = week ? summarizeRange(week) : null;
  const empty = day && day.meals.every((m) => m.items.length === 0);

  return (
    <div className="grid">
      <div className="date-nav span-2" role="group" aria-label="Выбор дня">
        <button type="button" className="icon-btn" aria-label="Предыдущий день" onClick={() => setDate((d) => addDays(d, -1))}>
          ‹
        </button>
        <span className="date-label" data-testid="diary-date">
          {dayLabel(date, today)}
        </span>
        <button type="button" className="icon-btn" aria-label="Следующий день" onClick={() => setDate((d) => addDays(d, 1))} disabled={date >= addDays(today, 7)}>
          ›
        </button>
        {date !== today && (
          <Button variant="ghost" onClick={() => setDate(today)}>
            К сегодня
          </Button>
        )}
      </div>

      {day && <DaySummary day={day} />}
      {date === today && <ProteinIdeas userId={userId} date={date} />}

      {empty && yesterday && yesterday.totals.kcal > 0 && (
        <Card className="span-2">
          <div className="row-between">
            <span className="muted">Этот день пуст. Ели то же, что вчера?</span>
            <Button
              variant="secondary"
              onClick={() =>
                nutritionService.copyDay(userId, addDays(date, -1), date).catch((e: Error) => setCopyError(e.message))
              }
            >
              Скопировать вчерашний день
            </Button>
          </div>
          {copyError && <p className="msg msg-error">{copyError}</p>}
        </Card>
      )}

      {day?.meals.map((m) => (
        <Card
          key={m.mealType}
          className="meal-card"
          testId={`meal-${m.mealType}`}
          title={
            <>
              {MEAL_LABEL[m.mealType]} <span className="muted meal-kcal">{m.items.length ? `${formatNumber(m.totals.kcal)} ккал` : ''}</span>
            </>
          }
          action={
            <button type="button" className="icon-btn" aria-label={`Действия: ${MEAL_LABEL[m.mealType]}`} onClick={() => setMenu(m.mealType)}>
              ⋯
            </button>
          }
        >
          {m.items.length > 0 && (
            <ul className="entries">
              {m.items.map((i) => (
                <li key={i.id}>
                  <button type="button" className="entry" onClick={() => setEditing({ item: i, mealType: m.mealType })}>
                    <span className="entry-name">{i.nameSnapshot}</span>
                    <span className="entry-grams muted">{formatNumber(i.grams)} г</span>
                    <span className="entry-kcal">{formatNumber(i.kcal)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Button variant="ghost" icon="plus" onClick={() => setAdding(m.mealType)} aria-label={`Добавить: ${MEAL_LABEL[m.mealType]}`}>
            Добавить
          </Button>
        </Card>
      ))}

      {week && stats && (
        <Card title="Калории за 7 дней" className="span-2" testId="week-card">
          <WeekChart days={week} selected={date} onSelect={setDate} />
          <dl className="stats">
            <div>
              <dt>Дней с записями</dt>
              <dd data-testid="logged-days">
                {stats.loggedDays} из {stats.totalDays}
              </dd>
            </div>
            <div>
              <dt>В среднем</dt>
              <dd>{stats.loggedDays ? `${formatNumber(stats.avgKcal)} ккал` : '—'}</dd>
            </div>
            <div>
              <dt>Белок в среднем</dt>
              <dd>{stats.loggedDays ? `${stats.avgProteinG} г` : '—'}</dd>
            </div>
            <div>
              <dt>В пределах нормы ±10%</dt>
              <dd>{stats.loggedDays ? `${stats.daysOnTarget} дн.` : '—'}</dd>
            </div>
          </dl>
          {stats.loggedDays > 0 && stats.loggedDays < 4 && (
            <p className="hint">Записей меньше 4 дней в неделю — выводы о питании будут неточными.</p>
          )}
        </Card>
      )}

      <AddFoodSheet open={adding !== null} onClose={() => setAdding(null)} userId={userId} date={date} mealType={adding ?? undefined} />
      <MealMenuSheet
        open={menu !== null}
        onClose={() => setMenu(null)}
        userId={userId}
        date={date}
        mealType={menu ?? 'breakfast'}
        hasItems={Boolean(day?.meals.find((m) => m.mealType === menu)?.items.length)}
      />
      <EntrySheet item={editing?.item ?? null} mealType={editing?.mealType ?? 'breakfast'} userId={userId} onClose={() => setEditing(null)} />
    </div>
  );
}

export function DaySummary({ day, compact = false }: { day: DayView; compact?: boolean }) {
  const t = day.target;
  const left = t ? Math.round(t.kcal - day.totals.kcal) : null;
  return (
    <Card title={compact ? 'Питание' : undefined} className="span-2" testId="day-summary">
      <div className="nutrition-row">
        <ProgressRing value={day.totals.kcal} max={t?.kcal ?? null} label={formatNumber(day.totals.kcal)} sublabel={t ? `из ${formatNumber(t.kcal)} ккал` : 'ккал'} />
        <div className="macros">
          <MacroBar label="Белки" value={day.totals.proteinG} max={t?.proteinG ?? null} color="var(--protein)" />
          <MacroBar label="Жиры" value={day.totals.fatG} max={t?.fatG ?? null} color="var(--fat)" />
          <MacroBar label="Углеводы" value={day.totals.carbsG} max={t?.carbsG ?? null} color="var(--carbs)" />
        </div>
      </div>
      {left !== null && (
        <p className="hint" data-testid="kcal-left">
          {left >= 0 ? `Осталось ${formatNumber(left)} ккал` : `Больше нормы на ${formatNumber(-left)} ккал`}
          {day.trainingDay && ' · тренировочный день, норма повышена'}
        </p>
      )}
    </Card>
  );
}

// ───────────────────────── Мои продукты ─────────────────────────

function OwnFoods() {
  const userId = useUserId();
  const foods = useDbQuery(() => nutritionService.listOwnFoods(userId), [userId]);
  const [editing, setEditing] = useState<Food | 'new' | null>(null);
  const portions = useDbQuery(() => (editing && editing !== 'new' ? nutritionService.getPortions(editing.id) : Promise.resolve([])), [editing]);

  return (
    <div className="grid">
      <Card className="span-2" title="Мои продукты" action={<Button onClick={() => setEditing('new')}>Создать</Button>} testId="own-foods">
        {foods && foods.length ? (
          <ul className="entries">
            {foods.map((f) => (
              <li key={f.id} className="entry-row">
                <button type="button" className="entry" onClick={() => setEditing(f)}>
                  <span className="entry-name">
                    {f.name}
                    {f.brand && <span className="muted"> · {f.brand}</span>}
                  </span>
                  <span className="entry-kcal">{formatNumber(f.kcal100)} ккал/100 г</span>
                </button>
                <button type="button" className="icon-btn small" aria-label={`Удалить ${f.name}`} onClick={() => nutritionService.deleteFood(userId, f.id)}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Добавьте продукты, которых нет в базе: со своей этикеткой, домашние заготовки, любимые бренды.</p>
        )}
      </Card>
      {editing && (editing === 'new' || portions) && (
        <Sheet open onClose={() => setEditing(null)} title={editing === 'new' ? 'Новый продукт' : editing.name}>
          <FoodForm userId={userId} food={editing === 'new' ? undefined : editing} portions={portions ?? []} onSaved={() => setEditing(null)} onCancel={() => setEditing(null)} />
        </Sheet>
      )}
    </div>
  );
}

// ───────────────────────── Рецепты ─────────────────────────

function Recipes() {
  const userId = useUserId();
  const recipes = useDbQuery(() => nutritionService.listRecipes(userId), [userId]);
  const [open, setOpen] = useState<string | 'new' | null>(null);
  return (
    <div className="grid">
      <Card className="span-2" title="Рецепты" action={<Button onClick={() => setOpen('new')}>Создать</Button>} testId="recipes">
        {recipes && recipes.length ? (
          <ul className="entries">
            {recipes.map((r) => (
              <li key={r.recipe.id} className="entry-row">
                <button type="button" className="entry" onClick={() => setOpen(r.recipe.id)}>
                  <span className="entry-name">{r.recipe.name}</span>
                  <span className="entry-grams muted">
                    порция {formatNumber(r.perServingG)} г
                  </span>
                  <span className="entry-kcal">{formatNumber(r.perServing.kcal)} ккал</span>
                </button>
                <button type="button" className="icon-btn small" aria-label={`Удалить ${r.recipe.name}`} onClick={() => nutritionService.deleteRecipe(userId, r.recipe.id)}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="row-muted">
            <Icon name="food" />
            <span>Соберите блюдо из ингредиентов — система посчитает КБЖУ на порцию и на 100 г.</span>
          </div>
        )}
      </Card>
      <RecipeSheet open={open !== null} onClose={() => setOpen(null)} userId={userId} recipeId={open === 'new' ? null : open} />
    </div>
  );
}
